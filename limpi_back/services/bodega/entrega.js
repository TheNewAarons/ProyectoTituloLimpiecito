/**
 * RF-BOD-04 — Entrega de una solicitud y formato imprimible (Docs/bodega-solicitudes.md, "RF-BOD-04").
 * Entregar NO mueve stock (ya se descontó en el cruce o en la recepción). RF-BOD-13: solo despacha
 * (EN_TRANSITO); el consumo se carga al centro de costo cuando se confirma la recepción (confirmacion.js).
 * Las solicitudes ENTREGADA sin despachada_at son del flujo anterior: su consumo se cargó al entregar.
 * `solicitudes_bodega.lista_insumo_id` se lee/escribe con el modelo Solicitud_bodega (AUT-002); requiere
 * la migración 20261110000953 aplicada antes de desplegar el código.
 */

const Sequelize = require('sequelize');
const Op = Sequelize.Op;

const db = require('../../database/database');
const AppError = require('../../libs/app-error');
const { auditar } = require('../auditoria');
const solicitudes = require('./solicitudes');
const Solicitud = require('../../modelos/sistema_bodega/Solicitud_bodega');
const Item = require('../../modelos/sistema_bodega/Solicitud_item');
const Producto = require('../../modelos/sistema_base/Producto');
const Centro = require('../../modelos/sistema_base/Centro_costo');
const Usuario = require('../../modelos/sistema_base/Usuario');
const Lista_insumo = require('../../modelos/sistema_base/Lista_insumo');
const Linea_insumo = require('../../modelos/sistema_base/Linea_insumo');
const Auditoria = require('../../modelos/sistema_base/Auditoria');
const Movimiento = require('../../modelos/sistema_bodega/Movimiento_bodega');
const { ESTADOS_SOLICITUD: E, TIPOS_MOVIMIENTO: M, CENTRO_ABIERTO } = require('./constantes');

const EMPRESA = 'Aseo Limpiecito';
const ORIGEN = { KARDEX: 'KARDEX', COSTO: 'COSTO', ESTIMADO: 'ESTIMADO', SIN_COSTO: 'SIN_COSTO' };

// Costo por unidad: último costo de compra; si no hay, productos.precio (lo que usa la carga manual), marcado "estimado".
function precioDe(producto) {
  if (producto && producto.costo_unitario !== null && producto.costo_unitario !== undefined) {
    return { precio: Math.round(Number(producto.costo_unitario)), origen: ORIGEN.COSTO };
  }
  if (producto && producto.precio !== null && producto.precio !== undefined) {
    return { precio: Math.round(Number(producto.precio)), origen: ORIGEN.ESTIMADO };
  }
  return { precio: 0, origen: ORIGEN.SIN_COSTO };
}

// RF-BOD-06: valor con que el kardex sacó lo asignado al ítem (suma de sus SALIDA_SOLICITUD); null si no cubre
// toda la cantidad (salidas previas al kardex o sin enlace a la línea) y se usa precioDe.
function valorKardex(item, salidas) {
  const propias = salidas.filter((m) => m.referencia_linea_id === item.id);
  const cantidad = propias.reduce((acc, m) => acc - Number(m.cantidad), 0);
  if (!propias.length || cantidad !== Number(item.cantidad_asignada) || propias.some((m) => m.valor_movimiento === null || m.valor_movimiento === undefined)) return null;
  return propias.reduce((acc, m) => acc - Number(m.valor_movimiento), 0);
}

async function lineasConPrecio(items, transaction) {
  const ids = Array.from(new Set(items.map((i) => i.producto_id)));
  const productos = (await Producto.findAll({ where: { id: { [Op.in]: ids } }, attributes: ['id', 'nombre', 'costo_unitario', 'precio'], transaction: transaction }))
    .reduce((m, p) => { m[p.id] = p; return m; }, {});
  const salidas = items.length
    ? await Movimiento.findAll({ where: { tipo: M.SALIDA_SOLICITUD, referencia_tipo: 'solicitudes_bodega', referencia_id: items[0].solicitud_id }, transaction: transaction })
    : [];
  return items
    .filter((i) => Number(i.cantidad_asignada) > 0)
    .map((i) => {
      const cantidad = Number(i.cantidad_asignada);
      const nombre = productos[i.producto_id] ? productos[i.producto_id].nombre : null;
      const total = valorKardex(i, salidas);
      if (total !== null) {
        return { producto_id: i.producto_id, producto: nombre, cantidad: cantidad, precio: Math.round(total / cantidad), origen: ORIGEN.KARDEX, total: total };
      }
      const p = precioDe(productos[i.producto_id]);
      return { producto_id: i.producto_id, producto: nombre, cantidad: cantidad, precio: p.precio, origen: p.origen, total: cantidad * p.precio };
    });
}

