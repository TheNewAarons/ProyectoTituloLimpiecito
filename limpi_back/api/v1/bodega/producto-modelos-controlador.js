/**
 * RF-BOD-10 — Capa HTTP de /api/v1/bodega/producto-modelos (artículos con tallas).
 * La lógica vive en services/bodega/productoModelos.js.
 */

const { parsearId, ctx } = require('./productos-crud-controlador');
// Carga diferida: los tests existentes del router de bodega simulan la BD sin `define` y no deben cargar estos modelos.
const servicio = () => require('../../../services/bodega/productoModelos');

const responder = (res, data, status) => res.status(status || 200).json({ ok: true, data: data, meta: {} });

/** GET /producto-modelos */
const listar = async (req, res) => {
  const data = await servicio().listar();
  return res.json({ ok: true, data: data, meta: { total: data.length } });
};

/** GET /producto-modelos/:id */
const obtener = async (req, res) => responder(res, await servicio().obtener(parsearId(req.params.id)));

/** POST /producto-modelos */
const crear = async (req, res) => responder(res, await servicio().crear(req.body, ctx(req)), 201);

/** POST /producto-modelos/agrupar */
const agrupar = async (req, res) => responder(res, await servicio().agrupar(req.body, ctx(req)), 201);

/** PATCH /producto-modelos/:id */
const editar = async (req, res) => responder(res, await servicio().editar(parsearId(req.params.id), req.body, ctx(req)));

/** POST /producto-modelos/:id/tallas */
const agregarTalla = async (req, res) => responder(res, await servicio().agregarTalla(parsearId(req.params.id), req.body, ctx(req)), 201);

/** DELETE /producto-modelos/:id/tallas/:productoId — desagrupa, no borra el producto. */
const quitarTalla = async (req, res) => responder(res, await servicio().quitarTalla(parsearId(req.params.id), parsearId(req.params.productoId), ctx(req)));

module.exports = { listar: listar, obtener: obtener, crear: crear, agrupar: agrupar, editar: editar, agregarTalla: agregarTalla, quitarTalla: quitarTalla };
