/**
 * fix: los logins públicos de cliente (sist_cliente y sist_ext_doc_cliente) responden 400 ante un cuerpo
 * mal formado. Antes, el error del handler async quedaba sin manejar y Node terminaba el proceso.
 */
jest.mock('../../modelos/sistema_base/Acceso_cliente', () => ({ findOne: jest.fn() }));
jest.mock('../../services/auditoria/login', () => ({ registrarLogin: jest.fn() }));

const express = require('express');
const request = require('supertest');
const Acceso_cliente = require('../../modelos/sistema_base/Acceso_cliente');

function app(ruta) {
  const a = express();
  a.use(express.json());
  a.use('/', require(ruta));
  return a;
}

beforeEach(() => jest.clearAllMocks());

describe('POST /inicio_sesion (sist_cliente)', () => {
  it.each([
    ['login como objeto', { login: { correo: 'a@b.cl', password: 'x' } }],
    ['login con JSON inválido', { login: '{no-json' }],
    ['sin login', {}],
    ['login sin password', { login: JSON.stringify({ correo: 'a@b.cl' }) }]
  ])('%s -> 400 sin consultar la BD', async (_caso, body) => {
    const res = await request(app('../../routes/sist_cliente/Login')).post('/inicio_sesion').send(body);
    expect(res.status).toBe(400);
    expect(Acceso_cliente.findOne).not.toHaveBeenCalled();
  });
});

describe('POST /inicio_sesion (sist_ext_doc_cliente)', () => {
  it.each([
    ['sin password', { correo: 'a@b.cl' }],
    ['password no texto', { correo: 'a@b.cl', password: 123 }]
  ])('%s -> 400 sin consultar la BD', async (_caso, body) => {
    const res = await request(app('../../routes/sist_ext_doc_cliente/Login')).post('/inicio_sesion').send(body);
    expect(res.status).toBe(400);
    expect(Acceso_cliente.findOne).not.toHaveBeenCalled();
  });
});
