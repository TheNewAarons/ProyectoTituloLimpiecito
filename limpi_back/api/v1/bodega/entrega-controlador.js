/**
 * RF-BOD-13 — Capa HTTP de la confirmación de recepción. Valida la entrada y responde { ok, data, meta }.
 * La lógica vive en services/bodega/confirmacion.js.
 */

const AppError = require('../../../libs/app-error');
const { entero } = require('./recepcion-controlador');

const MAX_ITEMS = 200;
const MAX_MOTIVO = 255;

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

module.exports = { confirmarRecepcion, validarConfirmacion };
