/** AUT-054: el historial muestra el monto pagado (egreso PAGADA vigente) en vez del presupuestado de la OC. */
jest.mock('../../../modelos/sistema_bodega/Orden_compra', () => ({ findAll: jest.fn() }));
jest.mock('../../../modelos/sistema_bodega/Orden_compra_item', () => ({}));
jest.mock('../../../modelos/sistema_bodega/Proveedor', () => ({}));
jest.mock('../../../modelos/sistema_base/Producto', () => ({}));
jest.mock('../../../modelos/sistema_base/Egreso', () => ({ findAll: jest.fn() }));
jest.mock('../../../services/bodega/ordenes-historial', () => {
  const real = jest.requireActual('../../../services/bodega/ordenes-historial');
  return { historial: jest.fn(), resumir: real.resumir };
});
const Orden = require('../../../modelos/sistema_bodega/Orden_compra');
const Egreso = require('../../../modelos/sistema_base/Egreso');
const base = require('../../../services/bodega/ordenes-historial');
const { historial, aplicarPagos } = require('../../../services/bodega/ordenes-historial-pagado');

const fila = (id, estado, monto, extra) => Object.assign({
  id: id, estado: estado, proveedor_id: 1, proveedor: 'P', monto: monto, monto_recibido: 0, sin_precio: monto === 0
}, extra || {});

test('aplicarPagos: pagada toma el monto del egreso, deja monto_oc y quita sin_precio; no pagada queda igual', () => {
  const r = aplicarPagos([fila(1, 'RECIBIDA', 0), fila(2, 'ENVIADA', 0), fila(3, 'ENVIADA', 5000)], { 1: 12000, 2: 8000 });
  expect(r[0]).toMatchObject({ monto: 12000, monto_oc: 0, monto_recibido: 12000, sin_precio: false, pagada: true });
  expect(r[1]).toMatchObject({ monto: 8000, monto_oc: 0, monto_recibido: 0, sin_precio: false, pagada: true });
  expect(r[2]).toMatchObject({ monto: 5000, monto_oc: 5000, sin_precio: false, pagada: false });
});

test('historial: solo cuenta egresos PAGADA vigentes y recalcula el resumen', async () => {
  base.historial.mockResolvedValue({
    ordenes: [fila(1, 'RECIBIDA', 0), fila(2, 'ENVIADA', 0), fila(3, 'ENVIADA', 0), fila(4, 'BORRADOR', 0)],
    resumen: { total_comprado: 0 }, proveedores: []
  });
  Orden.findAll.mockResolvedValue([{ id: 1, egreso_id: 10 }, { id: 2, egreso_id: 20 }, { id: 3, egreso_id: 30 }]);
  Egreso.findAll.mockResolvedValue([
    { id: 10, monto: '12000', estado: 1, estado_pago: 'PAGADA' },
    { id: 20, monto: 9000, estado: -1, estado_pago: 'PAGADA' }, // anulado: no paga
    { id: 30, monto: 7000, estado: 1, estado_pago: 'PENDIENTE' } // pago revertido
  ]);
  const data = await historial({ desde: '2026-12', hasta: '2026-12' });
  expect(data.ordenes.map((o) => o.monto)).toEqual([12000, 0, 0, 0]);
  expect(data.resumen.total_comprado).toBe(12000);
  expect(data.resumen.total_recibido).toBe(12000);
  expect(data.resumen.sin_precio).toBe(3);
  expect(data.resumen.por_proveedor).toEqual([{ proveedor_id: 1, proveedor: 'P', monto: 12000, ordenes: 3 }]);
});

test('historial sin órdenes no consulta pagos', async () => {
  Orden.findAll.mockClear();
  base.historial.mockResolvedValue({ ordenes: [], resumen: {}, proveedores: [] });
  const data = await historial({ desde: '2026-12', hasta: '2026-12' });
  expect(data.ordenes).toEqual([]);
  expect(Orden.findAll).not.toHaveBeenCalled();
});
