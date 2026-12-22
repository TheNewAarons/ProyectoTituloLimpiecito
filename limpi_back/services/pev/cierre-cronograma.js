/**
 * RF-PEV-03 (AUT-057) — Finalizar / reabrir un cronograma con confirmación y auditoría.
 * - resumen: lo que queda pendiente antes de finalizar (días "Día a Trabajar" sin tickets, tareas incompletas,
 *   listas PEV/supervisor abiertas, si aún no llega fecha_termino) y quién lo finalizó por última vez.
 * - finalizar: mismas reglas que el legacy (no con listas abiertas) + auditoría. Sin cierre automático.
 * - reabrir: solo Administrador/Gerencial, motivo obligatorio, auditado.
 * La ruta legacy DELETE /finalizar-cronograma no se toca.
 */
const Sequelize = require('sequelize');
const db = require('../../database/database');
const AppError = require('../../libs/app-error');
const fecha = require('../../libs/fecha');
const { auditar } = require('../auditoria');
const { nombresDeUsuarios } = require('../auditoria/quien');
const { reintentarTransaccion } = require('../caja/cierre');
const { ROL_ADMIN_NOMBRES } = require('../constantes');
const { exigirCliente } = require('./alcance-supervisor');
const Cronograma = require('../../modelos/apartado_cronograma/Cronograma');
const Auditoria = require('../../modelos/sistema_base/Auditoria');
const logicaCronograma = require('../../api/apartado_cronograma/cronograma/logica');

const READ_COMMITTED = Sequelize.Transaction.ISOLATION_LEVELS.READ_COMMITTED;
const ENTIDAD = 'cronogramas';
const EN_CURSO = 1;
const FINALIZADO = 2;
const MAX_DETALLE = 50;

const transaccion = (fn) => reintentarTransaccion(() => db.sequelize.transaction({ isolationLevel: READ_COMMITTED }, fn));
const diaDe = (d) => (d instanceof Date ? d.toISOString().slice(0, 10) : String(d || '').slice(0, 10));
const plano = (x) => (x && x.get ? x.get({ plain: true, clone: true }) : x);
const esAdmin = (usuario) => ROL_ADMIN_NOMBRES.some((r) => r.toLowerCase() === String((usuario && usuario.rol_nombre) || '').trim().toLowerCase());

async function cargar(id, usuario, t) {
  const cronograma = await Cronograma.findById(id, t ? { transaction: t, lock: t.LOCK.UPDATE } : {});
  if (!cronograma) throw new AppError('NOT_FOUND', 'cronograma no encontrado', 404);
  await exigirCliente(usuario, cronograma.clienteId);
  return cronograma;
}

/** Listas PEV y de supervisor sin cerrar (mismo criterio que finalizarCronograma del legacy). */
async function listasAbiertas(id) {
  const listas = await logicaCronograma.obtenerListasPevDeCronogramaDB(id);
  return {
    pev: listas.filter((l) => l.estado === 1).length,
    supervisor: listas.filter((l) => l.listas_super_trabajadore && l.listas_super_trabajadore.estado === 1).length
  };
}

/** Por cada día "Día a Trabajar" hasta hoy (o fecha_termino): SIN_REGISTRO si no tiene tickets, INCOMPLETA si falta algún proceso. */
async function pendientes(cronograma, hoy) {
  const hasta = [hoy, diaDe(cronograma.fecha_termino)].sort()[0];
  const dias = await db.sequelize.query(
    'SELECT l.id AS linea, t.nombre AS tarea, t.actividadId AS actividad, DATE_FORMAT(ch.fecha, \'%Y-%m-%d\') AS dia ' +
    'FROM checkeos ch JOIN linea_cronogramas l ON l.id = ch.lineaCronogramaId JOIN tareas t ON t.id = l.tareaId ' +
    'WHERE l.cronogramaId = :id AND ch.`check` = 1 AND DATE_FORMAT(ch.fecha, \'%Y-%m-%d\') <= :hasta ORDER BY dia, tarea',
    { replacements: { id: cronograma.id, hasta: hasta }, type: Sequelize.QueryTypes.SELECT });
  if (!dias.length) return [];
  const tickets = await db.sequelize.query(
    'SELECT tk.linea_cronograma_id AS linea, tk.fecha AS dia, tk.repeticion, COUNT(*) AS hechos FROM cronograma_tickets tk ' +
    'JOIN actividad_pasos p ON p.id = tk.actividad_paso_id AND p.estado = 1 ' +
    'WHERE tk.estado = \'VIGENTE\' AND tk.linea_cronograma_id IN (:lineas) GROUP BY tk.linea_cronograma_id, tk.fecha, tk.repeticion',
    { replacements: { lineas: Array.from(new Set(dias.map((d) => d.linea))) }, type: Sequelize.QueryTypes.SELECT });
  const pasos = await db.sequelize.query(
    'SELECT actividad_id AS actividad, COUNT(*) AS n FROM actividad_pasos WHERE estado = 1 AND actividad_id IN (:acts) GROUP BY actividad_id',
    { replacements: { acts: Array.from(new Set(dias.map((d) => d.actividad))) }, type: Sequelize.QueryTypes.SELECT });
  const nPasos = {};
  pasos.forEach((p) => { nPasos[p.actividad] = Number(p.n); });
  const porDia = {};
  tickets.forEach((t) => { (porDia[t.linea + '|' + diaDe(t.dia)] = porDia[t.linea + '|' + diaDe(t.dia)] || []).push(Number(t.hechos)); });
  return dias.map((d) => {
    const reps = porDia[d.linea + '|' + d.dia];
    const estado = !reps ? 'SIN_REGISTRO' : reps.some((h) => h < (nPasos[d.actividad] || 0)) ? 'INCOMPLETA' : null;
    return estado && { linea: d.linea, tarea: d.tarea, fecha: d.dia, estado: estado };
  }).filter(Boolean);
}

