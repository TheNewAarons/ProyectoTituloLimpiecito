/**
 * RF-BOD-10 — Artículos con tallas o tamaños. Cada talla es una fila de `productos` (modelo_id, talla)
 * con su propio stock y precio; el nombre del producto es '<artículo> - <talla>'.
 */

const { Op } = require('sequelize');
const db = require('../../database/database');
const Producto = require('../../modelos/sistema_base/Producto');
const Producto_modelo = require('../../modelos/sistema_bodega/Producto_modelo');
const Producto_proveedor = require('../../modelos/sistema_bodega/Producto_proveedor');
const AppError = require('../../libs/app-error');
const { auditar } = require('../auditoria');
const { ESTADO, LARGO, entero, texto, categoria } = require('./productos');
const { obtenerProveedorActivoOFallar } = require('./proveedorProducto');
const kardex = require('./kardex');
const { TIPOS_MOVIMIENTO } = require('./constantes');

const MAX_TALLAS = 50;
const ATRIBUTOS_MODELO = ['id', 'nombre', 'descripcion', 'categoria'];

function campoInvalido(campo, mensaje) {
  return new AppError('CAMPO_INVALIDO', mensaje, 400, { campo: campo });
}

/**
 * @param {string} nombreModelo
 * @param {string} talla
 * @returns {string} nombre del producto de esa talla
 */
function nombreTalla(nombreModelo, talla) {
  const nombre = nombreModelo + ' - ' + talla;
  if (nombre.length > LARGO.nombre) throw campoInvalido('nombre', 'el nombre con la talla excede ' + LARGO.nombre + ' caracteres');
  return nombre;
}

/** Comparación como la de MySQL (utf8mb4_unicode_ci): sin distinguir mayúsculas. */
function clave(talla) {
  return String(talla).toLowerCase();
}

function datosTalla(item) {
  const i = item || {};
  return {
    talla: texto('talla', i.talla, true),
    stock: i.stock === undefined || i.stock === null ? 0 : entero('stock', i.stock, 0),
    precio: entero('precio', i.precio, 0)
  };
}

function proveedorOpcional(valor) {
  return valor === undefined || valor === null ? null : entero('proveedor_id', valor, 1);
}

function sinExcluidos(filas, excluidos) {
  return filas.filter(function (f) { return (excluidos || []).indexOf(f.id) === -1; });
}

async function verificarNombresLibres(nombres, t, idsPropios) {
  const existentes = sinExcluidos(await Producto.findAll({
    where: { nombre: { [Op.in]: nombres }, estado: { [Op.ne]: ESTADO.borrado } },
    attributes: ['id', 'nombre'],
    transaction: t
  }), idsPropios);
  if (existentes.length) {
    throw new AppError('PRODUCTO_DUPLICADO', 'ya existe el producto ' + existentes[0].nombre, 409, { nombre: existentes[0].nombre, id: existentes[0].id });
  }
}

/** El artículo no puede llamarse como un producto vigente ni como otro artículo con tallas vigentes. */
async function verificarNombreModelo(nombre, t, idsPropios, modeloPropio) {
  const duplicado = new AppError('MODELO_DUPLICADO', 'ya existe un producto o artículo llamado ' + nombre, 409, { nombre: nombre });
  const vigente = { [Op.ne]: ESTADO.borrado };
  const productos = await Producto.findAll({ where: { nombre: nombre, estado: vigente }, attributes: ['id'], transaction: t });
  if (sinExcluidos(productos, idsPropios).length) throw duplicado;
  const modelos = sinExcluidos(await Producto_modelo.findAll({ where: { nombre: nombre }, attributes: ['id'], transaction: t }), [modeloPropio]);
  if (!modelos.length) return;
  const tallas = await Producto.findAll({
    where: { modelo_id: modelos.map(function (m) { return m.id; }), estado: vigente },
    attributes: ['id'],
    transaction: t
  });
  if (tallas.length) throw duplicado;
}

function auditarCreacion(ctx, t, entidad, instancia) {
  return auditar({ transaction: t, usuario: ctx.usuario, entidad: entidad, entidad_id: instancia.id, accion: 'CREAR', antes: null, despues: instancia, ip: ctx.ip });
}

