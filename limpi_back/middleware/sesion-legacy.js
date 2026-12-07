/**
 * RNF-SEC-02 (AUT-048) — Exige la sesión del ERP en el legacy, sin tocar sus routers.
 * Se monta una vez al inicio del router `api` (index.js), así que corre para el prefijo legacy y para su alias
 * /api/v1. Por eso actúa SOLO sobre los prefijos de esta lista: todo lo demás (los /api/v1 propios, login,
 * recuperar, web pública, app móvil, extranet, cronograma/PEV y app laboral) sigue exactamente como antes.
 *
 *  - TODO:       escrituras y lecturas (datos personales, montos, documentos).
 *  - ESCRITURAS: solo POST/PUT/PATCH/DELETE (catálogos que pueden leerse sin sesión).
 *
 * Interruptor SESION_LEGACY: `completo` (por defecto) | `escrituras` (ignora las lecturas) | `off` (como antes).
 * Token: el del login del ERP (`autenticar`) revalidado contra `usuarios` (activo, mismo correo y rol), para que un
 * token de otro contexto firmado con la misma clave no pase.
 */
const { autenticar, revalidarUsuario } = require('./auth');

const TODO = 'todo';
const ESCRITURAS = 'escrituras';

// Más específico primero: '/md_app/usuario' antes que '/md_app'.
const PREFIJOS = [
  ['/md_app/usuario', TODO], ['/md_app/reserva', TODO], ['/md_app', ESCRITURAS],
  ['/trabajador', TODO], ['/cliente', TODO], ['/liquidacion', TODO], ['/caja', TODO], ['/egreso', TODO],
  ['/rol', TODO], ['/centro', TODO], ['/detalle', TODO], ['/archivo_cliente', TODO], ['/acceso', TODO],
  ['/documento', TODO], ['/asociacion', TODO], ['/descarga', TODO],
  ['/carpeta_padre', TODO], ['/carpeta_documento', TODO], ['/carpeta', TODO],
  ['/producto', ESCRITURAS], ['/salud', ESCRITURAS], ['/seguro', ESCRITURAS], ['/instituto_prevision', ESCRITURAS],
  ['/vestimenta', ESCRITURAS], ['/stock', ESCRITURAS], ['/categoria', ESCRITURAS], ['/documento_web', ESCRITURAS]
];

const LECTURAS = ['GET', 'HEAD', 'OPTIONS'];

function modo() {
  const m = String(process.env.SESION_LEGACY || 'completo').trim().toLowerCase();
  return m === 'off' || m === 'escrituras' ? m : 'completo';
}

/** Nivel de protección de la ruta (path relativo al router `api`), o null si no se toca. */
function nivelDe(ruta) {
  const p = String(ruta || '').toLowerCase();
  for (let i = 0; i < PREFIJOS.length; i++) {
    const prefijo = PREFIJOS[i][0];
    if (p === prefijo || p.indexOf(prefijo + '/') === 0) return PREFIJOS[i][1];
  }
  return null;
}

/** ¿Esta petición necesita sesión? (exportada para los tests) */
function exige(metodo, ruta, m) {
  const actual = m || modo();
  if (actual === 'off' || String(metodo).toUpperCase() === 'OPTIONS') return false;
  const nivel = nivelDe(ruta);
  if (!nivel) return false;
  const escritura = LECTURAS.indexOf(String(metodo).toUpperCase()) === -1;
  if (escritura) return true;
  return nivel === TODO && actual === 'completo';
}

function sesionLegacy(req, res, next) {
  if (!exige(req.method, req.path)) return next();
  return autenticar(req, res, (err) => (err ? next(err) : revalidarUsuario(req, res, next)));
}

module.exports = sesionLegacy;
module.exports.exige = exige;
module.exports.nivelDe = nivelDe;
module.exports.PREFIJOS = PREFIJOS;
