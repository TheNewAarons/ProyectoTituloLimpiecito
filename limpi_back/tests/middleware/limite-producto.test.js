/** Precio/stock fuera de INT en crear/editar producto legacy: { mensaje } en vez del error de BD con 200. */
const express = require('express');
const request = require('supertest');
const limiteProducto = require('../../middleware/limite-producto');

function app() {
  const a = express();
  a.use(express.json());
  a.use('/producto', limiteProducto);
  a.use('/producto', (req, res) => res.json({ llego: true }));
  return a;
}
const cuerpo = (p) => ({ producto: JSON.stringify(p) });

test.each([
  ['POST', '/producto/crear', { nombre: 'A', precio: '100000000000000000000000000', stock: '1' }, 'precio'],
  ['PUT', '/producto/editar/3', { nombre: 'A', precio: '1000', stock: '2147483648' }, 'stock'],
  ['PUT', '/producto/editar/3', { nombre: 'A', precio: 'abc' }, 'precio']
])('%s %s rechaza %s con mensaje', async (metodo, ruta, p, campo) => {
  const r = await request(app())[metodo.toLowerCase()](ruta).send(cuerpo(p));
  expect(r.status).toBe(200);
  expect(r.body.llego).toBeUndefined();
  expect(r.body.mensaje).toMatch(new RegExp('^El ' + campo));
});

test.each([
  [{ nombre: 'A', precio: '2147483647', stock: '10' }],
  [{ nombre: 'A', precio: '', stock: undefined }],
  [{ nombre: 'A' }]
])('deja pasar valores dentro del rango o ausentes %#', async (p) => {
  const r = await request(app()).put('/producto/editar/1').send(cuerpo(p));
  expect(r.body).toEqual({ llego: true });
});

test('no toca lecturas ni cuerpos que no son de crear/editar', async () => {
  expect((await request(app()).get('/producto/obtener')).body).toEqual({ llego: true });
  expect((await request(app()).put('/producto/desactivar/1').send({})).body).toEqual({ llego: true });
});
