/**
 * RF-BOD-10 — Migración 20261204140000: crea producto_modelos y agrega productos.modelo_id / talla
 * (idempotente); la reversión aborta si hay productos agrupados en tallas.
 */
const migracion = require('../../migrations/20261204140000-RF-BOD-10-producto-modelos');

const Sequelize = {
  INTEGER: 'INTEGER',
  STRING: n => 'STRING(' + n + ')',
  DATE: 'DATE',
  literal: v => v,
  QueryTypes: { SELECT: 'SELECT' }
};

function queryInterface({ tablas = ['productos'], columnas = {}, agrupados = 0 } = {}) {
  const pasos = [];
  return {
    pasos,
    showAllTables: jest.fn(async () => tablas),
    describeTable: jest.fn(async () => Object.assign({ id: {} }, columnas)),
    createTable: jest.fn(async () => {}),
    addColumn: jest.fn(async () => {}),
    removeColumn: jest.fn(async (t, c) => { pasos.push(c); }),
    dropTable: jest.fn(async t => { pasos.push(t); }),
    sequelize: { query: jest.fn(async () => [{ n: agrupados }]) }
  };
}

let log;
beforeAll(() => { log = jest.spyOn(console, 'log').mockImplementation(() => {}); });
afterAll(() => log.mockRestore());

it('up crea producto_modelos con la collation de productos y las dos columnas', async () => {
  const qi = queryInterface();
  await migracion.up(qi, Sequelize);
  expect(qi.createTable).toHaveBeenCalledWith(
    'producto_modelos',
    expect.objectContaining({
      nombre: { type: 'STRING(255)', allowNull: false },
      categoria: { type: 'STRING(10)', allowNull: false, defaultValue: 'INSUMO' }
    }),
    { engine: 'InnoDB', charset: 'utf8mb4', collate: 'utf8mb4_unicode_ci' }
  );
  expect(qi.addColumn).toHaveBeenCalledWith('productos', 'modelo_id', expect.objectContaining({
    type: 'INTEGER', allowNull: true, references: { model: 'producto_modelos', key: 'id' }, onDelete: 'SET NULL'
  }));
  expect(qi.addColumn).toHaveBeenCalledWith('productos', 'talla', { type: 'STRING(30)', allowNull: true });
});

it('up es idempotente', async () => {
  const qi = queryInterface({ tablas: ['productos', 'producto_modelos'], columnas: { modelo_id: {}, talla: {} } });
  await migracion.up(qi, Sequelize);
  expect(qi.createTable).not.toHaveBeenCalled();
  expect(qi.addColumn).not.toHaveBeenCalled();
});

it('down aborta si hay productos agrupados en tallas', async () => {
  const qi = queryInterface({ tablas: ['productos', 'producto_modelos'], columnas: { modelo_id: {}, talla: {} }, agrupados: 2 });
  await expect(migracion.down(qi, Sequelize)).rejects.toThrow(/reversión abortada: 2/);
  expect(qi.pasos).toEqual([]);
});

it('down quita las columnas y después la tabla', async () => {
  const qi = queryInterface({ tablas: ['productos', 'producto_modelos'], columnas: { modelo_id: {}, talla: {} } });
  await migracion.down(qi, Sequelize);
  expect(qi.pasos).toEqual(['modelo_id', 'talla', 'producto_modelos']);
});
