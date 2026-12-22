/**
 * RF-PEV-03 (AUT-055) — El rol Supervisor solo ve los cronogramas de los clientes de sus centros de costo,
 * sin tocar los routers legacy:
 *  - `cronograma`: rutas con :id_cliente o con un cronograma → 403 si el cliente no es suyo.
 *  - `clientes`: las listas de clientes (ver/buscar activos e inactivos) se filtran a los suyos.
 * Otros roles pasan sin cambios. /cronograma no exige sesión en el legacy (app y extranet): sin token no se
 * identifica al usuario y la ruta sigue como antes (shortcut: si se exige sesión en /cronograma, el filtro queda completo).
 */
const express = require('express');
const { asyncHandler } = require('./errores');
const { identificarOpcional } = require('./auth');
const { clientesPermitidos } = require('../services/pev/alcance-supervisor');
const Cronograma = require('../modelos/apartado_cronograma/Cronograma');

const NEGADO = { error: true, mensaje: 'Este cronograma no pertenece a tus centros de costo.' };

const conPermitidos = asyncHandler(async (req, res, next) => {
  if (!req.usuario) await new Promise((ok) => identificarOpcional(req, res, ok));
  req.clientesSupervisor = await clientesPermitidos(req.usuario);
  next();
});

const porCliente = (obtener) => [conPermitidos, asyncHandler(async (req, res, next) => {
  if (!req.clientesSupervisor) return next();
  const clienteId = await obtener(req.params);
  if (clienteId && !req.clientesSupervisor.has(Number(clienteId))) return res.status(403).json(NEGADO);
  return next();
})];
const clienteDeCronograma = async (id) => { const c = await Cronograma.findById(Number(id) || 0, { attributes: ['clienteId'] }); return c && c.clienteId; };

const cronograma = express.Router();
['/obtener-cronogramas-activos-cliente/:id_cliente', '/obtener-cronogramas-inactivos-cliente/:id_cliente',
  '/obtener_turnos_clientes/:id_cliente', '/obtener-cronogramas-activos-cliente-mes/:id_cliente/:mes',
  '/obtener-cronogramas-activos-mes-anio/:id_cliente/:mes/:anio', '/obtener-cronogramas-inactivos-mes-anio/:id_cliente/:mes/:anio']
  .forEach((ruta) => cronograma.get(ruta, porCliente((p) => p.id_cliente)));
['/obtener-cronograma/:id_cronograma', '/editar-cronograma/:id_cronograma', '/finalizar-cronograma/:id_cronograma', '/eliminar-cronograma/:id_cronograma']
  .forEach((ruta) => cronograma.all(ruta, porCliente((p) => clienteDeCronograma(p.id_cronograma))));
cronograma.delete('/eliminar-linea-cronograma/:id_linea/:tareaId/:cronogramaId/:sectoreId', porCliente((p) => clienteDeCronograma(p.cronogramaId)));

// Listas de clientes: para el supervisor se dejan solo los suyos (respuesta legacy { clientes: [...] }).
const clientes = express.Router();
clientes.get(['/ver-activo', '/ver-inactivo', '/busca-activo/:busca?', '/busca-inactivo/:busca?'], conPermitidos, (req, res, next) => {
  const permitidos = req.clientesSupervisor;
  if (!permitidos) return next();
  const json = res.json.bind(res);
  res.json = (body) => json(body && Array.isArray(body.clientes)
    ? Object.assign({}, body, { clientes: body.clientes.filter((c) => permitidos.has(Number(c.id))) })
    : body);
  return next();
});

module.exports = { cronograma, clientes };
