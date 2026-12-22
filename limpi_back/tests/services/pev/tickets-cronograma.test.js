/**
 * RF-PEV-03 — services/pev/tickets-cronograma.js con modelos en memoria (sin BD).
 * Reglas: Completada/Incompleta, marcar (cronograma vigente, paso de la tarea, casilla única),
 * corregir solo el mismo día con historial, y procesos (orden siguiente, nunca sin procesos activos).
 */
const mockTx = { LOCK: { UPDATE: 'UPDATE' } };
jest.mock('../../../database/database', () => ({
  sequelize: { transaction: jest.fn(async (o, fn) => fn(mockTx)), define: jest.fn(() => ({})), query: jest.fn() }
}));
jest.mock('../../../services/auditoria', () => ({ auditar: jest.fn(async () => ({})) }));
jest.mock('../../../services/auditoria/quien', () => ({ nombresDeUsuarios: jest.fn(async () => ({})) }));
jest.mock('../../../libs/fecha', () => Object.assign({}, jest.requireActual('../../../libs/fecha'), { hoySantiago: () => '2026-12-22' }));
['apartado_cronograma/Cronograma', 'apartado_cronograma/Linea_cronograma', 'apartado_cronograma/cronogramaTicket',
  'apartado_listas_pev/tarea', 'apartado_listas_pev/actividad', 'apartado_listas_pev/actividadPaso',
  'sistema_base/Trabajadore', 'sistema_base/Auditoria']
  .forEach((m) => jest.mock('../../../modelos/' + m, () => ({})));

const m = (r) => require('../../../modelos/' + r);
const Cronograma = m('apartado_cronograma/Cronograma');
const Linea = m('apartado_cronograma/Linea_cronograma');
const Ticket = m('apartado_cronograma/cronogramaTicket');
const Tarea = m('apartado_listas_pev/tarea');
const Actividad = m('apartado_listas_pev/actividad');
const Paso = m('apartado_listas_pev/actividadPaso');
const Trabajadore = m('sistema_base/Trabajadore');
const { auditar } = require('../../../services/auditoria');
const db = require('../../../database/database');
const svc = require('../../../services/pev/tickets-cronograma');

let mem;
// Como Sequelize v4: get({plain}) devuelve la MISMA referencia salvo con clone (detecta fotos "antes" pisadas).
const inst = (fila) => Object.assign(fila, {
  get: (o) => (o && o.clone ? Object.assign({}, fila) : fila),
  update: async (c) => Object.assign(fila, c)
});
const porId = (lista) => async (id) => { const f = mem[lista].find((x) => x.id === Number(id)); return f ? inst(f) : null; };
const ctx = { usuario: { id: 9, contexto: 'usuarios' }, ip: '::1' };

beforeEach(() => {
  auditar.mockClear();
  mem = {
    cronogramas: [{ id: 1, clienteId: 3, estado: 1, fecha_inicio: new Date('2026-12-01T00:00:00Z'), fecha_termino: new Date('2026-12-31T00:00:00Z') }],
    lineas: [{ id: 10, cronogramaId: 1, tareaId: 100 }],
    tareas: [{ id: 100, actividadId: 50, areaId: 200 }],
    actividades: [{ id: 50 }],
    pasos: [{ id: 1, actividad_id: 50, orden: 1, estado: 1 }, { id: 2, actividad_id: 50, orden: 2, estado: 1 }, { id: 3, actividad_id: 77, orden: 1, estado: 1 }],
    trabajadores: [{ id: 5, estado: 1 }, { id: 6, estado: 1 }, { id: 7, estado: 0 }],
    tickets: [],
    // Asignaciones PEV vigentes: 5 y 6 en la tarea (actividad 50, área 200) desde el 1/12; 8 en otra área.
    asignados: [{ actividad_id: 50, area_id: 200, id: 5, desde: '2026-12-01' }, { actividad_id: 50, area_id: 200, id: 6, desde: '2026-12-01' },
      { actividad_id: 50, area_id: 201, id: 8, desde: '2026-12-01' }]
  };
  db.sequelize.query.mockImplementation(async (sql, o) => /usuario_centros_costo/.test(sql) ? [{ clienteId: 3 }] : mem.asignados.filter((a) => a.desde <= o.replacements.fin)
    .map((a) => ({ actividad_id: a.actividad_id, area_id: a.area_id, id: a.id, nombre: 'T' + a.id })));
  Cronograma.findById = porId('cronogramas');
  Linea.findById = porId('lineas');
  Tarea.findById = porId('tareas');
  Actividad.findById = porId('actividades');
  Paso.findById = porId('pasos');
  Trabajadore.findById = porId('trabajadores');
  Ticket.findById = porId('tickets');
  Ticket.findOne = async ({ where: w }) => {
    const f = mem.tickets.find((t) => t.linea_cronograma_id === w.linea_cronograma_id && t.actividad_paso_id === w.actividad_paso_id && t.fecha === w.fecha && t.repeticion === w.repeticion);
    return f ? inst(f) : null;
  };
  Ticket.create = async (d) => { const f = Object.assign({ id: mem.tickets.length + 1 }, d); mem.tickets.push(f); return inst(f); };
  Paso.max = async (campo, { where: w }) => Math.max(0, ...mem.pasos.filter((p) => p.actividad_id === w.actividad_id).map((p) => p.orden));
  Paso.count = async ({ where: w }) => mem.pasos.filter((p) => p.actividad_id === w.actividad_id && p.estado === w.estado).length;
  Paso.create = async (d) => { const f = Object.assign({ id: 99 }, d); mem.pasos.push(f); return inst(f); };
});

