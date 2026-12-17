/**
 * RF-BOD-03 — Historial de órdenes de compra con el MONTO PAGADO (AUT-054). Envuelve ordenes-historial.historial:
 * si la orden está pagada (egreso vigente en estado PAGADA, D-BOD-03-PAGO-1), `monto` pasa a ser el del egreso
 * y deja de marcarse `sin_precio`; si además está RECIBIDA, `monto_recibido` también. El presupuestado de la OC
 * queda en `monto_oc`. El resumen (total comprado, gasto por proveedor) se recalcula con esos montos.
 */
const Op = require('sequelize').Op;

const base = require('./ordenes-historial');
const Orden = require('../../modelos/sistema_bodega/Orden_compra');
const Egreso = require('../../modelos/sistema_base/Egreso');
const { EGRESO_ANULADO } = require('../constantes');

// Misma regla que pago-orden.js: pagada solo con egreso vigente (no anulado) y PAGADA.
const pagado = (e) => !!e && e.estado_pago === 'PAGADA' && Number(e.estado) !== EGRESO_ANULADO;

/** Aplica los pagos a las filas del historial (puro, para test). pagos: { orden_id: monto } */
function aplicarPagos(ordenes, pagos) {
  return ordenes.map(function (o) {
    const monto = pagos[o.id];
    const fila = Object.assign({}, o, { monto_oc: o.monto, pagada: monto !== undefined });
    if (monto === undefined) return fila;
    fila.monto = monto;
    fila.sin_precio = false;
    if (o.estado === 'RECIBIDA') fila.monto_recibido = monto;
    return fila;
  });
}

async function historial(filtros) {
  const data = await base.historial(filtros);
  const ids = data.ordenes.map((o) => o.id);
  const conEgreso = ids.length
    ? await Orden.findAll({ where: { id: { [Op.in]: ids }, egreso_id: { [Op.ne]: null } }, attributes: ['id', 'egreso_id'] })
    : [];
  const egresos = conEgreso.length
    ? await Egreso.findAll({ where: { id: { [Op.in]: conEgreso.map((o) => o.egreso_id) } }, attributes: ['id', 'monto', 'estado', 'estado_pago'] })
    : [];
  const egresoPorId = egresos.reduce((m, e) => { m[e.id] = e; return m; }, {});
  const pagos = {};
  conEgreso.forEach(function (o) {
    const e = egresoPorId[o.egreso_id];
    if (pagado(e)) pagos[o.id] = Math.round(Number(e.monto) || 0);
  });
  const ordenes = aplicarPagos(data.ordenes, pagos);
  return Object.assign({}, data, { ordenes: ordenes, resumen: base.resumir(ordenes) });
}

module.exports = { historial: historial, aplicarPagos: aplicarPagos };