async function crearProductoTalla(modelo, datos, proveedorId, ctx, t) {
  const producto = await Producto.create({
    nombre: nombreTalla(modelo.nombre, datos.talla),
    descripcion: modelo.descripcion,
    categoria: modelo.categoria,
    estado: ESTADO.activo,
    stock: datos.stock,
    precio: datos.precio,
    modelo_id: modelo.id,
    talla: datos.talla,
    proveedor_id: proveedorId
  }, { transaction: t });
  if (proveedorId) {
    await Producto_proveedor.create({ producto_id: producto.id, proveedor_id: proveedorId, activo: 1 }, { transaction: t });
  }
  await auditarCreacion(ctx, t, 'productos', producto);
  return producto;
}

async function modeloOFallar(id, opciones) {
  const modelo = await Producto_modelo.findById(id, opciones);
  if (!modelo) throw new AppError('MODELO_NO_EXISTE', 'el artículo no existe', 404, { id: id });
  return modelo;
}

function tallasVigentes(modeloId, transaction) {
  return Producto.findAll({
    where: { modelo_id: modeloId, estado: { [Op.ne]: ESTADO.borrado } },
    order: [['id', 'ASC']],
    raw: true,
    transaction: transaction
  });
}

function validarCantidad(campo, lista) {
  if (!Array.isArray(lista) || lista.length < 1 || lista.length > MAX_TALLAS) {
    throw campoInvalido(campo, campo + ' debe tener entre 1 y ' + MAX_TALLAS + ' elementos');
  }
}

function verificarTallasDistintas(items) {
  const claves = items.map(function (x) { return clave(x.talla); });
  const repetida = items.find(function (x, i) { return claves.indexOf(claves[i]) !== i; });
  if (repetida) throw new AppError('TALLA_DUPLICADA', 'la talla ' + repetida.talla + ' está repetida', 400, { talla: repetida.talla });
}

function copia(instancia) {
  // En Sequelize v4 get({ plain: true }) comparte los dataValues que update() modifica.
  return Object.assign({}, instancia.get({ plain: true }));
}

/** Actualiza y audita EDITAR con antes y después. */
async function editarAuditado(instancia, cambios, entidad, ctx, t) {
  const antes = copia(instancia);
  await instancia.update(cambios, { transaction: t });
  await auditar({ transaction: t, usuario: ctx.usuario, entidad: entidad, entidad_id: instancia.id, accion: 'EDITAR', antes: antes, despues: instancia, ip: ctx.ip });
}

/** @returns {Promise<{id: number, nombre: string, descripcion: string, categoria: string}[]>} */
function listar() {
  return Producto_modelo.findAll({ attributes: ATRIBUTOS_MODELO, order: [['nombre', 'ASC']], raw: true });
}

/**
 * @param {number} id
 * @returns {Promise<{id: number, nombre: string, descripcion: string, categoria: string, tallas: object[]}>}
 */
async function obtener(id) {
  const modelo = await modeloOFallar(id);
  return {
    id: modelo.id,
    nombre: modelo.nombre,
    descripcion: modelo.descripcion,
    categoria: modelo.categoria,
    tallas: await tallasVigentes(modelo.id)
  };
}

/** Crea el artículo y un producto por talla; todo o nada. */
async function crear(body, ctx) {
  const b = body || {};
  const datos = {
    nombre: texto('nombre', b.nombre, true),
    descripcion: texto('descripcion', b.descripcion, false) || null,
    categoria: categoria(b.categoria)
  };
  validarCantidad('tallas', b.tallas);
  const tallas = b.tallas.map(datosTalla);
  verificarTallasDistintas(tallas);
  const proveedorId = proveedorOpcional(b.proveedor_id);
  const nombres = tallas.map(function (x) { return nombreTalla(datos.nombre, x.talla); });

  const id = await db.sequelize.transaction(async function (t) {
    if (proveedorId) await obtenerProveedorActivoOFallar(proveedorId, t);
    await verificarNombresLibres(nombres, t);
    await verificarNombreModelo(datos.nombre, t);
    const modelo = await Producto_modelo.create(datos, { transaction: t });
    await auditarCreacion(ctx, t, 'producto_modelos', modelo);
    for (const talla of tallas) await crearProductoTalla(modelo, talla, proveedorId, ctx, t);
    return modelo.id;
  });
  return obtener(id);
}

