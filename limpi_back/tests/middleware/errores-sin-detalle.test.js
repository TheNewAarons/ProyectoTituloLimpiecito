/** RNF-SEC-02: las respuestas de error no muestran detalles internos (SQL, stack, registros), ni fuera de producción. */
const express = require('express');
const request = require('supertest');
const erroresSinDetalle = require('../../middleware/errores-sin-detalle');
const { manejadorErrores } = require('../../middleware/errores');

function errorBd(name, message, extra) {
  const e = new Error(message);
  e.name = name;
  return Object.assign(e, { sql: 'SELECT * FROM usuarios WHERE clave = 1', parameters: [1], original: { sqlMessage: message }, parent: { sql: 'SELECT 1' } }, extra);
}

function app() {
  const a = express();
  a.use(erroresSinDetalle);
  a.get('/legacy-json', (req, res) => res.status(400).json({ error: errorBd('SequelizeDatabaseError', "Unknown column 'x' in 'field list'") }));
  a.get('/legacy-unico', (req, res) => res.status(400).json({ error: errorBd('SequelizeUniqueConstraintError', 'Validation error',
    { errors: [{ message: 'correo must be unique', type: 'unique violation', path: 'correo', value: 'a@b.cl', instance: { clave: 'hash' } }] }) }));
  a.get('/legacy-nulo', (req, res) => res.status(400).json({ error: errorBd('SequelizeValidationError', 'notNull Violation: nombre_completo cannot be null',
    { errors: [{ message: 'nombre_completo cannot be null', type: 'notNull Violation', path: 'nombre_completo' }, { message: 'x', type: 'Validation error', path: 'rut' }] }) }));
  a.get('/legacy-texto', (req, res) => res.status(400).send('error: ' + errorBd('SequelizeConnectionRefusedError', 'connect ECONNREFUSED 127.0.0.1:3306')));
  a.get('/legacy-texto-ok', (req, res) => res.status(400).send('error: falta el rut'));
  a.get('/validacion', (req, res) => res.status(400).json({ error: 'error de validacion de campos. El campo: rut' }));
  a.get('/ok', (req, res) => res.json({ sql: 'no es error', stack: 'se respeta' }));
  a.get('/central', (req, res, next) => next(new Error("ER_BAD_FIELD_ERROR: Unknown column 'x' en C:\\backend\\index.js")));
  a.use(manejadorErrores);
  return a;
}

const original = { NODE_ENV: process.env.NODE_ENV, ERRORES_CON_DETALLE: process.env.ERRORES_CON_DETALLE };
beforeEach(() => { delete process.env.NODE_ENV; delete process.env.ERRORES_CON_DETALLE; jest.spyOn(console, 'error').mockImplementation(() => {}); });
afterEach(() => console.error.mockRestore());
afterAll(() => Object.keys(original).forEach((k) => (original[k] === undefined ? delete process.env[k] : (process.env[k] = original[k]))));

describe('erroresSinDetalle', () => {
  it('legacy json({error}) de BD: sin SQL ni detalle, mensaje genérico, misma forma', async () => {
    const r = await request(app()).get('/legacy-json').expect(400);
    expect(r.body).toEqual({ error: { name: 'Error', message: 'Error interno del servidor' } });
  });
  it('error de único/validación: mensaje en español para el usuario, sin el registro ni el valor', async () => {
    const r = await request(app()).get('/legacy-unico').expect(400);
    expect(r.body.error).toEqual({ name: 'SequelizeUniqueConstraintError', message: 'Ya existe un registro con ese correo',
      errors: [{ message: 'Ya existe un registro con ese correo', path: 'correo' }] });
    const n = await request(app()).get('/legacy-nulo').expect(400);
    expect(n.body.error.message).toBe('El campo nombre completo es obligatorio. El campo rut no es válido');
  });
  it('legacy send("error: " + error): texto genérico si es de BD; los textos propios no cambian', async () => {
    expect((await request(app()).get('/legacy-texto').expect(400)).text).toBe('error: Error interno del servidor');
    expect((await request(app()).get('/legacy-texto-ok').expect(400)).text).toBe('error: falta el rut');
    expect((await request(app()).get('/validacion').expect(400)).body).toEqual({ error: 'error de validacion de campos. El campo: rut' });
  });
  it('manejador central fuera de producción: sin stack ni mensaje interno en un 500', async () => {
    const r = await request(app()).get('/central').expect(500);
    expect(r.body).toEqual({ ok: false, error: { code: 'INTERNAL_ERROR', message: 'Error interno del servidor' } });
  });
  it('respuestas exitosas intactas; ERRORES_CON_DETALLE=si muestra todo como antes', async () => {
    expect((await request(app()).get('/ok').expect(200)).body).toEqual({ sql: 'no es error', stack: 'se respeta' });
    process.env.ERRORES_CON_DETALLE = 'si';
    expect((await request(app()).get('/legacy-json').expect(400)).body.error.sql).toBeDefined();
    expect((await request(app()).get('/central').expect(500)).body.error.stack).toBeDefined();
  });
});
