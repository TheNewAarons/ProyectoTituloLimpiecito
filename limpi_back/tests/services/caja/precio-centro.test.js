/** AUT-043: editar el precio del centro ajusta las facturas de contrato por cobrar (sin BD). */
jest.mock('../../../database/database', () => ({ sequelize: { transaction: jest.fn((cb) => cb({ LOCK: { UPDATE: 'U' } })) } }));
jest.mock('../../../modelos/sistema_base/Centro_costo', () => ({ findById: jest.fn(), create: jest.fn() }));
jest.mock('../../../modelos/sistema_base/CcIngreso', () => ({ findAll: jest.fn(), create: jest.fn() }));
jest.mock('../../../services/auditoria', () => ({ auditar: jest.fn() }));

const Centro = require('../../../modelos/sistema_base/Centro_costo');
const CcIngreso = require('../../../modelos/sistema_base/CcIngreso');
const { auditar } = require('../../../services/auditoria');
const { editarPrecioCentro, validarPrecio } = require('../../../services/caja/precio-centro');

const ctx = { usuario: { id: 1 }, motivo: 'cliente renegoció' };

function fila(data) {
  const f = Object.assign({}, data);
  f.get = () => Object.assign({}, f);
  f.update = jest.fn((c) => { Object.assign(f, c); return Promise.resolve(f); });
  return f;
}

let centro;
beforeEach(() => {
  jest.clearAllMocks();
  centro = fila({ id: 7, numero_cc: 12, estado: 1, precio_servicio: 500000 });
  Centro.findById.mockResolvedValue(centro);
  CcIngreso.create.mockImplementation((d) => Promise.resolve(fila(Object.assign({ id: 99 }, d))));
});

test('sube el precio: suma la diferencia a la factura pendiente', async () => {
  const contrato = fila({ id: 3, monto: 500000, estado_pago: 'PENDIENTE' });
  CcIngreso.findAll.mockResolvedValue([contrato]);
  const r = await editarPrecioCentro(7, 600000, ctx);
  expect(centro.precio_servicio).toBe(600000);
  expect(contrato.monto).toBe(600000);
  expect(r.ajuste.tipo).toBe('FACTURA_AJUSTADA');
  expect(auditar).toHaveBeenCalledWith(expect.objectContaining({ entidad: 'centro_costos', accion: 'EDITAR' }));
});

test('baja más que la factura nueva: descuenta de la más nueva a la antigua y anula la que queda en 0', async () => {
  const contrato = fila({ id: 3, monto: 500000, estado_pago: 'PENDIENTE' });
  const ajusteAnterior = fila({ id: 4, monto: 100000, estado_pago: 'PENDIENTE' });
  CcIngreso.findAll.mockResolvedValue([contrato, ajusteAnterior]);
  centro.precio_servicio = 600000;
  const r = await editarPrecioCentro(7, 450000, ctx);
  expect(ajusteAnterior.estado_pago).toBe('ANULADA');
  expect(contrato.monto).toBe(450000);
  expect(r.ajuste.sin_descontar).toBe(0);
});

test('factura ya pagada y sube el precio: crea un Ajuste de contrato por cobrar', async () => {
  CcIngreso.findAll.mockResolvedValue([]);
  const r = await editarPrecioCentro(7, 650000, ctx);
  expect(CcIngreso.create).toHaveBeenCalledWith(expect.objectContaining({
    monto: 150000, comentario: 'Ajuste de contrato', estado_pago: 'PENDIENTE', centroCostoId: 7
  }), expect.anything());
  expect(r.ajuste.tipo).toBe('FACTURA_CREADA');
});

test('factura ya pagada y baja el precio: no toca lo cobrado e informa el monto', async () => {
  CcIngreso.findAll.mockResolvedValue([]);
  const r = await editarPrecioCentro(7, 400000, ctx);
  expect(CcIngreso.create).not.toHaveBeenCalled();
  expect(r.ajuste).toEqual({ tipo: 'SIN_FACTURA_PENDIENTE', monto: 0, sin_descontar: 100000 });
});

test('centro cerrado o mismo precio: rechaza sin cambiar nada', async () => {
  CcIngreso.findAll.mockResolvedValue([]);
  centro.estado = 0;
  await expect(editarPrecioCentro(7, 600000, ctx)).rejects.toMatchObject({ code: 'CENTRO_CERRADO' });
  centro.estado = 1;
  await expect(editarPrecioCentro(7, 500000, ctx)).rejects.toMatchObject({ code: 'SIN_CAMBIO' });
  expect(centro.update).not.toHaveBeenCalled();
});

test('validarPrecio: entero CLP mayor a 0', () => {
  expect(validarPrecio('350000')).toBe(350000);
  expect(() => validarPrecio(0)).toThrow();
  expect(() => validarPrecio(10.5)).toThrow();
  expect(() => validarPrecio('abc')).toThrow();
});
