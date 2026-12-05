/**
 * RF-BOD-10 — services/bodega/productoModelos.js (modelos, db y auditoria mockeados; tablas en memoria).
 */
jest.mock('../../../database/database', () => ({ sequelize: { transaction: jest.fn() } }));
jest.mock('../../../modelos/sistema_base/Producto', () => ({ findById: jest.fn(), findAll: jest.fn(), create: jest.fn() }));
jest.mock('../../../modelos/sistema_bodega/Producto_modelo', () => ({ findById: jest.fn(), findAll: jest.fn(), create: jest.fn() }));
jest.mock('../../../modelos/sistema_bodega/Producto_proveedor', () => ({ findOne: jest.fn(), findAll: jest.fn(), create: jest.fn() }));
jest.mock('../../../modelos/sistema_bodega/Proveedor', () => ({ findById: jest.fn(), findAll: jest.fn() }));
jest.mock('../../../services/auditoria', () => ({ auditar: jest.fn() }));
jest.mock('../../../services/paginado', () => ({ paginador: jest.fn() }));
jest.mock('../../../services/bodega/kardex', () => ({ registrar: jest.fn() }));

const { Op } = require('sequelize');
const db = require('../../../database/database');
const Producto = require('../../../modelos/sistema_base/Producto');
const Producto_modelo = require('../../../modelos/sistema_bodega/Producto_modelo');
const Producto_proveedor = require('../../../modelos/sistema_bodega/Producto_proveedor');
const Proveedor = require('../../../modelos/sistema_bodega/Proveedor');
const { auditar } = require('../../../services/auditoria');
const servicio = require('../../../services/bodega/productoModelos');
const kardex = require('../../../services/bodega/kardex');

const minusculas = (v) => (typeof v === 'string' ? v.toLowerCase() : v);

/** Igual que MySQL: texto sin distinguir mayúsculas; soporta arreglo (IN), Op.in y Op.ne. */
function cumple(fila, where) {
  return Object.keys(where || {}).every((k) => {
    const c = where[k];
    if (c && typeof c === 'object' && !Array.isArray(c)) {
      if (c[Op.ne] !== undefined) return fila[k] !== c[Op.ne];
      return c[Op.in].map(minusculas).indexOf(minusculas(fila[k])) !== -1;
    }
    return [].concat(c).map(minusculas).indexOf(minusculas(fila[k])) !== -1;
  });
}

function tabla(modelo, filas) {
  const datos = [];
  const agregar = (f) => {
    const fila = Object.assign({ id: datos.length + 1 }, f);
    Object.defineProperty(fila, 'get', { value: () => Object.assign({}, fila) });
    Object.defineProperty(fila, 'update', { value: jest.fn((c) => { Object.assign(fila, c); return Promise.resolve(fila); }) });
    datos.push(fila);
    return fila;
  };
  (filas || []).forEach(agregar);
  modelo.findById.mockImplementation((id) => Promise.resolve(datos.find((f) => f.id === Number(id)) || null));
  modelo.findAll.mockImplementation((o) => Promise.resolve(datos.filter((f) => cumple(f, o && o.where))));
  modelo.create.mockImplementation((f) => Promise.resolve(agregar(f)));
  return datos;
}

const ctx = { usuario: { id: 1, contexto: 'usuarios' }, ip: '127.0.0.1' };
let t, productos, modelos;

function preparar(filasProductos, filasModelos) {
  productos = tabla(Producto, filasProductos);
  modelos = tabla(Producto_modelo, filasModelos);
}

const pedido = (extra) => Object.assign({
  nombre: 'Zapato', categoria: 'EPP',
  tallas: [{ talla: '42', stock: 3, precio: 100 }, { talla: '43', stock: 5, precio: 120 }]
}, extra);

beforeEach(() => {
  jest.clearAllMocks();
  t = { LOCK: { UPDATE: 'LOCK_UPDATE' } };
  db.sequelize.transaction.mockImplementation((cb) => Promise.resolve().then(() => cb(t)));
  auditar.mockResolvedValue({});
  Producto_proveedor.create.mockResolvedValue({});
  Proveedor.findById.mockResolvedValue({ id: 7, activo: 1 });
  preparar([], []);
});

