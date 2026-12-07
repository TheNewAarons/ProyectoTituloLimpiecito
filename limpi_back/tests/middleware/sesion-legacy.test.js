/** RNF-SEC-02 (AUT-048): sesión obligatoria en el legacy, por prefijo, con lista blanca implícita e interruptor. */
const jwt = require('jsonwebtoken');

jest.mock('../../modelos/sistema_base/Role', () => ({ findById: jest.fn(async () => ({ nombre: 'Administrador' })) }));
jest.mock('../../modelos/sistema_base/Usuario', () => ({ findById: jest.fn() }));
const Usuario = require('../../modelos/sistema_base/Usuario');

const express = require('express');
const request = require('supertest');
const sesionLegacy = require('../../middleware/sesion-legacy');
const { exige, nivelDe } = sesionLegacy;

const SECRET = 'clave-de-test';
const usuarioOk = { id: 1, correo: 'a@b.cl', roleId: 2, nombre: 'Admin' };
const token = (p) => jwt.sign(p || usuarioOk, SECRET);

// Igual que index.js: el middleware al inicio del router `api` (routers legacy por prefijo), montado en el prefijo
// legacy y en el alias /api/v1; los routers /api/v1 propios van después del alias.
const responde = (req, res) => res.json({ llego: req.originalUrl });
function app() {
  const api = express.Router();
  api.use(sesionLegacy);
  ['/trabajador', '/liquidacion', '/cliente', '/producto', '/app_lim', '/usuario', '/cliente-trabajador'].forEach((p) => api.use(p, responde));
  const a = express();
  a.use('/web-limpiecito', api);
  a.use('/web-limpiecito/api/v1', api);
  a.use('/web-limpiecito/api/v1/public', responde);
  a.use('/web-limpiecito/api/v1/bodega', responde);
  a.use(require('../../middleware/errores').manejadorErrores);
  return a;
}

const envOriginal = { SECRET_KEY: process.env.SECRET_KEY, SESION_LEGACY: process.env.SESION_LEGACY };
beforeEach(() => {
  process.env.SECRET_KEY = SECRET;
  delete process.env.SESION_LEGACY;
  Usuario.findById.mockResolvedValue({ id: 1, correo: 'a@b.cl', roleId: 2, estado: 1 });
});
afterAll(() => {
  Object.keys(envOriginal).forEach((k) => { if (envOriginal[k] === undefined) delete process.env[k]; else process.env[k] = envOriginal[k]; });
});

describe('reglas (exige)', () => {
  it('escrituras de cualquier prefijo protegido piden sesión', () => {
    ['/producto/crear', '/trabajador/crear', '/md_app/servicio/crear', '/documento_web/x'].forEach((r) => expect(exige('POST', r, 'completo')).toBe(true));
    expect(exige('DELETE', '/categoria/eliminar/3', 'completo')).toBe(true);
  });
  it('lecturas: solo los prefijos sensibles, y solo en modo completo', () => {
    expect(exige('GET', '/trabajador/activos', 'completo')).toBe(true);
    expect(exige('GET', '/md_app/usuario/obtener', 'completo')).toBe(true);
    expect(exige('GET', '/producto/obtener', 'completo')).toBe(false);
    expect(exige('GET', '/md_app/servicio/obtener', 'completo')).toBe(false);
    expect(exige('GET', '/trabajador/activos', 'escrituras')).toBe(false);
    expect(exige('POST', '/trabajador/crear', 'escrituras')).toBe(true);
  });
  it('off no exige nada, y OPTIONS (CORS) nunca', () => {
    expect(exige('POST', '/trabajador/crear', 'off')).toBe(false);
    expect(exige('OPTIONS', '/trabajador/crear', 'completo')).toBe(false);
  });
  it('no confunde prefijos parecidos (lista blanca implícita)', () => {
    expect(nivelDe('/cliente-trabajador/x')).toBeNull(); // PEV
    expect(nivelDe('/acces_laboral/login')).toBeNull(); // app laboral
    expect(nivelDe('/documentos/1')).toBeNull(); // /api/v1/documentos (ya protegido aparte)
    expect(nivelDe('/egresos')).toBeNull(); // /api/v1/egresos (facturas)
    expect(nivelDe('/liquidaciones/x')).toBeNull();
    expect(nivelDe('/centros-costo/1/precio')).toBeNull();
    expect(nivelDe('/carpeta_padre/x')).toBe('todo');
    expect(nivelDe('/CLIENTE/ver-activo')).toBe('todo'); // Express no distingue mayúsculas
  });
  it('no toca lo que no es del ERP: login, recuperar, web pública, app móvil, extranet, cronograma', () => {
    ['/usuario/login', '/recuperar/x', '/public/reservas', '/app_lim/reserva/crear', '/login_cliente/x', '/sistema_extranet/x',
      '/sistema_ext_doc_login/x', '/cronograma/x', '/checkeo/x', '/contactanos_web/contactanos', '/anuncios_web/obtener_anuncio/obtener/']
      .forEach((r) => expect(exige('POST', r, 'completo')).toBe(false));
  });
});

