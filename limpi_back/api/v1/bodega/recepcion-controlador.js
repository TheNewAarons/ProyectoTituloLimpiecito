/**
 * RF-BOD-04 — Capa HTTP de recepción, entrega, formato de entrega y movimientos. Valida la entrada y
 * responde { ok, data, meta } (spec §2.6). La lógica vive en services/bodega/{recepcion,entrega,movimientos}.js.
 */

const AppError = require('../../../libs/app-error');
const fecha = require('../../../libs/fecha');
const { TIPOS_MOVIMIENTO } = require('../../../services/bodega/constantes');

// Carga diferida de los servicios: routes.js se importa en tests que no los simulan (bodega-cruce.v1.test.js)
// y sus modelos requieren la BD real al cargarse.
const servicio = (nombre) => require('../../../services/bodega/' + nombre);

const MAX_ITEMS = 200;
const LIMIT_DEFECTO = 50;
const LIMIT_MAX = 200;
const PAGE_MAX = 10000;
const COSTO_MAX = 999999999;
const DOCUMENTOS = ['GUIA', 'FACTURA'];

const invalido = (mensaje, details) => new AppError('VALIDATION_ERROR', mensaje, 400, details);

function entero(valor, campo, min, max) {
  const n = typeof valor === 'string' && /^\d+$/.test(valor.trim()) ? Number(valor) : valor;
  if (!Number.isInteger(n) || n < min || (max !== undefined && n > max)) {
    throw invalido(campo + ' debe ser un entero entre ' + min + ' y ' + (max === undefined ? 'el maximo' : max), { campo: campo });
  }
  return n;
}

// Sin `items` se recibe todo lo pendiente. Con `items`: enteros >= 0 (0 = no llegó), sin item_id repetidos.
// RF-BOD-04 merma: cantidad_rechazada opcional por línea, con motivo_rechazo obligatorio si es > 0.
function validarRecepcion(body) {
  if (!body || body.items === undefined) return null;
  if (!Array.isArray(body.items) || body.items.length === 0 || body.items.length > MAX_ITEMS) {
    throw invalido('items debe ser una lista de 1 a ' + MAX_ITEMS + ' lineas', { campo: 'items' });
  }
  const vistos = {};
  return body.items.map(function (item, i) {
    if (!item || typeof item !== 'object') throw invalido('items[' + i + '] no es valido', { campo: 'items[' + i + ']' });
    const itemId = entero(item.item_id, 'items[' + i + '].item_id', 1);
    if (vistos[itemId]) throw invalido('item_id ' + itemId + ' repetido', { campo: 'items[' + i + '].item_id' });
    vistos[itemId] = true;
    if (typeof item.cantidad_recibida !== 'number') throw invalido('items[' + i + '].cantidad_recibida debe ser numerico', { campo: 'items[' + i + '].cantidad_recibida' });
    const linea = { item_id: itemId, cantidad_recibida: entero(item.cantidad_recibida, 'items[' + i + '].cantidad_recibida', 0) };
    // RF-BOD-04 merma: unidades rechazadas (entero >= 0); si hay, el motivo es obligatorio
    if (item.cantidad_rechazada !== undefined && item.cantidad_rechazada !== null) {
      if (typeof item.cantidad_rechazada !== 'number') throw invalido('items[' + i + '].cantidad_rechazada debe ser numerico', { campo: 'items[' + i + '].cantidad_rechazada' });
      linea.cantidad_rechazada = entero(item.cantidad_rechazada, 'items[' + i + '].cantidad_rechazada', 0);
    }
    if (linea.cantidad_rechazada > 0) {
      const motivo = typeof item.motivo_rechazo === 'string' ? item.motivo_rechazo.trim() : '';
      if (!motivo || motivo.length > 255) throw invalido('items[' + i + '].motivo_rechazo es obligatorio (hasta 255 caracteres) si hay unidades rechazadas', { campo: 'items[' + i + '].motivo_rechazo' });
      linea.motivo_rechazo = motivo;
    }
    // RF-BOD-04b: costo real CLP entero; sin él se usa el de la OC
    if (item.costo_unitario !== undefined && item.costo_unitario !== null) {
      if (typeof item.costo_unitario !== 'number') throw invalido('items[' + i + '].costo_unitario debe ser numerico', { campo: 'items[' + i + '].costo_unitario' });
      linea.costo_unitario = entero(item.costo_unitario, 'items[' + i + '].costo_unitario', 0, COSTO_MAX);
    }
    return linea;
  });
}

