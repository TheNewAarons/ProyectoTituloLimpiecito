/**
 * RF-BOD-13 — historial de merma por producto (proveedor + entrega) sobre la BD en memoria.
 */
jest.mock('../../../database/database', () => require('../../helpers/bd-memoria-bodega').database());
const mockM = (n) => require('../../helpers/bd-memoria-bodega').modelo(n);
jest.mock('../../../modelos/sistema_bodega/Recepcion_compra', () => mockM('recepciones'));
jest.mock('../../../modelos/sistema_bodega/Recepcion_item', () => mockM('recepcion_items'));
jest.mock('../../../modelos/sistema_bodega/Entrega_incidencia', () => mockM('incidencias'));
jest.mock('../../../modelos/sistema_bodega/Solicitud_bodega', () => mockM('solicitudes'));
jest.mock('../../../modelos/sistema_base/Trabajadore', () => mockM('trabajadores'));
jest.mock('../../../services/auditoria/quien', () => ({
  nombresDeUsuarios: jest.fn(async () => ({})),
  quien: (f) => ({ nombre: f.contexto_usuario + ' #' + f.usuario_id })
}));

const { reiniciar, tabla } = require('../../helpers/bd-memoria-bodega');
const { porProducto } = require('../../../services/bodega/mermas');

const dia = (d) => new Date('2026-12-0' + d + 'T12:00:00Z');
const incidencia = (id, tipo, estado, resolucion) => ({
  id: id, solicitud_id: 9, producto_id: 1, tipo: tipo, cantidad: 1, motivo: 'm' + id, estado: estado, resolucion: resolucion, valor: 900, created_at: dia(id)
});

beforeEach(() => {
  reiniciar();
  tabla('recepciones').push(
    { id: 1, orden_id: 50, estado: 'CONFIRMADA', fecha_recepcion: dia(1), created_by: 4, contexto_usuario: 'usuarios' },
    { id: 2, orden_id: 51, estado: 'ANULADA', fecha_recepcion: dia(2), created_by: 4, contexto_usuario: 'usuarios' });
  tabla('recepcion_items').push(
    { id: 1, recepcion_id: 1, producto_id: 1, cantidad_rechazada: 3, motivo_rechazo: 'rotos', costo_unitario: 500 },
    { id: 2, recepcion_id: 1, producto_id: 1, cantidad_rechazada: 0, motivo_rechazo: null, costo_unitario: 500 },
    { id: 3, recepcion_id: 2, producto_id: 1, cantidad_rechazada: 7, motivo_rechazo: 'anulada', costo_unitario: 500 });
  tabla('solicitudes').push({ id: 9, confirmada_por: 8, confirmada_contexto: 'acceso_trabajadores' });
  tabla('incidencias').push(
    incidencia(3, 'DANADO', 'PENDIENTE', null),
    incidencia(4, 'DANADO', 'RECHAZADA', 'RECHAZAR'),
    incidencia(5, 'NO_LLEGO', 'PENDIENTE', null),
    incidencia(6, 'NO_LLEGO', 'RESUELTA', 'DEVOLVER_A_STOCK'),
    incidencia(7, 'NO_LLEGO', 'RESUELTA', 'SIN_REPOSICION'));
});

it('junta proveedor y entrega, más reciente primero; lo rechazado, pendiente de no llegado o devuelto no es merma', async () => {
  expect(await porProducto(1)).toEqual([
    { fecha: dia(7), origen: 'ENTREGA', cantidad: 1, motivo: 'm7', registrado_por: 'acceso_trabajadores #8', costo: 900, referencia_id: 9, por_resolver: false },
    { fecha: dia(3), origen: 'ENTREGA', cantidad: 1, motivo: 'm3', registrado_por: 'acceso_trabajadores #8', costo: 900, referencia_id: 9, por_resolver: true },
    { fecha: dia(1), origen: 'PROVEEDOR', cantidad: 3, motivo: 'rotos', registrado_por: 'usuarios #4', costo: 1500, referencia_id: 50, por_resolver: false }
  ]);
});

it('la confirmación desde la app laboral muestra el nombre del trabajador', async () => {
  tabla('trabajadores').push({ id: 8, nombre: 'Sup', apellido: 'Prueba' });
  const entregas = (await porProducto(1)).filter((f) => f.origen === 'ENTREGA');
  expect(entregas.map((f) => f.registrado_por)).toEqual(['Sup Prueba', 'Sup Prueba']);
});

it('sin costo en la recepción el costo es null; producto sin merma devuelve []', async () => {
  tabla('recepcion_items')[0].costo_unitario = null;
  expect((await porProducto(1)).filter((f) => f.origen === 'PROVEEDOR')[0].costo).toBeNull();
  expect(await porProducto(2)).toEqual([]);
});
