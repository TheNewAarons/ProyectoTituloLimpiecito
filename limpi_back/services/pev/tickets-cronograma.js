/**
 * RF-PEV-03 (AUT-055) — Tickets por proceso en el cronograma.
 * - Los procesos de una tarea son los pasos de su actividad (`actividad_pasos`, RF-PEV-02a): se reutilizan.
 * - El supervisor marca cada paso por el trabajador que lo hizo; queda su usuario y la hora del servidor.
 * - Una tarea está COMPLETADA en una repetición del día solo si todos sus pasos activos tienen ticket vigente.
 * - Marcar: cualquier día ya pasado (o hoy) dentro del cronograma en curso; nunca un día futuro.
 * - Corregir (cambiar trabajador o anular) solo el mismo día en que se registró (America/Santiago). Historial = tabla `auditoria`.
 * - `checkeos` (/chekeo) no se toca.
 */

const Sequelize = require('sequelize');
const db = require('../../database/database');
const AppError = require('../../libs/app-error');
const fecha = require('../../libs/fecha');
const { auditar } = require('../auditoria');
const { nombresDeUsuarios } = require('../auditoria/quien');
const { reintentarTransaccion } = require('../caja/cierre');
const { exigirCliente } = require('./alcance-supervisor');
const Cronograma = require('../../modelos/apartado_cronograma/Cronograma');
const LineaCronograma = require('../../modelos/apartado_cronograma/Linea_cronograma');
const Ticket = require('../../modelos/apartado_cronograma/cronogramaTicket');
const Tarea = require('../../modelos/apartado_listas_pev/tarea');
const Actividad = require('../../modelos/apartado_listas_pev/actividad');
const ActividadPaso = require('../../modelos/apartado_listas_pev/actividadPaso');
const Trabajadore = require('../../modelos/sistema_base/Trabajadore');
const Auditoria = require('../../modelos/sistema_base/Auditoria');

const Op = Sequelize.Op;
const READ_COMMITTED = Sequelize.Transaction.ISOLATION_LEVELS.READ_COMMITTED;
// Roles por nombre (roles.nombre). 'Gerencial' aún no existe: queda listo para cuando se cree con ese nombre.
const ROLES_PROCESOS = ['Administrador', 'Gerencial'];
const ROLES_TICKETS = ROLES_PROCESOS.concat(['Supervisor']);
const CRONOGRAMA_EN_CURSO = 1;
const REPETICION_MAX = 20;
const LARGO_NOMBRE = 100;
const ENTIDAD = 'cronograma_tickets';

// clone: en Sequelize v4 get({plain}) devuelve la referencia a dataValues; sin copia, el update posterior pisa la foto "antes" (AUT-042).
const plano = (x) => (x && x.get ? x.get({ plain: true, clone: true }) : x);
const diaDe = (d) => (d instanceof Date ? d.toISOString().slice(0, 10) : String(d || '').slice(0, 10));
// Día calendario de un instante en America/Santiago (para "registrado hoy").
const diaSantiago = (d) => (!d || isNaN(new Date(d))) ? '' : new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Santiago', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(d));
const transaccion = (fn) => reintentarTransaccion(() => db.sequelize.transaction({ isolationLevel: READ_COMMITTED }, fn));

/** COMPLETADA si cada paso activo tiene un ticket VIGENTE en esa repetición; si no, INCOMPLETA. */
function estadoRepeticion(pasosActivos, tickets) {
  if (!pasosActivos.length) return 'INCOMPLETA';
  const hechos = new Set(tickets.filter((t) => t.estado === 'VIGENTE').map((t) => t.actividad_paso_id));
  return pasosActivos.every((p) => hechos.has(p.id)) ? 'COMPLETADA' : 'INCOMPLETA';
}

async function nombresTrabajadores(ids) {
  if (!ids.length) return {};
  const filas = await Trabajadore.findAll({ where: { id: { [Op.in]: ids } }, attributes: ['id', 'nombre', 'apellido'] });
  const r = {};
  filas.forEach((t) => { r[t.id] = [t.nombre, t.apellido].filter(Boolean).join(' '); });
  return r;
}