// RF-BOD-13: el costo es el de la salida de bodega. El despacho lo deja en su auditoría y de ahí se lee,
// para que un cambio de precio posterior no altere lo que se cobra al confirmar.
async function lineasDespachadas(id, items, transaction) {
  const registro = await Auditoria.findOne({ where: { entidad: 'solicitudes_bodega', entidad_id: String(id), accion: 'DESPACHO' }, order: [['id', 'DESC']], transaction: transaction });
  const despues = registro && registro.valores_despues ? (typeof registro.valores_despues === 'string' ? JSON.parse(registro.valores_despues) : registro.valores_despues) : null;
  return despues && Array.isArray(despues.lineas) ? despues.lineas : lineasConPrecio(items, transaction);
}

async function listaInsumoId(id, transaction) {
  const solicitud = await Solicitud.findById(id, { attributes: ['id', 'lista_insumo_id'], transaction: transaction });
  return solicitud ? solicitud.lista_insumo_id : null;
}

/**
 * POST /solicitudes/:id/entregar — LISTA_ENTREGA -> EN_TRANSITO (despacho, sin cargo).
 * @param {number} id
 * @param {{id:number, contexto:string}} usuario solo `usuarios` (despachada_por es luego usuarioCreaId del consumo)
 * @param {string} [ip]
 */
async function entregar(id, usuario, ip) {
  if (usuario.contexto !== 'usuarios') {
    throw new AppError('FORBIDDEN', 'la entrega la registra un usuario de administracion', 403);
  }
  await db.sequelize.transaction(async (t) => {
    const s = await Solicitud.findById(id, { transaction: t, lock: t.LOCK.UPDATE });
    if (!s) throw new AppError('SOLICITUD_NO_EXISTE', 'la solicitud no existe', 404, { id: id });
    if (s.estado !== E.LISTA_ENTREGA) {
      throw new AppError('ESTADO_NO_PERMITE_ENTREGA', 'solo se entrega una solicitud LISTA_ENTREGA (esta en ' + s.estado + ')', 409, { estado: s.estado });
    }
    // Anti doble entrega dentro de la transacción: `s` ya está bloqueada (FOR UPDATE).
    if (s.lista_insumo_id) {
      throw new AppError('YA_ENTREGADA', 'la solicitud ya tiene su consumo registrado', 409, { id: s.id });
    }
    const centro = await Centro.findById(s.centro_costo_id, { attributes: ['id', 'estado'], transaction: t, lock: t.LOCK.SHARE });
    if (!centro || Number(centro.estado) !== CENTRO_ABIERTO) {
      throw new AppError('CENTRO_CERRADO', 'el centro de costo esta cerrado: no se puede cargar el consumo', 409, { centro_costo_id: s.centro_costo_id });
    }

    const antes = s.get({ plain: true, clone: true });
    const cambios = { estado: E.EN_TRANSITO, despachada_at: new Date(), despachada_por: usuario.id };
    const lineas = await lineasConPrecio(await Item.findAll({ where: { solicitud_id: s.id }, order: [['id', 'ASC']], transaction: t }), t);
    await s.update(cambios, { transaction: t });
    await auditar({
      transaction: t, usuario: usuario, entidad: 'solicitudes_bodega', entidad_id: s.id, accion: 'DESPACHO',
      antes: antes, despues: Object.assign({ lineas: lineas }, cambios), ip: ip
    });
  });
  return solicitudes.obtener(id, usuario);
}

/**
 * GET /solicitudes/:id/formato-entrega — datos del formato imprimible.
 * ENTREGADA histórica: lo registrado en el centro de costo (linea_insumos); el origen del costo sale de la auditoría ENTREGA.
 * Despachada (EN_TRANSITO o ENTREGADA con despachada_at): lo que salió de bodega.
 * LISTA_ENTREGA: vista previa con los costos actuales.
 */
