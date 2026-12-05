/**
 * RF-BOD-03 — Edición y envío de órdenes de compra. No implementa (depende de otra tarea en
 * curso de otro integrante): generación `/desde-lista`.
 */

const db = require('../../database/database');
const Orden_compra = require('../../modelos/sistema_bodega/Orden_compra');
const Orden_compra_item = require('../../modelos/sistema_bodega/Orden_compra_item');
const Proveedor = require('../../modelos/sistema_bodega/Proveedor');
const Producto = require('../../modelos/sistema_base/Producto');
const { proveedoresDeProductos } = require('./proveedorProducto');
const AppError = require('../../libs/app-error');
const { auditar } = require('../auditoria');
const { enviarCorreoOrdenCompra } = require('./correoOrdenCompra');

const ESTADOS_NO_ENVIABLES = ['ANULADA', 'RECIBIDA', 'RECIBIDA_PARCIAL'];

/**
 * @param {number} id
 * @param {object} [transaction]
 * @param {*} [lock] p.ej. `t.LOCK.UPDATE` (ver services/caja/cierre.js para el mismo patrón)
 * @returns {Promise<object>} instancia Orden_compra con proveedor e items (lanza 404 si no existe)
 */
async function obtenerConDetalle(id, transaction, lock) {
  const opciones = {
    include: [
      { model: Proveedor, as: 'proveedor' },
      { model: Orden_compra_item, as: 'items' }
    ],
    transaction: transaction
  };
  if (lock) opciones.lock = lock;
  const orden = await Orden_compra.findById(id, opciones);
  if (!orden) {
    throw new AppError('ORDEN_NO_ENCONTRADA', 'no existe la orden de compra ' + id, 404, { id: id });
  }
  return orden;
}

/**
 * GET /ordenes-compra/:id
 * @param {number} id
 */
async function obtener(id) {
  return obtenerConDetalle(id, undefined);
}

/**
 * PATCH /ordenes-compra/:id — solo en BORRADOR. body: { items: [{id, cantidad}], eliminar: [itemId,...] }
 * @param {number} id
 * @param {{items?: {id: number, cantidad: number}[], eliminar?: number[]}} cambios
 * @param {{usuario: {id: number, contexto: string}, ip?: string}} contexto
 */
async function actualizar(id, cambios, contexto) {
  const c = cambios || {};
  const ajustes = Array.isArray(c.items) ? c.items : [];
  const aEliminar = Array.isArray(c.eliminar) ? c.eliminar.map(Number) : [];

  ajustes.forEach(function (item) {
    if (!Number.isInteger(item.cantidad) || item.cantidad <= 0) {
      throw new AppError('CANTIDAD_INVALIDA', 'cantidad debe ser un entero mayor a 0', 400, { id: item.id });
    }
  });

  return db.sequelize.transaction(async function (t) {
    const orden = await obtenerConDetalle(id, t);
    if (orden.estado !== 'BORRADOR') {
      throw new AppError('ORDEN_NO_EDITABLE', 'solo se puede editar una orden en BORRADOR', 409, { estado: orden.estado });
    }
    const antes = { estado: orden.estado, items: orden.items.map(function (i) { return i.get({ plain: true, clone: true }); }) };

    for (const item of orden.items) {
      const ajuste = ajustes.filter(function (a) { return Number(a.id) === item.id; })[0];
      if (ajuste) await item.update({ cantidad: ajuste.cantidad }, { transaction: t });
    }
    if (aEliminar.length) {
      await Orden_compra_item.destroy({ where: { id: aEliminar, orden_id: orden.id }, transaction: t });
    }

    const itemsRestantes = await Orden_compra_item.count({ where: { orden_id: orden.id }, transaction: t });
    if (itemsRestantes === 0) {
      throw new AppError('ORDEN_SIN_ITEMS', 'la orden no puede quedar sin items', 409);
    }

    const ordenActualizada = await obtenerConDetalle(id, t);
    await auditar({
      transaction: t,
      usuario: contexto.usuario,
      entidad: 'ordenes_compra',
      entidad_id: id,
      accion: 'EDITAR',
      antes: antes,
      despues: { estado: ordenActualizada.estado, items: ordenActualizada.items.map(function (i) { return i.get({ plain: true }); }) },
      ip: contexto.ip
    });
    return ordenActualizada;
  });
}

/**
 * Auditoría best-effort de un intento de envío fallido (transacción propia, sin tocar el estado
 * de la orden). Si esta auditoría falla, NUNCA oculta el AppError de envío original: solo se
 * registra en log y se descarta.
 * @param {number} id
 * @param {{usuario: {id: number, contexto: string}, ip?: string}} contexto
 * @param {Error} errorOriginal
 */
