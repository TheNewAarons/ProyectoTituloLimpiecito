/**
 * RF-BOD-13 — resolución de incidencias de entrega (services/bodega/incidencias.js) sobre la BD en memoria.
 */
jest.mock('../../../database/database', () => ({ sequelize: require('../../helpers/bd-memoria-bodega').sequelize }));
jest.mock('../../../services/auditoria', () => ({ auditar: require('../../helpers/bd-memoria-bodega').auditar }));
jest.mock('../../../services/caja/cierre', () => ({ reintentarTransaccion: (fn) => fn() }));
jest.mock('../../../modelos/sistema_bodega/Producto_proveedor', () => ({ findAll: jest.fn(async () => []) }));
jest.mock('../../../modelos/sistema_bodega/Solicitud_bodega', () => require('../../helpers/bd-memoria-bodega').modelo('solicitudes'));
jest.mock('../../../modelos/sistema_bodega/Solicitud_item', () => require('../../helpers/bd-memoria-bodega').modelo('items'));
jest.mock('../../../modelos/sistema_bodega/Movimiento_bodega', () => require('../../helpers/bd-memoria-bodega').modelo('movimientos'));
jest.mock('../../../modelos/sistema_bodega/Orden_compra', () => require('../../helpers/bd-memoria-bodega').modelo('ordenes'));
jest.mock('../../../modelos/sistema_bodega/Orden_compra_item', () => require('../../helpers/bd-memoria-bodega').modelo('orden_items'));
jest.mock('../../../modelos/sistema_bodega/Proveedor', () => require('../../helpers/bd-memoria-bodega').modelo('proveedores'));
jest.mock('../../../modelos/sistema_base/Producto', () => require('../../helpers/bd-memoria-bodega').modelo('productos'));
jest.mock('../../../modelos/sistema_base/Centro_costo', () => require('../../helpers/bd-memoria-bodega').modelo('centros'));
jest.mock('../../../modelos/sistema_base/Centro_costo_trabajadore', () => require('../../helpers/bd-memoria-bodega').modelo('asignaciones'));
jest.mock('../../../modelos/sistema_base/Cliente', () => require('../../helpers/bd-memoria-bodega').modelo('clientes'));
jest.mock('../../../modelos/sistema_base/Trabajadore', () => require('../../helpers/bd-memoria-bodega').modelo('trabajadores'));
jest.mock('../../../modelos/sistema_base/Usuario', () => require('../../helpers/bd-memoria-bodega').modelo('usuarios'));
jest.mock('../../../modelos/sistema_base/Usuario_centro_costo', () => require('../../helpers/bd-memoria-bodega').modelo('usuario_centros_costo'));
jest.mock('../../../modelos/sistema_base/Lista_insumo', () => require('../../helpers/bd-memoria-bodega').modelo('listas'));
jest.mock('../../../modelos/sistema_base/Linea_insumo', () => require('../../helpers/bd-memoria-bodega').modelo('lineas'));
jest.mock('../../../modelos/sistema_base/Auditoria', () => require('../../helpers/bd-memoria-bodega').modelo('auditoria'));

jest.mock('../../../modelos/sistema_bodega/Entrega_incidencia', () => require('../../helpers/bd-memoria-bodega').modelo('incidencias'));

const { reiniciar, tabla } = require('../../helpers/bd-memoria-bodega');
const entrega = require('../../../services/bodega/entrega');
const { confirmar } = require('../../../services/bodega/confirmacion');
const { listar, resolver } = require('../../../services/bodega/incidencias');

const ADMIN = { id: 1, contexto: 'usuarios', rol_nombre: 'Administrador' };
const SUPERVISOR = { id: 4, contexto: 'acceso_trabajadores' };

function escenario() {
  reiniciar({
    productos: [
      { id: 1, nombre: 'Guantes', estado: 1, stock: 20, costo_unitario: 900, precio: 1500 },
      { id: 2, nombre: 'Cloro', estado: 1, stock: 7, costo_unitario: null, precio: 800 },
      { id: 3, nombre: 'Mascarilla', estado: 1, stock: 2, costo_unitario: null, precio: null }
    ],
    solicitudes: [{ id: 1, estado: 'LISTA_ENTREGA', centro_costo_id: 3, trabajador_id: 4, usuario_id: null, observacion: 'urgente', lista_insumo_id: null }],
    items: [
      { id: 1, solicitud_id: 1, producto_id: 1, cantidad_pedida: 5, cantidad_asignada: 5, cantidad_faltante: 0 },
      { id: 2, solicitud_id: 1, producto_id: 2, cantidad_pedida: 3, cantidad_asignada: 3, cantidad_faltante: 0 }
    ],
    centros: [{ id: 3, numero_cc: 1, estado: 1, clienteId: null }],
    usuarios: [{ id: 1, nombre: 'Admin', apellido: 'Limpiecito' }],
    trabajadores: [{ id: 4, nombre: 'Sup', apellido: 'Prueba' }],
    movimientos: [], listas: [], lineas: [], auditoria: []
  });
}
const fila = (t, id) => tabla(t).filter((f) => f.id === id)[0];
const DIFERENCIAS = [{ item_id: 1, ok: 3, danado: 1, no_llego: 1, motivo: 'caja rota' }];

const incidenciaDe = (tipo) => tabla('incidencias').filter((i) => i.tipo === tipo)[0];
const salidas = () => tabla('movimientos').filter((m) => m.referencia_tipo === 'entrega_incidencias');
const resolverla = (tipo, resolucion, motivo) => resolver(incidenciaDe(tipo).id, { resolucion: resolucion, motivo: motivo === undefined ? 'm' : motivo }, ADMIN);

