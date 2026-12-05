/**
 * RF-CAJA-01 (AUT-043): primer mes en que la caja cuenta los ingresos cobrados (la caja abierta al hacer el
 * cambio). Antes de este mes rige la regla histórica (precio de los centros cerrados) y los ingresos no
 * dependen de su fecha de pago. Lo usan services/caja/saldo.js y services/facturas/pago.js.
 */
const PERIODO_CORTE_COBRADO = '2026-12';

/** @param {string} periodo 'YYYY-MM' */
function cuentaPorCobro(periodo) {
  return periodo >= PERIODO_CORTE_COBRADO;
}

module.exports = { PERIODO_CORTE_COBRADO, cuentaPorCobro };
