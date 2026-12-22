/**
 * RF-PEV-03 (AUT-055) — /api/v1/cronograma-tickets. En index.js se monta con autenticar + revalidarUsuario +
 * requerirRol(ROLES_TICKETS); los procesos exigen además ROLES_PROCESOS (admin/gerencial).
 */

const express = require('express');
const { asyncHandler } = require('../../../middleware/errores');
const { requerirRol } = require('../../../middleware/auth');
const { ROLES_PROCESOS } = require('../../../services/pev/tickets-cronograma');
const c = require('./controlador');

const router = express.Router();
const soloProcesos = requerirRol.apply(null, ROLES_PROCESOS);

router.get('/:id/tickets', asyncHandler(c.tablero));
router.get('/lineas/:id/tickets', asyncHandler(c.deLinea));
router.post('/tickets', asyncHandler(c.marcar));
router.patch('/tickets/:id', asyncHandler(c.corregir));
router.get('/tickets/:id/historial', asyncHandler(c.historial));

router.get('/actividades/:id/procesos', asyncHandler(c.listarProcesos));
router.post('/actividades/:id/procesos', soloProcesos, asyncHandler(c.crearProceso));
router.patch('/procesos/:id', soloProcesos, asyncHandler(c.editarProceso));

// AUT-057: finalizar con confirmación / reabrir (admin o gerencial, lo valida el servicio), auditados.
const cierre = require('./controlador-cierre');
router.get('/:id/cierre', asyncHandler(cierre.resumen));
router.post('/:id/finalizar', asyncHandler(cierre.finalizar));
router.post('/:id/reabrir', asyncHandler(cierre.reabrir));

module.exports = router;
