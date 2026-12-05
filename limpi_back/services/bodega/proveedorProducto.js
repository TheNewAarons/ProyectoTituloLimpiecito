/**
 * RF-BOD-03 / RF-BOD-08 — Proveedores de un producto. productos.proveedor_id es el preferido;
 * producto_proveedores guarda todos (baja lógica). Los proveedores de un producto son las filas
 * activas más el preferido, para que valgan los datos escritos solo en la columna.
 * Auditoría EDITAR sobre la entidad 'productos'.
 */

const { Op } = require('sequelize');
const db = require('../../database/database');
const Producto = require('../../modelos/sistema_base/Producto');
const Proveedor = require('../../modelos/sistema_bodega/Proveedor');
const Producto_proveedor = require('../../modelos/sistema_bodega/Producto_proveedor');
const AppError = require('../../libs/app-error');
const { auditar } = require('../auditoria');
const paginador = require('../paginado');

/**
 * @param {number} id
 * @param {object} [transaction]
 * @param {*} [lock]
 * @returns {Promise<object>} instancia Producto (lanza 404 si no existe)
 */
async function obtenerProductoOFallar(id, transaction, lock) {
  const opciones = { transaction: transaction };
  if (lock) opciones.lock = lock;
  const producto = await Producto.findById(id, opciones);
  if (!producto) {
    throw new AppError('PRODUCTO_NO_ENCONTRADO', 'no existe el producto ' + id, 404, { id: id });
  }
  return producto;
}

/**
 * @param {number} id
 * @returns {Promise<object>} instancia Proveedor activo (lanza 404/409)
 */
async function obtenerProveedorActivoOFallar(id, transaction) {
  const proveedor = await Proveedor.findById(id, { transaction: transaction });
  if (!proveedor) {
    throw new AppError('PROVEEDOR_NO_ENCONTRADO', 'no existe el proveedor ' + id, 404, { id: id });
  }
  if (proveedor.activo !== 1) {
    throw new AppError('PROVEEDOR_INACTIVO', 'el proveedor esta inactivo', 409, { id: id });
  }
  return proveedor;
}

/** DECIMAL llega como texto desde MySQL. */
function numero(valor) {
  return valor === null || valor === undefined ? null : Number(valor);
}

function buscarRelacion(productoId, proveedorId, transaction) {
  return Producto_proveedor.findOne({ where: { producto_id: productoId, proveedor_id: proveedorId }, transaction: transaction });
}

/** Deja la relación activa o inactiva, creándola si no existe, con los cambios indicados. */
async function guardarRelacion(fila, productoId, proveedorId, cambios, transaction) {
  if (fila) return fila.update(cambios, { transaction: transaction });
  return Producto_proveedor.create(
    Object.assign({ producto_id: productoId, proveedor_id: proveedorId }, cambios),
    { transaction: transaction }
  );
}

/** El preferido saliente puede existir solo en la columna: se guarda su fila para no perderlo. */
async function conservarPreferido(producto, transaction) {
  if (!producto.proveedor_id) return;
  const fila = await buscarRelacion(producto.id, producto.proveedor_id, transaction);
  if (!fila || fila.activo !== 1) await guardarRelacion(fila, producto.id, producto.proveedor_id, { activo: 1 }, transaction);
}

/**
 * Proveedores válidos de cada producto: filas activas más el preferido.
 * @param {{id: number, proveedor_id: number|null}[]} productos
 * @param {{transaction?: object, lock?: *}} [opciones]
 * @returns {Promise<Object<number, {proveedor_id: number, precio: number|null}[]>>}
 */
