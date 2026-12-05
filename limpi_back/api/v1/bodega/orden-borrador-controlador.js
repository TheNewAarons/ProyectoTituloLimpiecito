/**
 * RF-BOD-03 (pedido de Aarón) — POST /api/v1/bodega/ordenes-compra/:id/items
 * body: { items: [{ producto_id, cantidad, costo_unitario? }] }. Solo BORRADOR; ver services/bodega/orden-borrador-agregar.js.
 */

const AppError = require('../../../libs/app-error');

async function agregarItems(req, res) {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    throw new AppError('ORDEN_ID_INVALIDO', 'id de orden de compra invalido', 400, { id: req.params.id });
  }
  // Carga diferida: los modelos requieren la BD real al cargarse.
  const servicio = require('../../../services/bodega/orden-borrador-agregar');
  const items = servicio.validarItems(req.body && req.body.items);
  const orden = await servicio.agregarItems(id, items, {
    usuario: { id: req.usuario.id, contexto: req.usuario.contexto },
    ip: req.ip
  });
  return res.json({ ok: true, data: orden, meta: {} });
}

module.exports = { agregarItems };
