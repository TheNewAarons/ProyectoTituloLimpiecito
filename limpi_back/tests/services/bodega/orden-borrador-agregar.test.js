/**
 * RF-BOD-03 (pedido de Aarón): agregar productos a una orden de compra en BORRADOR.
 */
const T = { LOCK: { UPDATE: 'UPDATE', SHARE: 'SHARE' } };
jest.mock('../../../database/database', () => ({ sequelize: { transaction: jest.fn((fn) => fn(T)) } }));
jest.mock('../../../services/auditoria', () => ({ auditar: jest.fn() }));
jest.mock('../../../modelos/sistema_bodega/Orden_compra', () => ({ findById: jest.fn() }));
jest.mock('../../../modelos/sistema_bodega/Orden_compra_item', () => ({ create: jest.fn() }));
jest.mock('../../../services/bodega/ordenesCompra', () => ({ validarProductosConProveedor: jest.fn(), obtenerConDetalle: jest.fn() }));

const Orden_compra = require('../../../modelos/sistema_bodega/Orden_compra');
const Orden_compra_item = require('../../../modelos/sistema_bodega/Orden_compra_item');
const oc = require('../../../services/bodega/ordenesCompra');
const { auditar } = require('../../../services/auditoria');
const { agregarItems, validarItems } = require('../../../services/bodega/orden-borrador-agregar');

const ctx = { usuario: { id: 1, contexto: 'usuarios' } };
const item = (datos) => Object.assign({ update: jest.fn(), get: () => Object.assign({}, datos) }, datos);

describe('validarItems', () => {
  test('normaliza y acepta costo omitido', () => {
    expect(validarItems([{ producto_id: '5', cantidad: 2 }, { producto_id: 6, cantidad: 1, costo_unitario: '900' }]))
      .toEqual([{ producto_id: 5, cantidad: 2, costo_unitario: null }, { producto_id: 6, cantidad: 1, costo_unitario: 900 }]);
  });
  test.each([
    [[]],
    [[{ producto_id: 5, cantidad: 0 }]],
    [[{ producto_id: 5, cantidad: 1, costo_unitario: -1 }]],
    [[{ producto_id: 5, cantidad: 1 }, { producto_id: 5, cantidad: 2 }]]
  ])('rechaza %j con 400', (items) => {
    expect(() => validarItems(items)).toThrow(expect.objectContaining({ httpStatus: 400 }));
  });
});

describe('agregarItems', () => {
  let guantes;
  beforeEach(() => {
    jest.clearAllMocks();
    Orden_compra.findById.mockResolvedValue({ id: 3, estado: 'BORRADOR' });
    guantes = item({ id: 10, producto_id: 5, cantidad: 2, costo_unitario: null });
    oc.obtenerConDetalle.mockResolvedValue({ id: 3, estado: 'BORRADOR', proveedor_id: 7, items: [guantes] });
  });

  test('crea los productos nuevos, suma al existente (y completa su costo), valida proveedor y audita', async () => {
    await agregarItems(3, [{ producto_id: 5, cantidad: 3, costo_unitario: 800 }, { producto_id: 6, cantidad: 1, costo_unitario: null }], ctx);

    expect(oc.validarProductosConProveedor).toHaveBeenCalledWith(expect.any(Array), 7, T, 'SHARE');
    expect(guantes.update).toHaveBeenCalledWith({ cantidad: 5, costo_unitario: 800 }, { transaction: T });
    expect(Orden_compra_item.create).toHaveBeenCalledWith({ orden_id: 3, producto_id: 6, cantidad: 1, costo_unitario: null }, { transaction: T });
    expect(auditar).toHaveBeenCalledWith(expect.objectContaining({ accion: 'EDITAR', entidad: 'ordenes_compra', entidad_id: 3 }));
  });

  test('una orden que ya no está en borrador no se edita (409)', async () => {
    Orden_compra.findById.mockResolvedValue({ id: 3, estado: 'ENVIADA' });
    await expect(agregarItems(3, [{ producto_id: 6, cantidad: 1, costo_unitario: null }], ctx)).rejects.toMatchObject({ httpStatus: 409 });
    expect(Orden_compra_item.create).not.toHaveBeenCalled();
  });

  test('producto sin el proveedor de la orden: propaga el 409 y no agrega nada', async () => {
    const err = Object.assign(new Error('sin proveedor'), { httpStatus: 409, code: 'PRODUCTO_SIN_PROVEEDOR' });
    oc.validarProductosConProveedor.mockRejectedValue(err);
    await expect(agregarItems(3, [{ producto_id: 6, cantidad: 1, costo_unitario: null }], ctx)).rejects.toMatchObject({ code: 'PRODUCTO_SIN_PROVEEDOR' });
    expect(Orden_compra_item.create).not.toHaveBeenCalled();
  });

  test('orden inexistente: 404', async () => {
    Orden_compra.findById.mockResolvedValue(null);
    await expect(agregarItems(99, [{ producto_id: 6, cantidad: 1, costo_unitario: null }], ctx)).rejects.toMatchObject({ httpStatus: 404 });
  });
});
