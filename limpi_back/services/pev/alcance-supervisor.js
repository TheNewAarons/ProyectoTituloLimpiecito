/**
 * RF-PEV-03 (AUT-055) — Alcance del rol Supervisor en Cronograma: solo los clientes de sus centros de costo
 * (usuario_centros_costo → centros_costos.clienteId, lo que se asigna en Gestión de usuarios, AUT-053).
 * Otros roles: sin restricción (null). Supervisor sin centros: conjunto vacío (no ve ningún cronograma).
 */
const Sequelize = require('sequelize');
const db = require('../../database/database');
const AppError = require('../../libs/app-error');

const esSupervisor = (usuario) => !!usuario && String(usuario.rol_nombre || '').trim().toLowerCase() === 'supervisor';

/** @returns {Promise<Set<number>|null>} clientes permitidos, o null si el usuario no está restringido */
async function clientesPermitidos(usuario) {
  if (!esSupervisor(usuario)) return null;
  const filas = await db.sequelize.query(
    'SELECT DISTINCT cc.clienteId FROM usuario_centros_costo u JOIN centro_costos cc ON cc.id = u.centro_costo_id WHERE u.usuario_id = :id',
    { replacements: { id: usuario.id }, type: Sequelize.QueryTypes.SELECT }
  );
  return new Set(filas.map((f) => Number(f.clienteId)).filter(Boolean));
}

/** Lanza 403 si el usuario es supervisor y el cliente no es de sus centros. */
async function exigirCliente(usuario, clienteId) {
  const permitidos = await clientesPermitidos(usuario);
  if (permitidos && !permitidos.has(Number(clienteId))) {
    throw new AppError('FORBIDDEN', 'este cronograma no pertenece a tus centros de costo', 403);
  }
}

module.exports = { esSupervisor, clientesPermitidos, exigirCliente };