async function proveedoresDeProductos(productos, opciones) {
  const mapa = {};
  if (!productos.length) return mapa;
  const consulta = {
    where: { producto_id: productos.map(function (p) { return p.id; }), activo: 1 },
    order: [['proveedor_id', 'ASC']]
  };
  if (opciones && opciones.transaction) consulta.transaction = opciones.transaction;
  if (opciones && opciones.lock) consulta.lock = opciones.lock;
  const filas = await Producto_proveedor.findAll(consulta);
  productos.forEach(function (p) { mapa[p.id] = []; });
  filas.forEach(function (f) {
    if (mapa[f.producto_id]) mapa[f.producto_id].push({ proveedor_id: f.proveedor_id, precio: numero(f.precio) });
  });
  productos.forEach(function (p) {
    if (p.proveedor_id && !mapa[p.id].some(function (r) { return r.proveedor_id === p.proveedor_id; })) {
      mapa[p.id].push({ proveedor_id: p.proveedor_id, precio: null });
    }
  });
  return mapa;
}

/**
 * GET /productos/:id/proveedores
 * @param {number} productoId
 */
async function listarProveedoresDeProducto(productoId) {
  const producto = await obtenerProductoOFallar(productoId);
  const filas = await Producto_proveedor.findAll({
    where: { producto_id: productoId, activo: 1 },
    order: [['proveedor_id', 'ASC']]
  });
  const relaciones = filas.map(function (f) {
    return { proveedor_id: f.proveedor_id, precio: numero(f.precio), codigo_proveedor: f.codigo_proveedor };
  });
  if (producto.proveedor_id && !relaciones.some(function (r) { return r.proveedor_id === producto.proveedor_id; })) {
    relaciones.push({ proveedor_id: producto.proveedor_id, precio: null, codigo_proveedor: null });
  }
  const proveedores = relaciones.length
    ? await Proveedor.findAll({ where: { id: relaciones.map(function (r) { return r.proveedor_id; }) }, attributes: ['id', 'nombre', 'activo'] })
    : [];
  return relaciones.map(function (r) {
    const prov = proveedores.find(function (p) { return p.id === r.proveedor_id; });
    return {
      proveedor_id: r.proveedor_id,
      nombre: prov ? prov.nombre : null,
      activo: !!prov && prov.activo === 1,
      precio: r.precio,
      codigo_proveedor: r.codigo_proveedor,
      preferido: producto.proveedor_id === r.proveedor_id
    };
  });
}

function validarIdProveedor(proveedorId) {
  if (!Number.isInteger(proveedorId) || proveedorId <= 0) {
    throw new AppError('PROVEEDOR_ID_INVALIDO', 'proveedor_id debe ser un entero positivo o null', 400, { proveedor_id: proveedorId });
  }
}

function campoInvalido(campo, mensaje) {
  return new AppError('CAMPO_INVALIDO', mensaje, 400, { campo: campo });
}

/** Solo los campos presentes; null borra precio o código. */
function validarDatosRelacion(datos) {
  const cambios = {};
  const precio = datos.precio;
  if (precio !== undefined) {
    if (precio !== null && !(Number.isInteger(precio) && precio >= 0 && precio < 1e14)) {
      throw campoInvalido('precio', 'precio debe ser un entero en pesos (0 o mayor) o null');
    }
    cambios.precio = precio;
  }
  const codigo = datos.codigo_proveedor;
  if (codigo !== undefined) {
    if (codigo !== null && (typeof codigo !== 'string' || codigo.trim().length > 60)) {
      throw campoInvalido('codigo_proveedor', 'codigo_proveedor debe ser un texto de hasta 60 caracteres o null');
    }
    cambios.codigo_proveedor = codigo === null ? null : codigo.trim() || null;
  }
  if (datos.preferido !== undefined && typeof datos.preferido !== 'boolean') {
    throw campoInvalido('preferido', 'preferido debe ser true o false');
  }
  return cambios;
}

function estadoRelacion(producto, proveedorId, fila) {
  return {
    proveedor_id: producto.proveedor_id,
    proveedor: fila
      ? { proveedor_id: proveedorId, precio: numero(fila.precio), codigo_proveedor: fila.codigo_proveedor || null, activo: fila.activo }
      : null
  };
}