// RF-BOD-04b: documento de respaldo de la recepción (opcional; tipo y número van juntos).
function validarDocumento(body) {
  const b = body || {};
  const texto = (v, campo, max) => {
    if (v === undefined || v === null || v === '') return null;
    if (typeof v !== 'string' || v.trim().length > max) throw invalido(campo + ' debe ser texto de hasta ' + max + ' caracteres', { campo: campo });
    return v.trim() || null;
  };
  const tipo = texto(b.documento_tipo, 'documento_tipo', 10);
  const numero = texto(b.documento_numero, 'documento_numero', 50);
  if (tipo && DOCUMENTOS.indexOf(tipo) === -1) throw invalido('documento_tipo no valido', { campo: 'documento_tipo', permitidos: DOCUMENTOS });
  if (!tipo !== !numero) throw invalido('documento_tipo y documento_numero van juntos', { campo: tipo ? 'documento_numero' : 'documento_tipo' });
  return { documento_tipo: tipo, documento_numero: numero, observacion: texto(b.observacion, 'observacion', 255) };
}

async function recibir(req, res) {
  const data = await servicio('recepcion').recibir(entero(req.params.id, 'id', 1), validarRecepcion(req.body), { usuario: { id: req.usuario.id, contexto: req.usuario.contexto }, ip: req.ip }, validarDocumento(req.body));
  return res.json({ ok: true, data: data, meta: {} });
}

async function entregar(req, res) {
  const data = await servicio('entrega').entregar(entero(req.params.id, 'id', 1), { id: req.usuario.id, contexto: req.usuario.contexto }, req.ip);
  return res.json({ ok: true, data: data, meta: {} });
}

async function formatoEntrega(req, res) {
  const data = await servicio('entrega').formatoEntrega(entero(req.params.id, 'id', 1), req.usuario);
  return res.json({ ok: true, data: data, meta: {} });
}

async function listarMovimientos(req, res) {
  const q = req.query;
  const desde = q.desde || null;
  const hasta = q.hasta || null;
  if (desde && !fecha.esFechaValida(desde)) throw invalido('desde debe tener formato YYYY-MM-DD', { campo: 'desde' });
  if (hasta && !fecha.esFechaValida(hasta)) throw invalido('hasta debe tener formato YYYY-MM-DD', { campo: 'hasta' });
  if (desde && hasta && desde > hasta) throw invalido('desde no puede ser posterior a hasta', { campo: 'desde' });
  if (q.tipo && Object.keys(TIPOS_MOVIMIENTO).indexOf(q.tipo) === -1) throw invalido('tipo no valido', { campo: 'tipo', permitidos: Object.keys(TIPOS_MOVIMIENTO) });
  const r = await servicio('movimientos').listar({
    producto_id: q.producto_id === undefined || q.producto_id === '' ? null : entero(q.producto_id, 'producto_id', 1),
    tipo: q.tipo || null,
    desde: desde,
    hasta: hasta,
    page: q.page === undefined ? 1 : entero(q.page, 'page', 1, PAGE_MAX),
    limit: q.limit === undefined ? LIMIT_DEFECTO : entero(q.limit, 'limit', 1, LIMIT_MAX)
  });
  return res.json({ ok: true, data: r.data, meta: r.meta });
}

// RF-BOD-06: kardex valorizado de un producto (costos: solo Admin y Operaciones, ver routes.js).
async function kardexProducto(req, res) {
  const q = req.query;
  const r = await servicio('movimientos').kardex(entero(req.params.id, 'id', 1), {
    page: q.page === undefined ? 1 : entero(q.page, 'page', 1, PAGE_MAX),
    limit: q.limit === undefined ? LIMIT_DEFECTO : entero(q.limit, 'limit', 1, LIMIT_MAX)
  });
  return res.json({ ok: true, data: r.data, meta: r.meta });
}

const ESTADOS_ORDEN = ['BORRADOR', 'ENVIADA', 'RECIBIDA_PARCIAL', 'RECIBIDA', 'ANULADA'];

async function listarOrdenes(req, res) {
  const q = req.query;
  let estados = null;
  if (q.estado) {
    estados = String(q.estado).split(',').map((e) => e.trim());
    if (estados.some((e) => ESTADOS_ORDEN.indexOf(e) === -1)) throw invalido('estado no valido', { campo: 'estado', permitidos: ESTADOS_ORDEN });
  }
  const r = await servicio('ordenesConsulta').listar({
    estados: estados,
    page: q.page === undefined ? 1 : entero(q.page, 'page', 1, PAGE_MAX),
    limit: q.limit === undefined ? LIMIT_DEFECTO : entero(q.limit, 'limit', 1, LIMIT_MAX)
  });
  return res.json({ ok: true, data: r.data, meta: r.meta });
}

async function detalleRecepcion(req, res) {
  const data = await servicio('ordenesConsulta').detalleRecepcion(entero(req.params.id, 'id', 1));
  return res.json({ ok: true, data: data, meta: {} });
}

module.exports = { recibir, entregar, formatoEntrega, listarMovimientos, kardexProducto, listarOrdenes, detalleRecepcion, validarRecepcion, validarDocumento, entero };