/** Tablero del día: líneas del cronograma con sus pasos, tickets por repetición y estado. */
async function tablero(cronogramaId, dia, usuario) {
  const cronograma = await Cronograma.findById(cronogramaId);
  if (!cronograma) throw new AppError('NOT_FOUND', 'cronograma no encontrado', 404);
  await exigirCliente(usuario, cronograma.clienteId);
  const hoy = fecha.hoySantiago();

  const lineas =(await LineaCronograma.findAll({ where: { cronogramaId: cronogramaId }, order: [['id', 'ASC']] })).map(plano);
  const tareas = lineas.length ? (await Tarea.findAll({ where: { id: { [Op.in]: lineas.map((l) => l.tareaId) } }, attributes: ['id', 'nombre', 'actividadId', 'areaId'] })).map(plano) : [];
  const actIds = Array.from(new Set(tareas.map((t) => t.actividadId).filter(Boolean)));
  const pasos = actIds.length ? (await ActividadPaso.findAll({ where: { actividad_id: { [Op.in]: actIds }, estado: 1 }, order: [['orden', 'ASC']] })).map(plano) : [];
  const tickets = lineas.length ? (await Ticket.findAll({ where: { linea_cronograma_id: { [Op.in]: lineas.map((l) => l.id) }, fecha: dia } })).map(plano) : [];

  const trab = await nombresTrabajadores(Array.from(new Set(tickets.map((t) => t.trabajador_id))));
  const usu = await nombresDeUsuarios(tickets.map((t) => ({ usuario_id: t.marcado_por, contexto_usuario: 'usuarios' })));
  const asignados = await asignadosDelCronograma(cronograma);
  const tareaPorId = {};
  tareas.forEach((t) => { tareaPorId[t.id] = t; });

  const data = lineas.map((l) => {
    const tarea = tareaPorId[l.tareaId] || {};
    const pasosTarea = pasos.filter((p) => p.actividad_id === tarea.actividadId).map((p) => ({ id: p.id, nombre: p.nombre, orden: p.orden }));
    const propios = tickets.filter((t) => t.linea_cronograma_id === l.id);
    const reps = Array.from(new Set(propios.map((t) => t.repeticion).concat([1]))).sort((a, b) => a - b);
    return {
      linea_id: l.id,
      tarea_id: tarea.id || l.tareaId,
      tarea: tarea.nombre || null,
      actividad_id: tarea.actividadId || null,
      pasos: pasosTarea,
      trabajadores: asignados[claveTarea(tarea.actividadId, tarea.areaId)] || [],
      repeticiones: reps.map((rep) => {
        const deRep = propios.filter((t) => t.repeticion === rep);
        return {
          repeticion: rep,
          estado: estadoRepeticion(pasosTarea, deRep),
          tickets: deRep.map((t) => ({
            id: t.id, actividad_paso_id: t.actividad_paso_id, estado: t.estado, trabajador_id: t.trabajador_id,
            trabajador: trab[t.trabajador_id] || null, marcado_por: (usu[t.marcado_por] || {}).nombre || null, marcado_at: t.marcado_at,
            corregible: t.estado === 'VIGENTE' && Number(cronograma.estado) === CRONOGRAMA_EN_CURSO && diaSantiago(t.marcado_at) === hoy
          }))
        };
      })
    };
  });

  return {
    data: data,
    meta: {
      cronograma_id: cronograma.id, fecha: dia, hoy: hoy, estado_cronograma: cronograma.estado,
      fecha_inicio: diaDe(cronograma.fecha_inicio), fecha_termino: diaDe(cronograma.fecha_termino)
    }
  };
}

/** Una sola línea del tablero (diálogo del día en Ver Cronograma). */
async function ticketsDeLinea(lineaId, dia, usuario) {
  const linea = await LineaCronograma.findById(lineaId, { attributes: ['id', 'cronogramaId'] });
  if (!linea) throw new AppError('NOT_FOUND', 'línea de cronograma no encontrada', 404);
  const r = await tablero(linea.cronogramaId, dia, usuario);
  return { data: r.data.filter((l) => l.linea_id === linea.id)[0] || null, meta: r.meta };
}

const claveTarea = (actividadId, areaId) => actividadId + '-' + areaId;

/**
 * Trabajadores activos asignados en PEV a cada tarea (actividad + área) en el turno del cronograma: asignación no anulada
 * que toca el período del cronograma y trabajador asociado a él. Mismo criterio que el panel de Asignaciones
 * (cronograma-asignacion.js listarPorCronograma), para que la lista coincida con lo que se ve en Ver Cronograma.
 * @returns {Promise<Object<string, {id:number, nombre:string}[]>>} por claveTarea
 */
