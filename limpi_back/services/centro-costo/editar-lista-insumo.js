/**
 * RNF-UX-01 (pedido del dueño, AUT-045): corregir una lista de insumos En Espera sin borrarla entera.
 *
 * Recibe la lista completa como debe quedar ([{ productoId, cantidad }]) y, en una transacción:
 *  - mueve el stock solo por la diferencia de cada producto (kardex: SALIDA_SOLICITUD si se pide más,
 *    REVERSA si se pide menos o se quita), validando que alcance el stock;
 *  - actualiza las líneas que siguen, crea las nuevas y quita las eliminadas (mismo criterio que
 *    "Eliminar Lista" legacy: la línea se borra, el rastro queda en el kardex y en la auditoría);
 *  - recalcula el total de la lista y audita EDITAR con la lista antes y después.
 * Solo listas En Espera (estado 0) de un centro abierto: una lista aprobada no se toca.
 */

const db = require('../../database/database');
const AppError = require('../../libs/app-error');
const { auditar } = require('../auditoria');
const kardex = require('../bodega/kardex');
const { TIPOS_MOVIMIENTO: M } = require('../bodega/constantes');
const Lista_insumo = require('../../modelos/sistema_base/Lista_insumo');
const Linea_insumo = require('../../modelos/sistema_base/Linea_insumo');
const Producto = require('../../modelos/sistema_base/Producto');
const CentroCosto = require('../../modelos/sistema_base/Centro_costo');

const MAX_LINEAS = 200;
const MAX_CANTIDAD = 100000;

const plano = (x) => (x && x.get ? x.get({ plain: true, clone: true }) : x);

/**
 * Valida y normaliza el cuerpo: lista no vacía, productos sin repetir, cantidades enteras > 0.
 * @returns {{productoId:number, cantidad:number}[]}
 */
function validarLineas(lineas) {
  if (!Array.isArray(lineas) || lineas.length === 0) {
    throw new AppError('VALIDATION_ERROR', 'la lista debe tener al menos un producto (para dejarla vacía, elimínela)', 400, { campo: 'lineas' });
  }
  if (lineas.length > MAX_LINEAS) throw new AppError('VALIDATION_ERROR', 'demasiados productos', 400, { campo: 'lineas' });
  const vistos = {};
  return lineas.map(function (l, i) {
    const productoId = Number(l && l.productoId);
    const cantidad = Number(l && l.cantidad);
    if (!Number.isInteger(productoId) || productoId <= 0) {
      throw new AppError('VALIDATION_ERROR', 'producto inválido en la línea ' + (i + 1), 400, { campo: 'productoId', linea: i });
    }
    if (!Number.isInteger(cantidad) || cantidad <= 0 || cantidad > MAX_CANTIDAD) {
      throw new AppError('VALIDATION_ERROR', 'la cantidad debe ser un entero mayor que 0 (línea ' + (i + 1) + ')', 400, { campo: 'cantidad', linea: i });
    }
    if (vistos[productoId]) {
      throw new AppError('VALIDATION_ERROR', 'un producto aparece dos veces; sume las cantidades en una sola línea', 400, { campo: 'productoId', linea: i });
    }
    vistos[productoId] = true;
    return { productoId: productoId, cantidad: cantidad };
  });
}

/**
 * Diferencia por producto entre lo que había y lo que queda (positivo = se pide más).
 * @returns {Object<number, number>}
 */
function diferencias(antes, despues) {
  const d = {};
  antes.forEach(function (l) { d[l.productoId] = (d[l.productoId] || 0) - Number(l.cantidad); });
  despues.forEach(function (l) { d[l.productoId] = (d[l.productoId] || 0) + Number(l.cantidad); });
  return d;
}

/**
 * @param {number} id lista_insumos.id
 * @param {{productoId:number, cantidad:number}[]} lineasNuevas ya validadas
 * @param {{usuario:object, ip?:string, motivo?:string}} ctx
 */
