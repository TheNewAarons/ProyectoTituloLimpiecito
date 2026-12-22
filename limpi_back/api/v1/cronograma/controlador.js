/**
 * RF-PEV-03 (AUT-055) — Capa HTTP de tickets por proceso del cronograma (/api/v1/cronograma).
 * Valida la entrada (400 CAMPO_INVALIDO) y responde { ok, data, meta }. Reglas en services/pev/tickets-cronograma.js.
 */

const AppError = require('../../../libs/app-error');
const fecha = require('../../../libs/fecha');
const tickets = require('../../../services/pev/tickets-cronograma');

const invalido = (campo) => new AppError('CAMPO_INVALIDO', campo + ' invalido', 400, { campo: campo });

function entero(valor, campo, min, max) {
  const n = typeof valor === 'string' && /^\d+$/.test(valor.trim()) ? Number(valor) : valor;
  if (!Number.isSafeInteger(n) || n < min || n > max) throw invalido(campo);
  return n;
}
const id = (valor, campo) => entero(valor, campo, 1, Number.MAX_SAFE_INTEGER);

function dia(valor) {
  if (valor === undefined || valor === '') return fecha.hoySantiago();
  if (!fecha.esFechaValida(valor) || new Date(valor + 'T00:00:00Z').toISOString().slice(0, 10) !== valor) throw invalido('fecha');
  return valor;
}

function motivo(valor) {
  if (valor === undefined || valor === null || valor === '') return undefined;
  if (typeof valor !== 'string' || valor.trim().length > 500) throw invalido('motivo');
  return valor.trim();
}

// rol_nombre: el servicio limita al Supervisor a los clientes de sus centros de costo.
const contexto = (req) => ({ usuario: { id: req.usuario.id, contexto: req.usuario.contexto, rol_nombre: req.usuario.rol_nombre }, ip: req.ip });

async function tablero(req, res) {
  const r = await tickets.tablero(id(req.params.id, 'id'), dia(req.query.fecha), req.usuario);
  res.json({ ok: true, data: r.data, meta: r.meta });
}

async function deLinea(req, res) {
  const r = await tickets.ticketsDeLinea(id(req.params.id, 'id'), dia(req.query.fecha), req.usuario);
  res.json({ ok: true, data: r.data, meta: r.meta });
}

async function marcar(req, res) {
  const b = req.body || {};
  const data = await tickets.marcar({
    linea_cronograma_id: id(b.linea_cronograma_id, 'linea_cronograma_id'),
    fecha: dia(b.fecha),
    actividad_paso_id: id(b.actividad_paso_id, 'actividad_paso_id'),
    repeticion: b.repeticion === undefined ? 1 : entero(b.repeticion, 'repeticion', 1, tickets.REPETICION_MAX),
    trabajador_id: id(b.trabajador_id, 'trabajador_id')
  }, contexto(req));
  res.status(201).json({ ok: true, data: data });
}

async function corregir(req, res) {
  const b = req.body || {};
  const anular = b.anular === true;
  const data = await tickets.corregir(id(req.params.id, 'id'), {
    anular: anular,
    trabajador_id: anular ? undefined : id(b.trabajador_id, 'trabajador_id'),
    motivo: motivo(b.motivo)
  }, contexto(req));
  res.json({ ok: true, data: data });
}

async function historial(req, res) {
  res.json({ ok: true, data: await tickets.historial(id(req.params.id, 'id')) });
}

async function listarProcesos(req, res) {
  res.json({ ok: true, data: await tickets.listarProcesos(id(req.params.id, 'id')) });
}

async function crearProceso(req, res) {
  const data = await tickets.crearProceso(id(req.params.id, 'id'), (req.body || {}).nombre, contexto(req));
  res.status(201).json({ ok: true, data: data });
}

async function editarProceso(req, res) {
  const b = req.body || {};
  const data = await tickets.editarProceso(id(req.params.id, 'id'), { nombre: b.nombre, estado: b.estado }, contexto(req));
  res.json({ ok: true, data: data });
}

module.exports = { tablero, deLinea, marcar, corregir, historial, listarProcesos, crearProceso, editarProceso };
