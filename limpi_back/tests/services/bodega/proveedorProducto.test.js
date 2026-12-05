/**
 * Tests unitarios de services/bodega/proveedorProducto.js (modelos, db y auditoria mockeados).
 */
jest.mock('../../../database/database', () => ({
  sequelize: { transaction: jest.fn() }
}));
jest.mock('../../../modelos/sistema_base/Producto', () => ({
  findById: jest.fn(),
  count: jest.fn(),
  findAll: jest.fn()
}));
jest.mock('../../../modelos/sistema_bodega/Proveedor', () => ({
  findById: jest.fn(),
  findAll: jest.fn()
}));
jest.mock('../../../modelos/sistema_bodega/Producto_proveedor', () => ({
  findOne: jest.fn(),
  findAll: jest.fn(),
  create: jest.fn()
}));
jest.mock('../../../services/auditoria', () => ({
  auditar: jest.fn()
}));
jest.mock('../../../services/paginado', () => ({
  paginador: jest.fn()
}));

const db = require('../../../database/database');
const Producto = require('../../../modelos/sistema_base/Producto');
const Proveedor = require('../../../modelos/sistema_bodega/Proveedor');
const { auditar } = require('../../../services/auditoria');
const paginador = require('../../../services/paginado');
const Producto_proveedor = require('../../../modelos/sistema_bodega/Producto_proveedor');
const { Op } = require('sequelize');
const {
  asignarProveedor, listarProductosDeProveedor, proveedoresDeProductos,
  guardarProveedorDeProducto, quitarProveedorDeProducto, listarProveedoresDeProducto
} = require('../../../services/bodega/proveedorProducto');

/** Simula la tabla producto_proveedores: findOne/findAll/create sobre un arreglo en memoria. */
function tablaRelaciones(filas) {
  const datos = [];
  const agregar = (f) => {
    const fila = Object.assign({ precio: null, codigo_proveedor: null, activo: 1 }, f);
    fila.update = jest.fn((c) => { Object.assign(fila, c); return Promise.resolve(fila); });
    datos.push(fila);
    return fila;
  };
  (filas || []).forEach(agregar);
  const cumple = (f, where) => Object.keys(where).every((k) => [].concat(where[k]).indexOf(f[k]) !== -1);
  Producto_proveedor.findOne.mockImplementation((o) => Promise.resolve(datos.find((f) => cumple(f, o.where)) || null));
  Producto_proveedor.findAll.mockImplementation((o) => Promise.resolve(datos.filter((f) => cumple(f, o.where))));
  Producto_proveedor.create.mockImplementation((f) => Promise.resolve(agregar(f)));
  return {
    de: (proveedorId) => datos.find((f) => f.proveedor_id === proveedorId)
  };
}

function instanciaProducto(data) {
  const inst = Object.assign({}, data);
  inst.get = jest.fn(() => Object.assign({}, inst));
  inst.update = jest.fn((cambios) => {
    Object.assign(inst, cambios);
    return Promise.resolve(inst);
  });
  return inst;
}

function fakeTransaction() {
  const t = { id: 'tx-1', LOCK: { UPDATE: 'LOCK_UPDATE', SHARE: 'LOCK_SHARE' } };
  db.sequelize.transaction.mockImplementation((callback) => Promise.resolve().then(() => callback(t)));
  return t;
}

