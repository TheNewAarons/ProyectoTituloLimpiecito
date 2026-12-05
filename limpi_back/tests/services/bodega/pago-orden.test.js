/** RF-BOD-03: pagar una orden de compra crea un egreso PAGADO en la caja del mes del pago (antes o después de recibir). */
const mockT = { LOCK: { SHARE: 'SHARE', UPDATE: 'UPDATE' } };
jest.mock('../../../database/database', () => ({ sequelize: { transaction: jest.fn((fn) => fn(mockT)) } }));
jest.mock('../../../modelos/sistema_bodega/Orden_compra', () => ({ findById: jest.fn() }));
jest.mock('../../../modelos/sistema_bodega/Orden_compra_item', () => ({ findAll: jest.fn() }));
jest.mock('../../../modelos/sistema_bodega/Proveedor', () => ({ findById: jest.fn() }));
jest.mock('../../../modelos/sistema_base/Egreso', () => ({ findById: jest.fn(), create: jest.fn() }));
jest.mock('../../../services/auditoria', () => ({ auditar: jest.fn() }));
jest.mock('../../../services/caja/periodo', () => ({ buscarCajaPorPeriodo: jest.fn() }));
jest.mock('../../../services/facturas/pago', () => ({ validarFechaPago: jest.fn() }));

const Orden = require('../../../modelos/sistema_bodega/Orden_compra');
const Item = require('../../../modelos/sistema_bodega/Orden_compra_item');
const Proveedor = require('../../../modelos/sistema_bodega/Proveedor');
const Egreso = require('../../../modelos/sistema_base/Egreso');
const { auditar } = require('../../../services/auditoria');
const { buscarCajaPorPeriodo } = require('../../../services/caja/periodo');
const { totales, estadoPago, pagarOrden } = require('../../../services/bodega/pago-orden');

const ctx = { usuario: { id: 1, contexto: 'usuarios' }, ip: '::1' };
const datos = { fecha_pago: '2026-12-05', monto: 150000, numero_documento: 'F-123' };
const orden = (estado, egresoId) => {
  const o = { id: 9, estado: estado, proveedor_id: 4, egreso_id: egresoId || null };
  o.get = () => Object.assign({}, o);
  o.update = jest.fn(async (c) => Object.assign(o, c));
  return o;
};

beforeEach(() => {
  jest.clearAllMocks();
  buscarCajaPorPeriodo.mockResolvedValue({ id: 30, estado: 1 });
  Proveedor.findById.mockResolvedValue({ id: 4, nombre: 'Distribuidora Norte' });
  Egreso.create.mockImplementation(async (e) => Object.assign({ id: 77 }, e));
});

test('totales: pedido y recibido al costo de cada línea; las líneas sin costo no suman', () => {
  expect(totales([
    { cantidad: 10, cantidad_recibida: 8, costo_unitario: '1000' },
    { cantidad: 5, cantidad_recibida: 0, costo_unitario: null }
  ])).toEqual({ pedido: 10000, recibido: 8000, lineas_sin_costo: 1 });
});

test('pagar una orden ENVIADA (antes de recibir): egreso PAGADO en la caja del mes, enlazado y auditado', async () => {
  const o = orden('ENVIADA');
  Orden.findById.mockResolvedValue(o);
  const r = await pagarOrden(9, datos, ctx);
  expect(buscarCajaPorPeriodo).toHaveBeenCalledWith('2026-12', expect.objectContaining({ lock: 'SHARE' }));
  expect(Egreso.create).toHaveBeenCalledWith(expect.objectContaining({
    monto: 150000, estado_pago: 'PAGADA', fecha_pago: '2026-12-05', cajaId: 30, tipo: 1,
    tipo_documento: 'FACTURA', numero_documento: 'F-123', comentario: 'Orden de compra N° 9 - Distribuidora Norte'
  }), expect.anything());
  expect(o.update).toHaveBeenCalledWith({ egreso_id: 77 }, expect.anything());
  expect(auditar).toHaveBeenCalledTimes(2);
  expect(r).toMatchObject({ orden_id: 9, egreso_id: 77, periodo: '2026-12' });
});

test('también se paga una orden ya RECIBIDA (proveedor con crédito)', async () => {
  Orden.findById.mockResolvedValue(orden('RECIBIDA'));
  await pagarOrden(9, datos, ctx);
  expect(Egreso.create).toHaveBeenCalled();
});

