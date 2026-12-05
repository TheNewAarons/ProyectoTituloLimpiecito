/**
 * RF-BOD-03 (pedido de Aarón): agregar productos a una orden de compra en BORRADOR.
 * El PATCH existente solo ajusta cantidades y quita líneas; esto agrega sin tocarlo.
 * - Misma validación que crear: cantidad entera > 0, costo CLP entero >= 0 u omitido, sin repetidos
 *   y producto con el proveedor de la orden asignado (RF-BOD-08: cualquiera de sus proveedores).
 * - Si el producto ya está en la orden, suma la cantidad (y completa el costo si faltaba).
 * - Audita EDITAR con los items antes y después.
 */

const db = require('../../database/database');
const AppError = require('../../libs/app-error');
const { auditar } = require('../auditoria');
const Orden_compra = require('../../modelos/sistema_bodega/Orden_compra');
const Orden_compra_item = require('../../modelos/sistema_bodega/Orden_compra_item');
const { validarProductosConProveedor, obtenerConDetalle } = require('./ordenesCompra');

const MAX_ITEMS = 100;

/**
 * @param {*} items cuerpo.items
 * @returns {{producto_id:number, cantidad:number, costo_unitario:(number|null)}[]}
 */
function validarItems(items) {
  if (!Array.isArray(items) || items.length === 0) {
    throw new AppError('ORDEN_SIN_ITEMS', 'indique al menos un producto para agregar', 400);
  }
  if (items.length > MAX_ITEMS) throw new AppError('CAMPO_INVALIDO', 'demasiados productos', 400);
  const vistos = {};
  return items.map(function (item) {
    const productoId = Number(item && item.producto_id);
    if (!Number.isInteger(productoId) || productoId <= 0) {
      throw new AppError('CAMPO_INVALIDO', 'producto_id invalido', 400, { producto_id: item && item.producto_id });
    }
    if (vistos[productoId]) throw new AppError('PRODUCTO_DUPLICADO', 'el producto esta repetido', 400, { producto_id: productoId });
    vistos[productoId] = true;
    const cantidad = Number(item.cantidad);
    if (!Number.isInteger(cantidad) || cantidad <= 0) {
      throw new AppError('CANTIDAD_INVALIDA', 'cantidad debe ser un entero mayor a 0', 400, { producto_id: productoId });
    }
    const vacio = item.costo_unitario === undefined || item.costo_unitario === null || item.costo_unitario === '';
    const costo = vacio ? null : Number(item.costo_unitario);
    if (costo !== null && (!Number.isInteger(costo) || costo < 0)) {
      throw new AppError('CAMPO_INVALIDO', 'costo_unitario debe ser un entero CLP mayor o igual a 0', 400, { producto_id: productoId });
    }
    return { producto_id: productoId, cantidad: cantidad, costo_unitario: costo };
  });
}

/**
 * @param {number} id orden de compra
 * @param {{producto_id:number, cantidad:number, costo_unitario:(number|null)}[]} items ya validados
 * @param {{usuario:{id:number, contexto:string}, ip?:string}} contexto
 */
async function agregarItems(id, items, contexto) {
  return db.sequelize.transaction(async function (t) {
    // Bloquea la orden para que dos ediciones simultáneas no pisen las cantidades.
    const fila = await Orden_compra.findById(id, { transaction: t, lock: t.LOCK.UPDATE });
    if (!fila) throw new AppError('ORDEN_NO_ENCONTRADA', 'no existe la orden de compra ' + id, 404, { id: id });
    if (fila.estado !== 'BORRADOR') {
      throw new AppError('ORDEN_NO_EDITABLE', 'solo se puede editar una orden en BORRADOR', 409, { estado: fila.estado });
    }
    const orden = await obtenerConDetalle(id, t);
    const antes = { estado: orden.estado, items: orden.items.map(function (i) { return i.get({ plain: true, clone: true }); }) };

    await validarProductosConProveedor(items, orden.proveedor_id, t, t.LOCK.SHARE);

    for (const nuevo of items) {
      const existente = orden.items.filter(function (i) { return i.producto_id === nuevo.producto_id; })[0];
      if (existente) {
        const cambios = { cantidad: Number(existente.cantidad) + nuevo.cantidad };
        if (existente.costo_unitario === null && nuevo.costo_unitario !== null) cambios.costo_unitario = nuevo.costo_unitario;
        await existente.update(cambios, { transaction: t });
      } else {
        await Orden_compra_item.create(Object.assign({ orden_id: orden.id }, nuevo), { transaction: t });
      }
    }

    const actualizada = await obtenerConDetalle(id, t);
    await auditar({
      transaction: t,
      usuario: contexto.usuario,
      entidad: 'ordenes_compra',
      entidad_id: id,
      accion: 'EDITAR',
      antes: antes,
      despues: { estado: actualizada.estado, items: actualizada.items.map(function (i) { return i.get({ plain: true, clone: true }); }) },
      motivo: 'Productos agregados al borrador',
      ip: contexto.ip
    });
    return actualizada;
  });
}

module.exports = { agregarItems, validarItems };
