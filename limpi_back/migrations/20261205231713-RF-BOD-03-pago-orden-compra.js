'use strict';

/**
 * RF-BOD-03 — Estado de pago de la orden de compra.
 * Agrega ordenes_compra.egreso_id (NULL = por pagar): al marcar la orden pagada se crea un egreso PAGADO en la
 * caja del mes del pago y queda enlazado aquí. Histórico: todas las órdenes quedan con NULL (no tocaban la caja).
 * Sin llave foránea: el vínculo lo valida services/bodega/pago-orden.js dentro de la transacción, y los egresos
 * nunca se borran físicamente (se anulan). Decisión D-BOD-03-PAGO-1.
 * Al revertir: aborta si alguna orden ya tiene un pago enlazado (no se pierde el vínculo con su egreso).
 */
const TABLA = 'ordenes_compra';
const IDX = 'idx_ordenes_compra_egreso_id';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    const columnas = await queryInterface.describeTable(TABLA);
    if (!columnas.egreso_id) {
      await queryInterface.addColumn(TABLA, 'egreso_id', { type: Sequelize.INTEGER, allowNull: true, defaultValue: null });
    }
    const indices = await queryInterface.showIndex(TABLA);
    if (!indices.some((i) => i.name === IDX)) {
      await queryInterface.addIndex(TABLA, ['egreso_id'], { name: IDX });
    }
  },

  down: async (queryInterface, Sequelize) => {
    const columnas = await queryInterface.describeTable(TABLA);
    if (!columnas.egreso_id) return;
    const [pagadas] = await queryInterface.sequelize.query('SELECT COUNT(*) AS n FROM ordenes_compra WHERE egreso_id IS NOT NULL');
    if (Number(pagadas[0].n) > 0) {
      throw new Error('hay ' + pagadas[0].n + ' orden(es) de compra con pago enlazado: no se revierte para no perder el vínculo con su egreso');
    }
    await queryInterface.removeIndex(TABLA, IDX);
    await queryInterface.removeColumn(TABLA, 'egreso_id');
  }
};
