/** RNF-SEC-02: abrir un documento interno queda en la auditoría; la descarga legacy de la web solo entrega publicables. */
jest.mock('../../database/database', () => ({ sequelize: { transaction: jest.fn(async (fn) => fn({ id: 't' })) } }));
jest.mock('../../services/auditoria', () => ({ auditar: jest.fn(async () => {}) }));
jest.mock('../../modelos/sistema_base/Documento', () => ({ findById: jest.fn() }));
jest.mock('../../modelos/sistema_base/Categoria', () => ({ findById: jest.fn() }));
const { auditar } = require('../../services/auditoria');
const Documento = require('../../modelos/sistema_base/Documento');
const Categoria = require('../../modelos/sistema_base/Categoria');

const express = require('express');
const request = require('supertest');
const { registrarAcceso, soloDocumentoPublico } = require('../../middleware/acceso-documentos');

const DOCS = { 57: { id: 57, publico: true, categoriaDocumentoId: 5 }, 59: { id: 59, publico: true, categoriaDocumentoId: 1 },
  60: { id: 60, publico: false, categoriaDocumentoId: 5 } };
const CATS = { 1: { id: 1, nombre: 'Contrato', publicable: false }, 5: { id: 5, nombre: 'Reglamento interno', publicable: false } };

function app(estado) {
  const a = express();
  a.get('/documento/descargar-pdf/:idDocumento', (req, res, next) => { req.usuario = { id: 7, nombre: 'Admin' }; next(); },
    registrarAcceso, (req, res) => res.status(estado || 200).send('pdf'));
  a.get('/documento_web/descargar-pdf/:idDocumento', soloDocumentoPublico, (req, res) => res.send('pdf'));
  return a;
}
const esperar = () => new Promise((r) => setImmediate(r));

beforeEach(() => {
  jest.clearAllMocks();
  delete process.env.CATEGORIAS_DOC_PUBLICABLES;
  Documento.findById.mockImplementation(async (id) => DOCS[id] || null);
  Categoria.findById.mockImplementation(async (id) => CATS[id] || null);
});

describe('registrarAcceso', () => {
  it('registra VER_DOCUMENTO con quién, qué documento e IP cuando la entrega termina bien', async () => {
    await request(app()).get('/documento/descargar-pdf/59').expect(200);
    await esperar();
    expect(auditar).toHaveBeenCalledWith(expect.objectContaining({
      usuario: { id: 7, nombre: 'Admin' }, entidad: 'documentos', entidad_id: 59, accion: 'VER_DOCUMENTO', transaction: { id: 't' }
    }));
  });
  it('un 401/404 no es un acceso: no registra', async () => {
    await request(app(404)).get('/documento/descargar-pdf/59').expect(404);
    await esperar();
    expect(auditar).not.toHaveBeenCalled();
  });
});

describe('soloDocumentoPublico (GET /documento_web/descargar-pdf/:id)', () => {
  it('404 para un documento de categoría sensible, uno no público, uno inexistente o un id inválido', async () => {
    for (const id of ['59', '60', '99', 'abc']) await request(app()).get('/documento_web/descargar-pdf/' + id).expect(404);
  });
  it('entrega un documento público de una categoría habilitada', async () => {
    await request(app()).get('/documento_web/descargar-pdf/57').expect(200, 'pdf');
  });
});
