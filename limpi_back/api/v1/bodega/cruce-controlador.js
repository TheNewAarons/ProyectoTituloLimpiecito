/**
 * RF-BOD-02 — Capa HTTP del cruce de stock y la lista de compra (/api/v1/bodega). Controlador
 * delgado: la lógica vive en services/bodega/cruceStock.js.
 */

const AppError = require('../../../libs/app-error');
const cruceStock = require('../../../services/bodega/cruceStock');

/**
 * @param {string} idTexto
 * @returns {number}
 */
function parsearId(idTexto) {
  const id = Number(idTexto);
  if (!Number.isInteger(id) || id <= 0) {
    throw new AppError('SOLICITUD_ID_INVALIDO', 'id de solicitud invalido', 400, { id: idTexto });
  }
  return id;
}

/**
 * @param {object} req
 * @returns {{id: number, contexto: string}}
 */
function usuarioDesdeRequest(req) {
  return { id: req.usuario.id, contexto: req.usuario.contexto };
}

/** GET /api/v1/bodega/solicitudes/:id/cruce */
const obtenerCruce = async (req, res) => {
  const data = await cruceStock.obtenerCruce(parsearId(req.params.id));
  return res.json({ ok: true, data: data, meta: {} });
};

/** GET /api/v1/bodega/lista-compra?agrupar=proveedor */
const listaCompra = async (req, res) => {
  const crudo = req.query.agrupar;
  if (crudo !== undefined && crudo !== 'proveedor') {
    throw new AppError('CAMPO_INVALIDO', 'agrupar solo admite "proveedor"', 400, { agrupar: crudo });
  }
  const agrupar = crudo === 'proveedor' ? 'proveedor' : null;
  const data = await cruceStock.listaCompra({ agrupar: agrupar });
  return res.json({ ok: true, data: data, meta: { agrupar: agrupar } });
};

/**
 * @param {*} valor body.asignaciones: {producto_id: proveedor_id}
 * @returns {Object<string, number>|undefined}
 */
function validarAsignaciones(valor) {
  if (valor === undefined) return undefined;
  const esObjeto = valor !== null && typeof valor === 'object' && !Array.isArray(valor);
  if (!esObjeto || !Object.keys(valor).every((k) => /^[1-9]\d*$/.test(k) && Number.isInteger(valor[k]) && valor[k] > 0)) {
    throw new AppError('CAMPO_INVALIDO', 'asignaciones debe ser un objeto {producto_id: proveedor_id}', 400, { campo: 'asignaciones' });
  }
  return valor;
}

/** POST /api/v1/bodega/ordenes-compra/desde-lista { asignaciones? } */
const generarDesdeLista = async (req, res) => {
  const asignaciones = validarAsignaciones((req.body || {}).asignaciones);
  const data = await cruceStock.generarDesdeLista({ usuario: usuarioDesdeRequest(req), ip: req.ip, asignaciones: asignaciones });
  const creadas = Array.isArray(data.creadas) ? data.creadas.length : 0;
  return res.status(creadas > 0 ? 201 : 200).json({ ok: true, data: data, meta: {} });
};

module.exports = {
  obtenerCruce: obtenerCruce,
  listaCompra: listaCompra,
  generarDesdeLista: generarDesdeLista
};
