/**
 * RF-PEV-03 — el Supervisor solo ve cronogramas y clientes de sus centros de costo; los demás roles, sin cambios.
 */
jest.mock('../../services/pev/alcance-supervisor', () => ({ clientesPermitidos: jest.fn() }));
jest.mock('../../modelos/apartado_cronograma/Cronograma', () => ({ findById: jest.fn() }));
jest.mock('../../middleware/auth', () => ({ identificarOpcional: (req, res, next) => next() }));
const express = require('express');
const request = require('supertest');
const { clientesPermitidos } = require('../../services/pev/alcance-supervisor');
const Cronograma = require('../../modelos/apartado_cronograma/Cronograma');
const { cronograma, clientes } = require('../../middleware/alcance-supervisor-cronograma');

const app = express();
app.use((req, res, next) => { req.usuario = { id: 7, rol_nombre: req.headers.rol }; next(); });
app.use('/cronograma', cronograma);
app.use('/cliente', clientes);
app.all('/cronograma/*', (req, res) => res.json({ legacy: true }));
app.get('/cliente/*', (req, res) => res.json({ clientes: [{ id: 52 }, { id: 6 }, { id: 5 }] }));

beforeEach(() => {
  clientesPermitidos.mockImplementation(async (u) => (u.rol_nombre === 'Supervisor' ? new Set([52]) : null));
  Cronograma.findById.mockImplementation(async (id) => ({ 111: { clienteId: 52 }, 106: { clienteId: 6 } }[id] || null));
});

test('supervisor: sus cronogramas pasan, los de otros clientes no', async () => {
  expect((await request(app).get('/cronograma/obtener-cronograma/111').set('rol', 'Supervisor')).body).toEqual({ legacy: true });
  const r = await request(app).get('/cronograma/obtener-cronograma/106').set('rol', 'Supervisor');
  expect(r.status).toBe(403);
  expect((await request(app).get('/cronograma/obtener-cronogramas-activos-cliente/6').set('rol', 'Supervisor')).status).toBe(403);
  expect((await request(app).get('/cronograma/obtener-cronogramas-activos-cliente/52').set('rol', 'Supervisor')).status).toBe(200);
  expect((await request(app).delete('/cronograma/eliminar-linea-cronograma/1/2/106/3').set('rol', 'Supervisor')).status).toBe(403);
});

test('supervisor: la lista de clientes queda solo con los suyos', async () => {
  const r = await request(app).get('/cliente/ver-activo').set('rol', 'Supervisor');
  expect(r.body.clientes).toEqual([{ id: 52 }]);
});

test('administrador: sin cambios', async () => {
  expect((await request(app).get('/cronograma/obtener-cronograma/106').set('rol', 'Administrador')).body).toEqual({ legacy: true });
  expect((await request(app).get('/cliente/ver-activo').set('rol', 'Administrador')).body.clientes).toHaveLength(3);
});
