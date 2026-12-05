'use strict';

/**
 * RF-BOD-10 — Tallas: producto_modelos (el artículo) y productos.modelo_id / productos.talla.
 * Cada talla sigue siendo una fila de productos; lo existente queda con NULL (sin tallas).
 * - up: idempotente (MySQL hace autocommit del DDL).
 * - down: aborta si hay productos agrupados (se perdería qué talla es de qué artículo).
 */

const TABLA = 'producto_modelos';

async function existeTabla(queryInterface) {
  const tablas = await queryInterface.showAllTables();
  return tablas.map(t => String(t.tableName || t).toLowerCase()).indexOf(TABLA) !== -1;
}

module.exports = {
  up: async (queryInterface, Sequelize) => {
    if (!(await existeTabla(queryInterface))) {
      await queryInterface.createTable(TABLA, {
        id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
        nombre: { type: Sequelize.STRING(255), allowNull: false },
        descripcion: { type: Sequelize.STRING(255), allowNull: true },
        categoria: { type: Sequelize.STRING(10), allowNull: false, defaultValue: 'INSUMO' },
        created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
        updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') }
      }, { engine: 'InnoDB', charset: 'utf8mb4', collate: 'utf8mb4_unicode_ci' });
    }
    const columnas = await queryInterface.describeTable('productos');
    if (!columnas.modelo_id) {
      await queryInterface.addColumn('productos', 'modelo_id', {
        type: Sequelize.INTEGER,
        allowNull: true,
        references: { model: TABLA, key: 'id' },
        onDelete: 'SET NULL',
        onUpdate: 'CASCADE'
      });
    }
    if (!columnas.talla) {
      await queryInterface.addColumn('productos', 'talla', { type: Sequelize.STRING(30), allowNull: true });
    }
    console.log('[RF-BOD-10] producto_modelos y productos.modelo_id/talla listas');
  },

  down: async (queryInterface, Sequelize) => {
    const columnas = await queryInterface.describeTable('productos');
    if (columnas.modelo_id) {
      const filas = await queryInterface.sequelize.query(
        'SELECT COUNT(*) AS n FROM productos WHERE modelo_id IS NOT NULL', { type: Sequelize.QueryTypes.SELECT });
      const n = Number(filas[0].n);
      if (n > 0) {
        throw new Error('[RF-BOD-10] reversión abortada: ' + n + ' productos están agrupados en tallas (se perdería la agrupación).');
      }
      await queryInterface.removeColumn('productos', 'modelo_id');
    }
    if (columnas.talla) await queryInterface.removeColumn('productos', 'talla');
    if (await existeTabla(queryInterface)) await queryInterface.dropTable(TABLA);
  }
};
