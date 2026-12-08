'use strict';

/**
 * AUT-043 — Ajusta las cajas CERRADAS que sumaron ingresos PENDIENTE (precio_servicio de centros cerrados sin
 * cobro). Por cada ingreso PENDIENTE de un centro cerrado de una caja cerrada: resta su monto a total_ingreso,
 * utilidad y saldo_final de esa caja y recalcula la cascada de saldo_inicial. NO borra nada: precio_servicio y el
 * ingreso quedan intactos (cuando se paga, entra a la caja del mes de pago). Cada ajuste deja una fila de auditoría
 * (cc_ingresos, AJUSTE) con el estado anterior de la caja, que a la vez impide ajustar dos veces el mismo ingreso.
 * Por defecto SIMULA (no escribe). Con --aplicar escribe, en una sola transacción (todo o nada).
 * Uso (desde limpi_back/, respaldar la BD antes): node scripts/ajustar-ingresos-pendientes.js [--aplicar]
 */

const db = require('../database/database');
const { auditar } = require('../services/auditoria');
const { recalcularCascada, bloquearCajas } = require('../services/caja/cierre');

db.sequelize.options.logging = false;

const APLICAR = process.argv.indexOf('--aplicar') !== -1;
const MOTIVO = 'AUT-043: ingreso PENDIENTE sumado en caja cerrada; se descuenta del mes (no se borra)';
const USUARIO = { id: null, contexto: 'sistema' };

const SQL_PENDIENTES =
  'SELECT i.id AS ingreso_id, i.monto, c.id AS caja_id, c.periodo FROM cc_ingresos i ' +
  'JOIN centro_costos cc ON cc.id = i.centroCostoId AND cc.estado = 0 ' +
  "JOIN cajas c ON c.id = cc.cajaId AND c.estado = 0 WHERE i.estado_pago = 'PENDIENTE' " +
  'ORDER BY c.periodo, i.id';

// Ingresos ya ajustados (auditoría AJUSTE de AUT-043): se filtran en JS para no mezclar collations entre tablas.
const SQL_YA_AJUSTADOS =
  "SELECT entidad_id FROM auditoria WHERE entidad = 'cc_ingresos' AND accion = 'AJUSTE' AND motivo LIKE 'AUT-043%'";

async function main() {
  const hechos = (await db.sequelize.query(SQL_YA_AJUSTADOS, { type: db.sequelize.QueryTypes.SELECT })).map(function (f) { return String(f.entidad_id); });
  const ajustes = (await db.sequelize.query(SQL_PENDIENTES, { type: db.sequelize.QueryTypes.SELECT }))
    .filter(function (a) { return hechos.indexOf(String(a.ingreso_id)) === -1; });
  console.log((APLICAR ? 'APLICANDO' : 'SIMULACIÓN') + ' sobre ' + db.sequelize.config.database + ': ' + ajustes.length + ' ingreso(s)');
  if (!ajustes.length) return;
  ajustes.forEach(function (a) { console.log('  ingreso ' + a.ingreso_id + ' caja ' + a.periodo + ' -' + a.monto); });
  if (!APLICAR) return;

  await db.sequelize.transaction(async (t) => {
    const cajas = await bloquearCajas(t);
    for (const a of ajustes) {
      const caja = cajas.filter(function (c) { return c.id === a.caja_id; })[0];
      const antes = caja.get({ plain: true, clone: true });
      const monto = Number(a.monto);
      await caja.update({
        total_ingreso: Number(caja.total_ingreso) - monto,
        utilidad: caja.utilidad === null ? null : Number(caja.utilidad) - monto,
        saldo_final: caja.saldo_final === null ? null : Number(caja.saldo_final) - monto
      }, { transaction: t });
      await auditar({ transaction: t, usuario: USUARIO, entidad: 'cc_ingresos', entidad_id: a.ingreso_id, accion: 'AJUSTE',
        antes: { caja: antes }, despues: { caja: caja, monto_descontado: monto }, motivo: MOTIVO });
    }
    const desde = ajustes[0].periodo; // ordenado por periodo
    const cambiadas = await recalcularCascada(desde, { transaction: t, usuario: USUARIO, cajas: await bloquearCajas(t) });
    console.log('cascada recalculada: ' + cambiadas.length + ' caja(s) desde ' + desde);
  });
  console.log('OK');
}

main()
  .then(() => db.sequelize.close())
  .catch((err) => {
    console.error('[AUT-043] ajuste falló (sin cambios): ' + err.message);
    process.exitCode = 2;
    return db.sequelize.close();
  });