async function editarListaInsumo(id, lineasNuevas, ctx) {
  const usuario = ctx.usuario;
  return db.sequelize.transaction(async (t) => {
    const lista = await Lista_insumo.findById(id, { transaction: t, lock: t.LOCK.UPDATE });
    if (!lista) throw new AppError('NOT_FOUND', 'la lista de insumos no existe', 404);
    if (Number(lista.estado) !== 0) {
      throw new AppError('LISTA_APROBADA', 'solo se puede editar una lista En Espera; esta ya fue aprobada', 409);
    }
    const centro = await CentroCosto.findById(lista.centroCostoId, { attributes: ['id', 'estado'], transaction: t });
    if (!centro || Number(centro.estado) !== 1) {
      throw new AppError('CENTRO_CERRADO', 'el centro de costo está cerrado', 409);
    }

    const lineasAntes = await Linea_insumo.findAll({ where: { listaInsumoId: id }, order: [['id', 'ASC']], transaction: t });
    const antes = Object.assign({}, plano(lista), { lineas: lineasAntes.map(plano) });

    const delta = diferencias(lineasAntes, lineasNuevas);
    // Bloqueo en orden id ASC (mismo criterio B10 que crear/eliminar lista) para evitar deadlocks.
    const ids = Object.keys(delta).map(Number).sort((a, b) => a - b);
    const filas = await Producto.findAll({ where: { id: ids }, transaction: t, lock: t.LOCK.UPDATE, order: [['id', 'ASC']] });
    const productos = {};
    filas.forEach((p) => { productos[p.id] = p; });
    // Todo producto con movimiento (incluso uno que se quita) debe existir, para no perder la devolución de stock.
    ids.forEach(function (pid) {
      if (delta[pid] && !productos[pid]) throw new AppError('NOT_FOUND', 'el producto ' + pid + ' no existe', 404, { productoId: pid });
    });
    lineasNuevas.forEach(function (l) {
      if (!productos[l.productoId]) throw new AppError('NOT_FOUND', 'el producto ' + l.productoId + ' no existe', 404, { productoId: l.productoId });
    });
    // Validar todo el stock antes de mover nada.
    ids.forEach(function (pid) {
      if (delta[pid] > 0 && Number(productos[pid].stock) < delta[pid]) {
        throw new AppError('STOCK_INSUFICIENTE', 'no hay stock suficiente de ' + productos[pid].nombre + ': disponible ' + Number(productos[pid].stock) +
          ', se necesitan ' + delta[pid] + ' más', 409, { productoId: pid, disponible: Number(productos[pid].stock), falta: delta[pid] });
      }
    });

    // Líneas: actualizar las que siguen, crear las nuevas, quitar las eliminadas.
    const porProducto = {};
    lineasAntes.forEach((l) => { porProducto[l.productoId] = l; });
    const lineaDe = {}; // productoId -> línea resultante (para referenciar el kardex)
    let total = 0;
    for (let i = 0; i < lineasNuevas.length; i++) {
      const n = lineasNuevas[i];
      const previa = porProducto[n.productoId];
      const precio = previa ? Number(previa.precio) : Number(productos[n.productoId].precio) || 0;
      const totalLinea = precio * n.cantidad;
      total += totalLinea;
      if (previa) {
        if (Number(previa.cantidad) !== n.cantidad) await previa.update({ cantidad: n.cantidad, total_linea: totalLinea }, { transaction: t });
        lineaDe[n.productoId] = previa;
      } else {
        lineaDe[n.productoId] = await Linea_insumo.create({
          cantidad: n.cantidad, precio: precio, total_linea: totalLinea, listaInsumoId: id, productoId: n.productoId
        }, { transaction: t });
      }
    }
    const quedan = {};
    lineasNuevas.forEach((n) => { quedan[n.productoId] = true; });
    for (let i = 0; i < lineasAntes.length; i++) {
      if (!quedan[lineasAntes[i].productoId]) {
        lineaDe[lineasAntes[i].productoId] = lineasAntes[i];
        await lineasAntes[i].destroy({ transaction: t });
      }
    }

    // Stock por diferencia (kardex RF-BOD-06).
    for (let i = 0; i < ids.length; i++) {
      const pid = ids[i];
      if (!delta[pid] || !productos[pid]) continue;
      await kardex.registrar({
        transaction: t, producto: productos[pid],
        tipo: delta[pid] > 0 ? M.SALIDA_SOLICITUD : M.REVERSA, cantidad: -delta[pid],
        referenciaTipo: 'lista_insumos', referenciaId: id, referenciaLineaId: lineaDe[pid] ? lineaDe[pid].id : null,
        motivo: 'Corrección de lista de insumos', usuario: usuario
      });
    }

    await lista.update({ total: total }, { transaction: t });
    const lineasDespues = await Linea_insumo.findAll({ where: { listaInsumoId: id }, order: [['id', 'ASC']], transaction: t });
    const despues = Object.assign({}, plano(lista), { lineas: lineasDespues.map(plano) });
    await auditar({
      transaction: t, usuario: usuario, entidad: 'lista_insumos', entidad_id: id, accion: 'EDITAR',
      antes: antes, despues: despues, motivo: ctx.motivo || 'Corrección de lista de insumos', ip: ctx.ip
    });
    return despues;
  });
}

module.exports = { editarListaInsumo, validarLineas, diferencias };
