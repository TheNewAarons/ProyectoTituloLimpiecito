/**
 * RF-BOD-10 — productos.editar no cambia nombre ni categoría de una talla (se editan en el artículo).
 */
jest.mock('../../../database/database', () => ({ sequelize: { transaction: jest.fn() } }));
jest.mock('../../../modelos/sistema_base/Producto', () => ({ findById: jest.fn(), findAll: jest.fn() }));
jest.mock('../../../services/bodega/proveedorProducto', () => ({ proveedoresDeProductos: jest.fn() }));
jest.mock('../../../services/auditoria', () => ({ auditar: jest.fn() }));

const db = require('../../../database/database');
const Producto = require('../../../modelos/sistema_base/Producto');
const { editar } = require('../../../services/bodega/productos');

const ctx = { usuario: { id: 1, contexto: 'usuarios' } };
let producto;

beforeEach(() => {
  jest.clearAllMocks();
  db.sequelize.transaction.mockImplementation((cb) => Promise.resolve().then(() => cb({ LOCK: {} })));
  producto = { id: 1, nombre: 'Zapato - 42', categoria: 'EPP', modelo_id: 3, estado: 1, precio: 100 };
  producto.get = () => Object.assign({}, producto);
  producto.update = jest.fn((c) => { Object.assign(producto, c); return Promise.resolve(producto); });
  Producto.findById.mockResolvedValue(producto);
  Producto.findAll.mockResolvedValue([]);
});

it.each([[{ nombre: 'X' }], [{ categoria: 'INSUMO' }]])('409 NOMBRE_DE_TALLA al enviar %j', async (body) => {
  await expect(editar(1, body, ctx)).rejects.toMatchObject({ code: 'NOMBRE_DE_TALLA', httpStatus: 409 });
  expect(producto.update).not.toHaveBeenCalled();
});

it('el precio de una talla sí se edita, aun reenviando el mismo nombre y categoría', async () => {
  await expect(editar(1, { precio: 200, nombre: 'Zapato - 42', categoria: 'EPP' }, ctx)).resolves.toMatchObject({ precio: 200 });
});
