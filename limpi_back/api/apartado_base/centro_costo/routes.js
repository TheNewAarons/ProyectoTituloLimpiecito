const express = require('express')
const router = express.Router()
const controlador = require('./controlador')
// RNF-SEC-02 (AUT-020): cerrar exige sesión; mismos roles que hoy ven el botón Cerrar (todos menos APOYO_LVL_1).
// Sin Supervisor: el front calcula los totales del cierre con montos que al Supervisor ya no se le envían.
const { autenticar, requerirRol } = require('../../../middleware/auth')
const PUEDEN_CERRAR = ['Administrador', 'Gerencial', 'RRHH', 'Operaciones'] // RNF-SEC-03 (AUT-056)

// RF-CAJA-01 + RNF-SEC-02: crear exige sesión y, sobre el tope, el código de otro administrador (doble firma).
// Corre antes de la ruta legacy de abajo (misma URL); si deja pasar, sigue a controlador.crearCentroCosto sin cambios.
const { asyncHandler } = require('../../../middleware/errores')
// Revisor (RF-CAJA-01): el monto debe ser legible antes de la doble firma, y editar no puede cambiar el precio
// del contrato (se salta la doble firma): eso va por Ver centro → "Editar precio". Corren antes de las rutas de abajo.
const guardas = require('../../../services/caja/doble-firma-guardas')
router.post('/crear', guardas.exigirMontoLegible('centro_costo', 'precio_servicio'))
router.put('/editar/:id', autenticar, asyncHandler(guardas.exigirPrecioSinCambio))
router.post('/crear', autenticar, asyncHandler((req, res, next) => require('../../../services/caja/doble-firma-montos').exigirAprobacion('centro')(req, res, next)))
router.post('/crear',controlador.crearCentroCosto)
router.put('/editar/:id', autenticar, requerirRol.apply(null, PUEDEN_CERRAR), controlador.editarCentroCosto)
router.put('/cerrar/:id', autenticar, requerirRol.apply(null, PUEDEN_CERRAR), controlador.cerrarCentroCosto)
router.get('/obtener/:id',controlador.obtenerCentroCostoId)
router.get('/activo/:id',controlador.obtenerTodosCentrosActivosCaja)
router.get('/inactivo/:id',controlador.obtenerTodosCentrosInactivosCaja)
router.get('/obtener-cliente/:id',controlador.obtenerTodosCentrosCostosCliente)
router.get('/todos/:id',controlador.obtenerTodosCentrosCajas)
router.get('/busca-activo/:id/:busca?',controlador.buscarCentroCostoCajaActivos)
router.get('/busca-inactivo/:id/:busca?', controlador.buscarCentroCostoCajaInactivos)

module.exports = router