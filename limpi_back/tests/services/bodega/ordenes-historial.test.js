/**
 * RF-BOD-03 (pedido del dueño) — historial de órdenes de compra por mes y proveedor.
 */
jest.mock('../../../modelos/sistema_bodega/Orden_compra', () => ({ findAll: jest.fn(), findById: jest.fn() }));
jest.mock('../../../modelos/sistema_bodega/Orden_compra_item', () => ({ findAll: jest.fn() }));
jest.mock('../../../modelos/sistema_bodega/Proveedor', () => ({ findAll: jest.fn(), findById: jest.fn() }));
jest.mock('../../../modelos/sistema_base/Producto', () => ({ findAll: jest.fn() }));

const Orden_compra = require('../../../modelos/sistema_bodega/Orden_compra');
const Orden_compra_item = require('../../../modelos/sistema_bodega/Orden_compra_item');
const Proveedor = require('../../../modelos/sistema_bodega/Proveedor');
const Producto = require('../../../modelos/sistema_base/Producto');
const servicio = require('../../../services/bodega/ordenes-historial');
const { validarFiltros } = require('../../../api/v1/bodega/ordenes-historial-controlador');

describe('montos', () => {
  test('suma cantidad × costo; las líneas sin costo no suman y marcan sin_precio', () => {
    const m = servicio.montos([
      { cantidad: 10, cantidad_recibida: 4, costo_unitario: '900' },
      { cantidad: 3, cantidad_recibida: 0, costo_unitario: null }
    ]);
    expect(m).toEqual({ monto: 9000, monto_recibido: 3600, sin_precio: true, unidades: 13, unidades_recibidas: 4 });
  });
});

describe('resumir', () => {
  test('total comprado excluye BORRADOR y ANULADA; por recibir = ENVIADA + RECIBIDA_PARCIAL', () => {
    const r = servicio.resumir([
      { estado: 'ENVIADA', proveedor_id: 1, proveedor: 'A', monto: 100, monto_recibido: 0, sin_precio: false },
      { estado: 'RECIBIDA_PARCIAL', proveedor_id: 2, proveedor: 'B', monto: 300, monto_recibido: 100, sin_precio: false },
      { estado: 'RECIBIDA', proveedor_id: 1, proveedor: 'A', monto: 50, monto_recibido: 50, sin_precio: true },
      { estado: 'BORRADOR', proveedor_id: 1, proveedor: 'A', monto: 999, monto_recibido: 0, sin_precio: false },
      { estado: 'ANULADA', proveedor_id: 2, proveedor: 'B', monto: 777, monto_recibido: 0, sin_precio: false }
    ]);
    expect(r.total_comprado).toBe(450);
    expect(r.total_recibido).toBe(150);
    expect(r.ordenes).toBe(5);
    expect(r.ordenes_compradas).toBe(3);
    expect(r.por_recibir).toBe(2);
    expect(r.borradores).toBe(1);
    expect(r.sin_precio).toBe(1);
    expect(r.por_proveedor).toEqual([
      { proveedor_id: 2, proveedor: 'B', monto: 300, ordenes: 1 },
      { proveedor_id: 1, proveedor: 'A', monto: 150, ordenes: 2 }
    ]);
  });
});

