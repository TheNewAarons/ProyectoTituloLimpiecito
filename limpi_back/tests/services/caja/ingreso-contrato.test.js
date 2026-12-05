/** AUT-043: el centro se crea junto con su factura de contrato PENDIENTE (misma transacción). */
jest.mock('../../../database/database', () => ({ sequelize: { transaction: jest.fn((cb) => cb({})) } }));
jest.mock('../../../modelos/sistema_base/Centro_costo', () => ({ create: jest.fn() }));
jest.mock('../../../modelos/sistema_base/CcIngreso', () => ({ create: jest.fn() }));
jest.mock('../../../services/auditoria', () => ({ auditar: jest.fn() }));

const Centro = require('../../../modelos/sistema_base/Centro_costo');
const CcIngreso = require('../../../modelos/sistema_base/CcIngreso');
const { auditar } = require('../../../services/auditoria');
const { crearCentroConContrato } = require('../../../services/caja/ingreso-contrato');

beforeEach(() => jest.clearAllMocks());

test('crea la factura PENDIENTE por el precio del contrato y la audita', async () => {
  Centro.create.mockResolvedValue({ id: 7, precio_servicio: 450000, fecha_inicio: '2026-12-01' });
  CcIngreso.create.mockResolvedValue({ id: 3 });
  const centro = await crearCentroConContrato({ precio_servicio: 450000 }, { usuario: { id: 1 } });
  expect(centro.id).toBe(7);
  expect(CcIngreso.create).toHaveBeenCalledWith(expect.objectContaining({
    monto: 450000, estado_pago: 'PENDIENTE', fecha_pago: null, centroCostoId: 7, fecha: '2026-12-01'
  }), expect.anything());
  expect(auditar).toHaveBeenCalledWith(expect.objectContaining({ entidad: 'cc_ingresos', accion: 'CREAR' }));
});

test('sin precio no crea factura', async () => {
  Centro.create.mockResolvedValue({ id: 8, precio_servicio: 0 });
  await crearCentroConContrato({ precio_servicio: 0 });
  expect(CcIngreso.create).not.toHaveBeenCalled();
});