test('un BORRADOR o una ANULADA no se pagan', async () => {
  for (const estado of ['BORRADOR', 'ANULADA']) {
    Orden.findById.mockResolvedValue(orden(estado));
    await expect(pagarOrden(9, datos, ctx)).rejects.toMatchObject({ code: 'ORDEN_NO_PAGABLE' });
  }
  expect(Egreso.create).not.toHaveBeenCalled();
});

test('no se paga dos veces; si el egreso anterior se anuló, se puede volver a pagar', async () => {
  Orden.findById.mockResolvedValue(orden('ENVIADA', 50));
  Egreso.findById.mockResolvedValue({ id: 50, estado: 1, estado_pago: 'PAGADA' });
  await expect(pagarOrden(9, datos, ctx)).rejects.toMatchObject({ code: 'ORDEN_YA_PAGADA' });
  Egreso.findById.mockResolvedValue({ id: 50, estado: -1, estado_pago: 'ANULADA' });
  await pagarOrden(9, datos, ctx);
  expect(Egreso.create).toHaveBeenCalledTimes(1);
});

test('pago revertido (egreso PENDIENTE): la orden queda por pagar y al pagar se reutiliza el mismo egreso', async () => {
  const revertido = { id: 50, estado: 1, estado_pago: 'PENDIENTE', monto: 9000, fecha_pago: null, cajaId: 20 };
  revertido.get = () => Object.assign({}, revertido);
  revertido.update = jest.fn(async (c) => Object.assign(revertido, c));
  Egreso.findById.mockResolvedValue(revertido);
  Item.findAll.mockResolvedValue([{ cantidad: 10, cantidad_recibida: 0, costo_unitario: 1000 }]);

  Orden.findById.mockResolvedValue(orden('ENVIADA', 50));
  expect(await estadoPago(9)).toMatchObject({ estado: 'POR_PAGAR', pagable: true, pago_revertido: true, egreso: null });

  const o = orden('ENVIADA', 50);
  Orden.findById.mockResolvedValue(o);
  const r = await pagarOrden(9, datos, ctx);
  expect(Egreso.create).not.toHaveBeenCalled();
  expect(o.update).not.toHaveBeenCalled();
  expect(revertido.update).toHaveBeenCalledWith(expect.objectContaining({
    monto: 150000, estado_pago: 'PAGADA', fecha_pago: '2026-12-05', cajaId: 30, numero_documento: 'F-123'
  }), expect.anything());
  expect(auditar).toHaveBeenCalledWith(expect.objectContaining({ entidad: 'egresos', entidad_id: 50, accion: 'PAGO' }));
  expect(r).toMatchObject({ egreso_id: 50, reutilizado: true });
});

test('caja del mes cerrada o monto inválido: no crea nada', async () => {
  Orden.findById.mockResolvedValue(orden('ENVIADA'));
  buscarCajaPorPeriodo.mockResolvedValue({ id: 30, estado: 0 });
  await expect(pagarOrden(9, datos, ctx)).rejects.toMatchObject({ code: 'MES_CERRADO' });
  await expect(pagarOrden(9, Object.assign({}, datos, { monto: 0 }), ctx)).rejects.toMatchObject({ code: 'MONTO_INVALIDO' });
  await expect(pagarOrden(9, Object.assign({}, datos, { monto: 10.5 }), ctx)).rejects.toMatchObject({ code: 'MONTO_INVALIDO' });
  expect(Egreso.create).not.toHaveBeenCalled();
});

test('estado: por pagar con monto sugerido; pagada avisa si llegó menos de lo pagado', async () => {
  Item.findAll.mockResolvedValue([{ cantidad: 10, cantidad_recibida: 8, costo_unitario: 1000 }]);
  Orden.findById.mockResolvedValue(orden('ENVIADA'));
  expect(await estadoPago(9)).toMatchObject({ estado: 'POR_PAGAR', pagable: true, totales: { pedido: 10000, recibido: 8000 } });

  Orden.findById.mockResolvedValue(orden('RECIBIDA_PARCIAL', 50));
  Egreso.findById.mockResolvedValue({ id: 50, estado: 1, estado_pago: 'PAGADA', monto: 10000, fecha_pago: '2026-12-05' });
  expect(await estadoPago(9)).toMatchObject({ estado: 'PAGADA', pagable: false, recibido_menor_que_pagado: true, egreso: { id: 50, monto: 10000 } });

  Orden.findById.mockResolvedValue(orden('BORRADOR'));
  expect(await estadoPago(9)).toMatchObject({ estado: 'NO_APLICA', pagable: false });
});
