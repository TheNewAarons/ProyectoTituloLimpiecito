/**
 * RF-CAJA-01 (AUT-043) — Cambiar el precio del contrato de un centro (solo Admin), con código por correo
 * (mismo flujo que reabrir centro o anular un ingreso):
 *   POST /api/v1/centros-costo/:id/precio/codigo { precio, motivo } -> valida y envía el código (no cambia nada)
 *   POST /api/v1/centros-costo/:id/precio        { precio, codigo } -> cambia el precio y ajusta la factura por cobrar
 * El código queda ligado al precio (clave precio:<id>:<precio>): confirmar con otro monto falla.
 */
const AppError = require('../../../libs/app-error');
const codigoCorreo = require('../../../services/centro-costo/codigo-reapertura');

const MOTIVO_MIN = 5;
const MOTIVO_MAX = 500;
const clp = (n) => '$' + Number(n).toLocaleString('es-CL');
const clave = (id, precio) => 'precio:' + id + ':' + precio;

// Solo Admin: misma comparación que middleware/auth requerirRol (insensible a mayúsculas).
const { ROL_ADMIN_NOMBRES } = require('../../../services/constantes');
const exigirAdmin = (req) => {
  const rol = String(req.usuario && req.usuario.rol_nombre || '').trim().toLowerCase();
  if (!rol || ROL_ADMIN_NOMBRES.map((n) => n.toLowerCase()).indexOf(rol) === -1) {
    throw new AppError('FORBIDDEN', 'no tiene permiso para esta accion', 403);
  }
};

const leerId = (req) => {
  exigirAdmin(req);
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) throw new AppError('ID_INVALIDO', 'id inválido', 400);
  return id;
};

// Carga diferida: los modelos requieren la BD real al cargarse.
const servicio = () => require('../../../services/caja/precio-centro');

async function pedirCodigo(req, res) {
  const id = leerId(req);
  const motivo = req.body && typeof req.body.motivo === 'string' ? req.body.motivo.trim() : '';
  if (motivo.length < MOTIVO_MIN || motivo.length > MOTIVO_MAX) {
    throw new AppError('MOTIVO_REQUERIDO', 'motivo obligatorio (entre ' + MOTIVO_MIN + ' y ' + MOTIVO_MAX + ' caracteres)', 400);
  }
  const s = servicio();
  const precio = s.validarPrecio(req.body && req.body.precio);
  const centro = await s.verificarPrecioEditable(id, precio);
  const Usuario = require('../../../modelos/sistema_base/Usuario');
  const usuario = await Usuario.findById(req.usuario.id, { attributes: ['id', 'nombre', 'correo'] });
  // Doble firma: sobre el tope, el código va a los otros administradores (misma clave: confirmar no cambia).
  const dobleFirma = require('../../../services/caja/doble-firma-precio');
  if (dobleFirma.requiereDobleFirma(precio)) {
    const aprobacion = await dobleFirma.emitirCodigoAprobacion(
      { id: req.usuario.id, nombre: usuario && usuario.nombre },
      { clave: clave(id, precio), descripcion: 'del centro de costo N° ' + centro.numero_cc + ' de ' + clp(centro.precio_servicio) + ' a ' + clp(precio) },
      motivo
    );
    return res.json({ ok: true, data: aprobacion, meta: {} });
  }
  const envio = await codigoCorreo.emitirCodigo(
    { id: req.usuario.id, nombre: usuario && usuario.nombre, correo: usuario && usuario.correo },
    {
      clave: clave(id, precio),
      descripcion: 'del centro de costo N° ' + centro.numero_cc + ' de ' + clp(centro.precio_servicio) + ' a ' + clp(precio),
      accion: 'cambiar el precio'
    },
    motivo
  );
  return res.json({ ok: true, data: envio, meta: {} });
}

async function confirmar(req, res) {
  const id = leerId(req);
  const s = servicio();
  const precio = s.validarPrecio(req.body && req.body.precio);
  const motivo = codigoCorreo.consumirCodigo(req.usuario.id, clave(id, precio), req.body && req.body.codigo);
  const data = await s.editarPrecioCentro(id, precio, {
    usuario: { id: req.usuario.id, contexto: req.usuario.contexto },
    motivo: motivo + ' [confirmado con código por correo]',
    ip: req.ip
  });
  return res.json({ ok: true, data: data, meta: {} });
}

module.exports = { pedirCodigo, confirmar };
