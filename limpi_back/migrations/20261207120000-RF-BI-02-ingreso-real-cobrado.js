'use strict';

/**
 * RF-BI-02 / AUT-043 — v_bi_rent_ingresos cuenta lo COBRADO desde el corte (2026-12), igual que la caja.
 * - periodo < corte: sin cambio (precio_servicio de centros cerrados; regla histórica).
 * - periodo >= corte: ingreso_real = cc_ingresos PAGADA agrupados por centro y mes de pago (fecha_pago; legacy sin
 *   fecha_pago: mes de `fecha`). El estimado queda en la fila del centro (como antes), con ingreso_real 0.
 * Solo vistas (sin datos). down: restaura la definición de RF-BI-02.
 */

const CORTE = '2026-12';
const ESTIMADO =
  'CASE WHEN cc.estado = 0 THEN ' +
  '  CASE WHEN COALESCE(cc.precio_servicio, 0) = 0 THEN COALESCE(cl.valor_factura, 0) ELSE 0 END ' +
  'ELSE COALESCE(NULLIF(cc.precio_servicio, 0), cl.valor_factura, 0) END';
const BASE_CC = 'FROM centro_costos cc JOIN cajas ca ON ca.id = cc.cajaId LEFT JOIN clientes cl ON cl.id = cc.clienteId ';
const COLS = 'cc.id AS centro_costo_id, cc.clienteId AS cliente_id, cc.numero_cc, ';

const MES_PAGO = "DATE_FORMAT(COALESCE(ci.fecha_pago, ci.fecha), '%Y-%m')";

const VISTA_ANTERIOR =
  'SELECT ' + COLS + 'ca.periodo, cc.estado AS estado_centro, ' +
  'CASE WHEN cc.estado = 0 THEN COALESCE(cc.precio_servicio, 0) ELSE 0 END AS ingreso_real, ' +
  ESTIMADO + ' AS ingreso_estimado ' + BASE_CC;

const VISTA_NUEVA =
  // histórico: lo facturado de centros cerrados
  'SELECT ' + COLS + 'ca.periodo, cc.estado AS estado_centro, ' +
  'CASE WHEN cc.estado = 0 THEN COALESCE(cc.precio_servicio, 0) ELSE 0 END AS ingreso_real, ' +
  ESTIMADO + " AS ingreso_estimado " + BASE_CC + "WHERE ca.periodo < '" + CORTE + "' " +
  'UNION ALL ' +
  // desde el corte: solo el estimado en la fila del centro
  'SELECT ' + COLS + 'ca.periodo, cc.estado, 0, ' + ESTIMADO + ' ' + BASE_CC + "WHERE ca.periodo >= '" + CORTE + "' " +
  'UNION ALL ' +
  // desde el corte: lo cobrado, en el mes del pago
  'SELECT ' + COLS + MES_PAGO + ' AS periodo, cc.estado, SUM(ci.monto), 0 ' +
  'FROM cc_ingresos ci JOIN centro_costos cc ON cc.id = ci.centroCostoId ' +
  "WHERE ci.estado_pago = 'PAGADA' AND COALESCE(ci.fecha_pago, DATE(ci.fecha)) >= '" + CORTE + "-01' " +
  'GROUP BY cc.id, cc.clienteId, cc.numero_cc, cc.estado, ' + MES_PAGO;

module.exports = {
  up: (queryInterface) => queryInterface.sequelize.query(
    'CREATE OR REPLACE SQL SECURITY INVOKER VIEW `v_bi_rent_ingresos` AS ' + VISTA_NUEVA),
  down: (queryInterface) => queryInterface.sequelize.query(
    'CREATE OR REPLACE SQL SECURITY INVOKER VIEW `v_bi_rent_ingresos` AS ' + VISTA_ANTERIOR)
};
