/**
 * RF-BOD-03 — Estado de pago de la orden de compra (solo Admin: crea un egreso en la caja).
 *   GET  /api/v1/bodega/ordenes-compra/:id/pago -> estado de pago, totales pedido/recibido y aviso de diferencia
 *   POST /api/v1/bodega/ordenes-compra/:id/pago { fecha_pago, monto, tipo_documento?, numero_documento? }
 */
const AppError = require('../../../libs/app-error');

// Carga diferida: los modelos requieren la BD real al cargarse.
const servicio = () => require('../../../services/bodega/pago-orden');

const leerId = (req) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) throw new AppError('ID_INVALIDO', 'id inválido', 400);
  return id;
};

async function obtener(req, res) {
  const data = await servicio().estadoPago(leerId(req));
  res.json({ ok: true, data: data, meta: {} });
}

async function pagar(req, res) {
  const data = await servicio().pagarOrden(leerId(req), req.body || {}, {
    usuario: { id: req.usuario.id, contexto: req.usuario.contexto },
    ip: req.ip
  });
  res.json({ ok: true, data: data, meta: {} });
}

module.exports = { obtener, pagar };
