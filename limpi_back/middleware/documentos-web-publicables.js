/**
 * RNF-SEC-02 — Cierra dos vías por las que un documento sensible aún llegaba a la web (hallazgos del revisor, 07-12):
 *  - uploadsPublicables: /web-limpiecito/uploads/<archivo> entregaba cualquier documento con publico=true sin mirar la
 *    categoría (p. ej. un contrato publicado antes de #181). Corre después de documentos-protegidos.js: si el documento
 *    es de una categoría no habilitada, el mismo 404 de siempre. Las imágenes de la app (subcarpetas) no se tocan.
 *  - listadoLegacyConSesion: GET /documento_web/obtener-asociacion-publico/... (legacy, reemplazada por
 *    /api/v1/public/documentos según Docs/MIGRACION_RUTAS.md) listaba documentos de cualquier categoría con su url.
 *    Ahora exige la sesión del ERP, con el mismo interruptor SESION_LEGACY (solo en modo `completo`, como las lecturas).
 */
const path = require('path');
const { autenticar, revalidarUsuario } = require('./auth');
const { SUBCARPETAS_PUBLICAS, variantesUrl } = require('./documentos-protegidos');
const { esPublicable } = require('../services/archivo/documentos-publicables');

async function uploadsPublicables(req, res, next) {
  let relativa;
  try {
    relativa = path.posix.normalize(decodeURIComponent(req.path).replace(/\\/g, '/')).replace(/^\/+/, '');
  } catch (e) {
    return res.status(404).end();
  }
  if (relativa.indexOf('/') !== -1 && SUBCARPETAS_PUBLICAS.indexOf(relativa.split('/')[0]) !== -1) return next();
  try {
    const Documento = require('../modelos/sistema_base/Documento');
    const Categoria = require('../modelos/sistema_base/Categoria');
    const variantes = variantesUrl(relativa);
    const docs = (await Documento.findAll({ where: { url: variantes }, attributes: ['id', 'url', 'categoriaDocumentoId'] }))
      .filter((d) => variantes.indexOf(d.url) !== -1);
    for (const d of docs) {
      const cat = d.categoriaDocumentoId ? await Categoria.findById(d.categoriaDocumentoId, { attributes: ['id', 'nombre', 'publicable'] }) : null;
      if (!cat || !(cat.publicable || esPublicable(cat.nombre))) return res.status(404).end();
    }
    return next();
  } catch (e) {
    return res.status(404).end(); // ante un error de BD se deniega, como documentos-protegidos.js
  }
}

function listadoLegacyConSesion(req, res, next) {
  const modo = String(process.env.SESION_LEGACY || 'completo').trim().toLowerCase();
  if (modo === 'off' || modo === 'escrituras' || req.method === 'OPTIONS') return next();
  return autenticar(req, res, (err) => (err ? next(err) : revalidarUsuario(req, res, next)));
}

module.exports = { uploadsPublicables, listadoLegacyConSesion };
