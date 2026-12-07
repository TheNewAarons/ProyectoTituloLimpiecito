/** RNF-SEC-02: permiso "Publicable en la web" por categoría, con motivo y auditoría. */
jest.mock('../../../database/database', () => ({ sequelize: { transaction: jest.fn(), define: jest.fn(() => ({})) } }));
jest.mock('../../../modelos/sistema_base/Categoria', () => ({ findAll: jest.fn(), findById: jest.fn() }));
jest.mock('../../../services/auditoria', () => ({ auditar: jest.fn() }));
const db = require('../../../database/database');
const Categoria = require('../../../modelos/sistema_base/Categoria');
const { auditar } = require('../../../services/auditoria');
const servicio = require('../../../services/archivo/categorias-publicables');

const t = { LOCK: { UPDATE: 'U' } };
function cat(datos) {
  const o = Object.assign({}, datos);
  o.get = () => Object.assign({}, o);
  o.update = jest.fn(async (c) => { Object.assign(o, c); return o; });
  return o;
}
const ctx = { usuario: { id: 3, contexto: 'usuarios' }, ip: '1.1.1.1' };

beforeEach(() => {
  jest.clearAllMocks();
  delete process.env.CATEGORIAS_DOC_PUBLICABLES;
  db.sequelize.transaction.mockImplementation((fn) => fn(t));
  auditar.mockResolvedValue({});
});

it('listar marca las habilitadas por la variable del servidor', async () => {
  Categoria.findAll.mockResolvedValue([
    { id: 1, nombre: 'Contrato', estado: 1, publicable: false },
    { id: 5, nombre: 'Reglamento interno', estado: 1, publicable: false },
    { id: 6, nombre: 'Políticas', estado: 0, publicable: true }
  ]);
  expect(await servicio.listar()).toEqual([
    { id: 1, nombre: 'Contrato', activa: true, publicable: false, por_configuracion: false },
    { id: 5, nombre: 'Reglamento interno', activa: true, publicable: false, por_configuracion: true },
    { id: 6, nombre: 'Políticas', activa: false, publicable: true, por_configuracion: false }
  ]);
});

it('habilitar: actualiza con lock y audita HABILITAR_WEB con el motivo, en la misma transacción', async () => {
  const c = cat({ id: 6, nombre: 'Políticas', estado: 1, publicable: false });
  Categoria.findById.mockResolvedValue(c);
  const r = await servicio.cambiar('6', true, '  política pública de calidad  ', ctx);
  expect(Categoria.findById).toHaveBeenCalledWith(6, { transaction: t, lock: 'U' });
  expect(c.update).toHaveBeenCalledWith({ publicable: true }, { transaction: t });
  expect(auditar).toHaveBeenCalledWith(expect.objectContaining({
    transaction: t, entidad: 'categoria_documentos', entidad_id: 6, accion: 'HABILITAR_WEB',
    antes: expect.objectContaining({ publicable: false }), motivo: 'política pública de calidad', usuario: ctx.usuario, ip: '1.1.1.1'
  }));
  expect(r.publicable).toBe(true);
});

it('deshabilitar audita DESHABILITAR_WEB; sin cambio no audita', async () => {
  const c = cat({ id: 6, nombre: 'Políticas', estado: 1, publicable: true });
  Categoria.findById.mockResolvedValue(c);
  await servicio.cambiar(6, false, 'ya no es pública', ctx);
  expect(auditar).toHaveBeenCalledWith(expect.objectContaining({ accion: 'DESHABILITAR_WEB' }));
  auditar.mockClear();
  await servicio.cambiar(6, false, 'otra vez lo mismo', ctx);
  expect(auditar).not.toHaveBeenCalled();
});

it('valida motivo, booleano, id y existencia; si auditar falla no queda el cambio (error dentro de la tx)', async () => {
  await expect(servicio.cambiar(6, true, 'abc', ctx)).rejects.toMatchObject({ httpStatus: 400 });
  await expect(servicio.cambiar(6, 'si', 'motivo largo', ctx)).rejects.toMatchObject({ httpStatus: 400 });
  await expect(servicio.cambiar('x', true, 'motivo largo', ctx)).rejects.toMatchObject({ httpStatus: 400 });
  Categoria.findById.mockResolvedValue(null);
  await expect(servicio.cambiar(9, true, 'motivo largo', ctx)).rejects.toMatchObject({ httpStatus: 404 });
  Categoria.findById.mockResolvedValue(cat({ id: 6, publicable: false }));
  auditar.mockRejectedValue(new Error('fallo auditoria'));
  await expect(servicio.cambiar(6, true, 'motivo largo', ctx)).rejects.toThrow('fallo auditoria');
});