async function registrarIntentoFallido(id, contexto, errorOriginal) {
  try {
    await db.sequelize.transaction(function (t) {
      return auditar({
        transaction: t,
        usuario: contexto.usuario,
        entidad: 'ordenes_compra',
        entidad_id: id,
        accion: 'ENVIAR_FALLIDO',
        antes: null,
        despues: null,
        motivo: errorOriginal && errorOriginal.code ? String(errorOriginal.code) : 'ENVIO_FALLIDO',
        ip: contexto.ip
      });
    });
  } catch (errorAuditoria) {
    // eslint-disable-next-line no-console
    console.error(
      '[RF-BOD-03] no se pudo auditar ENVIAR_FALLIDO de la orden ' + id,
      { ordenId: id, auditoriaError: errorAuditoria && errorAuditoria.message }
    );
  }
}

/**
 * Valida que el proveedor de la orden sea uno de los proveedores del producto (spec regla 3, RF-BOD-08).
 * @param {object[]} items instancias Orden_compra_item (con `producto_id`)
 * @param {number} proveedorId id del proveedor de la orden
 * @param {object} [transaction]
 * @param {*} [lock] p.ej. `t.LOCK.SHARE`
 * @throws {AppError} PRODUCTO_SIN_PROVEEDOR (409) con `details.productos`
 */
async function validarProductosConProveedor(items, proveedorId, transaction, lock) {
  const productoIds = items.map(function (i) { return i.producto_id; });
  const opciones = { where: { id: productoIds }, transaction: transaction };
  if (lock) opciones.lock = lock;
  const productos = await Producto.findAll(opciones);
  const productosPorId = productos.reduce(function (m, p) { m[p.id] = p; return m; }, {});
  const proveedores = await proveedoresDeProductos(productos, { transaction: transaction, lock: lock });
  const sinProveedor = [];
  items.forEach(function (item) {
    const producto = productosPorId[item.producto_id];
    const valido = !!producto && (producto.proveedor_id === proveedorId ||
      proveedores[producto.id].some(function (r) { return r.proveedor_id === proveedorId; }));
    if (!valido) {
      sinProveedor.push({ id: item.producto_id, nombre: producto ? producto.nombre : null });
    }
  });
  if (sinProveedor.length > 0) {
    throw new AppError('PRODUCTO_SIN_PROVEEDOR', 'hay productos sin el proveedor de la orden asignado', 409, { productos: sinProveedor });
  }
  return productos.reduce(function (m, p) { m[p.id] = p.nombre; return m; }, {});
}

/**
 * POST /ordenes-compra/:id/enviar — envía la orden por correo al proveedor. El correo se envía
 * ANTES de confirmar el estado en BD (no se mantiene la transacción abierta durante el SMTP);
 * el estado solo pasa a ENVIADA si `sendMail` tuvo éxito. Permite reenviar una orden ya ENVIADA
 * (spec regla 6): en ese caso se audita 'REENVIAR' en vez de 'ENVIAR'.
 * @param {number} id
 * @param {{usuario: {id: number, contexto: string}, ip?: string, transporte?: object}} contexto
 */
async function enviar(id, contexto) {
  const orden = await obtenerConDetalle(id, undefined);

  if (ESTADOS_NO_ENVIABLES.indexOf(orden.estado) !== -1) {
    throw new AppError('ORDEN_NO_ENVIABLE', 'la orden no se puede enviar en estado ' + orden.estado, 409, { estado: orden.estado });
  }
  if (!orden.proveedor || orden.proveedor.activo !== 1) {
    throw new AppError('PROVEEDOR_INACTIVO', 'el proveedor de la orden esta inactivo', 409);
  }
  if (!orden.proveedor.email) {
    throw new AppError('PROVEEDOR_SIN_EMAIL', 'el proveedor no tiene email registrado', 400);
  }
  if (!orden.items || orden.items.length === 0) {
    throw new AppError('ORDEN_SIN_ITEMS', 'la orden no tiene items, no se puede enviar', 409);
  }
  // Bloqueo (spec regla 3): todo item debe apuntar a un producto con el mismo proveedor de la orden.
  const nombresProducto = await validarProductosConProveedor(orden.items, orden.proveedor_id);

  const emailDestino = orden.proveedor.email;
  const accion = orden.estado === 'ENVIADA' ? 'REENVIAR' : 'ENVIAR';

  try {
    await enviarCorreoOrdenCompra(orden, emailDestino, contexto.transporte, nombresProducto);
  } catch (errorEnvio) {
    await registrarIntentoFallido(id, contexto, errorEnvio);
    throw errorEnvio;
  }

  return db.sequelize.transaction(async function (t) {
    // Se relee con lock por si el estado cambió mientras se esperaba el SMTP (el correo ya salió).
    const ordenFresca = await obtenerConDetalle(id, t, t.LOCK.UPDATE);
    if (ESTADOS_NO_ENVIABLES.indexOf(ordenFresca.estado) !== -1) {
      // eslint-disable-next-line no-console
      console.error(
        '[RF-BOD-03] la orden ' + id + ' cambio a ' + ordenFresca.estado + ' mientras se enviaba el correo; ' +
          'el correo ya fue enviado a ' + emailDestino + ' pero no se marca ENVIADA',
        { ordenId: id, estado: ordenFresca.estado }
      );
      throw new AppError('ORDEN_NO_ENVIABLE', 'la orden cambio de estado mientras se enviaba el correo', 409, { estado: ordenFresca.estado });
    }
    try {
      await validarProductosConProveedor(ordenFresca.items, ordenFresca.proveedor_id, t, t.LOCK.SHARE);
    } catch (errorValidacion) {
      // eslint-disable-next-line no-console
      console.error(
        '[RF-BOD-03] la orden ' + id + ' perdio la asignacion proveedor-producto mientras se enviaba el correo; ' +
          'el correo ya fue enviado a ' + emailDestino + ' pero no se marca ENVIADA',
        { ordenId: id }
      );
      throw errorValidacion;
    }

    const antes = ordenFresca.get({ plain: true, clone: true });
    await ordenFresca.update(
      { estado: 'ENVIADA', enviada_at: new Date(), enviada_a_email: emailDestino },
      { transaction: t }
    );
    await auditar({
      transaction: t,
      usuario: contexto.usuario,
      entidad: 'ordenes_compra',
      entidad_id: id,
      accion: accion,
      antes: antes,
      despues: ordenFresca,
      ip: contexto.ip
    });
    return ordenFresca;
  });
}

