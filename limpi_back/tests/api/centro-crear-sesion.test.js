/** RNF-SEC-02 + RF-CAJA-01: crear centro y crear/editar cliente (legacy) ya no guardan sin sesión; el controlador no se ejecuta. */
jest.mock('../../database/database', () => ({ sequelize: { transaction: jest.fn((fn) => fn('t')), define: jest.fn(() => ({})) } }));
// Proxy con caché: cada handler es el mismo jest.fn en la ruta y en la aserción.
const mockControladorFalso = () => {
  const fns = {};
  return new Proxy({}, { get: (o, k) => fns[k] || (fns[k] = jest.fn((req, res) => res.json({}))) });
};
jest.mock('../../api/apartado_base/centro_costo/controlador', () => mockControladorFalso());
jest.mock('../../api/apartado_base/cliente/controlador', () => mockControladorFalso());

const express = require('express');
const request = require('supertest');
const controladorCentro = require('../../api/apartado_base/centro_costo/controlador');
const controladorCliente = require('../../api/apartado_base/cliente/controlador');

const app = (rutas) => {
  const a = express();
  a.use(express.json());
  a.use(require(rutas));
  a.use(require('../../middleware/errores').manejadorErrores);
  return a;
};

test('crear centro sin token responde 401 y no llega al controlador legacy', async () => {
  const r = await request(app('../../api/apartado_base/centro_costo/routes'))
    .post('/crear').send({ centro_costo: JSON.stringify({ precio_servicio: '1000', clienteId: 3 }) });
  expect(r.status).toBe(401);
  expect(controladorCentro.crearCentroCosto).not.toHaveBeenCalled();
});

test('crear y editar cliente sin token responden 401 y no llegan al controlador legacy', async () => {
  const a = app('../../api/apartado_base/cliente/routes');
  const crear = await request(a).post('/crear').send({ cliente: JSON.stringify({ valor_factura: '1000' }) });
  const editar = await request(a).put('/editar/5').send({ cliente: JSON.stringify({ valor_factura: '1000' }) });
  expect(crear.status).toBe(401);
  expect(editar.status).toBe(401);
  expect(controladorCliente.crearCliente).not.toHaveBeenCalled();
  expect(controladorCliente.editarCliente).not.toHaveBeenCalled();
});