/** Agrega una talla a un artículo existente. */
async function agregarTalla(id, body, ctx) {
  const datos = datosTalla(body);
  const proveedorId = proveedorOpcional(body && body.proveedor_id);
  return db.sequelize.transaction(async function (t) {
    const modelo = await modeloOFallar(id, { transaction: t, lock: t.LOCK.UPDATE });
    const actuales = await tallasVigentes(modelo.id, t);
    if (actuales.some(function (p) { return clave(p.talla) === clave(datos.talla); })) {
      throw new AppError('TALLA_DUPLICADA', 'la talla ' + datos.talla + ' ya existe', 409, { talla: datos.talla });
    }
    if (proveedorId) await obtenerProveedorActivoOFallar(proveedorId, t);
    await verificarNombresLibres([nombreTalla(modelo.nombre, datos.talla)], t);
    const producto = await crearProductoTalla(modelo, datos, proveedorId, ctx, t);
    return producto.get({ plain: true });
  });
}

/** Reparto: el stock del producto original se distribuye entre las tallas; la suma debe ser exacta. */
function verificarReparto(producto, quedan, nuevas) {
  const actual = Number(producto.stock);
  const repartido = nuevas.reduce(function (suma, x) { return suma + x.stock; }, quedan);
  if (repartido !== actual) {
    throw new AppError('STOCK_NO_CUADRA', 'las tallas suman ' + repartido + ' y el stock actual es ' + actual + '; deben ser iguales', 409, { stock: actual, repartido: repartido });
  }
}

/** Mueve unidades por kardex (salida del original, entrada a la talla) al mismo costo. */
async function traspasar(origen, destino, cantidad, ctx, t) {
  if (!cantidad) return;
  const comun = { transaction: t, tipo: TIPOS_MOVIMIENTO.AJUSTE, motivo: 'Reparto de stock por tallas', usuario: ctx.usuario };
  const salida = await kardex.registrar(Object.assign({ producto: origen, cantidad: -cantidad }, comun));
  await kardex.registrar(Object.assign({ producto: destino, cantidad: cantidad, costoUnitario: salida.costo_unitario }, comun));
}

/**
 * Convierte productos existentes en tallas de un artículo nuevo: conservan id e historial.
 * Con un solo producto admite reparto: productos[0].stock (lo que conserva) y `nuevas` tallas.
 */
async function agrupar(body, ctx) {
  const b = body || {};
  const nombre = texto('nombre', b.nombre, true);
  const descripcion = texto('descripcion', b.descripcion, false) || null;
  validarCantidad('productos', b.productos);
  const items = b.productos.map(function (item) {
    const i = item || {};
    const limpio = { producto_id: entero('producto_id', i.producto_id, 1), talla: texto('talla', i.talla, true) };
    if (i.stock !== undefined && i.stock !== null) limpio.stock = entero('stock', i.stock, 0);
    return limpio;
  }).sort(function (x, y) { return x.producto_id - y.producto_id; });
  const ids = items.map(function (x) { return x.producto_id; });
  if (ids.some(function (id, i) { return ids.indexOf(id) !== i; })) throw campoInvalido('productos', 'hay productos repetidos');
  if (b.nuevas !== undefined) validarCantidad('nuevas', [null].concat(b.nuevas)); // el original cuenta como talla
  const nuevas = (b.nuevas || []).map(datosTalla);
  const reparto = nuevas.length > 0 || items.some(function (x) { return x.stock !== undefined; });
  if (reparto && (items.length !== 1 || items[0].stock === undefined)) {
    throw campoInvalido('productos', 'repartir stock requiere un solo producto con su stock');
  }
  const proveedorId = proveedorOpcional(b.proveedor_id);
  const todas = items.concat(nuevas);
  verificarTallasDistintas(todas);
  const nombres = todas.map(function (x) { return nombreTalla(nombre, x.talla); });

  const id = await db.sequelize.transaction(async function (t) {
    const filas = [];
    for (const item of items) {
      const p = await Producto.findById(item.producto_id, { transaction: t, lock: t.LOCK.UPDATE });
      if (!p || Number(p.estado) === ESTADO.borrado) {
        throw new AppError('PRODUCTO_NO_EXISTE', 'el producto no existe', 404, { id: item.producto_id });
      }
      if (p.modelo_id) throw new AppError('PRODUCTO_YA_AGRUPADO', p.nombre + ' ya pertenece a un artículo', 409, { id: p.id });
      filas.push(p);
    }
    const categorias = filas.map(function (p) { return p.categoria || 'INSUMO'; });
    if (categorias.some(function (c) { return c !== categorias[0]; })) {
      throw new AppError('CATEGORIA_DISTINTA', 'los productos deben ser de la misma categoría', 409, {});
    }
    if (reparto) verificarReparto(filas[0], items[0].stock, nuevas);
    if (proveedorId && nuevas.length) await obtenerProveedorActivoOFallar(proveedorId, t);
    await verificarNombresLibres(nombres, t, ids);
    await verificarNombreModelo(nombre, t, ids);
    const modelo = await Producto_modelo.create({ nombre: nombre, descripcion: descripcion, categoria: categorias[0] }, { transaction: t });
    await auditarCreacion(ctx, t, 'producto_modelos', modelo);
    for (let i = 0; i < filas.length; i++) {
      await editarAuditado(filas[i], { modelo_id: modelo.id, talla: items[i].talla, nombre: nombres[i] }, 'productos', ctx, t);
    }
    for (const talla of nuevas) {
      const producto = await crearProductoTalla(modelo, Object.assign({}, talla, { stock: 0 }), proveedorId, ctx, t);
      await traspasar(filas[0], producto, talla.stock, ctx, t);
    }
    return modelo.id;
  });
  return obtener(id);
}