describe('con Express (prefijo legacy y alias /api/v1)', () => {
  it('401 sin token en escritura y en lectura sensible, por ambas rutas', async () => {
    const a = app();
    for (const base of ['/web-limpiecito', '/web-limpiecito/api/v1']) {
      const w = await request(a).post(base + '/trabajador/crear').send({});
      const r = await request(a).get(base + '/liquidacion/obtener');
      expect(w.status).toBe(401);
      expect(r.status).toBe(401);
      expect(w.body.error.code).toBe('TOKEN_REQUERIDO');
    }
  });
  it('con token válido y usuario vigente, llega a la ruta', async () => {
    const r = await request(app()).post('/web-limpiecito/trabajador/crear').set('x-access-token', token()).send({});
    expect(r.status).toBe(200);
    expect(r.body.llego).toBe('/web-limpiecito/trabajador/crear');
  });
  it('token inválido o de un usuario desactivado/otro contexto: 401', async () => {
    const malo = await request(app()).get('/web-limpiecito/cliente/ver-activo').set('x-access-token', 'basura');
    expect(malo.status).toBe(401);
    Usuario.findById.mockResolvedValue({ id: 1, correo: 'a@b.cl', roleId: 2, estado: 0 });
    const inactivo = await request(app()).get('/web-limpiecito/cliente/ver-activo').set('x-access-token', token());
    expect(inactivo.status).toBe(401);
    Usuario.findById.mockResolvedValue(null);
    const otro = await request(app()).get('/web-limpiecito/cliente/ver-activo').set('x-access-token', token({ id: 1, correo: 'x@y.cl' }));
    expect(otro.status).toBe(401);
  });
  it('lo no protegido pasa sin token: lectura de catálogo, /api/v1 propio, web pública, app, PEV', async () => {
    const a = app();
    const libres = [
      ['get', '/web-limpiecito/producto/obtener'],
      ['post', '/web-limpiecito/api/v1/public/reservas'],
      ['post', '/web-limpiecito/api/v1/bodega/ordenes-compra'],
      ['post', '/web-limpiecito/app_lim/reserva/crear'],
      ['post', '/web-limpiecito/usuario/login'],
      ['post', '/web-limpiecito/cliente-trabajador/crear']
    ];
    for (const [m, u] of libres) {
      const r = await request(a)[m](u).send({});
      expect([u, r.status]).toEqual([u, 200]);
    }
  });
  it('SESION_LEGACY=off deja todo como antes; =escrituras libera las lecturas', async () => {
    process.env.SESION_LEGACY = 'off';
    expect((await request(app()).post('/web-limpiecito/trabajador/crear').send({})).status).toBe(200);
    process.env.SESION_LEGACY = 'escrituras';
    expect((await request(app()).get('/web-limpiecito/trabajador/activos')).status).toBe(200);
    expect((await request(app()).post('/web-limpiecito/trabajador/crear').send({})).status).toBe(401);
  });
});
