'use strict';

/**
 * AUT-043 — Revisión (solo lectura) de ingresos PENDIENTE ya sumados en cajas CERRADAS.
 * Las cajas cerradas antes del corte sumaron precio_servicio de los centros cerrados, haya o no ingreso pagado.
 * Lista, por caja/mes, lo facturado en centros cerrados vs lo cobrado (PAGADA) y los ingresos PENDIENTE del centro.
 * No modifica nada: el ajuste lo decide el equipo con este informe (meses cerrados se conservan, regla 6).
 * Uso (desde limpi_back/): node scripts/revisar-ingresos-pendientes.js
 */

const db = require('../database/database');

db.sequelize.options.logging = false;

const SQL_RESUMEN =
  'SELECT c.periodo, c.total_ingreso, ' +
  "  COALESCE(SUM(CASE WHEN i.estado_pago = 'PENDIENTE' THEN i.monto END), 0) AS pendiente, " +
  "  COALESCE(SUM(CASE WHEN i.estado_pago = 'PENDIENTE' THEN 1 END), 0) AS n_pendientes " +
  'FROM cajas c JOIN centro_costos cc ON cc.cajaId = c.id AND cc.estado = 0 ' +
  'LEFT JOIN cc_ingresos i ON i.centroCostoId = cc.id ' +
  'WHERE c.estado = 0 GROUP BY c.id, c.periodo, c.total_ingreso ORDER BY c.periodo';

const SQL_DETALLE =
  'SELECT c.periodo, cc.numero_cc, i.id AS ingreso_id, i.monto, i.fecha ' +
  'FROM cc_ingresos i JOIN centro_costos cc ON cc.id = i.centroCostoId AND cc.estado = 0 ' +
  "JOIN cajas c ON c.id = cc.cajaId AND c.estado = 0 WHERE i.estado_pago = 'PENDIENTE' ORDER BY c.periodo, cc.numero_cc";

async function main() {
  const q = (sql) => db.sequelize.query(sql, { type: db.sequelize.QueryTypes.SELECT });
  const resumen = (await q(SQL_RESUMEN)).filter((f) => Number(f.n_pendientes) > 0);
  const detalle = await q(SQL_DETALLE);
  console.log(JSON.stringify({
    base_datos: db.sequelize.config.database,
    total_pendiente_sumado: resumen.reduce((a, f) => a + Number(f.pendiente), 0),
    cajas_afectadas: resumen,
    ingresos: detalle
  }, null, 2));
}

main()
  .then(() => db.sequelize.close())
  .catch((err) => {
    console.error('[AUT-043] revisión falló: ' + err.message);
    process.exitCode = 2;
    return db.sequelize.close();
  });
