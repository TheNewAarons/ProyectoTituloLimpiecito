'use strict';

/**
 * RF-BOD-08 — Varios proveedores por producto.
 * productos.proveedor_id sigue siendo el proveedor preferido; la tabla guarda todos, con precio opcional.
 * - up: idempotente (MySQL hace autocommit del DDL). Rellena una fila por cada proveedor ya asignado.
 * - ON DELETE CASCADE: es una relación; el historial vive en órdenes y recepciones.
 * - down: aborta si hay datos que productos.proveedor_id no puede reconstruir.
 */

const TABLA = 'producto_proveedores';
const IDX_UNICO = 'uq_producto_proveedores';
const IDX_PROVEEDOR = 'idx_producto_proveedores_proveedor';

function seleccionar(queryInterface, Sequelize, sql, replacements) {
  return queryInterface.sequelize.query(sql, { replacements: replacements || {}, type: Sequelize.QueryTypes.SELECT });
}

async function existeTabla(queryInterface) {
  const tablas = await queryInterface.showAllTables();
  return tablas.map(String).indexOf(TABLA) !== -1;
}

async function crearIndice(queryInterface, Sequelize, campos, opciones) {
  const filas = await seleccionar(
    queryInterface,
    Sequelize,
    'SELECT COUNT(*) AS n FROM information_schema.STATISTICS ' +
      'WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = :tabla AND INDEX_NAME = :nombre',
    { tabla: TABLA, nombre: opciones.name }
  );
  if (Number(filas[0].n) === 0) await queryInterface.addIndex(TABLA, campos, opciones);
}

module.exports = {
  up: async (queryInterface, Sequelize) => {
    const columna = await seleccionar(
      queryInterface,
      Sequelize,
      'SELECT COLUMN_TYPE AS columnType FROM information_schema.COLUMNS ' +
        "WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'productos' AND COLUMN_NAME = 'id'"
    );
    // int(11) y int son el mismo tipo (MySQL 8 omite el display width)
    const tipo = columna.length ? String(columna[0].columnType).toLowerCase().replace(/\(\d+\)/, '') : null;
    if (tipo !== 'int') {
      throw new Error('[RF-BOD-08] pre-check: productos.id es ' + tipo + ', se esperaba int. Sin cambios.');
    }

    if (!(await existeTabla(queryInterface))) {
      const referencia = tabla => ({
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: tabla, key: 'id' },
        onDelete: 'CASCADE',
        onUpdate: 'CASCADE'
      });
      await queryInterface.createTable(TABLA, {
        id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
        producto_id: referencia('productos'),
        proveedor_id: referencia('proveedores'),
        codigo_proveedor: { type: Sequelize.STRING(60), allowNull: true },
        precio: { type: Sequelize.DECIMAL(14, 0), allowNull: true },
        activo: { type: 'TINYINT(1)', allowNull: false, defaultValue: 1 },
        created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
        updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') }
      });
    }
    await crearIndice(queryInterface, Sequelize, ['producto_id', 'proveedor_id'], { unique: true, name: IDX_UNICO });
    await crearIndice(queryInterface, Sequelize, ['proveedor_id'], { name: IDX_PROVEEDOR });

    await queryInterface.sequelize.query(
      'INSERT INTO producto_proveedores (producto_id, proveedor_id) ' +
        'SELECT p.id, p.proveedor_id FROM productos p ' +
        'LEFT JOIN producto_proveedores pp ON pp.producto_id = p.id AND pp.proveedor_id = p.proveedor_id ' +
        'WHERE p.proveedor_id IS NOT NULL AND pp.id IS NULL'
    );
    console.log('[RF-BOD-08] producto_proveedores lista y rellenada desde productos.proveedor_id');
  },

  down: async (queryInterface, Sequelize) => {
    if (!(await existeTabla(queryInterface))) return;
    const n = Number((await seleccionar(
      queryInterface,
      Sequelize,
      'SELECT COUNT(*) AS n FROM producto_proveedores pp JOIN productos p ON p.id = pp.producto_id ' +
        'WHERE pp.precio IS NOT NULL OR pp.codigo_proveedor IS NOT NULL ' +
        'OR (pp.activo = 1 AND NOT (p.proveedor_id <=> pp.proveedor_id))'
    ))[0].n);
    if (n > 0) {
      throw new Error('[RF-BOD-08] reversión abortada: ' + n + ' relaciones con precio, código o proveedor ' +
        'alternativo. Respaldar y limpiar manualmente primero. Sin cambios.');
    }
    await queryInterface.dropTable(TABLA);
  }
};
