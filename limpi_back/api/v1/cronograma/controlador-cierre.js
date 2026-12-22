/**
 * RF-PEV-03 (AUT-057) — Capa HTTP de finalizar / reabrir cronograma. Reglas en services/pev/cierre-cronograma.js.
 */
const AppError = require('../../../libs/app-error');
const cierre = require('../../../services/pev/cierre-cronograma');

const idDe = (v) => {
  const n = /^\d+$/.test(String(v)) ? Number(v) : NaN;
  if (!Number.isSafeInteger(n) || n < 1) throw new AppError('CAMPO_INVALIDO', 'id invalido', 400, { campo: 'id' });
  return n;
};
const motivoDe = (v) => {
  if (v === undefined || v === null || String(v).trim() === '') return undefined;
  if (typeof v !== 'string' || v.trim().length > 500) throw new AppError('CAMPO_INVALIDO', 'motivo invalido', 400, { campo: 'motivo' });
  return v.trim();
};
const contexto = (req) => ({ usuario: { id: req.usuario.id, contexto: req.usuario.contexto, rol_nombre: req.usuario.rol_nombre }, ip: req.ip });

async function resumen(req, res) {
  res.json({ ok: true, data: await cierre.resumen(idDe(req.params.id), req.usuario) });
}
async function finalizar(req, res) {
  res.json({ ok: true, data: await cierre.finalizar(idDe(req.params.id), { motivo: motivoDe((req.body || {}).motivo) }, contexto(req)) });
}
async function reabrir(req, res) {
  res.json({ ok: true, data: await cierre.reabrir(idDe(req.params.id), { motivo: motivoDe((req.body || {}).motivo) }, contexto(req)) });
}

module.exports = { resumen, finalizar, reabrir };
