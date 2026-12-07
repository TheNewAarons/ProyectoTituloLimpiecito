/**
 * RNF-SEC-02 — Permiso "Publicable en la web" por categoría de documento (solo Administrador; el router
 * /api/v1/archivos ya exige sesión y rol en index.js). Cada cambio pide motivo y queda en auditoría.
 * Una categoría es publicable si tiene el permiso o si está en CATEGORIAS_DOC_PUBLICABLES (respaldo; por defecto
 * "Reglamento interno"). Criterio: no habilitar nada que pueda causar daño legal, financiero o reputacional, o
 * afectar la privacidad de las personas.
 */
const db = require('../../database/database');
const AppError = require('../../libs/app-error');
const Categoria = require('../../modelos/sistema_base/Categoria');
const { auditar } = require('../auditoria');
const { esPublicable } = require('./documentos-publicables');

// Este servicio audita a mano (HABILITAR_WEB / DESHABILITAR_WEB con motivo): que el hook global no duplique el registro
// con un "Modificó" genérico. Solo omite escrituras en transacción, así que los cambios legacy de categorías se siguen auditando.
const { TABLAS_AUDITORIA_MANUAL } = require('../auditoria/hooks');
if (TABLAS_AUDITORIA_MANUAL.indexOf('categoria_documentos') === -1) TABLAS_AUDITORIA_MANUAL.push('categoria_documentos');

const vista = (c) => ({
  id: c.id,
  nombre: c.nombre,
  activa: !!c.estado,
  publicable: !!c.publicable,
  por_configuracion: esPublicable(c.nombre) // habilitada por la variable del servidor: aquí no se puede quitar
});

async function listar() {
  const cats = await Categoria.findAll({ attributes: ['id', 'nombre', 'estado', 'publicable'], order: [['nombre', 'ASC']] });
  return cats.map(vista);
}

async function cambiar(id, publicable, motivo, ctx) {
  if (!/^\d+$/.test(String(id))) throw new AppError('VALIDATION_ERROR', 'id inválido', 400);
  if (typeof publicable !== 'boolean') throw new AppError('VALIDATION_ERROR', 'publicable debe ser verdadero o falso', 400);
  const texto = String(motivo == null ? '' : motivo).trim();
  if (texto.length < 5) throw new AppError('VALIDATION_ERROR', 'indica el motivo (mínimo 5 caracteres)', 400, { campo: 'motivo' });
  const contexto = ctx || {};
  return db.sequelize.transaction(async (t) => {
    const cat = await Categoria.findById(Number(id), { transaction: t, lock: t.LOCK.UPDATE });
    if (!cat) throw new AppError('NOT_FOUND', 'Categoría no encontrada', 404);
    if (!!cat.publicable === publicable) return vista(cat);
    const antes = cat.get({ plain: true, clone: true }); // AUT-042: foto independiente del update
    await cat.update({ publicable: publicable }, { transaction: t });
    await auditar({
      transaction: t,
      usuario: contexto.usuario || { id: null, contexto: 'sistema' },
      entidad: 'categoria_documentos',
      entidad_id: cat.id,
      accion: publicable ? 'HABILITAR_WEB' : 'DESHABILITAR_WEB',
      antes: antes,
      despues: cat,
      motivo: texto.slice(0, 500),
      ip: contexto.ip
    });
    return vista(cat);
  });
}

module.exports = { listar, cambiar };
