'use strict';

/**
 * RF-BOD-01 — Categoría del producto (INSUMO | EPP) para separar las solicitudes de bodega en dos secciones.
 * - Agrega `productos.categoria VARCHAR(10) NOT NULL DEFAULT 'INSUMO'`: todo lo existente queda como insumo,
 *   así que nada cambia hasta que se marquen los EPP desde el mantenedor de productos.
 * - Idempotente/reanudable (MySQL hace autocommit del DDL): verifica antes de aplicar.
 * - Reversión: aborta si algún producto ya está marcado como EPP (se perdería la clasificación).
 */

const TABLA = 'productos';
const COLUMNA = 'categoria';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    const columnas = await queryInterface.describeTable(TABLA);
    if (!columnas[COLUMNA]) {
      await queryInterface.addColumn(TABLA, COLUMNA, { type: Sequelize.STRING(10), allowNull: false, defaultValue: 'INSUMO' });
    }
    console.log('[RF-BOD-01] ' + TABLA + '.' + COLUMNA + ' lista (DEFAULT INSUMO)');
  },

  down: async (queryInterface, Sequelize) => {
    const columnas = await queryInterface.describeTable(TABLA);
    if (!columnas[COLUMNA]) return;
    const filas = await queryInterface.sequelize.query(
      'SELECT COUNT(*) AS n FROM ' + TABLA + " WHERE " + COLUMNA + " = 'EPP'", { type: Sequelize.QueryTypes.SELECT });
    const n = Number(filas[0].n);
    if (n > 0) {
      throw new Error('[RF-BOD-01] reversión abortada: ' + n + ' productos están marcados como EPP (se perdería la clasificación).');
    }
    await queryInterface.removeColumn(TABLA, COLUMNA);
  }
};
