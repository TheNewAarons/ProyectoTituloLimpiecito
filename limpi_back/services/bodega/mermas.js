/**
 * RF-BOD-13 — Historial de merma de un producto, solo lectura, desde sus dos orígenes:
 * PROVEEDOR = unidades rechazadas al recibir una orden de compra (recepciones confirmadas).
 * ENTREGA = unidades dañadas o perdidas al entregar a un centro; las cubre Limpiecito.
 */
const Op = require('sequelize').Op;

const Recepcion = require('../../modelos/sistema_bodega/Recepcion_compra');
const RecepcionItem = require('../../modelos/sistema_bodega/Recepcion_item');
const Incidencia = require('../../modelos/sistema_bodega/Entrega_incidencia');
const Solicitud = require('../../modelos/sistema_bodega/Solicitud_bodega');
const Trabajador = require('../../modelos/sistema_base/Trabajadore');
const { nombresDeUsuarios, quien } = require('../auditoria/quien');
const { TIPOS_INCIDENCIA: TI, ESTADOS_INCIDENCIA: EI, RESOLUCIONES: R } = require('./constantes');

const porId = (filas) => filas.reduce((m, f) => { m[f.id] = f; return m; }, {});

// Dañado es merma salvo reclamo rechazado; "no llegó" solo si se dio por perdido (se repuso o no).
const esMerma = (i) => (i.tipo === TI.DANADO ? i.estado !== EI.RECHAZADA : i.resolucion === R.REPONER || i.resolucion === R.SIN_REPOSICION);

async function deProveedor(productoId) {
  const items = await RecepcionItem.findAll({ where: { producto_id: productoId, cantidad_rechazada: { [Op.gt]: 0 } } });
  if (!items.length) return [];
  const recepciones = porId(await Recepcion.findAll({ where: { id: { [Op.in]: items.map((i) => i.recepcion_id) }, estado: 'CONFIRMADA' } }));
  return items.filter((i) => recepciones[i.recepcion_id]).map((i) => {
    const r = recepciones[i.recepcion_id];
    return {
      fecha: r.fecha_recepcion, origen: 'PROVEEDOR', cantidad: i.cantidad_rechazada, motivo: i.motivo_rechazo || null,
      autor: { usuario_id: r.created_by, contexto_usuario: r.contexto_usuario },
      costo: i.costo_unitario === null || i.costo_unitario === undefined ? null : Number(i.costo_unitario) * i.cantidad_rechazada,
      referencia_id: r.orden_id, por_resolver: false
    };
  });
}

async function deEntrega(productoId) {
  const incidencias = (await Incidencia.findAll({ where: { producto_id: productoId } })).filter(esMerma);
  if (!incidencias.length) return [];
  const solicitudes = porId(await Solicitud.findAll({
    where: { id: { [Op.in]: incidencias.map((i) => i.solicitud_id) } }, attributes: ['id', 'confirmada_por', 'confirmada_contexto']
  }));
  return incidencias.map((i) => {
    const s = solicitudes[i.solicitud_id] || {};
    return {
      fecha: i.created_at, origen: 'ENTREGA', cantidad: i.cantidad, motivo: i.motivo,
      autor: { usuario_id: s.confirmada_por, contexto_usuario: s.confirmada_contexto },
      costo: Number(i.valor), referencia_id: i.solicitud_id, por_resolver: i.estado === EI.PENDIENTE
    };
  });
}

// Quien confirma desde la app laboral es un trabajador: confirmada_por = trabajadores.id (middleware/auth-bodega).
const esTrabajador = (autor) => autor.contexto_usuario === 'acceso_trabajadores' && !!autor.usuario_id;

async function nombresDeTrabajadores(autores) {
  const ids = autores.filter(esTrabajador).map((a) => a.usuario_id);
  if (!ids.length) return {};
  const filas = await Trabajador.findAll({ where: { id: { [Op.in]: ids } }, attributes: ['id', 'nombre', 'apellido'] });
  return filas.reduce((m, t) => { m[t.id] = [t.nombre, t.apellido].filter(Boolean).join(' '); return m; }, {});
}

/**
 * @param {number} productoId
 * @returns {Promise<Array<{fecha, origen, cantidad, motivo, registrado_por, costo, referencia_id, por_resolver}>>}
 */
async function porProducto(productoId) {
  const filas = [].concat(...await Promise.all([deProveedor(productoId), deEntrega(productoId)]));
  const autores = filas.map((f) => f.autor);
  const [nombres, trabajadores] = await Promise.all([nombresDeUsuarios(autores), nombresDeTrabajadores(autores)]);
  const nombre = (a) => (esTrabajador(a) && trabajadores[a.usuario_id]) || quien(a, nombres).nombre;
  return filas.sort((a, b) => new Date(b.fecha) - new Date(a.fecha)).map((f) => ({
    fecha: f.fecha, origen: f.origen, cantidad: f.cantidad, motivo: f.motivo, registrado_por: nombre(f.autor),
    costo: f.costo, referencia_id: f.referencia_id, por_resolver: f.por_resolver
  }));
}

module.exports = { porProducto };
