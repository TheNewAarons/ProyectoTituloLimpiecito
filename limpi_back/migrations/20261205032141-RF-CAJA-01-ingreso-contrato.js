'use strict';

/**
 * RF-CAJA-01 (AUT-043) — Corte a caja por lo cobrado. Solo datos nuevos, sin cambios de esquema.
 * Para cada centro de costo de una caja ABIERTA desde el periodo de corte (2026-12), registra como factura
 * PENDIENTE la parte del precio que aún no tiene ingreso: precio_servicio − ingresos no anulados del centro.
 * Así lo facturado no cambia (precio_servicio intacto) y la caja suma ese monto recién al marcarlo pagado.
 * Meses cerrados: intactos. Idempotente (no duplica si ya hay una fila vigente del corte o factura de contrato).
 * down: las filas del corte que siguen PENDIENTE quedan ANULADA (regla 6: no se borran registros
 * financieros); aborta si alguna ya se pagó.
 */

const PERIODO_CORTE = '2026-12';
const COMENTARIO_CORTE = 'Factura de contrato (saldo al corte AUT-043)';
const COMENTARIO_CONTRATO = 'Factura de contrato';

module.exports = {
  up: async (queryInterface) => {
    await queryInterface.sequelize.query(
      "INSERT INTO cc_ingresos (fecha, monto, comentario, estado_pago, fecha_pago, centroCostoId) " +
      "SELECT cc.fecha_inicio, cc.precio_servicio - COALESCE(SUM(CASE WHEN i.estado_pago <> 'ANULADA' THEN i.monto ELSE 0 END), 0), " +
      "  :corte, 'PENDIENTE', NULL, cc.id " +
      'FROM centro_costos cc ' +
      'JOIN cajas c ON c.id = cc.cajaId AND c.estado = 1 AND c.periodo >= :periodo ' +
      'LEFT JOIN cc_ingresos i ON i.centroCostoId = cc.id ' +
      'WHERE NOT EXISTS (SELECT 1 FROM cc_ingresos x WHERE x.centroCostoId = cc.id ' +
      "  AND x.comentario IN (:corte, :contrato) AND x.estado_pago <> 'ANULADA') " +
      'GROUP BY cc.id, cc.fecha_inicio, cc.precio_servicio ' +
      "HAVING cc.precio_servicio - COALESCE(SUM(CASE WHEN i.estado_pago <> 'ANULADA' THEN i.monto ELSE 0 END), 0) > 0",
      { replacements: { corte: COMENTARIO_CORTE, contrato: COMENTARIO_CONTRATO, periodo: PERIODO_CORTE } }
    );
  },

  down: async (queryInterface, Sequelize) => {
    const pagadas = await queryInterface.sequelize.query(
      "SELECT COUNT(*) AS n FROM cc_ingresos WHERE comentario = :corte AND estado_pago = 'PAGADA'",
      { replacements: { corte: COMENTARIO_CORTE }, type: Sequelize.QueryTypes.SELECT }
    );
    if (Number(pagadas[0].n) > 0) {
      throw new Error('RF-CAJA-01: hay facturas del corte ya pagadas; revertir esos pagos antes del down.');
    }
    await queryInterface.sequelize.query(
      "UPDATE cc_ingresos SET estado_pago = 'ANULADA' WHERE comentario = :corte AND estado_pago = 'PENDIENTE'",
      { replacements: { corte: COMENTARIO_CORTE } }
    );
  }
};