async function asignadosDelCronograma(cronograma, t) {
  const filas = await db.sequelize.query(
    'SELECT DISTINCT x.actividad_id, x.area_id, tr.id, tr.nombre, tr.apellido FROM actividad_asignaciones x ' +
    'JOIN trabajadores tr ON tr.id = x.trabajador_id ' +
    "WHERE x.turno_id = :turno AND x.estado <> 'ANULADA' AND tr.estado = 1 " +
    'AND x.fecha_desde <= :fin AND (x.fecha_hasta IS NULL OR x.fecha_hasta >= :inicio) ' +
    'AND EXISTS (SELECT 1 FROM trabajadores_cronogramas tc WHERE tc.cronogramaId = :cronograma AND tc.trabajadoreId = x.trabajador_id) ' +
    'ORDER BY tr.nombre, tr.apellido',
    { replacements: { turno: cronograma.turnoId, inicio: diaDe(cronograma.fecha_inicio), fin: diaDe(cronograma.fecha_termino), cronograma: cronograma.id },
      type: Sequelize.QueryTypes.SELECT, transaction: t }
  );
  const r = {};
  filas.forEach((f) => {
    const k = claveTarea(Number(f.actividad_id), Number(f.area_id));
    (r[k] = r[k] || []).push({ id: Number(f.id), nombre: [f.nombre, f.apellido].filter(Boolean).join(' ') });
  });
  return r;
}

/** El trabajador debe estar asignado en PEV a la tarea en este cronograma. */
async function exigirAsignado(cronograma, tarea, trabajadorId, t) {
  const lista = (await asignadosDelCronograma(cronograma, t))[claveTarea(tarea.actividadId, tarea.areaId)] || [];
  if (!lista.some((x) => x.id === trabajadorId)) {
    throw new AppError('TRABAJADOR_NO_ASIGNADO', 'el trabajador no está asignado en PEV a esta tarea en el turno del cronograma', 409, { trabajador_id: trabajadorId });
  }
}

/** Marca un paso de hoy o de un día pasado del cronograma. Si la casilla estaba anulada, la reactiva (queda en el historial). */
async function marcar(e, contexto) {
  const hoy = fecha.hoySantiago();
  const dia = e.fecha || hoy;
  if (dia > hoy) throw new AppError('FECHA_FUTURA', 'no se puede marcar un proceso de un día que aún no llega', 409, { fecha: dia, hoy: hoy });
  return transaccion(async (t) => {
    const linea = await LineaCronograma.findById(e.linea_cronograma_id, { transaction: t });
    if (!linea) throw new AppError('NOT_FOUND', 'línea de cronograma no encontrada', 404);
    const cronograma = await Cronograma.findById(linea.cronogramaId, { transaction: t });
    if (!cronograma || Number(cronograma.estado) !== CRONOGRAMA_EN_CURSO) {
      throw new AppError('CRONOGRAMA_NO_VIGENTE', 'el cronograma no está en curso', 409);
    }
    await exigirCliente(contexto.usuario, cronograma.clienteId);
    // shortcut: fecha_inicio/termino se guardan a medianoche UTC; si se guardaran con hora local, comparar con periodoSantiago.
    if (dia < diaDe(cronograma.fecha_inicio) || dia > diaDe(cronograma.fecha_termino)) {
      throw new AppError('FECHA_FUERA_CRONOGRAMA', 'el día está fuera del cronograma', 409, { fecha: dia });
    }
    const tarea = await Tarea.findById(linea.tareaId, { attributes: ['id', 'actividadId', 'areaId'], transaction: t });
    const paso = await ActividadPaso.findById(e.actividad_paso_id, { transaction: t });
    if (!paso || !tarea || paso.actividad_id !== tarea.actividadId || Number(paso.estado) !== 1) {
      throw new AppError('PASO_NO_VALIDO', 'el proceso no pertenece a la tarea o está desactivado', 409);
    }
    await exigirAsignado(cronograma, tarea, e.trabajador_id, t);

    const casilla = { linea_cronograma_id: linea.id, actividad_paso_id: paso.id, fecha: dia, repeticion: e.repeticion };
    const previo = await Ticket.findOne({ where: casilla, transaction: t, lock: t.LOCK.UPDATE });
    if (previo && previo.estado === 'VIGENTE') {
      throw new AppError('TICKET_YA_MARCADO', 'ese proceso ya está marcado; corrígelo en vez de marcarlo de nuevo', 409, { ticket_id: previo.id });
    }
    const cambios = { trabajador_id: e.trabajador_id, estado: 'VIGENTE', marcado_por: contexto.usuario.id, marcado_at: new Date() };
    const antes = previo ? plano(previo) : null;
    const ticket = previo ? await previo.update(cambios, { transaction: t }) : await Ticket.create(Object.assign({}, casilla, cambios), { transaction: t });
    await auditar({ transaction: t, usuario: contexto.usuario, entidad: ENTIDAD, entidad_id: ticket.id, accion: previo ? 'EDITAR' : 'CREAR', antes: antes, despues: ticket, ip: contexto.ip });
    return plano(ticket);
  }).catch((err) => {
    const errno = (err && err.original && err.original.errno) || (err && err.parent && err.parent.errno);
    if (errno === 1062) throw new AppError('TICKET_YA_MARCADO', 'ese proceso ya fue marcado por otra persona', 409);
    throw err;
  });
}

