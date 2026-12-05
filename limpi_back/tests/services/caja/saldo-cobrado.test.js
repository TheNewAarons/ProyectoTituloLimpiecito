/**
 * AUT-043 (RF-CAJA-01): desde el corte (2026-12) los ingresos de la caja abierta son los cc_ingresos PAGADA
 * cobrados en el mes; antes del corte se mantiene precio_servicio de los centros cerrados.
 */
jest.mock('../../../services/caja/periodo', () => ({ buscarCajaPorPeriodo: jest.fn() }));
jest.mock('../../../modelos/sistema_base/Centro_costo', () => ({ sum: jest.fn(), findAll: jest.fn() }));
jest.mock('../../../modelos/sistema_base/Egreso', () => ({ sum: jest.fn() }));
jest.mock('../../../modelos/sistema_base/CcEgreso', () => ({ sum: jest.fn() }));
jest.mock('../../../modelos/sistema_base/CcIngreso', () => ({ findAll: jest.fn() }));
jest.mock('../../../modelos/sistema_base/Liquidacion', () => ({ sum: jest.fn(), findAll: jest.fn() }));
jest.mock('../../../modelos/sistema_base/Centro_costo_trabajadore', () => ({ findAll: jest.fn() }));

const { buscarCajaPorPeriodo } = require('../../../services/caja/periodo');
const CentroCosto = require('../../../modelos/sistema_base/Centro_costo');
const Egreso = require('../../../modelos/sistema_base/Egreso');
const CcIngreso = require('../../../modelos/sistema_base/CcIngreso');
const Liquidacion = require('../../../modelos/sistema_base/Liquidacion');
const { calcularSaldo } = require('../../../services/caja/saldo');

beforeEach(() => {
  jest.clearAllMocks();
  buscarCajaPorPeriodo.mockResolvedValue({ id: 9, estado: 1, saldo_inicial: '1000' });
  CentroCosto.sum.mockResolvedValue('999999');
  CentroCosto.findAll.mockResolvedValue([]);
  Egreso.sum.mockResolvedValue(NaN);
  Liquidacion.findAll.mockResolvedValue([]);
});

test('desde el corte suma solo lo cobrado (y filtra legacy por el mes de su fecha en Santiago)', async () => {
  CcIngreso.findAll.mockResolvedValue([
    { monto: '300000', fecha_pago: '2026-12-05', fecha: new Date('2026-11-01T12:00:00Z') },
    { monto: '50000', fecha_pago: null, fecha: new Date('2026-12-10T15:00:00Z') },
    { monto: '70000', fecha_pago: null, fecha: new Date('2027-01-01T02:00:00Z') } // 31-12 23:00 en Santiago
  ]);
  const r = await calcularSaldo('2026-12');
  expect(r.ingresos).toBe(420000);
  expect(r.saldo_final).toBe(421000);
  expect(CentroCosto.sum).not.toHaveBeenCalled();
  expect(CcIngreso.findAll.mock.calls[0][0].where.estado_pago).toBe('PAGADA');
});

test('sin cobros en el mes los ingresos son 0 aunque haya centros cerrados', async () => {
  CcIngreso.findAll.mockResolvedValue([]);
  const r = await calcularSaldo('2027-01');
  expect(r.ingresos).toBe(0);
});

test('antes del corte conserva la regla histórica (precio de centros cerrados)', async () => {
  CentroCosto.sum.mockResolvedValue('200000');
  const r = await calcularSaldo('2026-11');
  expect(r.ingresos).toBe(200000);
  expect(CcIngreso.findAll).not.toHaveBeenCalled();
});
