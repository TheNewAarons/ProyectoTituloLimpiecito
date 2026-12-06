const express = require('express')
const router = express.Router()
const controlador = require('./controlador')

// RF-CAJA-01 + RNF-SEC-02: crear/editar cliente exige sesión y, si la facturación supera el tope, el código de otro
// administrador. Corren antes de las rutas legacy de abajo (misma URL); si dejan pasar, siguen sin cambios.
const { autenticar } = require('../../../middleware/auth')
const { asyncHandler } = require('../../../middleware/errores')
const aprobarMonto = (tipo) => asyncHandler((req, res, next) => require('../../../services/caja/doble-firma-montos').exigirAprobacion(tipo)(req, res, next))
// Revisor (RF-CAJA-01): la facturación debe ser legible ("6e7" se leía como 67 y MySQL la guarda como 60.000.000).
const montoLegible = require('../../../services/caja/doble-firma-guardas').exigirMontoLegible('cliente', 'valor_factura')
router.post('/crear', montoLegible)
router.put('/editar/:id', montoLegible)
router.post('/crear', autenticar, aprobarMonto('cliente_nuevo'))
router.put('/editar/:id', autenticar, aprobarMonto('cliente'))
router.post('/crear',controlador.crearCliente)
router.put('/editar/:id',controlador.editarCliente)
router.get('/ver-activo',controlador.obtenerClientesActivos)
router.get('/ver-inactivo',controlador.obtenerClientesInactivos)
router.delete('/eliminar/:id',controlador.desactivarCliente)
router.delete('/activar/:id',controlador.activarCliente)
router.get('/obtener-cliente/:id',controlador.obtenerClienteId)
router.get('/busca-activo/:busca?',controlador.buscarClientesActivos)
router.get('/busca-inactivo/:busca?',controlador.buscarClientesInactivos)
router.get('/obtener-clientes-carpeta',controlador.obtenerClientesCarpeta)
router.get('/buscar-clientes-carpeta/:busca?',controlador.buscarClientesCarpeta)

module.exports = router