describe('historial', () => {
  beforeEach(() => {
    Orden_compra.findAll.mockReset();
    Orden_compra_item.findAll.mockReset();
    Proveedor.findAll.mockReset();
    Producto.findAll.mockReset();
  });

  test('con detalle, cada orden trae sus productos con subtotal (sin precio = null)', async () => {
    Orden_compra.findAll
      .mockResolvedValueOnce([{ id: 2, created_at: new Date('2026-12-10T15:00:00Z'), enviada_at: null, estado: 'RECIBIDA', proveedor_id: 7 }])
      .mockResolvedValueOnce([{ proveedor_id: 7 }]);
    Orden_compra_item.findAll.mockResolvedValue([
      { id: 1, orden_id: 2, producto_id: 5, cantidad: 2, cantidad_recibida: 2, costo_unitario: '1500' },
      { id: 2, orden_id: 2, producto_id: 6, cantidad: 1, cantidad_recibida: 0, costo_unitario: null }
    ]);
    Proveedor.findAll.mockResolvedValue([{ id: 7, nombre: 'Norte' }]);
    Producto.findAll.mockResolvedValue([{ id: 5, nombre: 'Guantes' }, { id: 6, nombre: 'Cloro' }]);

    const r = await servicio.historial({ desde: '2026-12', hasta: '2026-12', detalle: true });

    expect(r.ordenes[0].items).toEqual([
      { producto_id: 5, producto: 'Guantes', cantidad: 2, cantidad_recibida: 2, costo_unitario: 1500, subtotal: 3000 },
      { producto_id: 6, producto: 'Cloro', cantidad: 1, cantidad_recibida: 0, costo_unitario: null, subtotal: null }
    ]);
  });

  test('sin detalle no consulta productos ni agrega items', async () => {
    Orden_compra.findAll
      .mockResolvedValueOnce([{ id: 2, created_at: new Date('2026-12-10T15:00:00Z'), enviada_at: null, estado: 'RECIBIDA', proveedor_id: 7 }])
      .mockResolvedValueOnce([{ proveedor_id: 7 }]);
    Orden_compra_item.findAll.mockResolvedValue([{ id: 1, orden_id: 2, producto_id: 5, cantidad: 2, cantidad_recibida: 2, costo_unitario: 1500 }]);
    Proveedor.findAll.mockResolvedValue([{ id: 7, nombre: 'Norte' }]);
    const r = await servicio.historial({ desde: '2026-12', hasta: '2026-12' });
    expect(Producto.findAll).not.toHaveBeenCalled();
    expect(r.ordenes[0].items).toBeUndefined();
  });

  test('el mes se decide en hora de Santiago y se aplican proveedor y estado en la consulta', async () => {
    Orden_compra.findAll
      .mockResolvedValueOnce([
        // 2026-12-01 02:00 UTC = 30-11 23:00 en Santiago -> noviembre, queda fuera de diciembre
        { id: 1, created_at: new Date('2026-12-01T02:00:00Z'), enviada_at: null, estado: 'ENVIADA', proveedor_id: 7 },
        { id: 2, created_at: new Date('2026-12-10T15:00:00Z'), enviada_at: null, estado: 'ENVIADA', proveedor_id: 7 }
      ])
      .mockResolvedValueOnce([{ proveedor_id: 7 }]);
    Orden_compra_item.findAll.mockResolvedValue([{ orden_id: 2, cantidad: 2, cantidad_recibida: 0, costo_unitario: 1500 }]);
    Proveedor.findAll.mockResolvedValue([{ id: 7, nombre: 'Distribuidora Norte' }]);

    const r = await servicio.historial({ desde: '2026-12', hasta: '2026-12', proveedorId: 7, estado: 'ENVIADA' });

    const where = Orden_compra.findAll.mock.calls[0][0].where;
    expect(where.proveedor_id).toBe(7);
    expect(where.estado).toBe('ENVIADA');
    expect(r.ordenes.map((o) => o.id)).toEqual([2]);
    expect(r.ordenes[0]).toMatchObject({ periodo: '2026-12', proveedor: 'Distribuidora Norte', monto: 3000 });
    expect(r.resumen.total_comprado).toBe(3000);
    expect(r.proveedores).toEqual([{ id: 7, nombre: 'Distribuidora Norte' }]);
  });

  test('sin órdenes no consulta líneas y responde vacío', async () => {
    Orden_compra.findAll.mockResolvedValueOnce([]).mockResolvedValueOnce([]);
    const r = await servicio.historial({ desde: '2026-01', hasta: '2026-03' });
    expect(Orden_compra_item.findAll).not.toHaveBeenCalled();
    expect(r.ordenes).toEqual([]);
    expect(r.resumen.total_comprado).toBe(0);
  });
});

describe('documentoOrden', () => {
  test('trae proveedor con RUT, productos con nombre y totales; null si no existe', async () => {
    Orden_compra.findById.mockResolvedValueOnce(null);
    expect(await servicio.documentoOrden(99)).toBeNull();

    Orden_compra.findById.mockResolvedValueOnce({ id: 3, created_at: new Date('2026-12-02T15:00:00Z'), enviada_at: null, estado: 'ENVIADA', proveedor_id: 7 });
    Orden_compra_item.findAll.mockResolvedValue([{ id: 1, orden_id: 3, producto_id: 5, cantidad: 4, cantidad_recibida: 0, costo_unitario: 250 }]);
    Proveedor.findById.mockResolvedValue({ nombre: 'Norte', rut: '76.111.111-1', email: null, telefono: null, contacto: 'Ana' });
    Producto.findAll.mockResolvedValue([{ id: 5, nombre: 'Guantes' }]);

    const d = await servicio.documentoOrden(3);
    expect(d).toMatchObject({ id: 3, estado: 'ENVIADA', monto: 1000, unidades: 4, proveedor: { nombre: 'Norte', rut: '76.111.111-1', contacto: 'Ana' } });
    expect(d.items).toEqual([{ producto_id: 5, producto: 'Guantes', cantidad: 4, cantidad_recibida: 0, costo_unitario: 250, subtotal: 1000 }]);
  });
});

describe('validarFiltros', () => {
  test('por defecto usa el mes actual en desde y hasta', () => {
    const f = validarFiltros({});
    expect(f.desde).toMatch(/^\d{4}-\d{2}$/);
    expect(f.desde).toBe(f.hasta);
    expect(f.proveedorId).toBeNull();
    expect(f.estado).toBeNull();
  });

  test('normaliza proveedor_id y estado', () => {
    expect(validarFiltros({ desde: '2026-01', hasta: '2026-03', proveedor_id: '4', estado: 'RECIBIDA' }))
      .toEqual({ desde: '2026-01', hasta: '2026-03', proveedorId: 4, estado: 'RECIBIDA', detalle: false });
    expect(validarFiltros({ detalle: '1' }).detalle).toBe(true);
  });

  test.each([
    [{ desde: '2026-13', hasta: '2026-12' }, 'desde'],
    [{ desde: '2026-05', hasta: '2026-04' }, 'desde'],
    [{ desde: '2024-01', hasta: '2026-12' }, 'desde'],
    [{ proveedor_id: 'abc' }, 'proveedor_id'],
    [{ estado: 'PERDIDA' }, 'estado']
  ])('rechaza %j (400 en %s)', (q, campo) => {
    try {
      validarFiltros(q);
      throw new Error('no lanzó');
    } catch (e) {
      expect(e.httpStatus || e.status || e.statusCode).toBe(400);
      expect(e.details.campo).toBe(campo);
    }
  });
});
