/**
 * AUT-043 (RF-CAJA-01): con `cajaDelCobro`, pagar / revertir / anular un ingreso exigen abierta la caja
 * del mes del cobro (fecha_pago; legacy sin fecha_pago: mes de `fecha`). Mismo patrón de pago.test.js.
 */
jest.mock('../../../database/database', () => ({ sequelize: { transaction: jest.fn() } }));
jest.mock('../../../modelos/sistema_base/CcIngreso', () => ({ findById: jest.fn() }));
jest.mock('../../../modelos/sistema_base/Caja', () => ({ findById: jest.fn() }));
jest.mock('../../../modelos/sistema_base/Centro_costo', () => ({ findById: jest.fn(), decrement: jest.fn() }));
jest.mock('../../../services/caja/saldo', () => ({ calcularSaldo: jest.fn(), aEnteroCLP: jest.fn(Number) }));
jest.mock('../../../services/auditoria', () => ({ auditar: jest.fn() }));
jest.mock('../../../services/caja/periodo', () => ({ buscarCajaPorPeriodo: jest.fn() }));

const db = require('../../../database/database');
const CcIngreso = require('../../../modelos/sistema_base/CcIngreso');
const { buscarCajaPorPeriodo } = require('../../../services/caja/periodo');
const { pagar, anular, revertir, fechaDelCobro } = require('../../../services/facturas/pago');

const CONFIG = { modelo: CcIngreso, entidad: 'cc_ingresos', impactaCaja: false, cajaDelCobro: true };
const usuario = { id: 1, contexto: 'usuarios' };

function instancia(data) {
  const inst = Object.assign({}, data);
  inst.get = jest.fn(() => Object.assign({}, inst));
  inst.update = jest.fn((c) => { Object.assign(inst, c); return Promise.resolve(inst); });
  return inst;
}

beforeEach(() => {
  jest.clearAllMocks();
  const t = { LOCK: { UPDATE: 'U', SHARE: 'S' } };
  db.sequelize.transaction.mockImplementation((o, cb) => Promise.resolve().then(() => (cb || o)(t)));
});

const cajaPorPeriodo = (estados) => buscarCajaPorPeriodo.mockImplementation((p) =>
  Promise.resolve(estados[p] === undefined ? null : { id: 1, periodo: p, estado: estados[p] }));

test('fechaDelCobro: fecha_pago o, si es legacy, el mes de fecha (hora de Santiago)', () => {
  expect(fechaDelCobro({ fecha_pago: '2026-12-03' })).toBe('2026-12-03');
  expect(fechaDelCobro({ fecha_pago: null, fecha: new Date('2026-12-01T02:00:00Z') })).toBe('2026-11-01');
});

test('pagar exige la caja abierta del mes de fecha_pago', async () => {
  cajaPorPeriodo({ '2026-12': 0 });
  CcIngreso.findById.mockResolvedValue(instancia({ id: 5, estado_pago: 'PENDIENTE' }));
  await expect(pagar(CONFIG, 5, { fecha_pago: '2026-12-02', usuario })).rejects.toMatchObject({ code: 'MES_CERRADO' });
  expect(CcIngreso.findById).not.toHaveBeenCalled();
});

test('pagar con la caja abierta deja el ingreso PAGADA con su fecha', async () => {
  cajaPorPeriodo({ '2026-12': 1 });
  const fila = instancia({ id: 5, estado_pago: 'PENDIENTE' });
  CcIngreso.findById.mockResolvedValue(fila);
  await pagar(CONFIG, 5, { fecha_pago: '2026-12-02', usuario });
  expect(fila.update).toHaveBeenCalledWith({ estado_pago: 'PAGADA', fecha_pago: '2026-12-02' }, expect.anything());
});

test('pagar con fecha anterior al corte no exige caja (regla histórica)', async () => {
  cajaPorPeriodo({ '2026-11': 0 });
  const fila = instancia({ id: 5, estado_pago: 'PENDIENTE' });
  CcIngreso.findById.mockResolvedValue(fila);
  await pagar(CONFIG, 5, { fecha_pago: '2026-11-20', usuario });
  expect(buscarCajaPorPeriodo).not.toHaveBeenCalled();
  expect(fila.estado_pago).toBe('PAGADA');
});

test('revertir un cobro de un mes cerrado: MES_CERRADO y no cambia nada', async () => {
  cajaPorPeriodo({ '2026-12': 0 });
  const fila = instancia({ id: 5, estado_pago: 'PAGADA', fecha_pago: '2026-12-02' });
  CcIngreso.findById.mockResolvedValue(fila);
  await expect(revertir(CONFIG, 5, { motivo: 'error', usuario })).rejects.toMatchObject({ code: 'MES_CERRADO' });
  expect(fila.update).not.toHaveBeenCalled();
});

test('anular un ingreso legacy PAGADA sin fecha_pago usa el mes de su fecha', async () => {
  cajaPorPeriodo({ '2026-12': 0 });
  const fila = instancia({ id: 5, estado_pago: 'PAGADA', fecha_pago: null, fecha: new Date('2026-12-03T15:00:00Z') });
  CcIngreso.findById.mockResolvedValue(fila);
  await expect(anular(CONFIG, 5, { motivo: 'error', usuario })).rejects.toMatchObject({ code: 'MES_CERRADO' });
  expect(buscarCajaPorPeriodo).toHaveBeenCalledWith('2026-12', expect.anything());
});

test('anular un ingreso legacy de antes del corte no exige su caja (solo el centro, como antes)', async () => {
  const fila = instancia({ id: 5, estado_pago: 'PAGADA', fecha_pago: null, fecha: new Date('2026-10-15T15:00:00Z') });
  CcIngreso.findById.mockResolvedValue(fila);
  await anular(CONFIG, 5, { motivo: 'error', usuario });
  expect(buscarCajaPorPeriodo).not.toHaveBeenCalled();
  expect(fila.estado_pago).toBe('ANULADA');
});

test('anular un ingreso PENDIENTE no exige caja (nunca entró)', async () => {
  const fila = instancia({ id: 5, estado_pago: 'PENDIENTE', fecha_pago: null });
  CcIngreso.findById.mockResolvedValue(fila);
  await anular(CONFIG, 5, { motivo: 'error', usuario });
  expect(buscarCajaPorPeriodo).not.toHaveBeenCalled();
  expect(fila.estado_pago).toBe('ANULADA');
});

test('si el cobro cambió entre la lectura y el bloqueo: CAJA_CAMBIO_CONCURRENTE', async () => {
  cajaPorPeriodo({ '2026-12': 1 });
  CcIngreso.findById
    .mockResolvedValueOnce(instancia({ id: 5, estado_pago: 'PAGADA', fecha_pago: '2026-12-02' }))
    .mockResolvedValueOnce(instancia({ id: 5, estado_pago: 'PAGADA', fecha_pago: '2026-12-01' }));
  await expect(revertir(CONFIG, 5, { motivo: 'x', usuario })).rejects.toMatchObject({ code: 'CAJA_CAMBIO_CONCURRENTE' });
});
