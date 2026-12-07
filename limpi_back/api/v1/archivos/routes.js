/**
 * RF-WEB-02 — Router /api/v1/archivos (solo Admin). La autenticación/autorización se monta en index.js.
 */

const express = require('express');
const router = express.Router();
const { asyncHandler } = require('../../../middleware/errores');
const controlador = require('./controlador');

// RNF-SEC-02: solo categorías publicables (services/archivo/documentos-publicables.js); corre antes de la ruta de abajo.
router.patch('/:id/publicar', asyncHandler(require('../../../services/archivo/documentos-publicables').exigirCategoriaPublicable));
router.patch('/:id/publicar', asyncHandler(controlador.publicar));
// RF-010.2 (AUT-011): reemplazar el PDF de un documento (Admin, como el resto de este router).
router.put('/:id/archivo', asyncHandler(require('./reemplazo').reemplazarArchivo));
// RNF-SEC-02: permiso "Publicable en la web" por categoría (con motivo y auditoría).
// Carga diferida: el servicio usa el modelo Categoria (los tests de este router simulan la BD sin modelos).
const categoriasPublicables = () => require('../../../services/archivo/categorias-publicables');
router.get('/categorias', asyncHandler(async (req, res) => res.json({ ok: true, data: await categoriasPublicables().listar(), meta: {} })));
router.patch('/categorias/:id/publicable', asyncHandler(async (req, res) => {
  const body = req.body || {};
  const data = await categoriasPublicables().cambiar(req.params.id, body.publicable, body.motivo, { usuario: req.usuario, ip: req.ip });
  res.json({ ok: true, data: data, meta: {} });
}));

module.exports = router;