beforeEach(async () => {
  escenario();
  await entrega.entregar(1, ADMIN);
  await confirmar(1, DIFERENCIAS, SUPERVISOR);
});

it.each([
  ['DANADO', 'REPONER', 19, 900, 'RESUELTA'],
  ['DANADO', 'SIN_REPOSICION', 20, 0, 'RESUELTA'],
  ['DANADO', 'RECHAZAR', 20, 900, 'RECHAZADA'],
  ['NO_LLEGO', 'REPONER', 19, 900, 'RESUELTA'],
  ['NO_LLEGO', 'SIN_REPOSICION', 20, 0, 'RESUELTA'],
  ['NO_LLEGO', 'ENVIAR_DE_BODEGA', 20, 900, 'RESUELTA'],
  ['NO_LLEGO', 'DEVOLVER_A_STOCK', 21, 0, 'RESUELTA'],
  ['NO_LLEGO', 'RECHAZAR', 20, 900, 'RECHAZADA']
])('%s + %s: stock %i, cargo %i', async (tipo, resolucion, stock, cargo, estado) => {
  const antes = tabla('listas').length;
  const r = await resolverla(tipo, resolucion);
  expect(r).toMatchObject({ estado: estado, resolucion: resolucion, producto: 'Guantes', numero_cc: 1 });
  expect(fila('productos', 1).stock).toBe(stock);
  expect(tabla('listas').slice(antes).reduce((a, l) => a + l.total, 0)).toBe(cargo);
  expect(incidenciaDe(tipo)).toMatchObject({ estado: estado, resuelta_por: 1 });
  expect(incidenciaDe(tipo).resuelta_at).toBeInstanceOf(Date);
  expect(incidenciaDe(tipo).lista_insumo_id || null).toBe(cargo ? tabla('listas')[antes].id : null);
  expect(salidas().map((m) => m.tipo)).toEqual(resolucion === 'REPONER' ? ['SALIDA_SOLICITUD'] : resolucion === 'DEVOLVER_A_STOCK' ? ['REVERSA'] : []);
  expect(tabla('auditoria').slice(-1)[0]).toMatchObject({ entidad: 'entrega_incidencias', accion: 'RESOLVER' });
});

it('DANADO no admite DEVOLVER_A_STOCK', async () => {
  await expect(resolverla('DANADO', 'DEVOLVER_A_STOCK')).rejects.toMatchObject({ code: 'RESOLUCION_NO_VALIDA', httpStatus: 400 });
  expect(incidenciaDe('DANADO').estado).toBe('PENDIENTE');
});

it('RECHAZAR sin motivo', async () => {
  await expect(resolverla('DANADO', 'RECHAZAR', '  ')).rejects.toMatchObject({ code: 'MOTIVO_REQUERIDO' });
  expect(incidenciaDe('DANADO').estado).toBe('PENDIENTE');
});

it('sin stock para reponer: 409 STOCK_INSUFICIENTE y sigue PENDIENTE', async () => {
  fila('productos', 1).stock = 0;
  await expect(resolverla('DANADO', 'REPONER')).rejects.toMatchObject({ code: 'STOCK_INSUFICIENTE', httpStatus: 409 });
  expect(incidenciaDe('DANADO').estado).toBe('PENDIENTE');
  expect(salidas()).toHaveLength(0);
});

it('dos resoluciones simultáneas: una sola se aplica', async () => {
  const r = await Promise.allSettled([resolverla('DANADO', 'REPONER'), resolverla('DANADO', 'REPONER')]);
  expect(r.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
  expect(r.filter((x) => x.status === 'rejected')[0].reason).toMatchObject({ code: 'INCIDENCIA_YA_RESUELTA', httpStatus: 409 });
  expect(salidas()).toHaveLength(1);
  expect(fila('productos', 1).stock).toBe(19);
});

it('no crea la lista en un centro cerrado', async () => {
  fila('centros', 3).estado = 0;
  await expect(resolverla('DANADO', 'REPONER')).rejects.toMatchObject({ code: 'CENTRO_CERRADO' });
  expect(salidas()).toHaveLength(0);
  expect(fila('productos', 1).stock).toBe(20);
});

it('listar filtra por estado e incluye centro y producto', async () => {
  await resolverla('DANADO', 'SIN_REPOSICION');
  const r = await listar({ estado: 'PENDIENTE', page: 1, limit: 20 });
  expect(r.meta).toEqual({ page: 1, limit: 20, total: 1 });
  expect(r.data[0]).toMatchObject({ solicitud_id: 1, numero_cc: 1, producto: 'Guantes', tipo: 'NO_LLEGO', cantidad: 1, valor: 900 });
});

it('borde HTTP: resolución desconocida o motivo largo -> VALIDATION_ERROR', () => {
  const { validarResolucion } = require('../../../api/v1/bodega/entrega-controlador');
  expect(validarResolucion({ resolucion: 'REPONER' })).toEqual({ resolucion: 'REPONER', motivo: '' });
  [{}, { resolucion: 'OTRA' }, { resolucion: 'RECHAZAR', motivo: 'x'.repeat(256) }].forEach((body) => {
    expect(() => validarResolucion(body)).toThrow(expect.objectContaining({ code: 'VALIDATION_ERROR' }));
  });
});
