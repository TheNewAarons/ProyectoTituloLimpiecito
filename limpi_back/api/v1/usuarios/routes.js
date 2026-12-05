/**
 * RF-BOD-01 / D-204 — Centros de costo de un usuario con rol Supervisor (solo Admin), SOLO bajo /api/v1/usuarios.
 * GET /:id/centros-costo · PUT /:id/centros-costo { centro_costo_ids: [] } (reemplaza la lista). Auditado.
 */

const express = require('express');
const Op = require('sequelize').Op;

const router = express.Router();
const { asyncHandler } = require('../../../middleware/errores');
const { autenticar, requerirRol } = require('../../../middleware/auth');
const { esRolSupervisor } = require('../../../middleware/auth-bodega');
const AppError = require('../../../libs/app-error');
const db = require('../../../database/database');
const { auditar } = require('../../../services/auditoria');
const { ROL_ADMIN_NOMBRES } = require('../../../services/constantes');
const { CENTRO_ABIERTO } = require('../../../services/bodega/constantes');
const Usuario = require('../../../modelos/sistema_base/Usuario');
const Role = require('../../../modelos/sistema_base/Role');
const Centro = require('../../../modelos/sistema_base/Centro_costo');
const Cliente = require('../../../modelos/sistema_base/Cliente');
const UsuarioCentro = require('../../../modelos/sistema_base/Usuario_centro_costo');

const MAX_CENTROS = 200;
const SOLO_ADMIN = [autenticar, requerirRol.apply(null, ROL_ADMIN_NOMBRES)];
const esId = (n) => Number.isInteger(n) && n > 0;

async function supervisorOFallar(req, opciones) {
  const id = Number(req.params.id);
  if (!esId(id)) throw new AppError('ID_INVALIDO', 'id inválido', 400);
  const usuario = await Usuario.findById(id, Object.assign({ attributes: ['id', 'roleId'] }, opciones));
  if (!usuario) throw new AppError('USUARIO_NO_EXISTE', 'el usuario no existe', 404);
  const rol = usuario.roleId ? await Role.findById(usuario.roleId) : null;
  if (!rol || !esRolSupervisor(rol.nombre)) throw new AppError('USUARIO_NO_SUPERVISOR', 'el usuario no tiene rol Supervisor', 400);
  return usuario;
}

const idsAsignados = async (usuarioId, transaction) =>
  (await UsuarioCentro.findAll({ where: { usuario_id: usuarioId }, attributes: ['centro_costo_id'], transaction: transaction }))
    .map((f) => f.centro_costo_id);

async function detalle(ids) {
  if (!ids.length) return [];
  const centros = await Centro.findAll({ where: { id: { [Op.in]: ids } }, attributes: ['id', 'numero_cc', 'clienteId', 'estado'], order: [['numero_cc', 'ASC']] });
  const clientes = await Cliente.findAll({ where: { id: { [Op.in]: centros.map((c) => c.clienteId).filter(Boolean) } }, attributes: ['id', 'representante'] });
  const nombres = clientes.reduce((m, c) => { m[c.id] = c.representante; return m; }, {});
  return centros.map((c) => ({ id: c.id, numero_cc: c.numero_cc, cliente: nombres[c.clienteId] || null, abierto: Number(c.estado) === CENTRO_ABIERTO }));
}

async function listar(req, res) {
  const usuario = await supervisorOFallar(req);
  return res.json({ ok: true, data: await detalle(await idsAsignados(usuario.id)), meta: {} });
}

async function guardar(req, res) {
  const entrada = req.body && req.body.centro_costo_ids;
  if (!Array.isArray(entrada) || entrada.length > MAX_CENTROS || !entrada.every(esId)) {
    throw new AppError('VALIDATION_ERROR', 'centro_costo_ids debe ser una lista de ids (máximo ' + MAX_CENTROS + ')', 400);
  }
  const pedidos = Array.from(new Set(entrada));
  const usuarioId = await db.sequelize.transaction(async (t) => {
    const usuario = await supervisorOFallar(req, { transaction: t, lock: t.LOCK.UPDATE });
    const antes = await idsAsignados(usuario.id, t);
    const nuevos = pedidos.filter((id) => antes.indexOf(id) === -1);
    const quitados = antes.filter((id) => pedidos.indexOf(id) === -1);
    if (nuevos.length) {
      // Solo lo que se agrega debe estar abierto: un centro ya asignado que se cerró no impide guardar.
      const abiertos = await Centro.findAll({ where: { id: { [Op.in]: nuevos }, estado: CENTRO_ABIERTO }, attributes: ['id'], transaction: t });
      if (abiertos.length !== nuevos.length) throw new AppError('CENTRO_NO_DISPONIBLE', 'hay centros de costo inexistentes o cerrados', 400);
      await UsuarioCentro.bulkCreate(nuevos.map((id) => ({ usuario_id: usuario.id, centro_costo_id: id })), { transaction: t });
    }
    if (quitados.length) {
      await UsuarioCentro.destroy({ where: { usuario_id: usuario.id, centro_costo_id: { [Op.in]: quitados } }, transaction: t });
    }
    if (nuevos.length || quitados.length) {
      await auditar({
        transaction: t, usuario: { id: req.usuario.id, contexto: req.usuario.contexto }, entidad: 'usuarios', entidad_id: usuario.id,
        accion: 'ASIGNAR_CENTROS', antes: { centro_costo_ids: antes }, despues: { centro_costo_ids: pedidos }, ip: req.ip
      });
    }
    return usuario.id;
  });
  return res.json({ ok: true, data: await detalle(await idsAsignados(usuarioId)), meta: {} });
}

router.get('/:id/centros-costo', SOLO_ADMIN, asyncHandler(listar));
router.put('/:id/centros-costo', SOLO_ADMIN, asyncHandler(guardar));

module.exports = router;
