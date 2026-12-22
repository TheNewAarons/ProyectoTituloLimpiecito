/**
 * RF-PEV-03 (AUT-057) — finalizar (con listas abiertas no; auditado) y reabrir (solo admin/gerencial, motivo obligatorio).
 */
jest.mock('../../../database/database', () => ({ sequelize: { query: jest.fn(), transaction: jest.fn() } }));
jest.mock('../../../services/caja/cierre', () => ({ reintentarTransaccion: (fn) => fn() }));
jest.mock('../../../services/auditoria', () => ({ auditar: jest.fn() }));
jest.mock('../../../services/auditoria/quien', () => ({ nombresDeUsuarios: jest.fn(async () => ({ 1: { nombre: 'Ana Admin' } })) }));
jest.mock('../../../services/pev/alcance-supervisor', () => ({ exigirCliente: jest.fn() }));
jest.mock('../../../libs/fecha', () => ({ hoySantiago: () => '2026-12-22' }));
jest.mock('../../../modelos/apartado_cronograma/Cronograma', () => ({ findById: jest.fn() }));
jest.mock('../../../modelos/sistema_base/Auditoria', () => ({ findAll: jest.fn(async () => []) }));
jest.mock('../../../api/apartado_cronograma/cronograma/logica', () => ({ obtenerListasPevDeCronogramaDB: jest.fn() }));

const db = require('../../../database/database');
const { auditar } = require('../../../services/auditoria');
const Cronograma = require('../../../modelos/apartado_cronograma/Cronograma');
const logica = require('../../../api/apartado_cronograma/cronograma/logica');
const svc = require('../../../services/pev/cierre-cronograma');

const admin = { usuario: { id: 1, contexto: 'usuarios', rol_nombre: 'Administrador' }, ip: '::1' };
const sup = { usuario: { id: 7, contexto: 'usuarios', rol_nombre: 'Supervisor' }, ip: '::1' };
let crono;

beforeEach(() => {
  jest.clearAllMocks();
  crono = { id: 111, clienteId: 52, estado: 1, fecha_termino: new Date('2026-12-31T00:00:00Z') };
  crono.get = () => Object.assign({}, crono);
  crono.update = jest.fn(async (c) => Object.assign(crono, c));
  Cronograma.findById.mockResolvedValue(crono);
  logica.obtenerListasPevDeCronogramaDB.mockResolvedValue([]);
  db.sequelize.transaction.mockImplementation((o, fn) => fn({ LOCK: { UPDATE: 'UPDATE' } }));
});

test('finaliza y audita quién lo hizo', async () => {
  await expect(svc.finalizar(111, { motivo: 'fin de mes' }, sup)).resolves.toEqual({ id: 111, estado: 2 });
  expect(crono.estado).toBe(2);
  expect(auditar).toHaveBeenCalledWith(expect.objectContaining({ accion: 'FINALIZAR', entidad: 'cronogramas', motivo: 'fin de mes', usuario: sup.usuario }));
});

test('con listas abiertas no finaliza (como el legacy)', async () => {
  logica.obtenerListasPevDeCronogramaDB.mockResolvedValue([{ estado: 1, listas_super_trabajadore: { estado: 1 } }]);
  await expect(svc.finalizar(111, {}, admin)).rejects.toMatchObject({ code: 'LISTAS_ABIERTAS', details: { pev: 1, supervisor: 1 } });
  expect(crono.estado).toBe(1);
  expect(auditar).not.toHaveBeenCalled();
});

test('reabrir: solo admin/gerencial, con motivo y solo si está finalizado', async () => {
  crono.estado = 2;
  await expect(svc.reabrir(111, { motivo: 'error' }, sup)).rejects.toMatchObject({ code: 'FORBIDDEN' });
  await expect(svc.reabrir(111, {}, admin)).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
  const gerencial = { usuario: { id: 2, contexto: 'usuarios', rol_nombre: 'Gerencial' }, ip: '::1' };
  await expect(svc.reabrir(111, { motivo: 'se cerró antes' }, gerencial)).resolves.toEqual({ id: 111, estado: 1 });
  expect(auditar).toHaveBeenCalledWith(expect.objectContaining({ accion: 'REABRIR', motivo: 'se cerró antes' }));
  await expect(svc.reabrir(111, { motivo: 'otra vez' }, admin)).rejects.toMatchObject({ code: 'CRONOGRAMA_NO_FINALIZADO' });
});

test('resumen: días sin tickets e incompletos hasta hoy, y aviso antes de fecha_termino', async () => {
  db.sequelize.query.mockImplementation(async (sql) => {
    if (/FROM checkeos/.test(sql)) return [{ linea: 1, tarea: 'Suelo', actividad: 9, dia: '2026-12-05' }, { linea: 1, tarea: 'Suelo', actividad: 9, dia: '2026-12-08' }, { linea: 2, tarea: 'Vidrios', actividad: 9, dia: '2026-12-08' }];
    if (/FROM cronograma_tickets/.test(sql)) return [{ linea: 1, dia: '2026-12-05', repeticion: 1, hechos: 3 }, { linea: 1, dia: '2026-12-08', repeticion: 1, hechos: 2 }];
    return [{ actividad: 9, n: 3 }];
  });
  const r = await svc.resumen(111, admin.usuario);
  expect(r).toMatchObject({ antes_de_termino: true, dias_sin_registro: 1, tareas_incompletas: 1, puede_reabrir: true });
  expect(r.pendientes).toEqual([
    { linea: 1, tarea: 'Suelo', fecha: '2026-12-08', estado: 'INCOMPLETA' },
    { linea: 2, tarea: 'Vidrios', fecha: '2026-12-08', estado: 'SIN_REGISTRO' }
  ]);
});
