/** RNF-SEC-02: ni /uploads ni el listado legacy entregan documentos de categorías no habilitadas para la web. */
const jwt = require('jsonwebtoken');

jest.mock('../../modelos/sistema_base/Role', () => ({ findById: jest.fn(async () => ({ nombre: 'Administrador' })) }));
jest.mock('../../modelos/sistema_base/Usuario', () => ({ findById: jest.fn() }));
jest.mock('../../modelos/sistema_base/Documento', () => ({ findAll: jest.fn() }));
jest.mock('../../modelos/sistema_base/Categoria', () => ({ findById: jest.fn() }));
const Usuario = require('../../modelos/sistema_base/Usuario');
const Documento = require('../../modelos/sistema_base/Documento');
const Categoria = require('../../modelos/sistema_base/Categoria');

const express = require('express');
const request = require('supertest');
const { uploadsPublicables, listadoLegacyConSesion } = require('../../middleware/documentos-web-publicables');

const SECRET = 'clave-de-test';
const usuarioOk = { id: 1, correo: 'a@b.cl', roleId: 2, nombre: 'Admin' };
const CATS = { 1: { id: 1, nombre: 'Contrato', publicable: false }, 5: { id: 5, nombre: 'Reglamento interno', publicable: false },
  8: { id: 8, nombre: 'Políticas de calidad', publicable: true } };

function app() {
  const a = express();
  a.use('/web-limpiecito/uploads', uploadsPublicables, (req, res) => res.send('archivo'));
  a.use('/web-limpiecito/documento_web/obtener-asociacion-publico', listadoLegacyConSesion, (req, res) => res.json({ documentos: [] }));
  a.use((err, req, res, next) => res.status(err.httpStatus || 500).json({ ok: false }));
  return a;
}

const envOriginal = { SECRET_KEY: process.env.SECRET_KEY, SESION_LEGACY: process.env.SESION_LEGACY };
beforeEach(() => {
  jest.clearAllMocks();
  process.env.SECRET_KEY = SECRET;
  delete process.env.SESION_LEGACY;
  delete process.env.CATEGORIAS_DOC_PUBLICABLES;
  Usuario.findById.mockResolvedValue(Object.assign({ estado: 1 }, usuarioOk));
  Categoria.findById.mockImplementation(async (id) => CATS[id] || null);
});
afterAll(() => Object.keys(envOriginal).forEach((k) => (envOriginal[k] === undefined ? delete process.env[k] : (process.env[k] = envOriginal[k]))));

const conDoc = (categoriaDocumentoId) => Documento.findAll.mockResolvedValue([{ id: 3, url: 'uploads/doc.pdf', categoriaDocumentoId }]);

describe('uploadsPublicables (/web-limpiecito/uploads)', () => {
  it('404 si el documento es de una categoría no habilitada o sin categoría', async () => {
    for (const c of [1, null]) {
      conDoc(c);
      await request(app()).get('/web-limpiecito/uploads/doc.pdf').expect(404);
    }
  });
  it('entrega los de categorías por variable o habilitadas por el administrador', async () => {
    for (const c of [5, 8]) {
      conDoc(c);
      await request(app()).get('/web-limpiecito/uploads/doc.pdf').expect(200, 'archivo');
    }
  });
  it('las imágenes de la app no consultan la BD; un error de BD deniega', async () => {
    await request(app()).get('/web-limpiecito/uploads/servicios/foto.png').expect(200);
    expect(Documento.findAll).not.toHaveBeenCalled();
    Documento.findAll.mockRejectedValue(new Error('BD caída'));
    await request(app()).get('/web-limpiecito/uploads/doc.pdf').expect(404);
  });
});

describe('listadoLegacyConSesion (GET /documento_web/obtener-asociacion-publico)', () => {
  const url = '/web-limpiecito/documento_web/obtener-asociacion-publico/Contratos/a';
  it('sin sesión: 401; con sesión del ERP: responde', async () => {
    await request(app()).get(url).expect(401);
    await request(app()).get(url).set('x-access-token', jwt.sign(usuarioOk, SECRET)).expect(200);
  });
  it('SESION_LEGACY=escrituras u off: como antes', async () => {
    for (const m of ['escrituras', 'off']) {
      process.env.SESION_LEGACY = m;
      await request(app()).get(url).expect(200);
    }
  });
});
