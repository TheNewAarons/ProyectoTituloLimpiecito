/**
 * RF-PEV-03 (AUT-055) — Paso previo a los DELETE legacy de cronograma (eliminar cronograma / quitar tarea).
 * cronograma_tickets apunta a linea_cronogramas con FK RESTRICT: sin este paso, el borrado legacy (sin transacción)
 * borraría checkeos y trabajadores y recién después fallaría en la línea, dejando el cronograma a medio borrar.
 * Si hay tickets, responde antes de borrar nada. Formato { error, mensaje } con 200: el interceptor del front lo muestra
 * en rojo y las pantallas legacy cierran su "cargando" (mismo criterio que hayLineasConMarcaAsignacion).
 */
const express = require('express');
const { asyncHandler } = require('./errores');
const Ticket = require('../modelos/apartado_cronograma/cronogramaTicket');
const LineaCronograma = require('../modelos/apartado_cronograma/Linea_cronograma');

const router = express.Router();
const MENSAJE = 'No se puede eliminar: hay tickets de procesos registrados. Anúlalos o finaliza el cronograma en su lugar.';

const bloquearSi = (contar) => asyncHandler(async (req, res, next) => {
  if (await contar(req.params)) return res.json({ error: true, mensaje: MENSAJE });
  return next();
});

router.delete('/eliminar-linea-cronograma/:id_linea_cronograma/*', bloquearSi((p) =>
  Ticket.count({ where: { linea_cronograma_id: Number(p.id_linea_cronograma) || 0 } })));

router.delete('/eliminar-cronograma/:id_cronograma', bloquearSi(async (p) => {
  const lineas = (await LineaCronograma.findAll({ where: { cronogramaId: Number(p.id_cronograma) || 0 }, attributes: ['id'] })).map((l) => l.id);
  return lineas.length ? Ticket.count({ where: { linea_cronograma_id: lineas } }) : 0;
}));

module.exports = router;
