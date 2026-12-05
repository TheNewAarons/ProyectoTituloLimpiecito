/**
 * RF-BOD-10 — permisos y validación de id en /api/v1/bodega/producto-modelos.
 */
jest.mock('../../database/database', () => ({
  sequelize: {
    define: jest.fn(() => { const m = {}; ['belongsTo', 'hasMany', 'hasOne', 'belongsToMany'].forEach((x) => { m[x] = jest.fn(); }); return m; }),
    transaction: jest.fn()
  }
}));
jest.mock('jsonwebtoken', () => ({ verify: jest.fn(), sign: jest.fn() }));
jest.mock('../../modelos/sistema_base/Role', () => ({ findById: jest.fn() }));

const express = require('express');
const request = require('supertest');
const jwt = require('jsonwebtoken');
const Role = require('../../modelos/sistema_base/Role');
const db = require('../../database/database');
const { manejadorErrores } = require('../../middleware/errores');

const app = express();
app.use(express.json());
app.use('/api/v1/bodega', require('../../api/v1/bodega/routes'));
app.use(manejadorErrores);

const BASE = '/api/v1/bodega/producto-modelos';
const LECTURA = [['get', ''], ['get', '/1']];
const ESCRITURA = [['post', ''], ['post', '/agrupar'], ['patch', '/1'], ['post', '/1/tallas'], ['delete', '/1/tallas/2']];
const pedir = (metodo, ruta) => request(app)[metodo](BASE + ruta).set('x-access-token', 'token');
const comoRol = (nombre) => {
  jwt.verify.mockImplementation(() => ({ id: 5, correo: 'r@r.cl', roleId: 2 }));
  Role.findById.mockImplementation(async () => ({ id: 2, nombre: nombre }));
};

it('sin token: 401 en las 7 rutas', async () => {
  jwt.verify.mockImplementation(() => { const e = new Error('x'); e.name = 'JsonWebTokenError'; throw e; });
  for (const [m, r] of LECTURA.concat(ESCRITURA)) expect([m, r, (await pedir(m, r)).status]).toEqual([m, r, 401]);
  expect(db.sequelize.transaction).not.toHaveBeenCalled();
});

it('Supervisor: 403 en las 5 de escritura, sin transacciones', async () => {
  comoRol('Supervisor');
  for (const [m, r] of ESCRITURA) expect([m, r, (await pedir(m, r)).status]).toEqual([m, r, 403]);
  expect(db.sequelize.transaction).not.toHaveBeenCalled();
});

it.each([['get', '/abc'], ['patch', '/abc'], ['post', '/0/tallas'], ['delete', '/1/tallas/abc']])(
  'Administrador, id inválido en %s %s: 400 CAMPO_INVALIDO', async (m, r) => {
    comoRol('Administrador');
    const res = await pedir(m, r);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('CAMPO_INVALIDO');
  });