const sinCrear = () => {
  expect(Producto_modelo.create).not.toHaveBeenCalled();
  expect(Producto.create).not.toHaveBeenCalled();
};

describe('nombreTalla', () => {
  it('compone y rechaza más de 255 caracteres', () => {
    expect(servicio.nombreTalla('Zapato', '42')).toBe('Zapato - 42');
    expect(() => servicio.nombreTalla('x'.repeat(252), '42')).toThrow(expect.objectContaining({ code: 'CAMPO_INVALIDO' }));
  });
});

describe('crear', () => {
  it('crea un producto por talla con su stock y precio, auditado en la transacción', async () => {
    const r = await servicio.crear(pedido(), ctx);
    expect(productos.map((p) => [p.nombre, p.talla, p.stock, p.precio, p.modelo_id, p.estado, p.categoria])).toEqual([
      ['Zapato - 42', '42', 3, 100, 1, 1, 'EPP'],
      ['Zapato - 43', '43', 5, 120, 1, 1, 'EPP']
    ]);
    expect(auditar).toHaveBeenCalledTimes(3);
    expect(auditar.mock.calls.every((c) => c[0].transaction === t && c[0].accion === 'CREAR')).toBe(true);
    expect(auditar.mock.calls.map((c) => c[0].entidad)).toEqual(['producto_modelos', 'productos', 'productos']);
    expect(r).toMatchObject({ id: 1, nombre: 'Zapato', categoria: 'EPP' });
    expect(r.tallas).toHaveLength(2);
  });

  it('el stock por defecto es 0', async () => {
    await servicio.crear(pedido({ tallas: [{ talla: 'U', precio: 0 }] }), ctx);
    expect(productos[0].stock).toBe(0);
  });

  it.each([
    ['sin tallas', { tallas: [] }],
    ['51 tallas', { tallas: Array.from({ length: 51 }, (x, i) => ({ talla: String(i), precio: 1 })) }],
    ['tallas no es arreglo', { tallas: '42' }],
    ['talla nula', { tallas: [null] }],
    ['sin categoria', { categoria: undefined }],
    ['sin nombre', { nombre: ' ' }],
    ['precio negativo', { tallas: [{ talla: '42', precio: -1 }] }],
    ['precio decimal', { tallas: [{ talla: '42', precio: 1.5 }] }],
    ['sin precio', { tallas: [{ talla: '42' }] }],
    ['stock negativo', { tallas: [{ talla: '42', precio: 1, stock: -1 }] }],
    ['talla vacía', { tallas: [{ talla: ' ', precio: 1 }] }],
    ['talla de 31', { tallas: [{ talla: 'x'.repeat(31), precio: 1 }] }]
  ])('400 CAMPO_INVALIDO: %s', async (caso, extra) => {
    await expect((async () => servicio.crear(pedido(extra), ctx))()).rejects.toMatchObject({ code: 'CAMPO_INVALIDO', httpStatus: 400 });
    sinCrear();
  });

  it('talla repetida con otra mayúscula o espacios: 400 sin crear', async () => {
    const tallas = [{ talla: 'l', precio: 1 }, { talla: 'L ', precio: 1 }];
    await expect((async () => servicio.crear(pedido({ tallas }), ctx))()).rejects.toMatchObject({ code: 'TALLA_DUPLICADA', httpStatus: 400 });
    sinCrear();
  });

  it('un nombre compuesto que ya existe: 409 sin crear ninguna talla', async () => {
    preparar([{ nombre: 'Zapato - 43', estado: 0 }]);
    await expect(servicio.crear(pedido(), ctx)).rejects.toMatchObject({ code: 'PRODUCTO_DUPLICADO', httpStatus: 409 });
    sinCrear();
  });

  it('producto suelto con el nombre del artículo: 409 MODELO_DUPLICADO', async () => {
    preparar([{ nombre: 'Zapato', estado: 1 }]);
    await expect(servicio.crear(pedido(), ctx)).rejects.toMatchObject({ code: 'MODELO_DUPLICADO' });
    sinCrear();
  });

  it('otro artículo con ese nombre y tallas vigentes: 409; sin tallas vigentes no bloquea', async () => {
    preparar([{ nombre: 'Zapato - 40', estado: 1, modelo_id: 1 }], [{ nombre: 'Zapato' }]);
    await expect(servicio.crear(pedido(), ctx)).rejects.toMatchObject({ code: 'MODELO_DUPLICADO' });
    preparar([{ nombre: 'Zapato - 40', estado: 2, modelo_id: 1 }], [{ nombre: 'Zapato' }]);
    await expect(servicio.crear(pedido(), ctx)).resolves.toMatchObject({ id: 2 });
  });

  it('con proveedor asigna el preferido y la relación en cada talla', async () => {
    await servicio.crear(pedido({ proveedor_id: 7 }), ctx);
    expect(productos.map((p) => p.proveedor_id)).toEqual([7, 7]);
    expect(Producto_proveedor.create.mock.calls.map((c) => [c[0].producto_id, c[0].proveedor_id, c[1].transaction])).toEqual([[1, 7, t], [2, 7, t]]);
  });

  it('proveedor inactivo: 409 sin crear', async () => {
    Proveedor.findById.mockResolvedValue({ id: 7, activo: 0 });
    await expect(servicio.crear(pedido({ proveedor_id: 7 }), ctx)).rejects.toMatchObject({ code: 'PROVEEDOR_INACTIVO' });
    sinCrear();
  });
});

