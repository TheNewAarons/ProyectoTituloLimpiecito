/**
 * RNF-ARQ-01 (parte 1, SCRUM-42) — Formulario de contacto de la web en /api/v1/public/contacto, equivalente de
 * POST /contactanos_web/contactanos. Mismo destinatario y asunto; además valida los campos, escapa el HTML del
 * correo y responde un error JSON si el correo no sale (el legacy dejaba la petición sin respuesta).
 */

const fs = require('fs');
const path = require('path');
const handlebars = require('handlebars');
const AppError = require('../../libs/app-error');
const { crearTransporte, smtpConfigurado } = require('../correo/transporte');

const DESTINO = 'contacto@aseolimpiecito.cl'; // el mismo del legacy (routes/sistema_web/Contactanos.js)
const PLANTILLA_PATH = path.join(__dirname, '..', '..', 'views', 'contacto', 'solicitud.hbs');
const LOGO_PATH = path.join(__dirname, '..', '..', 'views', 'ordenes-compra', 'logo-limpiecito.png');
const RE_EMAIL = /^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']+$/;
const LARGO = { nombre: 100, email: 150, celular: 30, mensaje: 2000 };

/** Valida y normaliza el cuerpo. celular es opcional; los demás obligatorios. */
function normalizar(body) {
  const b = body || {};
  const errores = {};
  const r = {};
  Object.keys(LARGO).forEach(function (k) {
    const v = b[k];
    if (v === undefined || v === null || (typeof v === 'string' && v.trim() === '')) {
      if (k !== 'celular') errores[k] = 'obligatorio';
      r[k] = null;
      return;
    }
    if (typeof v !== 'string') { errores[k] = 'debe ser texto'; return; }
    r[k] = v.trim();
    if (r[k].length > LARGO[k]) errores[k] = 'maximo ' + LARGO[k] + ' caracteres';
  });
  if (r.email && !errores.email && !RE_EMAIL.test(r.email)) errores.email = 'correo invalido';
  if (Object.keys(errores).length) throw new AppError('CAMPO_INVALIDO', 'revise los campos del formulario', 400, errores);
  return r;
}

/** La web antepone "Tipo: …" y más datos "Etiqueta: valor" antes de una línea vacía; sin eso, todo es mensaje. */
function separar(mensaje) {
  const lineas = mensaje.split(/\r?\n/);
  const corte = lineas.indexOf('');
  const cabecera = lineas.slice(0, corte).map((l) => /^([^:]{1,40}): (.+)$/.exec(l));
  if (corte < 1 || !mensaje.startsWith('Tipo: ') || !cabecera.every(Boolean)) return { tipo: null, filas: [], lineas: lineas };
  return {
    tipo: cabecera[0][2],
    filas: cabecera.slice(1).map((m) => ({ etiqueta: m[1], valor: m[2] })),
    lineas: lineas.slice(corte + 1)
  };
}

let plantilla;
function armarCorreo(c) {
  // Handlebars escapa por defecto: lo que escribe el visitante no puede inyectar HTML.
  if (!plantilla) plantilla = handlebars.compile(fs.readFileSync(PLANTILLA_PATH, 'utf8'));
  const d = separar(c.mensaje);
  const contactoFilas = [{ etiqueta: 'Nombre', valor: c.nombre }, { etiqueta: 'Correo', valor: c.email }, { etiqueta: 'Celular', valor: c.celular || '-' }];
  return {
    from: '"Formulario Limpiecito" <no-reply@aseolimpiecito.cl>',
    to: DESTINO,
    replyTo: c.email,
    subject: '✔ Mensaje Aseo Limpiecito solicitud desde contacto ✔',
    text: 'Solicitud de contacto desde aseolimpiecito.cl\n\nNombre: ' + c.nombre + '\nCorreo: ' + c.email +
      '\nCelular: ' + (c.celular || '-') + '\n\n' + c.mensaje,
    html: plantilla({
      titulo: d.tipo || 'Nuevo mensaje de contacto',
      recibida: new Date().toLocaleString('es-CL', { timeZone: 'America/Santiago', dateStyle: 'short', timeStyle: 'short' }),
      nombre: c.nombre, correo: c.email, filas: contactoFilas.concat(d.filas), lineas: d.lineas
    }),
    attachments: fs.existsSync(LOGO_PATH) ? [{ filename: 'logo-limpiecito.png', path: LOGO_PATH, cid: 'logo-limpiecito' }] : []
  };
}

async function enviar(body, transporte) {
  const c = normalizar(body);
  if (!transporte && !smtpConfigurado()) throw new AppError('CORREO_NO_CONFIGURADO', 'el envio de correo no esta disponible', 503);
  try {
    await (transporte || crearTransporte()).sendMail(armarCorreo(c));
  } catch (e) {
    console.error('[contacto] fallo el envio del correo:', e && e.message); // sin datos del formulario en el log
    throw new AppError('CORREO_NO_ENVIADO', 'no se pudo enviar el mensaje, intente mas tarde', 502);
  }
  return { enviado: true };
}

module.exports = { normalizar: normalizar, armarCorreo: armarCorreo, enviar: enviar, DESTINO: DESTINO };
