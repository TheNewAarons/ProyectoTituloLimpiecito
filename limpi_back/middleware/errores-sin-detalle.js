/**
 * RNF-SEC-02 (pendiente "Media": no mostrar detalles internos en errores fuera de producción).
 * Va al inicio de la app y limpia TODAS las respuestas de error (status >= 400), legacy y /api/v1, sin cambiar su forma
 * (el front lee `error.error.error` y `error.error.error.message`):
 *  - quita `stack`, `sql`, `parameters`, `original`, `parent`, `instance` y `fields` (consulta SQL, registro completo, rutas);
 *  - los errores de BD que no son de validación (500, conexión, columna desconocida…) dicen "Error interno del servidor";
 *    los de validación y únicos conservan su mensaje (son para el usuario) y `errors[{ message, path }]`;
 *  - `res.send('error: ' + error)` del legacy: el mismo criterio sobre el texto.
 * El detalle completo queda en el log del servidor. ERRORES_CON_DETALLE=si lo vuelve a mostrar (solo para depurar en local).
 */
const GENERICO = 'Error interno del servidor';
const INTERNOS = ['stack', 'sql', 'parameters', 'original', 'parent', 'instance', 'fields'];
const VALIDACION = /^Sequelize(Validation|UniqueConstraint)Error$/;

const conDetalle = () => String(process.env.ERRORES_CON_DETALLE || '').trim().toLowerCase() === 'si';
const esErrorBd = (o) => !!o && typeof o.name === 'string' && /^Sequelize/.test(o.name);

// Sequelize entrega estos mensajes en inglés ("correo must be unique"): se dicen en español con el nombre del campo.
function textoCampo(e) {
  const campo = String((e && e.path) || 'dato').replace(/_/g, ' ');
  const tipo = String((e && e.type) || '').toLowerCase();
  if (tipo.indexOf('unique') !== -1) return 'Ya existe un registro con ese ' + campo;
  if (tipo.indexOf('notnull') !== -1 || tipo.indexOf('not null') !== -1) return 'El campo ' + campo + ' es obligatorio';
  return 'El campo ' + campo + ' no es válido';
}

function limpiar(valor, profundidad) {
  if (!valor || typeof valor !== 'object' || profundidad > 4) return valor;
  if (Array.isArray(valor)) return valor.map((v) => limpiar(v, profundidad + 1));
  if (esErrorBd(valor)) {
    if (!VALIDACION.test(valor.name)) return { name: 'Error', message: GENERICO };
    const errors = (valor.errors || []).map((e) => ({ message: textoCampo(e), path: e && e.path }));
    return { name: valor.name, message: errors.length ? errors.map((e) => e.message).join('. ') : 'Hay datos inválidos', errors: errors };
  }
  // Un Error común se serializaba como {} (sus campos no son enumerables): se respeta, solo se limpian sus extras.
  const limpio = {};
  Object.keys(valor).forEach((k) => {
    if (INTERNOS.indexOf(k) === -1) limpio[k] = limpiar(valor[k], profundidad + 1);
  });
  return limpio;
}

function limpiarTexto(texto) {
  return /Sequelize(?!(Validation|UniqueConstraint)Error)\w*Error|ER_[A-Z_]+|ECONNREFUSED/.test(texto) ? 'error: ' + GENERICO : texto;
}

function erroresSinDetalle(req, res, next) {
  const json = res.json.bind(res);
  const send = res.send.bind(res);
  res.json = (body) => {
    if (res.statusCode < 400 || conDetalle()) return json(body);
    const limpio = limpiar(body, 0);
    // Legacy: el detalle que se quita de la respuesta queda en el log (el manejador central, { ok:false }, ya registra lo suyo).
    if (!(body && body.ok === false) && JSON.stringify(limpio) !== JSON.stringify(body)) {
      console.error('[' + new Date().toISOString() + '] ' + req.method + ' ' + String(req.originalUrl || '').split('?')[0] + ' ' + res.statusCode,
        body && body.error && body.error.name ? body.error.name + ': ' + body.error.message : JSON.stringify(body).slice(0, 2000));
    }
    // Manejador central fuera de producción: el mensaje de un 500 puede traer la consulta o rutas internas.
    if (res.statusCode >= 500 && limpio && limpio.ok === false && limpio.error && typeof limpio.error === 'object') {
      limpio.error = Object.assign({}, limpio.error, { message: GENERICO });
      delete limpio.error.details;
    }
    return json(limpio);
  };
  res.send = (body) => {
    const esJson = /json/i.test(String(res.get('Content-Type') || '')); // res.json ya limpió y llama a send con el texto
    if (res.statusCode >= 400 && typeof body === 'string' && !esJson && !conDetalle()) {
      const limpio = limpiarTexto(body);
      if (limpio !== body) console.error('[' + new Date().toISOString() + '] ' + req.method + ' ' + String(req.originalUrl || '').split('?')[0] + ' ' + res.statusCode, body);
      return send(limpio);
    }
    return send(body);
  };
  return next();
}

module.exports = erroresSinDetalle;
module.exports.limpiar = limpiar;
module.exports.limpiarTexto = limpiarTexto;