describe('agregarTalla / obtener / listar', () => {
  const base = () => preparar(
    [
      { nombre: 'Zapato - 42', talla: '42', modelo_id: 1, estado: 1, stock: 1 },
      { nombre: 'Zapato - 44', talla: '44', modelo_id: 1, estado: 2, stock: 0 }
    ],
    [{ nombre: 'Zapato', descripcion: 'cuero', categoria: 'EPP' }]
  );

  it('crea la talla con datos del artículo, bloqueándolo', async () => {
    base();
    const p = await servicio.agregarTalla(1, { talla: '43', precio: 90, stock: 2 }, ctx);
    expect(p).toMatchObject({ nombre: 'Zapato - 43', talla: '43', precio: 90, stock: 2, modelo_id: 1, categoria: 'EPP', descripcion: 'cuero', estado: 1 });
    expect(Producto_modelo.findById.mock.calls[0][1]).toMatchObject({ transaction: t, lock: 'LOCK_UPDATE' });
    expect(auditar).toHaveBeenCalledWith(expect.objectContaining({ entidad: 'productos', accion: 'CREAR', transaction: t }));
  });

  it('talla ya existente: 409; artículo inexistente: 404', async () => {
    base();
    await expect(servicio.agregarTalla(1, { talla: ' 42', precio: 1 }, ctx)).rejects.toMatchObject({ code: 'TALLA_DUPLICADA', httpStatus: 409 });
    await expect(servicio.agregarTalla(9, { talla: '43', precio: 1 }, ctx)).rejects.toMatchObject({ code: 'MODELO_NO_EXISTE', httpStatus: 404 });
    expect(Producto.create).not.toHaveBeenCalled();
  });

  it('obtener no incluye tallas borradas y listar devuelve los artículos', async () => {
    base();
    expect((await servicio.obtener(1)).tallas.map((p) => p.talla)).toEqual(['42']);
    await expect(servicio.obtener(9)).rejects.toMatchObject({ code: 'MODELO_NO_EXISTE' });
    expect(await servicio.listar()).toHaveLength(1);
  });
});