describe('services/bodega/proveedorProducto', () => {
  const usuario = { id: 1, contexto: 'usuarios' };

  beforeEach(() => {
    jest.clearAllMocks();
    auditar.mockResolvedValue({ id: 1 });
    tablaRelaciones([]);
  });

  describe('proveedoresDeProductos', () => {
    it('incluye el preferido aunque no tenga fila', async () => {
      const mapa = await proveedoresDeProductos([{ id: 10, proveedor_id: 5 }]);
      expect(mapa).toEqual({ 10: [{ proveedor_id: 5, precio: null }] });
    });

    it('une filas activas y preferido sin repetir; el precio sale como número y las inactivas no cuentan', async () => {
      tablaRelaciones([
        { producto_id: 10, proveedor_id: 5, precio: '900' },
        { producto_id: 10, proveedor_id: 6, precio: '0' },
        { producto_id: 10, proveedor_id: 7, activo: 0 }
      ]);
      const mapa = await proveedoresDeProductos([{ id: 10, proveedor_id: 5 }]);
      expect(mapa[10]).toEqual([{ proveedor_id: 5, precio: 900 }, { proveedor_id: 6, precio: 0 }]);
    });
  });

  describe('guardarProveedorDeProducto', () => {
    function preparar(preferido, filas) {
      fakeTransaction();
      const producto = instanciaProducto({ id: 10, nombre: 'Guantes', proveedor_id: preferido });
      Producto.findById.mockResolvedValue(producto);
      Proveedor.findById.mockImplementation((id) => Promise.resolve({ id: id, activo: 1 }));
      return { producto, tabla: tablaRelaciones(filas) };
    }

    it('el primer proveedor queda como preferido', async () => {
      const { producto, tabla } = preparar(null, []);
      await guardarProveedorDeProducto(10, 5, {}, { usuario });
      expect(producto.proveedor_id).toBe(5);
      expect(tabla.de(5)).toMatchObject({ producto_id: 10, activo: 1 });
      expect(auditar).toHaveBeenCalledWith(expect.objectContaining({ entidad: 'productos', entidad_id: 10, accion: 'EDITAR' }));
    });

    it('agregar un segundo no cambia el preferido', async () => {
      const { producto, tabla } = preparar(5, [{ producto_id: 10, proveedor_id: 5 }]);
      await guardarProveedorDeProducto(10, 6, {}, { usuario });
      expect(tabla.de(6)).toMatchObject({ producto_id: 10, proveedor_id: 6 });
      expect(producto.update).not.toHaveBeenCalled();
    });

    it('sin preferido pero con otros proveedores, agregar no promueve a ninguno', async () => {
      const { producto } = preparar(null, [{ producto_id: 10, proveedor_id: 5 }]);
      await guardarProveedorDeProducto(10, 6, {}, { usuario });
      expect(producto.proveedor_id).toBeNull();
    });

    it('preferido: true cambia el preferido y conserva el anterior', async () => {
      const { producto, tabla } = preparar(5, []);
      await guardarProveedorDeProducto(10, 6, { preferido: true }, { usuario });
      expect(producto.proveedor_id).toBe(6);
      expect(tabla.de(5)).toMatchObject({ activo: 1 });
      expect(tabla.de(6)).toMatchObject({ activo: 1 });
    });

    it('al cambiar de preferido, el saliente con fila inactiva se reactiva', async () => {
      fakeTransaction();
      const tabla = tablaRelaciones([{ producto_id: 10, proveedor_id: 5, precio: '700', activo: 0 }]);
      Producto.findById.mockResolvedValue(instanciaProducto({ id: 10, proveedor_id: 5 }));
      Proveedor.findById.mockResolvedValue({ id: 6, activo: 1 });
      await guardarProveedorDeProducto(10, 6, { preferido: true }, { usuario });
      expect(tabla.de(5)).toMatchObject({ activo: 1, precio: '700' });
    });

    it('re-agregar reactiva la fila', async () => {
      const { tabla } = preparar(5, [{ producto_id: 10, proveedor_id: 6, activo: 0, precio: '700' }]);
      await guardarProveedorDeProducto(10, 6, {}, { usuario });
      expect(tabla.de(6)).toMatchObject({ activo: 1, precio: '700' });
      expect(Producto_proveedor.create).not.toHaveBeenCalledWith(expect.objectContaining({ proveedor_id: 6 }), expect.anything());
    });

    it('precio 0 se guarda y null lo borra', async () => {
      const { tabla } = preparar(5, [{ producto_id: 10, proveedor_id: 5, precio: '900' }]);
      await guardarProveedorDeProducto(10, 5, { precio: 0 }, { usuario });
      expect(tabla.de(5).precio).toBe(0);
      await guardarProveedorDeProducto(10, 5, { precio: null }, { usuario });
      expect(tabla.de(5).precio).toBeNull();
    });

    it('guardar lo mismo no escribe ni audita', async () => {
      const { tabla } = preparar(5, [{ producto_id: 10, proveedor_id: 5, precio: '900' }]);
      await guardarProveedorDeProducto(10, 5, { precio: 900 }, { usuario });
      expect(tabla.de(5).update).not.toHaveBeenCalled();
      expect(auditar).not.toHaveBeenCalled();
    });

    it.each([
      [{ precio: -1 }], [{ precio: 10.5 }], [{ precio: '100' }],
      [{ codigo_proveedor: 'x'.repeat(61) }], [{ preferido: 'si' }]
    ])('%p -> CAMPO_INVALIDO 400 sin tocar la BD', async (datos) => {
      preparar(5, []);
      await expect(guardarProveedorDeProducto(10, 5, datos, { usuario })).rejects.toMatchObject({ code: 'CAMPO_INVALIDO', httpStatus: 400 });
      expect(Producto.findById).not.toHaveBeenCalled();
    });

    it('proveedor inactivo -> PROVEEDOR_INACTIVO 409 al agregar', async () => {
      preparar(5, []);
      Proveedor.findById.mockResolvedValue({ id: 6, activo: 0 });
      await expect(guardarProveedorDeProducto(10, 6, {}, { usuario })).rejects.toMatchObject({ code: 'PROVEEDOR_INACTIVO', httpStatus: 409 });
      expect(Producto_proveedor.create).not.toHaveBeenCalled();
    });
  });

  describe('quitarProveedorDeProducto', () => {
    function preparar(preferido, filas) {
      fakeTransaction();
      const producto = instanciaProducto({ id: 10, nombre: 'Guantes', proveedor_id: preferido });
      Producto.findById.mockResolvedValue(producto);
      return { producto, tabla: tablaRelaciones(filas) };
    }

    it('quitar el preferido deja proveedor_id null sin promover otro', async () => {
      const { producto, tabla } = preparar(5, [{ producto_id: 10, proveedor_id: 5 }, { producto_id: 10, proveedor_id: 6 }]);
      await quitarProveedorDeProducto(10, 5, { usuario });
      expect(producto.proveedor_id).toBeNull();
      expect(tabla.de(5).activo).toBe(0);
      expect(tabla.de(6).activo).toBe(1);
      expect(auditar).toHaveBeenCalled();
    });

    it('preferido sin fila: queda registrada la baja', async () => {
      const { tabla } = preparar(5, []);
      await quitarProveedorDeProducto(10, 5, { usuario });
      expect(tabla.de(5)).toMatchObject({ producto_id: 10, activo: 0 });
    });

    it('quitar un alternativo no toca el preferido', async () => {
      const { producto, tabla } = preparar(5, [{ producto_id: 10, proveedor_id: 6 }]);
      await quitarProveedorDeProducto(10, 6, { usuario });
      expect(tabla.de(6).activo).toBe(0);
      expect(producto.update).not.toHaveBeenCalled();
      expect(Proveedor.findById).not.toHaveBeenCalled();
    });

    it('quitar un proveedor que no es del producto no hace nada', async () => {
      preparar(5, []);
      await quitarProveedorDeProducto(10, 9, { usuario });
      expect(Producto_proveedor.create).not.toHaveBeenCalled();
      expect(auditar).not.toHaveBeenCalled();
    });
  });

  describe('listarProveedoresDeProducto', () => {
    it('devuelve activos y preferido con nombre, precio y marca de preferido', async () => {
      Producto.findById.mockResolvedValue({ id: 10, proveedor_id: 5 });
      tablaRelaciones([{ producto_id: 10, proveedor_id: 6, precio: '800', codigo_proveedor: 'AB' }]);
      Proveedor.findAll.mockResolvedValue([{ id: 5, nombre: 'Uno', activo: 1 }, { id: 6, nombre: 'Dos', activo: 0 }]);
      expect(await listarProveedoresDeProducto(10)).toEqual([
        { proveedor_id: 6, nombre: 'Dos', activo: false, precio: 800, codigo_proveedor: 'AB', preferido: false },
        { proveedor_id: 5, nombre: 'Uno', activo: true, precio: null, codigo_proveedor: null, preferido: true }
      ]);
    });
  });

  describe('asignarProveedor', () => {
    it('asigna un proveedor activo al producto y audita EDITAR sobre productos', async () => {
      fakeTransaction();
      const producto = instanciaProducto({ id: 10, nombre: 'Guantes', proveedor_id: null });
      Producto.findById.mockResolvedValue(producto);
      Proveedor.findById.mockResolvedValue({ id: 5, activo: 1 });

      const resultado = await asignarProveedor(10, 5, { usuario, ip: '127.0.0.1' });

      expect(producto.update).toHaveBeenCalledWith({ proveedor_id: 5 }, expect.anything());
      expect(resultado.proveedor_id).toBe(5);
      expect(auditar).toHaveBeenCalledWith(
        expect.objectContaining({
          entidad: 'productos',
          entidad_id: 10,
          accion: 'EDITAR',
          antes: { proveedor_id: null },
          despues: { proveedor_id: 5 }
        })
      );
    });

    it('desasigna el proveedor cuando proveedor_id es null', async () => {
      fakeTransaction();
      const producto = instanciaProducto({ id: 10, nombre: 'Guantes', proveedor_id: 5 });
      Producto.findById.mockResolvedValue(producto);

      const resultado = await asignarProveedor(10, null, { usuario });

      expect(Proveedor.findById).not.toHaveBeenCalled();
      expect(producto.update).toHaveBeenCalledWith({ proveedor_id: null }, expect.anything());
      expect(resultado.proveedor_id).toBeNull();
      expect(auditar).toHaveBeenCalledWith(expect.objectContaining({ despues: { proveedor_id: null } }));
    });

    it('si el proveedor ya es el solicitado, no actualiza ni audita', async () => {
      fakeTransaction();
      const producto = instanciaProducto({ id: 10, nombre: 'Guantes', proveedor_id: 5 });
      Producto.findById.mockResolvedValue(producto);

      const resultado = await asignarProveedor(10, 5, { usuario });

      expect(Proveedor.findById).not.toHaveBeenCalled();
      expect(producto.update).not.toHaveBeenCalled();
      expect(auditar).not.toHaveBeenCalled();
      expect(resultado).toBe(producto);
    });

    it('rechaza un proveedor inactivo con PROVEEDOR_INACTIVO (409) sin tocar el producto', async () => {
      fakeTransaction();
      const producto = instanciaProducto({ id: 10, nombre: 'Guantes', proveedor_id: null });
      Producto.findById.mockResolvedValue(producto);
      Proveedor.findById.mockResolvedValue({ id: 5, activo: 0 });

      await expect(asignarProveedor(10, 5, { usuario })).rejects.toMatchObject({
        code: 'PROVEEDOR_INACTIVO',
        httpStatus: 409
      });
      expect(producto.update).not.toHaveBeenCalled();
    });

    it('rechaza un proveedor inexistente con PROVEEDOR_NO_ENCONTRADO (404)', async () => {
      fakeTransaction();
      const producto = instanciaProducto({ id: 10, nombre: 'Guantes', proveedor_id: null });
      Producto.findById.mockResolvedValue(producto);
      Proveedor.findById.mockResolvedValue(null);

      await expect(asignarProveedor(10, 5, { usuario })).rejects.toMatchObject({
        code: 'PROVEEDOR_NO_ENCONTRADO',
        httpStatus: 404
      });
      expect(producto.update).not.toHaveBeenCalled();
    });

    it('rechaza un producto inexistente con PRODUCTO_NO_ENCONTRADO (404)', async () => {
      fakeTransaction();
      Producto.findById.mockResolvedValue(null);

      await expect(asignarProveedor(999, 5, { usuario })).rejects.toMatchObject({
        code: 'PRODUCTO_NO_ENCONTRADO',
        httpStatus: 404
      });
      expect(Proveedor.findById).not.toHaveBeenCalled();
    });

    it('rechaza un proveedor_id invalido (no entero ni null) con PROVEEDOR_ID_INVALIDO (400)', async () => {
      await expect(asignarProveedor(10, 'abc', { usuario })).rejects.toMatchObject({
        code: 'PROVEEDOR_ID_INVALIDO',
        httpStatus: 400
      });
      expect(Producto.findById).not.toHaveBeenCalled();
    });
  });

  describe('asignarProveedor mantiene la tabla', () => {
    function preparar(preferido, filas) {
      fakeTransaction();
      const producto = instanciaProducto({ id: 10, nombre: 'Guantes', proveedor_id: preferido });
      Producto.findById.mockResolvedValue(producto);
      Proveedor.findById.mockResolvedValue({ id: 6, activo: 1 });
      return { producto, tabla: tablaRelaciones(filas) };
    }

    it('cambiar de preferido deja activo el anterior', async () => {
      const { producto, tabla } = preparar(5, []);
      await asignarProveedor(10, 6, { usuario });
      expect(producto.proveedor_id).toBe(6);
      expect(tabla.de(5).activo).toBe(1);
      expect(tabla.de(6).activo).toBe(1);
    });

    it('null quita el proveedor preferido', async () => {
      const { tabla } = preparar(5, [{ producto_id: 10, proveedor_id: 5 }]);
      await asignarProveedor(10, null, { usuario });
      expect(tabla.de(5).activo).toBe(0);
    });
  });

  describe('listarProductosDeProveedor', () => {
    it('lista paginada de productos asignados al proveedor', async () => {
      tablaRelaciones([{ producto_id: 11, proveedor_id: 5 }]);
      Proveedor.findById.mockResolvedValue({ id: 5 });
      Producto.count.mockResolvedValue(2);
      paginador.paginador.mockResolvedValue({ next: 'null', prev: 'null', cantidad_por_pagina: 10, skip: 0 });
      Producto.findAll.mockResolvedValue([{ id: 10, nombre: 'Guantes' }, { id: 11, nombre: 'Escoba' }]);

      const resultado = await listarProductosDeProveedor(5, { pagina: 1 });

      const where = { [Op.or]: [{ proveedor_id: 5 }, { id: [11] }] };
      expect(Producto.count).toHaveBeenCalledWith({ where: where });
      expect(Producto.findAll).toHaveBeenCalledWith(expect.objectContaining({ where: where, offset: 0 }));
      expect(resultado.productos).toHaveLength(2);
      expect(resultado.total).toBe(2);
      expect(resultado.pagina).toBe(1);
    });

    it('lanza PROVEEDOR_NO_ENCONTRADO (404) si el proveedor no existe', async () => {
      Proveedor.findById.mockResolvedValue(null);

      await expect(listarProductosDeProveedor(999, { pagina: 1 })).rejects.toMatchObject({
        code: 'PROVEEDOR_NO_ENCONTRADO',
        httpStatus: 404
      });
      expect(Producto.findAll).not.toHaveBeenCalled();
    });
  });
});