function auditarProducto(contexto, transaction, productoId, antes, despues) {
  return auditar({
    transaction: transaction,
    usuario: contexto.usuario,
    entidad: 'productos',
    entidad_id: productoId,
    accion: 'EDITAR',
    antes: antes,
    despues: despues,
    ip: contexto.ip
  });
}

/**
 * PUT /productos/:id/proveedores/:proveedorId — agrega, reactiva o edita un proveedor del producto.
 * El primer proveedor de un producto queda como preferido.
 * @param {number} productoId
 * @param {number} proveedorId
 * @param {{precio?: number|null, codigo_proveedor?: string|null, preferido?: boolean}} datos
 * @param {{usuario: {id: number, contexto: string}, ip?: string}} contexto
 */
async function guardarProveedorDeProducto(productoId, proveedorId, datos, contexto) {
  validarIdProveedor(proveedorId);
  const cambios = validarDatosRelacion(datos);

  return db.sequelize.transaction(async function (t) {
    const producto = await obtenerProductoOFallar(productoId, t, t.LOCK.UPDATE);
    const fila = await buscarRelacion(producto.id, proveedorId, t);
    const esPreferido = producto.proveedor_id === proveedorId;
    const yaEsta = esPreferido || (!!fila && fila.activo === 1);
    let marcarPreferido = !esPreferido && datos.preferido === true;
    if (!esPreferido && !marcarPreferido && !producto.proveedor_id) {
      const activas = await Producto_proveedor.findAll({ where: { producto_id: producto.id, activo: 1 }, transaction: t });
      marcarPreferido = activas.length === 0;
    }
    if (!yaEsta || marcarPreferido) await obtenerProveedorActivoOFallar(proveedorId, t);

    const antes = estadoRelacion(producto, proveedorId, fila);
    const sinCambios = !!fila && fila.activo === 1 && !marcarPreferido &&
      (cambios.precio === undefined || cambios.precio === numero(fila.precio)) &&
      (cambios.codigo_proveedor === undefined || cambios.codigo_proveedor === (fila.codigo_proveedor || null));
    if (sinCambios) return producto;

    const guardada = await guardarRelacion(fila, producto.id, proveedorId, Object.assign({ activo: 1 }, cambios), t);
    if (marcarPreferido) {
      await conservarPreferido(producto, t);
      await producto.update({ proveedor_id: proveedorId }, { transaction: t });
    }
    await auditarProducto(contexto, t, producto.id, antes, estadoRelacion(producto, proveedorId, guardada));
    return producto;
  });
}

/** Baja lógica de la relación; si era el preferido, el producto queda sin preferido. */
async function darDeBaja(producto, proveedorId, fila, transaction) {
  const guardada = await guardarRelacion(fila, producto.id, proveedorId, { activo: 0 }, transaction);
  if (producto.proveedor_id === proveedorId) {
    await producto.update({ proveedor_id: null }, { transaction: transaction });
  }
  return guardada;
}

/**
 * DELETE /productos/:id/proveedores/:proveedorId — no promueve otro proveedor a preferido.
 * @param {number} productoId
 * @param {number} proveedorId
 * @param {{usuario: {id: number, contexto: string}, ip?: string}} contexto
 */
async function quitarProveedorDeProducto(productoId, proveedorId, contexto) {
  validarIdProveedor(proveedorId);

  return db.sequelize.transaction(async function (t) {
    const producto = await obtenerProductoOFallar(productoId, t, t.LOCK.UPDATE);
    const fila = await buscarRelacion(producto.id, proveedorId, t);
    if (producto.proveedor_id !== proveedorId && !(fila && fila.activo === 1)) {
      return producto;
    }
    const antes = estadoRelacion(producto, proveedorId, fila);
    const guardada = await darDeBaja(producto, proveedorId, fila, t);
    await auditarProducto(contexto, t, producto.id, antes, estadoRelacion(producto, proveedorId, guardada));
    return producto;
  });
}

