'use strict';

/**
 * RF-BOD-01 / D-204 — Centros de costo asignados a un usuario con rol Supervisor.
 * Tabla aparte de centro_costo_trabajadores: asignar aquí no toca liquidaciones ni el cierre del centro.
 * Reversión: aborta si ya hay asignaciones.
 */

const TABLA = 'usuario_centros_costo';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    const tablas = await queryInterface.showAllTables();
    if (tablas.indexOf(TABLA) !== -1) return;
    const fk = (modelo) => ({
      type: Sequelize.INTEGER, allowNull: false,
      references: { model: modelo, key: 'id' }, onUpdate: 'CASCADE', onDelete: 'CASCADE'
    });
    await queryInterface.createTable(TABLA, {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
      usuario_id: fk('usuarios'),
      centro_costo_id: fk('centro_costos')
    });
    await queryInterface.addIndex(TABLA, ['usuario_id', 'centro_costo_id'], { unique: true, name: 'uq_usuario_centros_costo' });
  },

  down: async (queryInterface) => {
    const tablas = await queryInterface.showAllTables();
    if (tablas.indexOf(TABLA) === -1) return;
    const [filas] = await queryInterface.sequelize.query('SELECT COUNT(*) AS n FROM ' + TABLA);
    if (Number(filas[0].n) > 0) throw new Error('hay centros asignados a supervisores: revertir esta migración los borraría');
    await queryInterface.dropTable(TABLA);
  }
};