/** Corrige un ticket (otro trabajador, o anularlo) solo el mismo día en que se registró. */
async function corregir(id, e, contexto) {
  const hoy = fecha.hoySantiago();
  return transaccion(async (t) => {
    const ticket = await Ticket.findById(id, { transaction: t, lock: t.LOCK.UPDATE });
    if (!ticket) throw new AppError('NOT_FOUND', 'ticket no encontrado', 404);
    if (diaSantiago(ticket.marcado_at) !== hoy) {
      throw new AppError('TICKET_CERRADO', 'solo se puede corregir el mismo día en que se registró', 409, { registrado: diaSantiago(ticket.marcado_at), hoy: hoy });
    }
    if (ticket.estado !== 'VIGENTE') throw new AppError('TICKET_ANULADO', 'el ticket está anulado; márcalo de nuevo', 409);
    const linea = await LineaCronograma.findById(ticket.linea_cronograma_id, { transaction: t });
    const cronograma = linea ? await Cronograma.findById(linea.cronogramaId, { transaction: t }) : null;
    if (!cronograma || Number(cronograma.estado) !== CRONOGRAMA_EN_CURSO) {
      throw new AppError('CRONOGRAMA_NO_VIGENTE', 'el cronograma ya no está en curso; sus tickets no se pueden corregir', 409);
    }
    await exigirCliente(contexto.usuario, cronograma.clienteId);
    const antes = plano(ticket);
    if (e.anular) {
      await ticket.update({ estado: 'ANULADO' }, { transaction: t });
    } else {
      const tarea = await Tarea.findById(linea.tareaId, { attributes: ['id', 'actividadId', 'areaId'], transaction: t });
      await exigirAsignado(cronograma, tarea, e.trabajador_id, t);
      await ticket.update({ trabajador_id: e.trabajador_id, marcado_por: contexto.usuario.id, marcado_at: new Date() }, { transaction: t });
    }
    await auditar({ transaction: t, usuario: contexto.usuario, entidad: ENTIDAD, entidad_id: ticket.id, accion: e.anular ? 'ANULAR' : 'EDITAR', antes: antes, despues: ticket, motivo: e.motivo, ip: contexto.ip });
    return plano(ticket);
  });
}

/** Historial de un ticket (filas de auditoría, la más reciente primero). */
async function historial(id) {
  const filas = (await Auditoria.findAll({ where: { entidad: ENTIDAD, entidad_id: String(id) }, order: [['id', 'DESC']] })).map(plano);
  const usu = await nombresDeUsuarios(filas);
  const leer = (s) => { try { return s ? JSON.parse(s) : null; } catch (x) { return null; } };
  const trab = await nombresTrabajadores(Array.from(new Set([].concat(...filas.map((f) => [leer(f.valores_antes), leer(f.valores_despues)]))
    .filter(Boolean).map((v) => v.trabajador_id).filter(Boolean))));
  return filas.map((f) => {
    const a = leer(f.valores_antes) || {};
    const d = leer(f.valores_despues) || {};
    return {
      accion: f.accion, fecha: f.created_at || f.createdAt, usuario: (usu[f.usuario_id] || {}).nombre || null, motivo: f.motivo,
      trabajador_antes: trab[a.trabajador_id] || null, trabajador_despues: trab[d.trabajador_id] || null, estado_despues: d.estado || null
    };
  });
}

