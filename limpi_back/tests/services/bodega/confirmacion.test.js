/**
 * RF-BOD-13 — confirmación de recepción (services/bodega/confirmacion.js) sobre la BD en memoria.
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
const solicitudes = require('../../../services/bodega/solicitudes');
const { repartir } = require('../../../services/bodega/consumo');
const { confirmar } = require('../../../services/bodega/confirmacion');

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

it('repartir no pierde pesos', () => expect(repartir(1000, [1, 1, 1])).toEqual([333, 334, 333]));

describe('confirmar recepción', () => {
  beforeEach(async () => { escenario(); await entrega.entregar(1, ADMIN); });

  it('todo OK: carga todo al centro y queda ENTREGADA sin incidencias', async () => {
    const s = await confirmar(1, null, SUPERVISOR);
    expect(s.estado).toBe('ENTREGADA');
    expect(tabla('listas')[0]).toMatchObject({ total: 6900, usuarioCreaId: 1, usuarioApruebaId: 1, estado: 1, centroCostoId: 3 });
    expect(tabla('lineas').map((l) => [l.productoId, l.cantidad, l.precio, l.total_linea])).toEqual([[1, 5, 900, 4500], [2, 3, 800, 2400]]);
    expect(fila('solicitudes', 1)).toMatchObject({ confirmada_por: 4, confirmada_contexto: 'acceso_trabajadores', lista_insumo_id: 1 });
    expect(fila('solicitudes', 1).entregada_at).toBeInstanceOf(Date);
    expect(tabla('incidencias')).toHaveLength(0);
    expect(tabla('auditoria').map((a) => a.accion)).toEqual(['DESPACHO', 'CREAR', 'ENTREGA']); // AUT-051: CREAR de la lista de insumos
  });

  it('con diferencias: carga solo lo OK y crea una incidencia por tipo', async () => {
    await confirmar(1, DIFERENCIAS, SUPERVISOR);
    expect(tabla('listas')[0].total).toBe(2700 + 2400);
    expect(tabla('incidencias').map((i) => [i.tipo, i.cantidad, i.valor, i.costo_unitario, i.estado, i.motivo]))
      .toEqual([['DANADO', 1, 900, 900, 'PENDIENTE', 'caja rota'], ['NO_LLEGO', 1, 900, 900, 'PENDIENTE', 'caja rota']]);
    expect(fila('productos', 1).stock).toBe(20);
  });

  it('nada llegó bien: ENTREGADA sin lista de consumo', async () => {
    await confirmar(1, [{ item_id: 1, ok: 0, danado: 5, no_llego: 0, motivo: 'm' }, { item_id: 2, ok: 0, danado: 0, no_llego: 3, motivo: 'm' }], SUPERVISOR);
    expect(tabla('listas')).toHaveLength(0);
    expect(fila('solicitudes', 1)).toMatchObject({ estado: 'ENTREGADA', lista_insumo_id: null });
  });

  it('RF-BOD-06: carga al centro el valor con que el kardex sacó lo asignado', async () => {
    escenario(); // las salidas de kardex existen antes del despacho
    const mov = { tipo: 'SALIDA_SOLICITUD', referencia_tipo: 'solicitudes_bodega', referencia_id: 1 };
    tabla('movimientos').push(
      Object.assign({ id: 10, referencia_linea_id: 1, cantidad: -3, valor_movimiento: -2700 }, mov),
      Object.assign({ id: 11, referencia_linea_id: 1, cantidad: -2, valor_movimiento: -2001 }, mov),
      Object.assign({ id: 12, referencia_linea_id: 2, cantidad: -3, valor_movimiento: null }, mov)
    );
    await entrega.entregar(1, ADMIN);
    await confirmar(1, null, SUPERVISOR);
    // 4701 no divide por 5: dos líneas, cada una con precio × cantidad = total
    expect(tabla('lineas').map((l) => [l.productoId, l.cantidad, l.precio, l.total_linea])).toEqual([[1, 4, 940, 3760], [1, 1, 941, 941], [2, 3, 800, 2400]]);
    expect(tabla('listas')[0].total).toBe(7101);
  });

  it('cobra el costo del despacho aunque el producto cambie de precio antes de confirmar', async () => {
    fila('productos', 1).costo_unitario = 5000;
    fila('productos', 2).precio = 5000;
    expect((await entrega.formatoEntrega(1, ADMIN)).total).toBe(6900);
    await confirmar(1, null, SUPERVISOR);
    expect(tabla('lineas').map((l) => [l.productoId, l.precio, l.total_linea])).toEqual([[1, 900, 4500], [2, 800, 2400]]);
  });

  it.each([
    [[{ item_id: 1, ok: 3, danado: 1, no_llego: 0, motivo: 'x' }], 'CANTIDADES_NO_CUADRAN'],
    [[{ item_id: 1, ok: 4, danado: 1, no_llego: 0, motivo: '  ' }], 'MOTIVO_REQUERIDO'],
    [[{ item_id: 99, ok: 1, danado: 0, no_llego: 0 }], 'ITEM_NO_EXISTE']
  ])('rechaza %j', async (items, code) => {
    await expect(confirmar(1, items, SUPERVISOR)).rejects.toMatchObject({ code: code, httpStatus: 400 });
    expect(fila('solicitudes', 1).estado).toBe('EN_TRANSITO');
    expect(tabla('incidencias')).toHaveLength(0);
  });

  it('centro cerrado: no confirma ni deja incidencias', async () => {
    fila('centros', 3).estado = 0;
    await expect(confirmar(1, DIFERENCIAS, SUPERVISOR)).rejects.toMatchObject({ code: 'CENTRO_CERRADO' });
    expect(tabla('incidencias')).toHaveLength(0);
    expect(fila('solicitudes', 1).estado).toBe('EN_TRANSITO');
  });

  it('otro supervisor recibe 404', async () => {
    await expect(confirmar(1, null, { id: 9, contexto: 'acceso_trabajadores' })).rejects.toMatchObject({ httpStatus: 404 });
  });

  it('el admin confirma en nombre del supervisor', async () => {
    expect((await confirmar(1, null, ADMIN)).estado).toBe('ENTREGADA');
  });

  it('dos confirmaciones simultáneas: una aplica, la otra 409', async () => {
    const r = await Promise.allSettled([confirmar(1, null, SUPERVISOR), confirmar(1, null, ADMIN)]);
    expect(r.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
    expect(r.filter((x) => x.status === 'rejected')[0].reason).toMatchObject({ code: 'ESTADO_NO_PERMITE_CONFIRMAR', httpStatus: 409 });
    expect(tabla('listas')).toHaveLength(1);
  });

  it('el supervisor ve cantidad enviada e incidencias, no asignada ni costos', async () => {
    await confirmar(1, DIFERENCIAS, SUPERVISOR);
    const s = await solicitudes.obtener(1, SUPERVISOR);
    expect(s.items[0].cantidad_enviada).toBe(5);
    expect(s.items[0].cantidad_asignada).toBeUndefined();
    expect(s.incidencias[0]).toMatchObject({ item_id: 1, producto: 'Guantes', tipo: 'DANADO', cantidad: 1, motivo: 'caja rota', estado: 'PENDIENTE' });
    expect(JSON.stringify(s)).not.toMatch(/costo_unitario|valor|precio/);
  });
});

it('borde HTTP: rechaza cantidades negativas, ítems repetidos y motivos largos', () => {
  const { validarConfirmacion } = require('../../../api/v1/bodega/entrega-controlador');
  const linea = { item_id: 1, ok: 5, danado: 0, no_llego: 0 };
  expect(validarConfirmacion({})).toBeNull();
  expect(validarConfirmacion({ items: [linea] })).toEqual([Object.assign({ motivo: '' }, linea)]);
  [[Object.assign({}, linea, { ok: -1 })], [linea, linea], [Object.assign({}, linea, { motivo: 'x'.repeat(256) })], 'x'].forEach((items) => {
    expect(() => validarConfirmacion({ items: items })).toThrow(expect.objectContaining({ code: 'VALIDATION_ERROR' }));
  });
});
