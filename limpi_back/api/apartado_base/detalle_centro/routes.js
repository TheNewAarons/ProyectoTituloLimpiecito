const express = require('express')
const router = express.Router()
const controlador = require('./controlador')
const { identificarOpcional } = require('../../../middleware/auth')

router.post('/crear-asociacion',controlador.crearAsociacionCentroTrabajador)
router.delete('/eliminar-asociacion/:id', identificarOpcional, controlador.eliminarAsociacionCentroTrabajador)
router.post('/crear-lista', identificarOpcional, controlador.crearListaInsumo)
router.delete('/aprobar-lista/:id/:id_usuario', identificarOpcional, controlador.aprobarListaInsumo)
router.delete('/eliminar-lista/:id', identificarOpcional, controlador.eliminarListaInsumo)
router.post('/crear-egreso', identificarOpcional, controlador.crearCCEgreso)
// AUT-037: borrar físicamente un ingreso/egreso del centro se reemplaza por Anular con código (/api/v1/egresos-cc|ingresos/:id/anular).
// Carga diferida: este router legacy no arrastra los modelos de facturas al montarse.
const rutaReemplazada = (tipo) => (req, res) => require('../../v1/facturas/anular-codigo').rutaReemplazada(tipo)(req, res)
router.delete('/eliminar-egreso/:id', identificarOpcional, rutaReemplazada('egresos-cc'))
router.post('/crear-ingreso', identificarOpcional, controlador.crearCCIngreso)
router.delete('/eliminar-ingreso/:id', identificarOpcional, rutaReemplazada('ingresos'))

module.exports = router