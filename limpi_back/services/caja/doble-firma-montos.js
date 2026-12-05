/**
 * RF-CAJA-01 — Aprobación de montos sobre el tope en las pantallas legacy (sin tocar sus rutas ni controladores).
 * Se monta como un paso ANTES de la ruta legacy (misma URL). Casos:
 *   - centro:        POST /centro/crear          (precio_servicio: nace la factura de contrato)
 *   - cliente_nuevo: POST /cliente/crear         (valor_factura: rellena el precio de sus centros)
 *   - cliente:       PUT  /cliente/editar/:id    (solo si la facturación CAMBIA a un monto sobre el tope)
 * Hasta el tope deja pasar. Sobre el tope exige el código (header x-codigo-doble-firma) que se envió a OTRO
 * administrador y lo consume; sin código responde 409 DOBLE_FIRMA_REQUERIDA con lo necesario para pedirlo
 * (POST /api/v1/centros-costo/doble-firma/codigo { tipo, cliente_id, precio, motivo }).
 */
const db = require('../../database/database');
const AppError = require('../../libs/app-error');
const codigoCorreo = require('../centro-costo/codigo-reapertura');
const dobleFirma = require('./doble-firma-precio');
const { auditar } = require('../auditoria');

const HEADER = 'x-codigo-doble-firma';
const TIPOS = ['centro', 'cliente_nuevo', 'cliente'];
const clp = (n) => '$' + Number(n).toLocaleString('es-CL');
// Solo dígitos: el front legacy manda el monto como texto; ante la duda se cuenta de más (pide aprobación), nunca de menos.
const precioDe = (valor) => Number(String(valor == null ? '' : valor).replace(/\D/g, '')) || 0;
// El código queda ligado a quien lo pide (codigo-reapertura), al caso, al cliente y al monto exacto.
const claveDe = (tipo, clienteId, precio) => 'aprobar:' + tipo + ':' + (clienteId || 0) + ':' + precio;

function leerJson(body, campo) {
  try {
    const d = JSON.parse(body && body[campo]);
    return d && typeof d === 'object' ? d : {};
  } catch (e) {
    return {};
  }
}

// Qué se está aprobando en cada ruta legacy: { tipo, clienteId, precio, entidad, entidadId } o null si no aplica.
async function casoDe(tipo, req) {
  if (tipo === 'centro') {
    const c = leerJson(req.body, 'centro_costo');
    return { tipo: tipo, clienteId: Number(c.clienteId) || 0, precio: precioDe(c.precio_servicio), entidad: 'centro_costos', entidadId: null };
  }
  const cl = leerJson(req.body, 'cliente');
  const precio = precioDe(cl.valor_factura);
  if (tipo === 'cliente_nuevo') return { tipo: tipo, clienteId: 0, precio: precio, entidad: 'clientes', entidadId: null };
  const id = Number(req.params.id) || 0;
  const Cliente = require('../../modelos/sistema_base/Cliente');
  const actual = id ? await Cliente.findById(id, { attributes: ['id', 'valor_factura'] }) : null;
  if (actual && precioDe(actual.valor_factura) === precio) return null; // no cambia la facturación: no pide aprobación
  return { tipo: tipo, clienteId: id, precio: precio, entidad: 'clientes', entidadId: id || null };
}

const responderError = (res, e) => res.status(e.httpStatus || 400).json({
  ok: false, error: { code: e.code || 'ERROR', message: e.message, details: e.details }
});

/** Fábrica del paso previo (va después de autenticar) para el caso `tipo`. */
function exigirAprobacion(tipo) {
  return async function (req, res, next) {
    const caso = await casoDe(tipo, req);
    if (!caso || !dobleFirma.requiereDobleFirma(caso.precio)) return next();
    const codigo = req.get(HEADER);
    if (!codigo) {
      return responderError(res, new AppError('DOBLE_FIRMA_REQUERIDA', 'el monto ' + clp(caso.precio) + ' supera ' + clp(dobleFirma.tope()) +
        ': necesita el código de aprobación de otro administrador', 409,
      { tipo: tipo, cliente_id: caso.clienteId || null, precio: caso.precio, tope: dobleFirma.tope() }));
    }
    let motivo;
    try {
      motivo = codigoCorreo.consumirCodigo(req.usuario.id, claveDe(tipo, caso.clienteId, caso.precio), codigo);
    } catch (e) {
      return responderError(res, e);
    }
    // shortcut: la aprobación se audita en su propia transacción (el controlador legacy guarda en otra);
    // si el guardado fallara después, queda la aprobación sin registro. Unir ambas exige tocar el controlador (AUT).
    await db.sequelize.transaction((t) => auditar({
      transaction: t, usuario: { id: req.usuario.id, contexto: req.usuario.contexto }, entidad: caso.entidad, entidad_id: caso.entidadId,
      accion: 'APROBAR', despues: { tipo: tipo, cliente_id: caso.clienteId || null, monto: caso.precio, doble_firma: true },
      motivo: 'Monto sobre el tope (' + tipo + '): ' + motivo + ' [confirmado con código por correo]', ip: req.ip
    }));
    return next();
  };
}

const DESCRIPCION = {
  centro: (precio, nombre) => 'de un centro de costo de ' + clp(precio) + ' para el cliente ' + nombre,
  cliente_nuevo: (precio) => 'de un cliente nuevo con facturación de ' + clp(precio),
  cliente: (precio, nombre) => 'de la facturación del cliente ' + nombre + ' a ' + clp(precio)
};

/** Envía el código de aprobación a los otros administradores (no cambia nada). */
async function pedirCodigo(usuario, datos) {
  const d = datos || {};
  const tipo = TIPOS.indexOf(d.tipo) !== -1 ? d.tipo : null;
  if (!tipo) throw new AppError('TIPO_INVALIDO', 'tipo debe ser uno de: ' + TIPOS.join(', '), 400);
  const precio = precioDe(d.precio);
  if (!dobleFirma.requiereDobleFirma(precio)) {
    throw new AppError('NO_REQUIERE_DOBLE_FIRMA', 'el monto no supera ' + clp(dobleFirma.tope()) + ': no necesita aprobación', 400);
  }
  const motivo = typeof d.motivo === 'string' ? d.motivo.trim() : '';
  if (motivo.length < 5 || motivo.length > 500) {
    throw new AppError('MOTIVO_REQUERIDO', 'motivo obligatorio (entre 5 y 500 caracteres)', 400);
  }
  let clienteId = 0;
  let nombre = '';
  if (tipo !== 'cliente_nuevo') {
    clienteId = Number(d.cliente_id);
    if (!Number.isInteger(clienteId) || clienteId <= 0) throw new AppError('CLIENTE_INVALIDO', 'cliente inválido', 400);
    const Cliente = require('../../modelos/sistema_base/Cliente');
    const cliente = await Cliente.findById(clienteId, { attributes: ['id', 'representante'] });
    if (!cliente) throw new AppError('NOT_FOUND', 'cliente no encontrado', 404);
    nombre = cliente.representante || 'N° ' + clienteId;
  }
  return dobleFirma.emitirCodigoAprobacion(
    usuario,
    { clave: claveDe(tipo, clienteId, precio), descripcion: DESCRIPCION[tipo](precio, nombre), accion: 'aprobar el monto' },
    motivo
  );
}

module.exports = { HEADER, TIPOS, claveDe, precioDe, exigirAprobacion, pedirCodigo };
