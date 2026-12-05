/** RF-BOD-08 — Migración 20261204130000: deja producto_proveedores en InnoDB/utf8mb4 como el resto de bodega. */
const migracion = require('../../migrations/20261204130000-RF-BOD-08-producto-proveedores-utf8mb4');

const Sequelize = { QueryTypes: { SELECT: 'SELECT' } };

function queryInterface(tabla) {
  return {
    sequelize: {
      query: jest.fn(async sql => (/information_schema\.TABLES/.test(sql) ? (tabla ? [tabla] : []) : []))
    }
  };
}
const alters = qi => qi.sequelize.query.mock.calls.map(c => c[0]).filter(s => /^ALTER TABLE/.test(s));

let log;
beforeAll(() => { log = jest.spyOn(console, 'log').mockImplementation(() => {}); });
afterAll(() => log.mockRestore());

it('up convierte una tabla que heredó otro charset', async () => {
  const qi = queryInterface({ engine: 'MyISAM', collation: 'latin1_swedish_ci' });
  await migracion.up(qi, Sequelize);
  expect(alters(qi)).toEqual([
    'ALTER TABLE producto_proveedores ENGINE=InnoDB',
    'ALTER TABLE producto_proveedores CONVERT TO CHARACTER SET utf8mb4'
  ]);
});

it('up no toca una tabla que ya está en InnoDB/utf8mb4', async () => {
  const qi = queryInterface({ engine: 'InnoDB', collation: 'utf8mb4_0900_ai_ci' });
  await migracion.up(qi, Sequelize);
  expect(alters(qi)).toEqual([]);
});

it('up aborta si la tabla no existe', async () => {
  await expect(migracion.up(queryInterface(null), Sequelize)).rejects.toThrow(/no existe/);
});

it('down no modifica la tabla (volver al charset anterior podría perder caracteres)', async () => {
  const qi = queryInterface({ engine: 'InnoDB', collation: 'utf8mb4_0900_ai_ci' });
  await migracion.down(qi, Sequelize);
  expect(qi.sequelize.query).not.toHaveBeenCalled();
});
