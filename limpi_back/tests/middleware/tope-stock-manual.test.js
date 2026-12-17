/** Tope de stock del ingreso manual (STOCK_MAXIMO_PRODUCTO, 50.000 por defecto). */
jest.mock('../../modelos/sistema_base/Producto', () => ({ findAll: jest.fn(), findById: jest.fn() }));
const Producto = require('../../modelos/sistema_base/Producto');
const express = require('express');
const request = require('supertest');
const tope = require('../../middleware/tope-stock-manual');

function app() {
  const a = express();
  a.use(express.json());
  a.use('/producto', tope.legacyProducto);
  a.use('/stock', tope.legacyStock);
  a.use(['/bodega/stock-rapido', '/bodega/producto-modelos'], tope.v1Bodega);
  a.use((req, res) => res.json({ llego: true }));
  a.use(require('../../middleware/errores').manejadorErrores);
  return a;
}
const producto = (p) => ({ producto: JSON.stringify(p) });

beforeEach(() => {
  delete process.env.STOCK_MAXIMO_PRODUCTO;
  Producto.findAll.mockResolvedValue([{ id: 7, nombre: 'Cloro', stock: 49990 }]);
  Producto.findById.mockResolvedValue({ stock: 60000 });
});

test('tope por defecto 50.000 y configurable', () => {
  expect(tope.tope()).toBe(50000);
  process.env.STOCK_MAXIMO_PRODUCTO = '500';
  expect(tope.tope()).toBe(500);
  process.env.STOCK_MAXIMO_PRODUCTO = 'abc';
  expect(tope.tope()).toBe(50000);
});

describe('legacy /producto', () => {
  test('crear con stock sobre el tope: 200 { mensaje }', async () => {
    const r = await request(app()).post('/producto/crear').send(producto({ nombre: 'A', stock: '50,001' }));
    expect(r.status).toBe(200);
    expect(r.body.mensaje).toMatch(/"A" quedaria en 50001 .* 50000/);
  });
  test('crear en el tope pasa', async () => {
    expect((await request(app()).post('/producto/crear').send(producto({ nombre: 'A', stock: '50000' }))).body).toEqual({ llego: true });
  });
  test('editar sin cambiar un stock que ya supera el tope pasa; cambiarlo a otro sobre el tope no', async () => {
    expect((await request(app()).put('/producto/editar/3').send(producto({ nombre: 'A', stock: '60000' }))).body).toEqual({ llego: true });
    expect((await request(app()).put('/producto/editar/3').send(producto({ nombre: 'A', stock: '60001' }))).body.mensaje).toMatch(/60001/);
  });
});

describe('stock rápido (suma al stock actual)', () => {
  test('legacy: 49.990 + 6 + 5 supera el tope → 400 con mensaje', async () => {
    const stocks = JSON.stringify([{ productoId: 7, cantidad: '6' }, { productoId: 7, cantidad: '5' }]);
    const r = await request(app()).post('/stock/crear').send({ stocks: stocks });
    expect(r.status).toBe(400);
    expect(r.body.mensaje).toMatch(/"Cloro" quedaria en 50001/);
  });
  test('legacy: 49.990 + 10 = tope pasa', async () => {
    const r = await request(app()).post('/stock/crear').send({ stocks: JSON.stringify([{ productoId: 7, cantidad: 10 }]) });
    expect(r.body).toEqual({ llego: true });
  });
  test('v1: sobre el tope → 400 STOCK_SOBRE_TOPE', async () => {
    const r = await request(app()).post('/bodega/stock-rapido').send({ items: [{ producto_id: 7, cantidad: 11 }] });
    expect(r.status).toBe(400);
    expect(r.body.error.code).toBe('STOCK_SOBRE_TOPE');
  });
  test('v1: anular (PATCH) no se toca', async () => {
    expect((await request(app()).patch('/bodega/stock-rapido/1/anular').send({ motivo: 'x' })).body).toEqual({ llego: true });
  });
});

describe('tallas v1', () => {
  test('crear artículo con una talla sobre el tope → 400', async () => {
    const r = await request(app()).post('/bodega/producto-modelos').send({ nombre: 'Guante', tallas: [{ talla: 'M', stock: 50001, precio: 1 }] });
    expect(r.status).toBe(400);
    expect(r.body.error.code).toBe('STOCK_SOBRE_TOPE');
  });
  test('agregar talla en el tope pasa; sobre el tope no', async () => {
    expect((await request(app()).post('/bodega/producto-modelos/4/tallas').send({ talla: 'L', stock: 50000 })).body).toEqual({ llego: true });
    expect((await request(app()).post('/bodega/producto-modelos/4/tallas').send({ talla: 'L', stock: 50001 })).status).toBe(400);
  });
});
