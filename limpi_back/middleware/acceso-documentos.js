/**
 * RNF-SEC-02 — Acceso a documentos internos (inventario de auditoría, 08-12).
 *  - registrarAcceso: cada vez que el ERP entrega el PDF de un documento (Ver / Descargar) queda en `auditoria`
 *    como VER_DOCUMENTO: quién, cuándo, qué documento y desde qué IP. Hasta ahora solo se registraban escrituras.
 *    Solo se registra si la entrega terminó bien (200): un 401/404 no es un acceso.
 *  - soloDocumentoPublico: GET /documento_web/descargar-pdf/:id (legacy, reemplazada por
 *    /api/v1/public/documentos/:id/descargar) entregaba CUALQUIER documento sin sesión, con solo conocer su id
 *    (contratos, cédulas…). Ahora entrega solo los públicos de una categoría habilitada para la web; el resto, 404.
 */
const db = require('../database/database');
const { auditar } = require('../services/auditoria');
const { esPublicable } = require('../services/archivo/documentos-publicables');

const idDe = (req) => String(req.params.id || req.params.idDocumento || '');

function registrarAcceso(req, res, next) {
  const id = idDe(req);
  if (!/^\d+$/.test(id)) return next();
  res.on('finish', () => {
    if (res.statusCode !== 200) return;
    db.sequelize.transaction((t) => auditar({
      transaction: t,
      usuario: req.usuario || { id: null, contexto: 'anonimo' },
      entidad: 'documentos',
      entidad_id: Number(id),
      accion: 'VER_DOCUMENTO',
      despues: { ruta: String(req.originalUrl || '').split('?')[0] },
      ip: req.ip
    })).catch((e) => console.error('[auditoria] no se pudo registrar VER_DOCUMENTO ' + id + ': ' + e.message));
  });
  return next();
}

async function soloDocumentoPublico(req, res, next) {
  const id = idDe(req);
  try {
    const Documento = require('../modelos/sistema_base/Documento');
    const Categoria = require('../modelos/sistema_base/Categoria');
    const doc = /^\d+$/.test(id) ? await Documento.findById(Number(id), { attributes: ['id', 'publico', 'categoriaDocumentoId'] }) : null;
    const cat = doc && doc.publico && doc.categoriaDocumentoId
      ? await Categoria.findById(doc.categoriaDocumentoId, { attributes: ['id', 'nombre', 'publicable'] }) : null;
    if (cat && (cat.publicable || esPublicable(cat.nombre))) return next();
  } catch (e) {
    // ante un error de BD se deniega
  }
  return res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Documento no encontrado' } });
}

module.exports = { registrarAcceso, soloDocumentoPublico };