const marcarBase = { linea_cronograma_id: 10, actividad_paso_id: 1, repeticion: 1, trabajador_id: 5 };

describe('estadoRepeticion', () => {
  const pasos = [{ id: 1 }, { id: 2 }];
  test('Completada solo con todos los pasos vigentes', () => {
    expect(svc.estadoRepeticion(pasos, [{ actividad_paso_id: 1, estado: 'VIGENTE' }, { actividad_paso_id: 2, estado: 'VIGENTE' }])).toBe('COMPLETADA');
    expect(svc.estadoRepeticion(pasos, [{ actividad_paso_id: 1, estado: 'VIGENTE' }])).toBe('INCOMPLETA');
    expect(svc.estadoRepeticion(pasos, [{ actividad_paso_id: 1, estado: 'VIGENTE' }, { actividad_paso_id: 2, estado: 'ANULADO' }])).toBe('INCOMPLETA');
    expect(svc.estadoRepeticion([], [])).toBe('INCOMPLETA');
  });
});

describe('marcar', () => {
  test('crea el ticket de hoy con usuario y hora, y lo audita', async () => {
    const t = await svc.marcar(marcarBase, ctx);
    expect(t).toMatchObject({ fecha: '2026-12-22', estado: 'VIGENTE', trabajador_id: 5, marcado_por: 9 });
    expect(t.marcado_at).toBeInstanceOf(Date);
    expect(auditar).toHaveBeenCalledWith(expect.objectContaining({ entidad: 'cronograma_tickets', accion: 'CREAR' }));
  });

  test('la misma casilla vigente no se marca dos veces; otra repetición sí', async () => {
    await svc.marcar(marcarBase, ctx);
    await expect(svc.marcar(marcarBase, ctx)).rejects.toMatchObject({ code: 'TICKET_YA_MARCADO' });
    await expect(svc.marcar(Object.assign({}, marcarBase, { repeticion: 2 }), ctx)).resolves.toMatchObject({ repeticion: 2 });
  });

  test('una casilla anulada se reactiva como corrección', async () => {
    mem.tickets.push({ id: 1, linea_cronograma_id: 10, actividad_paso_id: 1, fecha: '2026-12-22', repeticion: 1, estado: 'ANULADO', trabajador_id: 6 });
    const t = await svc.marcar(marcarBase, ctx);
    expect(t).toMatchObject({ id: 1, estado: 'VIGENTE', trabajador_id: 5 });
    expect(auditar).toHaveBeenCalledWith(expect.objectContaining({ accion: 'EDITAR' }));
  });

  test('el supervisor solo marca en cronogramas de los clientes de sus centros', async () => {
    const sup = { usuario: { id: 7, contexto: 'usuarios', rol_nombre: 'Supervisor' }, ip: '::1' };
    await expect(svc.marcar(marcarBase, sup)).resolves.toMatchObject({ trabajador_id: 5 }); // cliente 3: suyo
    mem.cronogramas[0].clienteId = 4;
    await expect(svc.marcar(Object.assign({}, marcarBase, { repeticion: 2 }), sup)).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  test('un día pasado del cronograma se puede registrar con atraso; uno futuro no', async () => {
    await expect(svc.marcar(Object.assign({}, marcarBase, { fecha: '2026-12-15' }), ctx)).resolves.toMatchObject({ fecha: '2026-12-15' });
    await expect(svc.marcar(Object.assign({}, marcarBase, { fecha: '2026-12-23' }), ctx)).rejects.toMatchObject({ code: 'FECHA_FUTURA' });
    await expect(svc.marcar(Object.assign({}, marcarBase, { fecha: '2026-11-30' }), ctx)).rejects.toMatchObject({ code: 'FECHA_FUERA_CRONOGRAMA' });
    expect(mem.tickets).toHaveLength(1);
  });

  test('rechaza cronograma fuera de curso, paso de otra tarea y trabajador inactivo', async () => {
    mem.cronogramas[0].estado = 2;
    await expect(svc.marcar(marcarBase, ctx)).rejects.toMatchObject({ code: 'CRONOGRAMA_NO_VIGENTE' });
    mem.cronogramas[0].estado = 1;
    mem.cronogramas[0].fecha_termino = new Date('2026-12-21T00:00:00Z');
    await expect(svc.marcar(marcarBase, ctx)).rejects.toMatchObject({ code: 'FECHA_FUERA_CRONOGRAMA' });
    mem.cronogramas[0].fecha_termino = new Date('2026-12-31T00:00:00Z');
    await expect(svc.marcar(Object.assign({}, marcarBase, { actividad_paso_id: 3 }), ctx)).rejects.toMatchObject({ code: 'PASO_NO_VALIDO' });
    expect(mem.tickets).toHaveLength(0);
  });

  test('solo se marca por un trabajador asignado en PEV a esa tarea dentro del período del cronograma', async () => {
    await expect(svc.marcar(Object.assign({}, marcarBase, { trabajador_id: 8 }), ctx)).rejects.toMatchObject({ code: 'TRABAJADOR_NO_ASIGNADO' });
    // Asignada desde el 20/12: igual sirve para registrar con atraso el 15/12 (toca el período, como en el panel).
    mem.asignados[0].desde = '2026-12-20';
    await expect(svc.marcar(Object.assign({}, marcarBase, { fecha: '2026-12-15' }), ctx)).resolves.toMatchObject({ trabajador_id: 5 });
    // Asignada recién para enero: no corresponde a este cronograma de diciembre.
    mem.asignados[1].desde = '2027-01-01';
    await expect(svc.marcar(Object.assign({}, marcarBase, { trabajador_id: 6, repeticion: 2 }), ctx)).rejects.toMatchObject({ code: 'TRABAJADOR_NO_ASIGNADO' });
  });
});

describe('corregir', () => {
  beforeEach(() => {
    // 15:00 UTC = mediodía en Santiago. El ticket 3 es de ayer pero se registró hoy (atraso): se puede corregir.
    const hoy = new Date('2026-12-22T15:00:00Z');
    mem.tickets.push({ id: 1, linea_cronograma_id: 10, actividad_paso_id: 1, fecha: '2026-12-22', repeticion: 1, estado: 'VIGENTE', trabajador_id: 5, marcado_at: hoy });
    mem.tickets.push({ id: 2, linea_cronograma_id: 10, actividad_paso_id: 1, fecha: '2026-12-21', repeticion: 1, estado: 'VIGENTE', trabajador_id: 5, marcado_at: new Date('2026-12-21T15:00:00Z') });
    mem.tickets.push({ id: 3, linea_cronograma_id: 10, actividad_paso_id: 2, fecha: '2026-12-21', repeticion: 1, estado: 'VIGENTE', trabajador_id: 5, marcado_at: hoy });
  });

  test('lo registrado hoy con atraso se puede corregir hoy', async () => {
    await expect(svc.corregir(3, { trabajador_id: 6 }, ctx)).resolves.toMatchObject({ trabajador_id: 6 });
  });

  test('al corregir, el nuevo trabajador también debe estar asignado', async () => {
    await expect(svc.corregir(1, { trabajador_id: 8 }, ctx)).rejects.toMatchObject({ code: 'TRABAJADOR_NO_ASIGNADO' });
    expect(mem.tickets[0].trabajador_id).toBe(5);
  });

  test('cambia el trabajador del ticket de hoy y guarda el historial', async () => {
    const t = await svc.corregir(1, { trabajador_id: 6 }, ctx);
    expect(t.trabajador_id).toBe(6);
    expect(auditar).toHaveBeenCalledWith(expect.objectContaining({ accion: 'EDITAR', antes: expect.objectContaining({ trabajador_id: 5 }) }));
  });

  test('anula sin borrar', async () => {
    await svc.corregir(1, { anular: true, motivo: 'error' }, ctx);
    expect(mem.tickets[0].estado).toBe('ANULADO');
    expect(auditar).toHaveBeenCalledWith(expect.objectContaining({ accion: 'ANULAR', motivo: 'error' }));
  });

  test('con el cronograma finalizado no se corrige ni se anula', async () => {
    mem.cronogramas[0].estado = 2;
    await expect(svc.corregir(1, { anular: true }, ctx)).rejects.toMatchObject({ code: 'CRONOGRAMA_NO_VIGENTE' });
    expect(mem.tickets[0].estado).toBe('VIGENTE');
  });

  test('un ticket registrado otro día queda cerrado', async () => {
    await expect(svc.corregir(2, { trabajador_id: 6 }, ctx)).rejects.toMatchObject({ code: 'TICKET_CERRADO' });
    expect(mem.tickets[1].trabajador_id).toBe(5);
  });
});

describe('tablero y ticketsDeLinea', () => {
  test('la línea del día trae sus pasos activos y el estado de cada repetición', async () => {
    mem.lineas.push({ id: 11, cronogramaId: 1, tareaId: 100 });
    mem.tickets.push({ id: 1, linea_cronograma_id: 10, actividad_paso_id: 1, fecha: '2026-12-22', repeticion: 1, estado: 'VIGENTE', trabajador_id: 5 });
    mem.tickets.push({ id: 2, linea_cronograma_id: 10, actividad_paso_id: 2, fecha: '2026-12-22', repeticion: 1, estado: 'VIGENTE', trabajador_id: 6 });
    mem.tickets.push({ id: 3, linea_cronograma_id: 10, actividad_paso_id: 1, fecha: '2026-12-22', repeticion: 2, estado: 'VIGENTE', trabajador_id: 5 });
    const ids = (w) => w.id[Object.getOwnPropertySymbols(w.id)[0]];
    Linea.findAll = async () => mem.lineas.map(inst);
    Tarea.findAll = async () => mem.tareas.map(inst);
    Paso.findAll = async ({ where: w }) => mem.pasos.filter((p) => p.estado === 1 && w.actividad_id[Object.getOwnPropertySymbols(w.actividad_id)[0]].indexOf(p.actividad_id) !== -1).map(inst);
    Ticket.findAll = async () => mem.tickets.map(inst);
    Trabajadore.findAll = async ({ where: w }) => mem.trabajadores.filter((t) => (w.id ? ids(w).indexOf(t.id) !== -1 : t.estado === 1)).map((t) => inst(Object.assign({ nombre: 'T' + t.id }, t)));

    const r = await svc.ticketsDeLinea(10, '2026-12-22');
    expect(r.data.linea_id).toBe(10);
    expect(r.data.pasos.map((p) => p.id)).toEqual([1, 2]);
    expect(r.data.trabajadores.map((t) => t.id)).toEqual([5, 6]); // solo los asignados a esta tarea (no el 8, de otra área)
    expect(r.data.repeticiones.map((x) => [x.repeticion, x.estado])).toEqual([[1, 'COMPLETADA'], [2, 'INCOMPLETA']]);
    expect(r.meta).toMatchObject({ fecha: '2026-12-22', hoy: '2026-12-22', fecha_inicio: '2026-12-01' });
    await expect(svc.ticketsDeLinea(999, '2026-12-22')).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});

describe('procesos', () => {
  test('un proceso nuevo va al final y sin columna legacy', async () => {
    const p = await svc.crearProceso(50, '  Secado ', ctx);
    expect(p).toMatchObject({ orden: 3, nombre: 'Secado', columna_legacy: null, estado: 1 });
  });

  test('los procesos originales (usados por la app laboral) no se desactivan, pero sí se renombran', async () => {
    mem.pasos[0].columna_legacy = 'despolvado';
    await expect(svc.editarProceso(1, { estado: 0 }, ctx)).rejects.toMatchObject({ code: 'PROCESO_ORIGINAL' });
    await expect(svc.editarProceso(1, { nombre: 'Despolvar' }, ctx)).resolves.toMatchObject({ nombre: 'Despolvar' });
  });

  test('no deja la tarea sin procesos activos', async () => {
    await svc.editarProceso(1, { estado: 0 }, ctx);
    await expect(svc.editarProceso(2, { estado: 0 }, ctx)).rejects.toMatchObject({ code: 'ULTIMO_PROCESO' });
  });
});
