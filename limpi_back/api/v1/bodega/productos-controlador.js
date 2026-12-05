/**
 * RF-BOD-03 — Capa HTTP de /api/v1/bodega/productos. Controlador delgado: la lógica vive en
 * services/bodega/proveedorProducto.js.
 */

const AppError = require('../../../libs/app-error');
const proveedorProductoService = require('../../../services/bodega/proveedorProducto');

/**
 * @param {object} req
 * @returns {{id: number, contexto: string}}
 */
function usuarioDesdeRequest(req) {
  return { id: req.usuario.id, contexto: req.usuario.contexto };
}

/**
 * @param {string} idTexto
 * @returns {number}
 */
function parsearId(idTexto) {
  const id = Number(idTexto);
  if (!Number.isInteger(id) || id <= 0) {
    throw new AppError('PRODUCTO_ID_INVALIDO', 'id de producto invalido', 400, { id: idTexto });
  }
  return id;
}

/** PATCH /api/v1/bodega/productos/:id/proveedor { proveedor_id: <int>|null } */
const asignarProveedor = async (req, res) => {
  const body = req.body || {};
  if (!Object.prototype.hasOwnProperty.call(body, 'proveedor_id')) {
    throw new AppError('CAMPO_INVALIDO', 'proveedor_id es requerido (usar null para desasignar)', 400, { campo: 'proveedor_id' });
  }
  if (body.proveedor_id !== null && !Number.isInteger(body.proveedor_id)) {
    throw new AppError('PROVEEDOR_ID_INVALIDO', 'proveedor_id debe ser un entero o null', 400, { proveedor_id: body.proveedor_id });
  }
  const producto = await proveedorProductoService.asignarProveedor(parsearId(req.params.id), body.proveedor_id, {
    usuario: usuarioDesdeRequest(req),
    ip: req.ip
  });
  return res.json({ ok: true, data: producto, meta: {} });
};

/**
 * @param {string} idTexto
 * @returns {number}
 */
function parsearProveedorId(idTexto) {
  const id = Number(idTexto);
  if (!Number.isInteger(id) || id <= 0) {
    throw new AppError('PROVEEDOR_ID_INVALIDO', 'id de proveedor invalido', 400, { id: idTexto });
  }
  return id;
}

/** GET /api/v1/bodega/productos/:id/proveedores */
const listarProveedores = async (req, res) => {
  const data = await proveedorProductoService.listarProveedoresDeProducto(parsearId(req.params.id));
  return res.json({ ok: true, data: data, meta: {} });
};

/** PUT /api/v1/bodega/productos/:id/proveedores/:proveedorId { precio?, codigo_proveedor?, preferido? } */
const guardarProveedor = async (req, res) => {
  const body = req.body || {};
  const datos = {};
  ['precio', 'codigo_proveedor', 'preferido'].forEach(function (campo) {
    if (body[campo] !== undefined) datos[campo] = body[campo];
  });
  const producto = await proveedorProductoService.guardarProveedorDeProducto(
    parsearId(req.params.id), parsearProveedorId(req.params.proveedorId), datos,
    { usuario: usuarioDesdeRequest(req), ip: req.ip }
  );
  return res.json({ ok: true, data: producto, meta: {} });
};

/** DELETE /api/v1/bodega/productos/:id/proveedores/:proveedorId (baja lógica) */
const quitarProveedor = async (req, res) => {
  const producto = await proveedorProductoService.quitarProveedorDeProducto(
    parsearId(req.params.id), parsearProveedorId(req.params.proveedorId),
    { usuario: usuarioDesdeRequest(req), ip: req.ip }
  );
  return res.json({ ok: true, data: producto, meta: {} });
};

module.exports = {
  asignarProveedor: asignarProveedor,
  listarProveedores: listarProveedores,
  guardarProveedor: guardarProveedor,
  quitarProveedor: quitarProveedor
};
