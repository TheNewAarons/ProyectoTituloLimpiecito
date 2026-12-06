/**
 * H-SEC-07 — Quitar un trabajador de un centro (DELETE /detalle/eliminar-asociacion/:id) debe tocar SOLO la
 * liquidación de esa asociación (centro_costo_trabajadores.liquidacioneId), nunca la liquidación cuyo id
 * coincide por casualidad con el id de la asociación.
 */
const mockT = { LOCK: { UPDATE: 'UPDATE' } };
const mockModelo = () => ({ findById: jest.fn(), findOne: jest.fn(), destroy: jest.fn(async () => 1), update: jest.fn(), hasMany: jest.fn(), belongsTo: jest.fn() });
jest.mock('../../database/database', () => ({ sequelize: { transaction: jest.fn((fn) => fn(mockT)) } }));
jest.mock('../../modelos/sistema_base/Lista_insumo', () => mockModelo());
jest.mock('../../modelos/sistema_base/Linea_insumo', () => mockModelo());
jest.mock('../../modelos/sistema_base/CcEgreso', () => mockModelo());
jest.mock('../../modelos/sistema_base/CcIngreso', () => mockModelo());
jest.mock('../../modelos/sistema_base/Centro_costo_trabajadore', () => mockModelo());
jest.mock('../../modelos/sistema_base/Producto', () => mockModelo());
jest.mock('../../modelos/sistema_base/Centro_costo', () => mockModelo());
jest.mock('../../modelos/sistema_base/Liquidacion', () => mockModelo());
jest.mock('../../modelos/sistema_bodega/Movimiento_bodega', () => mockModelo());
jest.mock('../../services/auditoria', () => ({ auditar: jest.fn() }));
jest.mock('../../services/bodega/kardex', () => ({}));

const Asociacion = require('../../modelos/sistema_base/Centro_costo_trabajadore');
const Liquidacion = require('../../modelos/sistema_base/Liquidacion');
const controlador = require('../../api/apartado_base/detalle_centro/controlador');

const res = () => ({ json: jest.fn(), send: jest.fn() });

beforeEach(() => jest.clearAllMocks());

test('quitar la asociación 5 (con su liquidación 42) no borra la liquidación 5 de otro trabajador', async () => {
  Asociacion.findById.mockResolvedValue({ id: 5, trabajadoreId: 3, centroCostoId: 7, liquidacioneId: 42 });
  const liquidaciones = {};
  Liquidacion.findById.mockImplementation(async (id) => (liquidaciones[id] = {
    id: id, estado_pago: 'EN_ESPERA', get: () => ({ id: id }), update: jest.fn(async () => null)
  }));
  const r = res();
  await controlador.eliminarAsociacionCentroTrabajador({ params: { id: '5' }, usuario: { id: 1, contexto: 'usuarios' } }, r);
  const liquidacionesTocadas = Liquidacion.destroy.mock.calls.map((c) => String(c[0].where.id));
  expect(liquidacionesTocadas).not.toContain('5');
  expect(Liquidacion.findById).not.toHaveBeenCalledWith('5', expect.anything());
  expect(liquidaciones[42].update).toHaveBeenCalledWith({ estado_pago: 'ANULADA' }, expect.anything());
  expect(r.json).toHaveBeenCalledWith({ numero_eliminado: 1 });
});

test('liquidación pagada: responde 409 con el mensaje y no quita al trabajador', async () => {
  Asociacion.findById.mockResolvedValue({ id: 5, liquidacioneId: 42 });
  Liquidacion.findById.mockResolvedValue({ id: 42, estado_pago: 'PAGADA', get: () => ({}), update: jest.fn() });
  const r = { status: jest.fn(() => r), json: jest.fn(() => r), send: jest.fn() };
  await controlador.eliminarAsociacionCentroTrabajador({ params: { id: '5' }, usuario: { id: 1, contexto: 'usuarios' } }, r);
  expect(r.status).toHaveBeenCalledWith(409);
  expect(r.json.mock.calls[0][0].error.code).toBe('LIQUIDACION_PAGADA');
  expect(Asociacion.destroy).not.toHaveBeenCalled();
});
