'use strict';

/**
 * RF-PEV-03 (AUT-055) — Tickets por proceso en el cronograma. Solo agrega una tabla.
 * Un ticket = un paso (actividad_pasos) hecho en una línea del cronograma, en un día y una repetición.
 * UNIQUE(linea, paso, fecha, repeticion): un ticket por casilla; corregir = UPDATE auditado (historial en `auditoria`).
 * Anular no borra: estado ANULADO. Revertir aborta si la tabla ya tiene tickets (no se pierden datos).
 */

const TABLA = 'cronograma_tickets';
const REGLA_FK = { onDelete: 'RESTRICT', onUpdate: 'CASCADE' };

async function existeTabla(queryInterface, Sequelize) {
  const filas = await queryInterface.sequelize.query(
    'SELECT COUNT(*) AS n FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = :t',
    { replacements: { t: TABLA }, type: Sequelize.QueryTypes.SELECT }
  );
  return Number(filas[0].n) > 0;
}

module.exports = {
  up: async (queryInterface, Sequelize) => {
    // Sin "si ya existe, no hacer nada": una tabla a medio crear debe fallar a la vista, no quedar sin uq_ticket_casilla.
    const fk = (tabla) => Object.assign({ type: Sequelize.INTEGER, allowNull: false, references: { model: tabla, key: 'id' } }, REGLA_FK);
    await queryInterface.createTable(TABLA, {
      id: { type: Sequelize.INTEGER, allowNull: false, primaryKey: true, autoIncrement: true },
      linea_cronograma_id: fk('linea_cronogramas'),
      actividad_paso_id: fk('actividad_pasos'),
      fecha: { type: Sequelize.DATEONLY, allowNull: false },
      repeticion: { type: Sequelize.TINYINT, allowNull: false, defaultValue: 1 },
      trabajador_id: fk('trabajadores'),
      estado: { type: Sequelize.STRING(10), allowNull: false, defaultValue: 'VIGENTE' },
      marcado_por: { type: Sequelize.INTEGER, allowNull: true },
      marcado_at: { type: Sequelize.DATE, allowNull: false },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false }
    }, { engine: 'InnoDB', charset: 'utf8mb4', collate: 'utf8mb4_unicode_ci' });

    await queryInterface.addIndex(TABLA, ['linea_cronograma_id', 'actividad_paso_id', 'fecha', 'repeticion'], {
      name: 'uq_ticket_casilla', unique: true
    });
  },

  down: async (queryInterface, Sequelize) => {
    if (!(await existeTabla(queryInterface, Sequelize))) return;
    const filas = await queryInterface.sequelize.query('SELECT COUNT(*) AS n FROM ' + TABLA, { type: Sequelize.QueryTypes.SELECT });
    if (Number(filas[0].n) > 0) {
      throw new Error('[RF-PEV-03] reversa abortada: ' + TABLA + ' tiene tickets; no se borran datos.');
    }
    await queryInterface.dropTable(TABLA);
  }
};
