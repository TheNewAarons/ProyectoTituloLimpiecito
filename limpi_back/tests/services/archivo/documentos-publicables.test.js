/** RNF-SEC-02: solo se publican en la web documentos de categorías permitidas (por defecto "Reglamento interno"). */
jest.mock('../../../modelos/sistema_base/Documento', () => ({ findById: jest.fn() }));
jest.mock('../../../modelos/sistema_base/Categoria', () => ({ findById: jest.fn(), findAll: jest.fn(async () => []) }));
const Documento = require('../../../modelos/sistema_base/Documento');
const Categoria = require('../../../modelos/sistema_base/Categoria');
const p = require('../../../services/archivo/documentos-publicables');

const CATS = { 1: 'Contrato', 2: 'Cedula de identidad', 3: 'Certificado de antecedentes', 4: 'Liquidaciones', 5: 'Reglamento interno' };
const original = process.env.CATEGORIAS_DOC_PUBLICABLES;
beforeEach(() => {
  jest.clearAllMocks();
  delete process.env.CATEGORIAS_DOC_PUBLICABLES;
  Documento.findById.mockImplementation(async (id) => (id === 99 ? null : { id: id, categoriaDocumentoId: id === 50 ? null : id }));
  Categoria.findById.mockImplementation(async (id) => (CATS[id] ? { id: id, nombre: CATS[id] } : null));
});
afterAll(() => { if (original === undefined) delete process.env.CATEGORIAS_DOC_PUBLICABLES; else process.env.CATEGORIAS_DOC_PUBLICABLES = original; });

describe('esPublicable', () => {
  it('por defecto solo Reglamento interno (sin distinguir mayúsculas ni tildes)', () => {
    expect(p.esPublicable('Reglamento interno')).toBe(true);
    expect(p.esPublicable('REGLAMENTO INTERNO')).toBe(true);
    ['Contrato', 'Cedula de identidad', 'Cédula de identidad', 'Certificado de antecedentes', 'Liquidaciones', null, '']
      .forEach((c) => expect(p.esPublicable(c)).toBe(false));
  });
  it('una categoría nueva queda bloqueada hasta agregarla a CATEGORIAS_DOC_PUBLICABLES', () => {
    expect(p.esPublicable('Políticas de calidad')).toBe(false);
    process.env.CATEGORIAS_DOC_PUBLICABLES = 'Reglamento interno, Politicas de calidad';
    expect(p.esPublicable('Políticas de calidad')).toBe(true);
    expect(p.esPublicable('Contrato')).toBe(false);
  });
});

describe('exigirCategoriaPublicable (PATCH /archivos/:id/publicar)', () => {
  const llamar = async (id, publico) => {
    const next = jest.fn();
    let error = null;
    try { await p.exigirCategoriaPublicable({ params: { id: String(id) }, body: { publico: publico } }, {}, next); } catch (e) { error = e; }
    return { next, error };
  };
  it('409 al publicar Contrato, Cédula, Antecedentes, Liquidaciones o sin categoría', async () => {
    for (const id of [1, 2, 3, 4, 50]) {
      const r = await llamar(id, true);
      expect(r.error).toMatchObject({ code: 'CATEGORIA_NO_PUBLICABLE', httpStatus: 409 });
      expect(r.next).not.toHaveBeenCalled();
    }
  });
  it('deja publicar Reglamento interno y despublicar cualquiera', async () => {
    expect((await llamar(5, true)).next).toHaveBeenCalled();
    expect((await llamar(1, false)).next).toHaveBeenCalled();
  });
  it('id inexistente o inválido: sigue al controlador (que responde su 404/400)', async () => {
    expect((await llamar(99, true)).next).toHaveBeenCalled();
    expect((await llamar('abc', true)).next).toHaveBeenCalled();
  });
});

describe('web pública', () => {
  const listar = async (data) => {
    const json = jest.fn();
    const res = { json: json };
    p.ocultarNoPublicables({}, res, () => {});
    res.json({ ok: true, data: data, meta: { total: data.length } });
    await new Promise((r) => setImmediate(r)); // AUT-050: el filtro espera la consulta de categorías habilitadas
    return json.mock.calls[0][0];
  };
  it('el listado oculta los de categoría no publicable y corrige el total', async () => {
    const r = await listar([{ id: 1, categoria: 'Contrato' }, { id: 5, categoria: 'Reglamento interno' }, { id: 7, categoria: null }]);
    expect(r).toEqual({ ok: true, data: [{ id: 5, categoria: 'Reglamento interno' }], meta: { total: 1 } });
  });
  it('el listado muestra las categorías habilitadas por el administrador; si la consulta falla, solo la variable', async () => {
    Categoria.findAll.mockResolvedValueOnce([{ nombre: 'Políticas de calidad' }]);
    expect((await listar([{ id: 8, categoria: 'Politicas de calidad' }, { id: 1, categoria: 'Contrato' }])).data).toEqual([{ id: 8, categoria: 'Politicas de calidad' }]);
    Categoria.findAll.mockRejectedValueOnce(new Error('BD caída'));
    expect((await listar([{ id: 8, categoria: 'Politicas de calidad' }])).data).toEqual([]);
  });
  it('publicar y descargar aceptan una categoría con permiso del administrador', async () => {
    Categoria.findById.mockResolvedValue({ id: 8, nombre: 'Políticas de calidad', publicable: true });
    const next = jest.fn();
    await p.exigirCategoriaPublicable({ params: { id: '8' }, body: { publico: true } }, {}, next);
    await p.bloquearDescargaNoPublicable({ params: { id: '8' } }, {}, next);
    expect(next).toHaveBeenCalledTimes(2);
  });
  it('la descarga de un documento no publicable responde el mismo 404', async () => {
    await expect(p.bloquearDescargaNoPublicable({ params: { id: '2' } }, {}, jest.fn())).rejects.toMatchObject({ httpStatus: 404, code: 'NOT_FOUND' });
    const next = jest.fn();
    await p.bloquearDescargaNoPublicable({ params: { id: '5' } }, {}, next);
    expect(next).toHaveBeenCalled();
  });
});
