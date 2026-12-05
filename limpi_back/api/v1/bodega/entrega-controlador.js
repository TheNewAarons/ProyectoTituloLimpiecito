/**
 * RF-BOD-13 — Capa HTTP de la confirmación de recepción, las incidencias y la merma. Valida la entrada y responde { ok, data, meta }.
 * La lógica vive en services/bodega/{confirmacion,incidencias}.js.
 */

const AppError = require('../../../libs/app-error');
const { entero } = require('./recepcion-controlador');
const { ESTADOS_INCIDENCIA, RESOLUCIONES } = require('../../../services/bodega/constantes');

const MAX_ITEMS = 200;
const MAX_MOTIVO = 255;
const LIMIT_DEFECTO = 50;
const LIMIT_MAX = 200;
const PAGE_MAX = 10000;

const invalido = (mensaje, details) => new AppError('VALIDATION_ERROR', mensaje, 400, details);

function motivoOpcional(valor, campo) {
  if (valor === undefined || valor === null) return '';
  if (typeof valor !== 'string' || valor.trim().length > MAX_MOTIVO) throw invalido(campo + ' debe ser texto de hasta ' + MAX_MOTIVO + ' caracteres', { campo: campo });
  return valor.trim();
}

// Sin `items` todo llegó bien. Con `items`: enteros >= 0 sin item_id repetidos.
function validarConfirmacion(body) {
  if (!body || body.items === undefined || body.items === null) return null;
  if (!Array.isArray(body.items) || body.items.length > MAX_ITEMS) throw invalido('items debe ser una lista de hasta ' + MAX_ITEMS + ' lineas', { campo: 'items' });
  const vistos = {};
  return body.items.map(function (item, i) {
    if (!item || typeof item !== 'object') throw invalido('items[' + i + '] no es valido', { campo: 'items[' + i + ']' });
    const linea = { item_id: entero(item.item_id, 'items[' + i + '].item_id', 1) };
    if (vistos[linea.item_id]) throw invalido('item_id ' + linea.item_id + ' repetido', { campo: 'items[' + i + '].item_id' });
    vistos[linea.item_id] = true;
    ['ok', 'danado', 'no_llego'].forEach((campo) => {
      if (typeof item[campo] !== 'number') throw invalido('items[' + i + '].' + campo + ' debe ser numerico', { campo: 'items[' + i + '].' + campo });
      linea[campo] = entero(item[campo], 'items[' + i + '].' + campo, 0);
    });
    linea.motivo = motivoOpcional(item.motivo, 'items[' + i + '].motivo');
    return linea;
  });
}

async function confirmarRecepcion(req, res) {
  const id = entero(req.params.id, 'id', 1);
  const items = validarConfirmacion(req.body);
  // Carga diferida: routes.js se importa en tests que no simulan estos modelos.
  const data = await require('../../../services/bodega/confirmacion').confirmar(id, items, req.usuario, req.ip);
  return res.json({ ok: true, data: data, meta: {} });
}

function validarResolucion(body) {
  const b = body || {};
  if (Object.keys(RESOLUCIONES).indexOf(b.resolucion) === -1) throw invalido('resolucion no valida', { campo: 'resolucion', permitidos: Object.keys(RESOLUCIONES) });
  return { resolucion: b.resolucion, motivo: motivoOpcional(b.motivo, 'motivo') };
}

async function listarIncidencias(req, res) {
  const q = req.query;
  if (q.estado && Object.keys(ESTADOS_INCIDENCIA).indexOf(q.estado) === -1) throw invalido('estado no valido', { campo: 'estado', permitidos: Object.keys(ESTADOS_INCIDENCIA) });
  const r = await require('../../../services/bodega/incidencias').listar({
    estado: q.estado || null,
    page: q.page === undefined ? 1 : entero(q.page, 'page', 1, PAGE_MAX),
    limit: q.limit === undefined ? LIMIT_DEFECTO : entero(q.limit, 'limit', 1, LIMIT_MAX)
  });
  return res.json({ ok: true, data: r.data, meta: r.meta });
}

async function resolverIncidencia(req, res) {
  const data = await require('../../../services/bodega/incidencias').resolver(entero(req.params.id, 'id', 1), validarResolucion(req.body), req.usuario, req.ip);
  return res.json({ ok: true, data: data, meta: {} });
}

async function mermasProducto(req, res) {
  const data = await require('../../../services/bodega/mermas').porProducto(entero(req.params.id, 'id', 1));
  return res.json({ ok: true, data: data, meta: {} });
}

module.exports = { mermasProducto, confirmarRecepcion, validarConfirmacion, listarIncidencias, resolverIncidencia, validarResolucion };
