/** RF-CAJA-01 (revisor): con sesión, los pasos previos corren ANTES del controlador legacy en la misma URL. */
jest.mock('../../database/database', () => ({ sequelize: { transaction: jest.fn((fn) => fn('t')), define: jest.fn(() => ({})) } }));
jest.mock('../../middleware/auth', () => ({
  autenticar: (req, res, next) => { req.usuario = { id: 1, nombre: 'Admin', rol_nombre: 'Administrador', contexto: 'usuarios' }; next(); },
  requerirRol: () => (req, res, next) => next()
}));
jest.mock('../../modelos/sistema_base/Centro_costo', () => ({ findById: jest.fn() }));
const mockControladorFalso = () => {
  const fns = {};
  return new Proxy({}, { get: (o, k) => fns[k] || (fns[k] = jest.fn((req, res) => res.json({}))) });
};
jest.mock('../../api/apartado_base/centro_costo/controlador', () => mockControladorFalso());
jest.mock('../../api/apartado_base/cliente/controlador', () => mockControladorFalso());

const express = require('express');
const request = require('supertest');
const Centro = require('../../modelos/sistema_base/Centro_costo');
const controladorCentro = require('../../api/apartado_base/centro_costo/controlador');
const controladorCliente = require('../../api/apartado_base/cliente/controlador');

const app = (rutas) => {
  const a = express();
  a.use(express.json());
  a.use(require(rutas));
  a.use(require('../../middleware/errores').manejadorErrores);
  return a;
};
const centro = app('../../api/apartado_base/centro_costo/routes');

test('crear centro sobre el tope sin código: 409 y el legacy no crea', async () => {
  const r = await request(centro).post('/crear').send({ centro_costo: JSON.stringify({ precio_servicio: '80.000.000', clienteId: 3 }) });
  expect(r.status).toBe(409);
  expect(r.body.error.code).toBe('DOBLE_FIRMA_REQUERIDA');
  expect(controladorCentro.crearCentroCosto).not.toHaveBeenCalled();
});

test('crear centro con "6e7": 400 y el legacy no crea', async () => {
  const r = await request(centro).post('/crear').send({ centro_costo: JSON.stringify({ precio_servicio: '6e7', clienteId: 3 }) });
  expect(r.status).toBe(400);
  expect(controladorCentro.crearCentroCosto).not.toHaveBeenCalled();
});

test('editar centro cambiando el precio: 409 y el legacy no edita; sin cambio de precio sí edita', async () => {
  Centro.findById.mockResolvedValue({ id: 4, precio_servicio: 1 });
  const r = await request(centro).put('/editar/4').send({ centro_costo: JSON.stringify({ precio_servicio: 80000000 }) });
  expect(r.status).toBe(409);
  expect(r.body.error.code).toBe('PRECIO_POR_EDITAR_PRECIO');
  expect(controladorCentro.editarCentroCosto).not.toHaveBeenCalled();
  const ok = await request(centro).put('/editar/4').send({ centro_costo: JSON.stringify({ precio_servicio: 1, nombre: 'x' }) });
  expect(ok.status).toBe(200);
  expect(controladorCentro.editarCentroCosto).toHaveBeenCalledTimes(1);
});

test('crear cliente con facturación "6e7": 400 y el legacy no crea', async () => {
  const r = await request(app('../../api/apartado_base/cliente/routes')).post('/crear').send({ cliente: JSON.stringify({ valor_factura: '6e7' }) });
  expect(r.status).toBe(400);
  expect(controladorCliente.crearCliente).not.toHaveBeenCalled();
});