/** Última finalización y reapertura registradas (auditoría). */
async function ultimosCierres(id) {
  const filas = (await Auditoria.findAll({ where: { entidad: ENTIDAD, entidad_id: String(id), accion: ['FINALIZAR', 'REABRIR'] }, order: [['id', 'DESC']], limit: 10 })).map(plano);
  const usu = await nombresDeUsuarios(filas);
  return filas.map((f) => ({ accion: f.accion, fecha: f.created_at || f.createdAt, usuario: (usu[f.usuario_id] || {}).nombre || null, motivo: f.motivo }));
}

async function resumen(id, usuario) {
  const cronograma = await cargar(id, usuario);
  const hoy = fecha.hoySantiago();
  const lista = Number(cronograma.estado) === EN_CURSO ? await pendientes(cronograma, hoy) : [];
  return {
    cronograma_id: cronograma.id,
    estado: Number(cronograma.estado),
    fecha_termino: diaDe(cronograma.fecha_termino),
    hoy: hoy,
    antes_de_termino: hoy < diaDe(cronograma.fecha_termino),
    listas_abiertas: Number(cronograma.estado) === EN_CURSO ? await listasAbiertas(cronograma.id) : { pev: 0, supervisor: 0 },
    dias_sin_registro: lista.filter((p) => p.estado === 'SIN_REGISTRO').length,
    tareas_incompletas: lista.filter((p) => p.estado === 'INCOMPLETA').length,
    pendientes: lista.slice(0, MAX_DETALLE),
    puede_reabrir: esAdmin(usuario),
    historial: await ultimosCierres(cronograma.id)
  };
}

async function finalizar(id, e, contexto) {
  return transaccion(async (t) => {
    const cronograma = await cargar(id, contexto.usuario, t);
    if (Number(cronograma.estado) !== EN_CURSO) throw new AppError('CRONOGRAMA_NO_VIGENTE', 'el cronograma no está en curso', 409);
    const abiertas = await listasAbiertas(cronograma.id);
    if (abiertas.pev || abiertas.supervisor) {
      throw new AppError('LISTAS_ABIERTAS', 'hay ' + abiertas.pev + ' lista(s) de chequeo y ' + abiertas.supervisor + ' lista(s) de supervisor sin cerrar', 409, abiertas);
    }
    const antes = plano(cronograma);
    await cronograma.update({ estado: FINALIZADO }, { transaction: t });
    await auditar({ transaction: t, usuario: contexto.usuario, entidad: ENTIDAD, entidad_id: cronograma.id, accion: 'FINALIZAR', antes: { estado: antes.estado }, despues: { estado: FINALIZADO }, motivo: e.motivo || null, ip: contexto.ip });
    return { id: cronograma.id, estado: FINALIZADO };
  });
}

async function reabrir(id, e, contexto) {
  if (!esAdmin(contexto.usuario)) throw new AppError('FORBIDDEN', 'solo Administrador o Gerencial pueden reabrir un cronograma', 403);
  if (!e.motivo) throw new AppError('VALIDATION_ERROR', 'el motivo es obligatorio para reabrir', 400);
  return transaccion(async (t) => {
    const cronograma = await cargar(id, contexto.usuario, t);
    if (Number(cronograma.estado) !== FINALIZADO) throw new AppError('CRONOGRAMA_NO_FINALIZADO', 'solo se reabre un cronograma finalizado', 409);
    await cronograma.update({ estado: EN_CURSO }, { transaction: t });
    await auditar({ transaction: t, usuario: contexto.usuario, entidad: ENTIDAD, entidad_id: cronograma.id, accion: 'REABRIR', antes: { estado: FINALIZADO }, despues: { estado: EN_CURSO }, motivo: e.motivo, ip: contexto.ip });
    return { id: cronograma.id, estado: EN_CURSO };
  });
}

module.exports = { resumen, finalizar, reabrir, pendientes };