// ---------- Procesos (pasos de la actividad): solo admin/gerencial ----------

function nombreValido(nombre) {
  const n = typeof nombre === 'string' ? nombre.trim() : '';
  if (!n || n.length > LARGO_NOMBRE) throw new AppError('CAMPO_INVALIDO', 'nombre debe tener entre 1 y ' + LARGO_NOMBRE + ' caracteres', 400, { campo: 'nombre' });
  return n;
}

async function listarProcesos(actividadId) {
  const actividad = await Actividad.findById(actividadId, { attributes: ['id', 'nombre'] });
  if (!actividad) throw new AppError('NOT_FOUND', 'actividad no encontrada', 404);
  const pasos = (await ActividadPaso.findAll({ where: { actividad_id: actividadId }, order: [['orden', 'ASC']] })).map(plano);
  return { actividad: plano(actividad), procesos: pasos };
}

async function crearProceso(actividadId, nombre, contexto) {
  const n = nombreValido(nombre);
  return transaccion(async (t) => {
    const actividad = await Actividad.findById(actividadId, { transaction: t, lock: t.LOCK.UPDATE });
    if (!actividad) throw new AppError('NOT_FOUND', 'actividad no encontrada', 404);
    const ultimo = await ActividadPaso.max('orden', { where: { actividad_id: actividadId }, transaction: t });
    if ((ultimo || 0) >= 100) throw new AppError('CAMPO_INVALIDO', 'la actividad ya tiene demasiados procesos', 400);
    // columna_legacy NULL: los pasos nuevos no se mapean a las columnas check_* de las listas PEV antiguas.
    const paso = await ActividadPaso.create({ actividad_id: actividadId, orden: (ultimo || 0) + 1, nombre: n, columna_legacy: null, estado: 1 }, { transaction: t });
    await auditar({ transaction: t, usuario: contexto.usuario, entidad: 'actividad_pasos', entidad_id: paso.id, accion: 'CREAR', antes: null, despues: paso, ip: contexto.ip });
    return plano(paso);
  });
}

/** Renombra, activa o desactiva un proceso. Nunca deja la actividad sin procesos activos. */
async function editarProceso(id, e, contexto) {
  return transaccion(async (t) => {
    const paso = await ActividadPaso.findById(id, { transaction: t, lock: t.LOCK.UPDATE });
    if (!paso) throw new AppError('NOT_FOUND', 'proceso no encontrado', 404);
    const cambios = {};
    if (e.nombre !== undefined) cambios.nombre = nombreValido(e.nombre);
    if (e.estado !== undefined) {
      if (e.estado !== 0 && e.estado !== 1) throw new AppError('CAMPO_INVALIDO', 'estado debe ser 0 o 1', 400, { campo: 'estado' });
      cambios.estado = e.estado;
    }
    if (!Object.keys(cambios).length) throw new AppError('CAMPO_INVALIDO', 'nada que cambiar', 400);
    // La app laboral marca los pasos originales por número (check_trabajador_1..3 vía columna_legacy): no se desactivan.
    if (cambios.estado === 0 && paso.columna_legacy) {
      throw new AppError('PROCESO_ORIGINAL', 'los procesos originales de la tarea no se pueden desactivar (los usa la app laboral); puedes renombrarlos', 409);
    }
    if (cambios.estado === 0 && Number(paso.estado) === 1) {
      const activos = await ActividadPaso.count({ where: { actividad_id: paso.actividad_id, estado: 1 }, transaction: t });
      if (activos <= 1) throw new AppError('ULTIMO_PROCESO', 'la tarea debe conservar al menos un proceso activo', 409);
    }
    const antes = plano(paso);
    await paso.update(cambios, { transaction: t });
    await auditar({ transaction: t, usuario: contexto.usuario, entidad: 'actividad_pasos', entidad_id: paso.id, accion: 'EDITAR', antes: antes, despues: paso, ip: contexto.ip });
    return plano(paso);
  });
}

module.exports = {
  ROLES_PROCESOS, ROLES_TICKETS, REPETICION_MAX,
  estadoRepeticion, tablero, ticketsDeLinea, marcar, corregir, historial,
  listarProcesos, crearProceso, editarProceso
};
