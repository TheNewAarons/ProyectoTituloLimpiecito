/**
 * RF-CAJA-01 — Doble firma al cambiar el precio de un contrato sobre el tope.
 * Todos los administradores tienen el mismo nivel: sobre el tope, el código de confirmación se envía a los OTROS
 * administradores activos (nunca al que pide el cambio). Quien lo pide solo puede confirmar si uno de ellos le entrega el código.
 * Reutiliza el código por correo (ligado al solicitante y al precio exacto): confirmar no cambia.
 */
const { Op } = require('sequelize');
const AppError = require('../../libs/app-error');
const codigoCorreo = require('../centro-costo/codigo-reapertura');
const { ROL_ADMIN_NOMBRES } = require('../constantes');

const TOPE_DEFECTO = 50000000;
const clp = (n) => '$' + Number(n).toLocaleString('es-CL');
const enmascarar = (correo) => {
  const partes = String(correo).split('@');
  return partes[0].charAt(0) + '***@' + (partes[1] || '');
};

// PRECIO_TOPE_DOBLE_FIRMA (opcional, CLP): permite ajustar el tope sin tocar código.
function tope() {
  const n = Number(process.env.PRECIO_TOPE_DOBLE_FIRMA);
  return Number.isSafeInteger(n) && n > 0 ? n : TOPE_DEFECTO;
}

const requiereDobleFirma = (precio) => Number(precio) > tope();

// Otros administradores activos (estado 1, como el login) con correo.
async function aprobadores(solicitanteId) {
  const Role = require('../../modelos/sistema_base/Role');
  const Usuario = require('../../modelos/sistema_base/Usuario');
  const roles = await Role.findAll({ where: { nombre: { [Op.in]: ROL_ADMIN_NOMBRES } }, attributes: ['id'] });
  if (!roles.length) return [];
  const usuarios = await Usuario.findAll({
    where: { roleId: { [Op.in]: roles.map((r) => r.id) }, estado: 1, id: { [Op.ne]: solicitanteId } },
    attributes: ['id', 'nombre', 'apellido', 'correo'],
    order: [['id', 'ASC']]
  });
  return usuarios.filter((u) => u.correo && String(u.correo).indexOf('@') > 0);
}

const nombreDe = (u) => [u.nombre, u.apellido].filter(Boolean).join(' ').trim() || 'Usuario #' + u.id;

/**
 * Envía el código a los otros administradores. objetivo = { clave, descripcion } (la misma clave que usa confirmar).
 * Devuelve { correo, vigencia_segundos, doble_firma, aprobadores, tope }; `correo` completa la frase del front
 * "Enviamos un código de 6 dígitos a …".
 */
async function emitirCodigoAprobacion(solicitante, objetivo, motivo) {
  const lista = await aprobadores(solicitante.id);
  if (!lista.length) {
    throw new AppError('SIN_APROBADOR', 'el precio supera ' + clp(tope()) + ' y necesita la aprobación de otro administrador ' +
      'activo con correo, pero no hay ninguno', 409);
  }
  const nombres = lista.map(nombreDe);
  const envio = await codigoCorreo.emitirCodigo(
    { id: solicitante.id, nombre: 'equipo administrador', correo: lista.map((u) => u.correo).join(',') },
    {
      clave: objetivo.clave,
      descripcion: objetivo.descripcion + ' (supera ' + clp(tope()) + ', lo pide ' + (solicitante.nombre || 'otro administrador') +
        '; entrégale el código solo si apruebas el cambio)',
      accion: objetivo.accion || 'aprobar el cambio de precio'
    },
    motivo + ' [doble firma: código enviado a ' + nombres.join(', ') + ']'
  );
  return {
    correo: 'otro administrador para su aprobación: ' + lista.map((u, i) => nombres[i] + ' (' + enmascarar(u.correo) + ')').join(' o ') +
      '. Pídele el código',
    vigencia_segundos: envio.vigencia_segundos,
    doble_firma: true,
    aprobadores: nombres,
    tope: tope()
  };
}

module.exports = { tope, requiereDobleFirma, aprobadores, emitirCodigoAprobacion };