async function formatoEntrega(id, usuario) {
  const s = await solicitudes.obtener(id, usuario);
  if ([E.LISTA_ENTREGA, E.EN_TRANSITO, E.ENTREGADA].indexOf(s.estado) === -1) {
    throw new AppError('ESTADO_SIN_FORMATO', 'el formato de entrega existe solo desde LISTA_ENTREGA', 409, { estado: s.estado });
  }

  let lineas;
  let entregadoPor = null;
  const nombreDe = async (usuarioId) => {
    const quien = usuarioId ? await Usuario.findById(usuarioId, { attributes: ['nombre', 'apellido'] }) : null;
    return quien ? [quien.nombre, quien.apellido].filter(Boolean).join(' ') : null;
  };
  const historica = s.estado === E.ENTREGADA && !s.despachada_at;
  if (historica) {
    // Fuente: lo registrado en el centro de costo (linea_insumos). La auditoría ENTREGA solo aporta el origen del costo.
    const listaId = await listaInsumoId(id);
    const lista = listaId ? await Lista_insumo.findById(listaId, { attributes: ['id', 'usuarioCreaId'] }) : null;
    const lineasBd = listaId ? await Linea_insumo.findAll({ where: { listaInsumoId: listaId }, order: [['id', 'ASC']] }) : [];
    const nombres = lineasBd.length
      ? (await Producto.findAll({ where: { id: { [Op.in]: lineasBd.map((l) => l.productoId) } }, attributes: ['id', 'nombre'] })).reduce((m, p) => { m[p.id] = p.nombre; return m; }, {})
      : {};
    const registro = await Auditoria.findOne({ where: { entidad: 'solicitudes_bodega', entidad_id: String(id), accion: 'ENTREGA' }, order: [['id', 'DESC']] });
    const despues = registro && registro.valores_despues ? (typeof registro.valores_despues === 'string' ? JSON.parse(registro.valores_despues) : registro.valores_despues) : null;
    const origenDe = (despues && Array.isArray(despues.lineas) ? despues.lineas : []).reduce((m, l) => { m[l.producto_id] = l.origen; return m; }, {});
    lineas = lineasBd.map((l) => ({
      producto_id: l.productoId, producto: nombres[l.productoId] || null, cantidad: Number(l.cantidad), precio: Number(l.precio),
      total: Number(l.total_linea), origen: origenDe[l.productoId] || ORIGEN.COSTO
    }));
    entregadoPor = await nombreDe(lista && lista.usuarioCreaId);
  } else {
    // Sin despachar: vista previa. Despachada: lo que salió, aunque después se confirme con diferencias.
    const filas = await Item.findAll({ where: { solicitud_id: id }, order: [['id', 'ASC']] });
    lineas = s.despachada_at ? await lineasDespachadas(id, filas) : await lineasConPrecio(filas);
    if (s.despachada_at) {
      const solicitud = await Solicitud.findById(id, { attributes: ['id', 'despachada_por'] });
      entregadoPor = await nombreDe(solicitud && solicitud.despachada_por);
    }
  }

  const items = lineas.map((l) => ({
    producto: l.producto, cantidad: l.cantidad, precio_unitario: l.precio, total: l.total,
    costo_estimado: l.origen === ORIGEN.ESTIMADO, sin_costo: l.origen === ORIGEN.SIN_COSTO
  }));
  return {
    empresa: EMPRESA,
    numero: s.id,
    estado: s.estado,
    vista_previa: s.estado === E.LISTA_ENTREGA,
    despacho: !!s.despachada_at,
    fecha_entrega: s.despachada_at || s.entregada_at,
    centro_costo: s.centro_costo,
    solicitante: s.solicitante,
    entregado_por: entregadoPor,
    observacion: s.observacion,
    items: items,
    total: items.reduce((acc, i) => acc + i.total, 0),
    hay_costo_estimado: items.some((i) => i.costo_estimado),
    hay_sin_costo: items.some((i) => i.sin_costo)
  };
}

module.exports = { entregar, formatoEntrega, lineasConPrecio, lineasDespachadas, precioDe, ORIGEN };