/**
 * PATCH /productos/:id/proveedor — marca el proveedor preferido (el anterior sigue como alternativo)
 * o, con proveedor_id: null, quita el preferido actual.
 * @param {number} productoId
 * @param {number|null} proveedorId
 * @param {{usuario: {id: number, contexto: string}, ip?: string}} contexto
 */
async function asignarProveedor(productoId, proveedorId, contexto) {
  if (proveedorId !== null) validarIdProveedor(proveedorId);

  return db.sequelize.transaction(async function (t) {
    const producto = await obtenerProductoOFallar(productoId, t, t.LOCK.UPDATE);
    if (producto.proveedor_id === proveedorId) {
      return producto;
    }
    const antes = { proveedor_id: producto.proveedor_id };
    if (proveedorId === null) {
      const fila = await buscarRelacion(producto.id, producto.proveedor_id, t);
      await darDeBaja(producto, producto.proveedor_id, fila, t);
    } else {
      await obtenerProveedorActivoOFallar(proveedorId, t);
      await conservarPreferido(producto, t);
      await guardarRelacion(await buscarRelacion(producto.id, proveedorId, t), producto.id, proveedorId, { activo: 1 }, t);
      await producto.update({ proveedor_id: proveedorId }, { transaction: t });
    }
    await auditarProducto(contexto, t, producto.id, antes, { proveedor_id: producto.proveedor_id });
    return producto;
  });
}

/**
 * GET /proveedores/:id/productos — lista paginada de productos asignados al proveedor.
 * @param {number} proveedorId
 * @param {{pagina?: number}} opciones
 */
async function listarProductosDeProveedor(proveedorId, opciones) {
  await obtenerProveedorPorId(proveedorId);
  const o = opciones || {};
  const pagina = Number.isInteger(o.pagina) && o.pagina > 0 ? o.pagina : 1;

  const filas = await Producto_proveedor.findAll({ where: { proveedor_id: proveedorId, activo: 1 }, attributes: ['producto_id'] });
  const where = { [Op.or]: [{ proveedor_id: proveedorId }, { id: filas.map(function (f) { return f.producto_id; }) }] };
  const totalCount = await Producto.count({ where: where });
  const porPagina = parseInt(process.env.CANTIDAD_ITEM_PAGINA, 10) || 10;
  const totalPage = Math.max(Math.ceil(totalCount / porPagina), 1);
  const paginado = await paginador.paginador(pagina, totalPage);

  const productos = await Producto.findAll({
    where: where,
    offset: paginado.skip,
    limit: porPagina,
    order: [['nombre', 'ASC']]
  });

  return {
    productos: productos,
    total: totalCount,
    pagina: pagina,
    cantidad_paginas: totalPage,
    cantidad_por_pagina: paginado.cantidad_por_pagina,
    next: paginado.next,
    prev: paginado.prev
  };
}

/**
 * @param {number} id
 * @returns {Promise<object>} instancia Proveedor (lanza 404 si no existe; no exige activo)
 */
async function obtenerProveedorPorId(id) {
  const proveedor = await Proveedor.findById(id);
  if (!proveedor) {
    throw new AppError('PROVEEDOR_NO_ENCONTRADO', 'no existe el proveedor ' + id, 404, { id: id });
  }
  return proveedor;
}

module.exports = {
  asignarProveedor: asignarProveedor,
  obtenerProveedorActivoOFallar: obtenerProveedorActivoOFallar,
  proveedoresDeProductos: proveedoresDeProductos,
  listarProveedoresDeProducto: listarProveedoresDeProducto,
  guardarProveedorDeProducto: guardarProveedorDeProducto,
  quitarProveedorDeProducto: quitarProveedorDeProducto,
  listarProductosDeProveedor: listarProductosDeProveedor
};
