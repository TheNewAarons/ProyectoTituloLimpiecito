/**
 * RF-BOD-08 — Migración 20261204120000: crea producto_proveedores, rellena desde productos.proveedor_id
 * (idempotente) y la reversión aborta si hay datos que productos.proveedor_id no puede reconstruir.
 */
const migracion = require('../../migrations/20261204120000-RF-BOD-08-producto-proveedores');

const Sequelize = {
  INTEGER: 'INTEGER',
  STRING: n => 'STRING(' + n + ')',
  DECIMAL: (p, s) => 'DECIMAL(' + p + ',' + s + ')',
  DATE: 'DATE',
  literal: v => v,
  QueryTypes: { SELECT: 'SELECT' }
};

function queryInterface({ tablas = ['productos', 'proveedores'], irrecuperables = 0, indices = 0, tipoId = 'int(11)' } = {}) {
  return {
    showAllTables: jest.fn(async () => tablas),
    createTable: jest.fn(async () => {}),
    addIndex: jest.fn(async () => {}),
    dropTable: jest.fn(async () => {}),
    sequelize: {
      query: jest.fn(async sql => {
        if (/information_schema\.COLUMNS/.test(sql)) return [{ columnType: tipoId }];
        if (/information_schema\.STATISTICS/.test(sql)) return [{ n: indices }];
        if (/COUNT\(\*\)/.test(sql)) return [{ n: irrecuperables }];
        return [];
      })
    }
  };
}
const queries = qi => qi.sequelize.query.mock.calls.map(c => c[0]);
const BACKFILL = /INSERT INTO producto_proveedores[\s\S]*proveedor_id IS NOT NULL[\s\S]*pp\.id IS NULL/;

let log;
beforeAll(() => { log = jest.spyOn(console, 'log').mockImplementation(() => {}); });
afterAll(() => log.mockRestore());

it('up crea la tabla con índice único (producto_id, proveedor_id)', async () => {
  const qi = queryInterface();
  await migracion.up(qi, Sequelize);
  expect(qi.createTable).toHaveBeenCalledWith('producto_proveedores', expect.objectContaining({
    producto_id: expect.objectContaining({ allowNull: false, onDelete: 'CASCADE' }),
    proveedor_id: expect.objectContaining({ allowNull: false, onDelete: 'CASCADE' }),
    precio: { type: 'DECIMAL(14,0)', allowNull: true },
    activo: expect.objectContaining({ allowNull: false, defaultValue: 1 })
  }));
  expect(qi.addIndex).toHaveBeenCalledWith('producto_proveedores', ['producto_id', 'proveedor_id'], { unique: true, name: 'uq_producto_proveedores' });
});

it('up rellena desde productos.proveedor_id sin duplicar', async () => {
  const qi = queryInterface();
  await migracion.up(qi, Sequelize);
  expect(queries(qi).some(s => BACKFILL.test(s))).toBe(true);
});

it('up es idempotente: con tabla e índices creados solo vuelve a rellenar', async () => {
  const qi = queryInterface({ tablas: ['productos', 'proveedores', 'producto_proveedores'], indices: 1 });
  await migracion.up(qi, Sequelize);
  expect(qi.createTable).not.toHaveBeenCalled();
  expect(qi.addIndex).not.toHaveBeenCalled();
  expect(queries(qi).some(s => BACKFILL.test(s))).toBe(true);
});

it('up aborta sin DDL si productos.id no es int', async () => {
  const qi = queryInterface({ tipoId: 'bigint(20)' });
  await expect(migracion.up(qi, Sequelize)).rejects.toThrow(/productos\.id es bigint/);
  expect(qi.createTable).not.toHaveBeenCalled();
});

it('down aborta si hay datos que no se pueden reconstruir', async () => {
  const qi = queryInterface({ tablas: ['producto_proveedores'], irrecuperables: 2 });
  await expect(migracion.down(qi, Sequelize)).rejects.toThrow(/reversión abortada: 2/);
  expect(qi.dropTable).not.toHaveBeenCalled();
});

it('down borra la tabla si todo se puede reconstruir', async () => {
  const qi = queryInterface({ tablas: ['producto_proveedores'] });
  await migracion.down(qi, Sequelize);
  expect(qi.dropTable).toHaveBeenCalledWith('producto_proveedores');
});