/**
 * POST /ordenes-compra — OC manual en BORRADOR, sin depender de la lista de compra por stock.
 * body: { proveedor_id, items: [{ producto_id, cantidad, costo_unitario? }] }. Cada producto debe
 * tener asignado el proveedor de la orden (misma regla que enviar()).
 * @param {{proveedor_id: number, items: {producto_id: number, cantidad: number, costo_unitario?: number}[]}} datos
 * @param {{usuario: {id: number, contexto: string}, ip?: string}} contexto
 * @returns {Promise<object>} orden creada con proveedor e items
 */
async function crear(datos, contexto) {
  const d = datos || {};
  const proveedorId = Number(d.proveedor_id);
  if (!Number.isInteger(proveedorId) || proveedorId <= 0) {
    throw new AppError('CAMPO_INVALIDO', 'proveedor_id es obligatorio', 400, { proveedor_id: d.proveedor_id });
  }
  if (!Array.isArray(d.items) || d.items.length === 0) {
    throw new AppError('ORDEN_SIN_ITEMS', 'la orden debe tener al menos un producto', 400);
  }
  const vistos = {};
  const items = d.items.map(function (item) {
    const productoId = Number(item && item.producto_id);
    if (!Number.isInteger(productoId) || productoId <= 0) {
      throw new AppError('CAMPO_INVALIDO', 'producto_id invalido', 400, { producto_id: item && item.producto_id });
    }
    const costo = item.costo_unitario === undefined || item.costo_unitario === null || item.costo_unitario === '' ? null : Number(item.costo_unitario);
    if (vistos[productoId]) {
      throw new AppError('PRODUCTO_DUPLICADO', 'el producto esta repetido en la orden', 400, { producto_id: productoId });
    }
    vistos[productoId] = true;
    if (!Number.isInteger(item.cantidad) || item.cantidad <= 0) {
      throw new AppError('CANTIDAD_INVALIDA', 'cantidad debe ser un entero mayor a 0', 400, { producto_id: productoId });
    }
    if (costo !== null && (!Number.isInteger(costo) || costo < 0)) {
      throw new AppError('CAMPO_INVALIDO', 'costo_unitario debe ser un entero CLP mayor o igual a 0', 400, { producto_id: productoId });
    }
    return { producto_id: productoId, cantidad: item.cantidad, costo_unitario: costo };
  });

  return db.sequelize.transaction(async function (t) {
    const proveedor = await Proveedor.findById(proveedorId, { transaction: t, lock: t.LOCK.SHARE });
    if (!proveedor) {
      throw new AppError('PROVEEDOR_NO_ENCONTRADO', 'no existe el proveedor ' + proveedorId, 404, { id: proveedorId });
    }
    if (Number(proveedor.activo) !== 1) {
      throw new AppError('PROVEEDOR_INACTIVO', 'el proveedor esta inactivo', 409, { id: proveedorId });
    }
    await validarProductosConProveedor(items, proveedorId, t, t.LOCK.SHARE);

    const orden = await Orden_compra.create({
      proveedor_id: proveedorId,
      estado: 'BORRADOR',
      created_by: contexto.usuario.contexto === 'usuarios' ? contexto.usuario.id : null
    }, { transaction: t });
    for (const item of items) {
      await Orden_compra_item.create(Object.assign({ orden_id: orden.id }, item), { transaction: t });
    }
    await auditar({
      transaction: t,
      usuario: contexto.usuario,
      entidad: 'ordenes_compra',
      entidad_id: orden.id,
      accion: 'CREAR',
      motivo: 'MANUAL',
      antes: null,
      despues: { orden: orden.get({ plain: true }), items: items },
      ip: contexto.ip
    });
    return obtenerConDetalle(orden.id, t);
  });
}

module.exports = {
  crear: crear,
  obtener: obtener,
  actualizar: actualizar,
  enviar: enviar
};
// Pedido de Aarón: agregar productos a un borrador reutiliza la misma validación proveedor-producto.
module.exports.validarProductosConProveedor = validarProductosConProveedor;
module.exports.obtenerConDetalle = obtenerConDetalle;
