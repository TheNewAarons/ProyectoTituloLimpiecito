'use strict';

/**
 * RF-BOD-08 — Fija InnoDB/utf8mb4 en producto_proveedores. La migración 20261204120000 no los declaró,
 * así que la tabla heredó los valores por defecto del servidor.
 * - up: idempotente; no toca nada si la tabla ya está así.
 * - down: sin cambios. Volver al charset heredado podría perder caracteres de codigo_proveedor.
 */

const TABLA = 'producto_proveedores';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    const filas = await queryInterface.sequelize.query(
      'SELECT ENGINE AS engine, TABLE_COLLATION AS collation FROM information_schema.TABLES ' +
        'WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = :tabla',
      { replacements: { tabla: TABLA }, type: Sequelize.QueryTypes.SELECT }
    );
    if (!filas.length) throw new Error('[RF-BOD-08] pre-check: no existe la tabla ' + TABLA + '. Sin cambios.');

    if (String(filas[0].engine).toLowerCase() !== 'innodb') {
      await queryInterface.sequelize.query('ALTER TABLE producto_proveedores ENGINE=InnoDB');
    }
    if (String(filas[0].collation).indexOf('utf8mb4_') !== 0) {
      await queryInterface.sequelize.query('ALTER TABLE producto_proveedores CONVERT TO CHARACTER SET utf8mb4');
    }
    console.log('[RF-BOD-08] producto_proveedores en InnoDB/utf8mb4');
  },

  down: async () => {
    console.log('[RF-BOD-08] sin cambios: la tabla conserva InnoDB/utf8mb4');
  }
};
