/**
 * RNF-SEC-02 — Impedir publicar en la web documentos sensibles (pendiente de seguridad "media").
 * Criterio del equipo (06-12): sensible = todo documento que pueda causar daño legal, financiero o reputacional, o
 * afectar la privacidad de las personas. Como el contenido del PDF no se puede juzgar, se aplica POR CATEGORÍA y con
 * LISTA DE PERMITIDAS: una categoría nueva queda no publicable hasta que se agregue a CATEGORIAS_DOC_PUBLICABLES.
 * Por defecto solo "Reglamento interno" (Contrato, Cédula, Certificado de antecedentes y Liquidaciones no).
 *
 * Tres pasos previos, sin tocar los controladores existentes:
 *  - exigirCategoriaPublicable: PATCH /api/v1/archivos/:id/publicar con publico=true -> 409 (despublicar siempre se puede).
 *  - ocultarNoPublicables: GET /api/v1/public/documentos filtra los de categoría no publicable (si alguno quedó
 *    publicado antes o le cambiaron la categoría después).
 *  - bloquearDescargaNoPublicable: GET /api/v1/public/documentos/:id/descargar -> el mismo 404 de siempre.
 */
const AppError = require('../../libs/app-error');

const POR_DEFECTO = 'Reglamento interno';

const normalizar = (s) => String(s == null ? '' : s).normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase();

function permitidas() {
  const valor = process.env.CATEGORIAS_DOC_PUBLICABLES;
  const lista = valor === undefined || String(valor).trim() === '' ? POR_DEFECTO : valor;
  return String(lista).split(',').map(normalizar).filter(Boolean);
}

/** Sin categoría también es no publicable (no se sabe qué es). */
const esPublicable = (nombreCategoria) => !!nombreCategoria && permitidas().indexOf(normalizar(nombreCategoria)) !== -1;

async function categoriaDeDocumento(id) {
  const Documento = require('../../modelos/sistema_base/Documento');
  const Categoria = require('../../modelos/sistema_base/Categoria');
  const doc = await Documento.findById(Number(id), { attributes: ['id', 'categoriaDocumentoId'] });
  if (!doc) return { existe: false, nombre: null, publicable: false };
  const cat = doc.categoriaDocumentoId ? await Categoria.findById(doc.categoriaDocumentoId, { attributes: ['id', 'nombre', 'publicable'] }) : null;
  return { existe: true, nombre: cat ? cat.nombre : null, publicable: !!(cat && cat.publicable) };
}

// AUT-050: publicable si el administrador habilitó la categoría (categoria_documentos.publicable) o si está en la variable.
const habilitada = (cat) => !!cat.publicable || esPublicable(cat.nombre);

/** Nombres (normalizados) de las categorías habilitadas en la BD; si la consulta falla, ninguna (queda solo la variable). */
async function nombresHabilitados() {
  try {
    const Categoria = require('../../modelos/sistema_base/Categoria');
    const cats = await Categoria.findAll({ where: { publicable: true }, attributes: ['nombre'] });
    return (cats || []).map((c) => normalizar(c.nombre));
  } catch (e) {
    return [];
  }
}

async function exigirCategoriaPublicable(req, res, next) {
  if (!req.body || req.body.publico !== true || !/^\d+$/.test(String(req.params.id))) return next();
  const cat = await categoriaDeDocumento(req.params.id);
  if (cat.existe && !habilitada(cat)) {
    throw new AppError('CATEGORIA_NO_PUBLICABLE',
      'Los documentos de la categoría "' + (cat.nombre || 'sin categoría') + '" no se pueden publicar en la web: pueden contener datos personales o información legal o financiera.',
      409, { categoria: cat.nombre, permitidas: permitidas() });
  }
  return next();
}

function ocultarNoPublicables(req, res, next) {
  const json = res.json.bind(res);
  const habilitadas = nombresHabilitados(); // se consulta en paralelo con el listado
  res.json = (body) => {
    if (body && body.ok && Array.isArray(body.data)) {
      habilitadas.then((nombres) => {
        if (res.headersSent) return; // revisor: un json() con la respuesta ya enviada lanzaría fuera de todo manejador
        const data = body.data.filter((d) => esPublicable(d && d.categoria) || (d && d.categoria != null && nombres.indexOf(normalizar(d.categoria)) !== -1));
        json(Object.assign({}, body, { data: data, meta: Object.assign({}, body.meta, { total: data.length }) }));
      });
      return res;
    }
    return json(body);
  };
  return next();
}

async function bloquearDescargaNoPublicable(req, res, next) {
  if (!/^\d+$/.test(String(req.params.id))) return next(); // el controlador responde su 404
  const cat = await categoriaDeDocumento(req.params.id);
  if (cat.existe && !habilitada(cat)) throw new AppError('NOT_FOUND', 'Documento no encontrado', 404);
  return next();
}

module.exports = { esPublicable, permitidas, exigirCategoriaPublicable, ocultarNoPublicables, bloquearDescargaNoPublicable };
