/**
 * RF-BOD-03 (pedido del dueño) — Historial y resumen de órdenes de compra por mes y proveedor. Solo lectura.
 * El mes de una orden es el de su creación en America/Santiago. El monto es Σ cantidad × costo_unitario
 * de sus líneas (las líneas sin costo no suman y la orden se marca `sin_precio`).
 * "Total comprado" excluye BORRADOR (aún no se pide) y ANULADA.
 */

const Op = require('sequelize').Op;

const fecha = require('../../libs/fecha');
const Orden_compra = require('../../modelos/sistema_bodega/Orden_compra');
const Orden_compra_item = require('../../modelos/sistema_bodega/Orden_compra_item');
const Proveedor = require('../../modelos/sistema_bodega/Proveedor');
const Producto = require('../../modelos/sistema_base/Producto');

const NO_COMPRADAS = ['BORRADOR', 'ANULADA'];
const POR_RECIBIR = ['ENVIADA', 'RECIBIDA_PARCIAL'];
const DIA_MS = 24 * 60 * 60 * 1000;

const porId = (filas) => filas.reduce((m, f) => { m[f.id] = f; return m; }, {});

/** 'YYYY-MM' -> Date UTC del día 1. */
const inicioMesUTC = (periodo) => new Date(periodo + '-01T00:00:00Z');
/** 'YYYY-MM' -> Date UTC del día 1 del mes siguiente. */
function inicioMesSiguienteUTC(periodo) {
  const p = periodo.split('-').map(Number);
  return new Date(Date.UTC(p[0], p[1], 1));
}

/**
 * Monto de una orden a partir de sus líneas.
 * @param {Array<{cantidad:number, cantidad_recibida:number, costo_unitario:(number|string|null)}>} lineas
 * @returns {{monto:number, monto_recibido:number, sin_precio:boolean, unidades:number, unidades_recibidas:number}}
 */
function montos(lineas) {
  return lineas.reduce(function (acc, l) {
    const costo = l.costo_unitario === null || l.costo_unitario === undefined ? null : Number(l.costo_unitario);
    const cantidad = Number(l.cantidad) || 0;
    const recibida = Number(l.cantidad_recibida) || 0;
    if (costo === null) acc.sin_precio = true;
    else {
      acc.monto += cantidad * costo;
      acc.monto_recibido += recibida * costo;
    }
    acc.unidades += cantidad;
    acc.unidades_recibidas += recibida;
    return acc;
  }, { monto: 0, monto_recibido: 0, sin_precio: false, unidades: 0, unidades_recibidas: 0 });
}

/**
 * Agrega las órdenes ya filtradas en el resumen (tarjetas y gasto por proveedor).
 * @param {Array<object>} ordenes salida de `historial`
 */
function resumir(ordenes) {
  const compradas = ordenes.filter((o) => NO_COMPRADAS.indexOf(o.estado) === -1);
  const porProveedor = {};
  compradas.forEach(function (o) {
    const p = porProveedor[o.proveedor_id] || (porProveedor[o.proveedor_id] = { proveedor_id: o.proveedor_id, proveedor: o.proveedor, monto: 0, ordenes: 0 });
    p.monto += o.monto;
    p.ordenes += 1;
  });
  return {
    total_comprado: compradas.reduce((a, o) => a + o.monto, 0),
    total_recibido: compradas.reduce((a, o) => a + o.monto_recibido, 0),
    ordenes: ordenes.length,
    ordenes_compradas: compradas.length,
    por_recibir: ordenes.filter((o) => POR_RECIBIR.indexOf(o.estado) !== -1).length,
    borradores: ordenes.filter((o) => o.estado === 'BORRADOR').length,
    sin_precio: ordenes.filter((o) => o.sin_precio).length,
    por_proveedor: Object.keys(porProveedor).map((k) => porProveedor[k]).sort((a, b) => b.monto - a.monto)
  };
}

/**
 * @param {{desde:string, hasta:string, proveedorId?:(number|null), estado?:(string|null), detalle?:boolean}} filtros desde/hasta 'YYYY-MM' ya validados
 * @returns {Promise<{ordenes:object[], resumen:object, proveedores:Array<{id:number, nombre:string}>}>}
 */
