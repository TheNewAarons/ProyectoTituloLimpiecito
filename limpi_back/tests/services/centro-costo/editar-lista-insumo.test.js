/**
 * AUT-045 (pedido del dueño): corregir una lista de insumos En Espera ajustando el stock por diferencia.
 */
const T = { LOCK: { UPDATE: 'UPDATE' } };
jest.mock('../../../database/database', () => ({ sequelize: { transaction: jest.fn((fn) => fn(T)) } }));
jest.mock('../../../services/auditoria', () => ({ auditar: jest.fn() }));
jest.mock('../../../services/bodega/kardex', () => ({ registrar: jest.fn() }));
jest.mock('../../../services/bodega/constantes', () => ({ TIPOS_MOVIMIENTO: { SALIDA_SOLICITUD: 'SALIDA_SOLICITUD', REVERSA: 'REVERSA' } }));
jest.mock('../../../modelos/sistema_base/Lista_insumo', () => ({ findById: jest.fn() }));
jest.mock('../../../modelos/sistema_base/Linea_insumo', () => ({ findAll: jest.fn(), create: jest.fn() }));
jest.mock('../../../modelos/sistema_base/Producto', () => ({ findAll: jest.fn() }));
jest.mock('../../../modelos/sistema_base/Centro_costo', () => ({ findById: jest.fn() }));

const Lista = require('../../../modelos/sistema_base/Lista_insumo');
const Linea = require('../../../modelos/sistema_base/Linea_insumo');
const Producto = require('../../../modelos/sistema_base/Producto');
const Centro = require('../../../modelos/sistema_base/Centro_costo');
const kardex = require('../../../services/bodega/kardex');
const { auditar } = require('../../../services/auditoria');
const { editarListaInsumo, validarLineas, diferencias } = require('../../../services/centro-costo/editar-lista-insumo');

const usuario = { id: 1, contexto: 'usuarios' };
const fila = (datos) => Object.assign({ update: jest.fn(), destroy: jest.fn(), get: () => Object.assign({}, datos) }, datos);

describe('validarLineas', () => {
  test('acepta enteros positivos sin productos repetidos', () => {
    expect(validarLineas([{ productoId: '3', cantidad: '2' }])).toEqual([{ productoId: 3, cantidad: 2 }]);
  });
  test.each([
    [[]],
    [[{ productoId: 1, cantidad: 0 }]],
    [[{ productoId: 1, cantidad: 1.5 }]],
    [[{ productoId: 'x', cantidad: 1 }]],
    [[{ productoId: 1, cantidad: 1 }, { productoId: 1, cantidad: 2 }]]
  ])('rechaza %j con 400', (lineas) => {
    expect(() => validarLineas(lineas)).toThrow(expect.objectContaining({ httpStatus: 400 }));
  });
});

test('diferencias: positivo = se pide más; quitar una línea devuelve todo', () => {
  expect(diferencias([{ productoId: 1, cantidad: 5 }, { productoId: 2, cantidad: 3 }], [{ productoId: 1, cantidad: 2 }, { productoId: 4, cantidad: 1 }]))
    .toEqual({ 1: -3, 2: -3, 4: 1 });
});

describe('editarListaInsumo', () => {
  let lista;
  let lineaCloro;
  let lineaGuantes;
  beforeEach(() => {
    jest.clearAllMocks();
    lista = fila({ id: 9, estado: 0, centroCostoId: 4, total: 0 });
    Lista.findById.mockResolvedValue(lista);
    Centro.findById.mockResolvedValue({ id: 4, estado: 1 });
    lineaCloro = fila({ id: 100, productoId: 1, cantidad: 5, precio: 1000 });
    lineaGuantes = fila({ id: 101, productoId: 2, cantidad: 3, precio: 500 });
    Linea.findAll.mockResolvedValueOnce([lineaCloro, lineaGuantes]).mockResolvedValue([]);
    Linea.create.mockResolvedValue({ id: 102 });
    Producto.findAll.mockResolvedValue([
      { id: 1, nombre: 'Cloro', stock: 10, precio: 1000 },
      { id: 2, nombre: 'Guantes', stock: 0, precio: 500 },
      { id: 3, nombre: 'Escoba', stock: 4, precio: 3000 }
    ]);
  });

  test('cambiar un producto por otro: devuelve el quitado, descuenta el nuevo, ajusta el resto y audita EDITAR', async () => {
    // Cloro 5 -> 7 (+2), Guantes quitado (-3), Escoba nueva (+1)
    await editarListaInsumo(9, [{ productoId: 1, cantidad: 7 }, { productoId: 3, cantidad: 1 }], { usuario: usuario });

    expect(lineaCloro.update).toHaveBeenCalledWith({ cantidad: 7, total_linea: 7000 }, { transaction: T });
    expect(lineaGuantes.destroy).toHaveBeenCalled();
    expect(Linea.create).toHaveBeenCalledWith(expect.objectContaining({ productoId: 3, cantidad: 1, precio: 3000, total_linea: 3000, listaInsumoId: 9 }), { transaction: T });
    const movs = kardex.registrar.mock.calls.map((c) => [c[0].producto.id, c[0].tipo, c[0].cantidad]);
    expect(movs).toEqual([[1, 'SALIDA_SOLICITUD', -2], [2, 'REVERSA', 3], [3, 'SALIDA_SOLICITUD', -1]]);
    expect(lista.update).toHaveBeenCalledWith({ total: 10000 }, { transaction: T });
    expect(auditar).toHaveBeenCalledWith(expect.objectContaining({ accion: 'EDITAR', entidad: 'lista_insumos', entidad_id: 9 }));
  });

  test('sin stock suficiente para la diferencia responde 409 y no mueve nada', async () => {
    await expect(editarListaInsumo(9, [{ productoId: 1, cantidad: 16 }, { productoId: 2, cantidad: 3 }], { usuario: usuario }))
      .rejects.toMatchObject({ httpStatus: 409, code: 'STOCK_INSUFICIENTE' });
    expect(kardex.registrar).not.toHaveBeenCalled();
    expect(lineaCloro.update).not.toHaveBeenCalled();
  });

  test('una lista aprobada no se edita (409)', async () => {
    lista.estado = 1;
    await expect(editarListaInsumo(9, [{ productoId: 1, cantidad: 1 }], { usuario: usuario })).rejects.toMatchObject({ httpStatus: 409, code: 'LISTA_APROBADA' });
  });

  test('centro cerrado (409) y lista inexistente (404)', async () => {
    Centro.findById.mockResolvedValue({ id: 4, estado: 0 });
    await expect(editarListaInsumo(9, [{ productoId: 1, cantidad: 1 }], { usuario: usuario })).rejects.toMatchObject({ httpStatus: 409 });
    Lista.findById.mockResolvedValue(null);
    await expect(editarListaInsumo(9, [{ productoId: 1, cantidad: 1 }], { usuario: usuario })).rejects.toMatchObject({ httpStatus: 404 });
  });
});