describe('agrupar', () => {
  const sueltos = () => preparar([
    { nombre: 'Zapato 42', estado: 1, stock: 3, categoria: 'EPP' },
    { nombre: 'Zapato 43', estado: 0, stock: 5, categoria: 'EPP' }
  ]);
  const agrupar = (extra) => (async () => servicio.agrupar(Object.assign({
    nombre: 'Zapato', productos: [{ producto_id: 1, talla: '42' }, { producto_id: 2, talla: '43' }]
  }, extra), ctx))();
  const sinCambios = () => {
    expect(Producto_modelo.create).not.toHaveBeenCalled();
    productos.forEach((p) => expect(p.update).not.toHaveBeenCalled());
  };

  it('conserva id y stock, renombra, toma la categoría y audita', async () => {
    sueltos();
    const r = await agrupar();
    expect(productos.map((p) => [p.id, p.stock, p.nombre, p.talla, p.modelo_id])).toEqual([
      [1, 3, 'Zapato - 42', '42', 1], [2, 5, 'Zapato - 43', '43', 1]
    ]);
    expect(r).toMatchObject({ categoria: 'EPP' });
    expect(auditar.mock.calls.map((c) => [c[0].entidad, c[0].accion])).toEqual([
      ['producto_modelos', 'CREAR'], ['productos', 'EDITAR'], ['productos', 'EDITAR']
    ]);
    expect(auditar.mock.calls[1][0].antes.nombre).toBe('Zapato 42');
  });

  it('acepta un solo producto (ponerle talla desde Editar)', async () => {
    preparar([{ nombre: 'Zapato', estado: 1, stock: 3, categoria: 'EPP' }]);
    await agrupar({ productos: [{ producto_id: 1, talla: '42' }] });
    expect(productos.map((p) => [p.id, p.stock, p.nombre, p.talla, p.modelo_id])).toEqual([[1, 3, 'Zapato - 42', '42', 1]]);
  });

  it('bloquea los productos en orden de id', async () => {
    sueltos();
    await agrupar({ productos: [{ producto_id: 2, talla: '43' }, { producto_id: 1, talla: '42' }] });
    expect(Producto.findById.mock.calls.slice(0, 2).map((c) => [c[0], c[1].lock])).toEqual([[1, 'LOCK_UPDATE'], [2, 'LOCK_UPDATE']]);
  });

  it('un nombre nuevo igual al actual de otro seleccionado no es conflicto', async () => {
    preparar([{ nombre: 'Zapato - 43', estado: 1 }, { nombre: 'Zapato viejo', estado: 1 }]);
    await expect(agrupar()).resolves.toMatchObject({ nombre: 'Zapato' });
  });

  it.each([
    ['categorías distintas', () => { productos[1].categoria = 'INSUMO'; }, {}, 'CATEGORIA_DISTINTA', 409],
    ['ya agrupado', () => { productos[1].modelo_id = 9; }, {}, 'PRODUCTO_YA_AGRUPADO', 409],
    ['borrado', () => { productos[1].estado = 2; }, {}, 'PRODUCTO_NO_EXISTE', 404],
    ['inexistente', () => {}, { productos: [{ producto_id: 99, talla: '1' }] }, 'PRODUCTO_NO_EXISTE', 404],
    ['id repetido', () => {}, { productos: [{ producto_id: 1, talla: '1' }, { producto_id: 1, talla: '2' }] }, 'CAMPO_INVALIDO', 400],
    ['talla repetida', () => {}, { productos: [{ producto_id: 1, talla: 'm' }, { producto_id: 2, talla: 'M' }] }, 'TALLA_DUPLICADA', 400],
    ['lista vacía', () => {}, { productos: [] }, 'CAMPO_INVALIDO', 400]
  ])('rechaza sin modificar nada: %s', async (caso, alterar, extra, code, httpStatus) => {
    sueltos();
    alterar();
    await expect(agrupar(extra)).rejects.toMatchObject({ code, httpStatus });
    sinCambios();
  });
});