async function historial(filtros) {
  // Ventana UTC con un día de holgura a cada lado; el mes exacto se decide en Santiago.
  const where = {
    created_at: {
      [Op.gte]: new Date(inicioMesUTC(filtros.desde).getTime() - DIA_MS),
      [Op.lt]: new Date(inicioMesSiguienteUTC(filtros.hasta).getTime() + DIA_MS)
    }
  };
  if (filtros.proveedorId) where.proveedor_id = filtros.proveedorId;
  if (filtros.estado) where.estado = filtros.estado;

  const candidatas = await Orden_compra.findAll({ where: where, order: [['created_at', 'DESC'], ['id', 'DESC']] });
  const filas = candidatas
    .map((o) => ({ o: o, periodo: fecha.periodoSantiago(o.created_at) }))
    .filter((x) => x.periodo >= filtros.desde && x.periodo <= filtros.hasta);

  const ids = filas.map((x) => x.o.id);
  const lineas = ids.length
    ? await Orden_compra_item.findAll({
      where: { orden_id: { [Op.in]: ids } },
      attributes: ['id', 'orden_id', 'producto_id', 'cantidad', 'cantidad_recibida', 'costo_unitario'],
      order: [['id', 'ASC']]
    })
    : [];
  // Con `detalle` (PDF) cada orden trae sus productos.
  const productos = filtros.detalle && lineas.length
    ? porId(await Producto.findAll({ where: { id: { [Op.in]: Array.from(new Set(lineas.map((l) => l.producto_id))) } }, attributes: ['id', 'nombre'] }))
    : {};
  // Proveedores con alguna orden (para el filtro, aunque estén inactivos o fuera del rango).
  const idsProveedor = (await Orden_compra.findAll({ attributes: ['proveedor_id'], group: ['proveedor_id'] })).map((o) => o.proveedor_id);
  const proveedores = idsProveedor.length
    ? await Proveedor.findAll({ where: { id: { [Op.in]: idsProveedor } }, attributes: ['id', 'nombre'], order: [['nombre', 'ASC']] })
    : [];
  const nombres = porId(proveedores);

  const ordenes = filas.map(function (x) {
    const o = x.o;
    const propias = lineas.filter((l) => l.orden_id === o.id);
    const m = montos(propias);
    const fila = {
      id: o.id, periodo: x.periodo, created_at: o.created_at, enviada_at: o.enviada_at, estado: o.estado,
      proveedor_id: o.proveedor_id, proveedor: nombres[o.proveedor_id] ? nombres[o.proveedor_id].nombre : null,
      monto: m.monto, monto_recibido: m.monto_recibido, sin_precio: m.sin_precio,
      unidades: m.unidades, unidades_recibidas: m.unidades_recibidas
    };
    if (filtros.detalle) {
      fila.items = propias.map((l) => itemDetalle(l, productos));
    }
    return fila;
  });

  return {
    ordenes: ordenes,
    resumen: resumir(ordenes),
    proveedores: proveedores.map((p) => ({ id: p.id, nombre: p.nombre }))
  };
}

function itemDetalle(l, productos) {
  const costo = l.costo_unitario === null || l.costo_unitario === undefined ? null : Number(l.costo_unitario);
  const cantidad = Number(l.cantidad) || 0;
  return {
    producto_id: l.producto_id, producto: productos[l.producto_id] ? productos[l.producto_id].nombre : null,
    cantidad: cantidad, cantidad_recibida: Number(l.cantidad_recibida) || 0,
    costo_unitario: costo, subtotal: costo === null ? null : cantidad * costo
  };
}

/**
 * Datos para el PDF de una orden puntual: emisor, proveedor (con RUT y contacto), productos y totales.
 * @param {number} id
 * @returns {Promise<object|null>} null si la orden no existe
 */
async function documentoOrden(id) {
  const o = await Orden_compra.findById(id, { attributes: ['id', 'created_at', 'enviada_at', 'estado', 'proveedor_id'] });
  if (!o) return null;
  const lineas = await Orden_compra_item.findAll({
    where: { orden_id: o.id },
    attributes: ['id', 'orden_id', 'producto_id', 'cantidad', 'cantidad_recibida', 'costo_unitario'],
    order: [['id', 'ASC']]
  });
  const [proveedor, productos] = await Promise.all([
    Proveedor.findById(o.proveedor_id, { attributes: ['id', 'nombre', 'rut', 'email', 'telefono', 'contacto'] }),
    lineas.length
      ? Producto.findAll({ where: { id: { [Op.in]: Array.from(new Set(lineas.map((l) => l.producto_id))) } }, attributes: ['id', 'nombre'] })
      : []
  ]);
  const m = montos(lineas);
  return {
    empresa: { nombre: process.env.EMPRESA_NOMBRE || 'Aseo Limpiecito', rut: process.env.EMPRESA_RUT || '' },
    id: o.id, estado: o.estado, created_at: o.created_at, enviada_at: o.enviada_at,
    proveedor: proveedor
      ? { nombre: proveedor.nombre, rut: proveedor.rut, email: proveedor.email, telefono: proveedor.telefono, contacto: proveedor.contacto }
      : null,
    items: lineas.map((l) => itemDetalle(l, porId(productos))),
    monto: m.monto, monto_recibido: m.monto_recibido, sin_precio: m.sin_precio,
    unidades: m.unidades, unidades_recibidas: m.unidades_recibidas
  };
}

module.exports = { historial: historial, montos: montos, resumir: resumir, documentoOrden: documentoOrden };
