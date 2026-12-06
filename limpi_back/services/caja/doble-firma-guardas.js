/**
 * RF-CAJA-01 — Correcciones del revisor a la doble firma (pasos previos en las rutas; no cambian lo existente):
 *  1. exigirPrecioSinCambio: PUT /centro/editar/:id (legacy) cambiaba precio_servicio sin código ni doble firma
 *     (crear un centro por $1 y editarlo a $80M). Si el precio cambia, se responde 409 y se deriva a "Editar precio".
 *  2. exigirRolSolicitante + limitarPorSolicitante: POST /api/v1/centros-costo/doble-firma/codigo lo podía usar
 *     cualquier sesión y, cambiando el monto, mandar correos sin límite a todos los administradores.
 *  3. exigirMontoLegible: el legacy guarda el monto tal cual en una columna INTEGER ("6e7" -> 60000000 en MySQL)
 *     mientras la doble firma lo leía como 67. Solo se aceptan dígitos (con separadores de miles).
 */
const AppError = require('../../libs/app-error');
const { ROL_ADMIN_NOMBRES, ROL_RRHH_NOMBRES, ROL_OPERACIONES_NOMBRES } = require('../constantes');

const REENVIO_SOLICITANTE_MS = 60 * 1000;
// Mismos roles que pueden cerrar/editar centros (api/apartado_base/centro_costo/routes.js PUEDEN_CERRAR).
const ROLES_SOLICITANTES = ROL_ADMIN_NOMBRES.concat(ROL_RRHH_NOMBRES, ROL_OPERACIONES_NOMBRES).map((r) => r.toLowerCase());

// shortcut: en memoria del proceso (igual que codigo-reapertura); pasar a tabla si el backend corre en varias instancias.
const ultimoEnvio = new Map();

const precioDe = (valor) => Number(String(valor == null ? '' : valor).replace(/\D/g, '')) || 0;
/** Vacío o solo dígitos con separadores de miles (puntos, comas o espacios). Rechaza "6e7", "1-000", "12abc". */
const montoLegible = (valor) => valor === null || valor === undefined || /^[\d.,\s]*$/.test(String(valor));

function leerJson(body, campo) {
  try {
    const d = JSON.parse(body && body[campo]);
    return d && typeof d === 'object' ? d : {};
  } catch (e) {
    return {};
  }
}

const responderError = (res, e) => res.status(e.httpStatus || 400).json({
  ok: false, error: { code: e.code || 'ERROR', message: e.message, details: e.details }
});

/** Paso previo: el monto del guardado legacy debe ser legible antes de decidir si necesita aprobación. */
function exigirMontoLegible(campoBody, campoMonto) {
  return function (req, res, next) {
    const valor = leerJson(req.body, campoBody)[campoMonto];
    if (!montoLegible(valor)) {
      return responderError(res, new AppError('MONTO_INVALIDO', 'el monto solo puede tener dígitos (sin letras ni símbolos)', 400, { valor: String(valor) }));
    }
    return next();
  };
}

/** Paso previo de PUT /centro/editar/:id: el precio del contrato solo se cambia con "Editar precio" (código y doble firma). */
async function exigirPrecioSinCambio(req, res, next) {
  const centro = leerJson(req.body, 'centro_costo');
  if (!Object.prototype.hasOwnProperty.call(centro, 'precio_servicio')) return next();
  if (!montoLegible(centro.precio_servicio)) {
    return responderError(res, new AppError('MONTO_INVALIDO', 'el precio solo puede tener dígitos', 400));
  }
  const Centro = require('../../modelos/sistema_base/Centro_costo');
  const actual = await Centro.findById(Number(req.params.id), { attributes: ['id', 'precio_servicio'] });
  if (actual && precioDe(centro.precio_servicio) !== precioDe(actual.precio_servicio)) {
    return responderError(res, new AppError('PRECIO_POR_EDITAR_PRECIO',
      'el precio del contrato se cambia desde Ver centro → "Editar precio" (pide código y ajusta la factura por cobrar)', 409,
      { precio_actual: precioDe(actual.precio_servicio), precio_pedido: precioDe(centro.precio_servicio) }));
  }
  return next();
}

/** Paso previo de /doble-firma/codigo: solo los roles que crean centros o clientes (después de autenticar). */
function exigirRolSolicitante(req, res, next) {
  const rol = String(req.usuario && req.usuario.rol_nombre || '').trim().toLowerCase();
  if (ROLES_SOLICITANTES.indexOf(rol) === -1) {
    return responderError(res, new AppError('FORBIDDEN', 'no tiene permiso para pedir aprobaciones', 403));
  }
  return next();
}

/** Paso previo de /doble-firma/codigo: un envío por solicitante por minuto (aunque cambie el monto). */
function limitarPorSolicitante(req, res, next) {
  const id = req.usuario && req.usuario.id;
  const previo = ultimoEnvio.get(id);
  if (previo && Date.now() - previo < REENVIO_SOLICITANTE_MS) {
    return responderError(res, new AppError('CODIGO_RECIENTE', 'espera un minuto antes de pedir otra aprobación', 429));
  }
  // Solo cuenta si el código se envió (un motivo inválido no bloquea el reintento).
  res.on('finish', () => { if (res.statusCode === 200) ultimoEnvio.set(id, Date.now()); });
  return next();
}

module.exports = {
  montoLegible, exigirMontoLegible, exigirPrecioSinCambio, exigirRolSolicitante, limitarPorSolicitante,
  _ultimoEnvio: ultimoEnvio
};