describe('editar y quitarTalla', () => {
  const base = () => preparar(
    [
      { nombre: 'Zapato - 42', talla: '42', modelo_id: 1, estado: 1, stock: 3, precio: 10 },
      { nombre: 'Zapato - 43', talla: '43', modelo_id: 1, estado: 0, stock: 0, precio: 12 }
    ],
    [{ nombre: 'Zapato', descripcion: null, categoria: 'EPP' }]
  );
  const sinUpdate = () => productos.concat(modelos).forEach((f) => expect(f.update).not.toHaveBeenCalled());

  it('renombrar el artículo renombra también las tallas inactivas y audita', async () => {
    base();
    const r = await servicio.editar(1, { nombre: 'Bototo' }, ctx);
    expect(productos.map((p) => p.nombre)).toEqual(['Bototo - 42', 'Bototo - 43']);
    expect(r.nombre).toBe('Bototo');
    expect(auditar.mock.calls.map((c) => [c[0].entidad, c[0].accion])).toEqual([
      ['producto_modelos', 'EDITAR'], ['productos', 'EDITAR'], ['productos', 'EDITAR']
    ]);
    expect(auditar.mock.calls[0][0].antes.nombre).toBe('Zapato');
  });

  it('si un nombre nuevo choca, no cambia ninguna', async () => {
    base();
    tabla(Producto, [
      { nombre: 'Zapato - 42', talla: '42', modelo_id: 1, estado: 1 },
      { nombre: 'Zapato - 43', talla: '43', modelo_id: 1, estado: 0 },
      { nombre: 'Bototo - 43', estado: 1 }
    ]).forEach((p) => productos.push(p));
    await expect(servicio.editar(1, { nombre: 'Bototo' }, ctx)).rejects.toMatchObject({ code: 'PRODUCTO_DUPLICADO' });
    sinUpdate();
  });

  it('reenviar descripción y categoría sin cambios no pisa la descripción propia de cada talla', async () => {
    base();
    productos[0].descripcion = 'cuero';
    productos[1].descripcion = 'lona';
    await servicio.editar(1, { nombre: 'Bototo', descripcion: '', categoria: 'EPP' }, ctx);
    expect(productos.map((p) => p.descripcion)).toEqual(['cuero', 'lona']);
    expect(productos.map((p) => p.nombre)).toEqual(['Bototo - 42', 'Bototo - 43']);
  });

  it('guardar sin ningún cambio real no actualiza ni audita', async () => {
    base();
    const r = await servicio.editar(1, { nombre: 'Zapato', descripcion: '', categoria: 'EPP' }, ctx);
    expect(r.nombre).toBe('Zapato');
    sinUpdate();
    expect(auditar).not.toHaveBeenCalled();
  });

  it('sin campos: 400 SIN_CAMBIOS', async () => {
    base();
    await expect((async () => servicio.editar(1, {}, ctx))()).rejects.toMatchObject({ code: 'SIN_CAMBIOS' });
  });

  it('quitarTalla desagrupa y conserva nombre, stock y precio', async () => {
    base();
    await servicio.quitarTalla(1, 1, ctx);
    expect(productos[0]).toMatchObject({ modelo_id: null, talla: null, nombre: 'Zapato - 42', stock: 3, precio: 10 });
    expect(auditar).toHaveBeenCalledWith(expect.objectContaining({ entidad: 'productos', accion: 'EDITAR', transaction: t }));
  });

  it('quitarTalla de un producto de otro artículo: 404', async () => {
    base();
    productos[0].modelo_id = 2;
    await expect(servicio.quitarTalla(1, 1, ctx)).rejects.toMatchObject({ code: 'PRODUCTO_NO_EXISTE', httpStatus: 404 });
    sinUpdate();
  });
});

describe('agrupar con reparto de stock', () => {
  const guantes = () => preparar([{ nombre: 'Guantes', estado: 1, stock: 100, categoria: 'EPP' }]);
  const repartir = (quedan, nuevas) => servicio.agrupar({
    nombre: 'Guantes', productos: [{ producto_id: 1, talla: 'S', stock: quedan }],
    nuevas: nuevas.map((stock, i) => ({ talla: 'T' + i, stock: stock, precio: 100 }))
  }, ctx);

  beforeEach(() => kardex.registrar.mockResolvedValue({ costo_unitario: 90 }));

  it('suma exacta: la talla nace en 0 y recibe las unidades por kardex al mismo costo', async () => {
    guantes();
    await repartir(40, [60]);
    expect(productos[1].stock).toBe(0); // lo sube kardex.registrar (aquí simulado)
    expect(kardex.registrar.mock.calls.map((c) => [c[0].producto.id, c[0].cantidad, c[0].costoUnitario])).toEqual([[1, -60, undefined], [2, 60, 90]]);
  });

  it.each([[100, [100]], [40, [30]]])('rechaza %p + %p sobre un stock de 100', async (quedan, nuevas) => {
    guantes();
    await expect(repartir(quedan, nuevas)).rejects.toMatchObject({ code: 'STOCK_NO_CUADRA', httpStatus: 409 });
    expect(Producto_modelo.create).not.toHaveBeenCalled();
    expect(kardex.registrar).not.toHaveBeenCalled();
  });
});