/** Edita el artículo y propaga solo lo que cambió a sus tallas vigentes (incluidas las inactivas). */
async function editar(id, body, ctx) {
  const b = body || {};
  const cambios = {};
  if (b.nombre !== undefined) cambios.nombre = texto('nombre', b.nombre, true);
  if (b.descripcion !== undefined) cambios.descripcion = texto('descripcion', b.descripcion, false);
  if (b.categoria !== undefined) cambios.categoria = categoria(b.categoria);
  if (!Object.keys(cambios).length) {
    throw new AppError('SIN_CAMBIOS', 'no se envio ningun campo editable (nombre, descripcion, categoria)', 400);
  }

  await db.sequelize.transaction(async function (t) {
    const modelo = await modeloOFallar(id, { transaction: t, lock: t.LOCK.UPDATE });
    // La pantalla reenvía todos los campos: propagar uno sin cambio pisaría el dato propio de cada talla.
    Object.keys(cambios).forEach(function (k) {
      if ((cambios[k] || null) === (modelo[k] || null)) delete cambios[k];
    });
    if (!Object.keys(cambios).length) return;
    const tallas = await Producto.findAll({
      where: { modelo_id: modelo.id, estado: { [Op.ne]: ESTADO.borrado } },
      order: [['id', 'ASC']],
      transaction: t,
      lock: t.LOCK.UPDATE
    });
    if (cambios.nombre !== undefined) {
      const ids = tallas.map(function (p) { return p.id; });
      await verificarNombresLibres(tallas.map(function (p) { return nombreTalla(cambios.nombre, p.talla); }), t, ids);
      await verificarNombreModelo(cambios.nombre, t, ids, modelo.id);
    }
    await editarAuditado(modelo, cambios, 'producto_modelos', ctx, t);
    for (const p of tallas) {
      const propios = Object.assign({}, cambios);
      if (propios.nombre !== undefined) propios.nombre = nombreTalla(propios.nombre, p.talla);
      await editarAuditado(p, propios, 'productos', ctx, t);
    }
  });
  return obtener(id);
}

/** Saca una talla del artículo; el producto conserva nombre, stock y precio. */
async function quitarTalla(id, productoId, ctx) {
  return db.sequelize.transaction(async function (t) {
    const modelo = await modeloOFallar(id, { transaction: t, lock: t.LOCK.UPDATE });
    const p = await Producto.findById(productoId, { transaction: t, lock: t.LOCK.UPDATE });
    if (!p || Number(p.estado) === ESTADO.borrado || p.modelo_id !== modelo.id) {
      throw new AppError('PRODUCTO_NO_EXISTE', 'el producto no es una talla de este artículo', 404, { id: productoId });
    }
    await editarAuditado(p, { modelo_id: null, talla: null }, 'productos', ctx, t);
    return p.get({ plain: true });
  });
}

module.exports = {
  nombreTalla: nombreTalla,
  listar: listar,
  obtener: obtener,
  crear: crear,
  agregarTalla: agregarTalla,
  agrupar: agrupar,
  editar: editar,
  quitarTalla: quitarTalla
};
