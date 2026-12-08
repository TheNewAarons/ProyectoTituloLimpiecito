/**
 * RF-BOD-13 — Cargo de consumo al centro de costo (Lista_insumo/Linea_insumo, sin disminuirCantidadProductoDB del legacy).
 * Lo usan la confirmación de recepción y la resolución de incidencias; cada cargo es una lista nueva.
 */

const AppError = require('../../libs/app-error');
const Centro = require('../../modelos/sistema_base/Centro_costo');
const Lista_insumo = require('../../modelos/sistema_base/Lista_insumo');
const Linea_insumo = require('../../modelos/sistema_base/Linea_insumo');
const { CENTRO_ABIERTO } = require('./constantes');

// La lista nace aprobada: una lista en 0 impide cerrar el centro de costo (ver-centro.verificarCierre).
const LISTA_APROBADA = 1;

// Reparte `total` (CLP enteros) en proporción a `cantidades`; las partes suman exactamente `total`.
function repartir(total, cantidades) {
  const n = cantidades.reduce((a, c) => a + c, 0);
  let acumulado = 0;
  let previo = 0;
  return cantidades.map((c) => {
    acumulado += c;
    const hasta = n ? Math.round((total * acumulado) / n) : 0;
    const parte = hasta - previo;
    previo = hasta;
    return parte;
  });
}

async function exigirCentroAbierto(centroCostoId, transaction) {
  const centro = await Centro.findById(centroCostoId, { attributes: ['id', 'estado'], transaction: transaction, lock: transaction.LOCK.SHARE });
  if (!centro || Number(centro.estado) !== CENTRO_ABIERTO) {
    throw new AppError('CENTRO_CERRADO', 'el centro de costo esta cerrado: no se puede cargar el consumo', 409, { centro_costo_id: centroCostoId });
  }
}

// Precio entero tal que precio × cantidad = total_linea: si el total no divide, el sobrante va en una segunda línea.
function enPreciosExactos({ producto_id, cantidad, total }) {
  const precio = Math.floor(total / cantidad);
  const conUnPesoMas = total - precio * cantidad;
  return [[cantidad - conUnPesoMas, precio], [conUnPesoMas, precio + 1]]
    .filter(([n]) => n > 0)
    .map(([n, p]) => ({ cantidad: n, precio: p, total_linea: n * p, productoId: producto_id }));
}

/**
 * @param {{solicitud:{centro_costo_id:number}, lineas:{producto_id:number, cantidad:number, total:number}[], usuarioId:number, transaction:object}} p
 * @returns {Promise<object|null>} la lista creada; null si no hay nada que cargar
 */
async function cargarCentro({ solicitud, lineas, usuarioId, transaction }) {
  const conCantidad = lineas.filter((l) => l.cantidad > 0);
  if (!conCantidad.length) return null;
  await exigirCentroAbierto(solicitud.centro_costo_id, transaction);
  const lista = await Lista_insumo.create({
    fecha: new Date(), total: conCantidad.reduce((acc, l) => acc + l.total, 0), estado: LISTA_APROBADA,
    centroCostoId: solicitud.centro_costo_id, usuarioCreaId: usuarioId, usuarioApruebaId: usuarioId
  }, { transaction: transaction });
  for (const l of [].concat(...conCantidad.map(enPreciosExactos))) {
    await Linea_insumo.create(Object.assign({ listaInsumoId: lista.id }, l), { transaction: transaction });
  }
  // RNF-SEC-02 (inventario de auditoría): la lista nacida de una entrega de bodega tiene su propio historial en Ver centro.
  const actor = require('../auditoria/hooks').actorActual();
  await require('../auditoria').auditar({
    transaction: transaction, usuario: actor.usuario.id ? actor.usuario : { id: usuarioId, contexto: 'usuarios' },
    entidad: 'lista_insumos', entidad_id: lista.id, accion: 'CREAR', despues: lista,
    motivo: 'ENTREGA_BODEGA solicitud ' + solicitud.id, ip: actor.ip
  });
  return lista;
}

module.exports = { repartir, cargarCentro, exigirCentroAbierto };
