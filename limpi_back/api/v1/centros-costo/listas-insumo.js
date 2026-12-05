/**
 * RNF-UX-01 (pedido del dueño, AUT-045) — PATCH /api/v1/centros-costo/listas-insumo/:id
 * Cuerpo: { lineas: [{ productoId, cantidad }] } con la lista completa como debe quedar.
 * Mismo permiso que "Eliminar Lista" en Ver centro: cualquier usuario con sesión salvo APOYO_LVL_1.
 * Lógica en services/centro-costo/editar-lista-insumo.js.
 */

const AppError = require('../../../libs/app-error');

const ROLES_SIN_PERMISO = ['apoyo_lvl_1'];

async function editar(req, res) {
  const rol = String(req.usuario && req.usuario.rol_nombre || '').trim().toLowerCase();
  if (ROLES_SIN_PERMISO.indexOf(rol) !== -1) throw new AppError('FORBIDDEN', 'su rol no puede editar listas de insumos', 403);
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) throw new AppError('ID_INVALIDO', 'id inválido', 400);
  // Carga diferida: los modelos requieren la BD real al cargarse.
  const servicio = require('../../../services/centro-costo/editar-lista-insumo');
  const lineas = servicio.validarLineas(req.body && req.body.lineas);
  const lista = await servicio.editarListaInsumo(id, lineas, { usuario: req.usuario, ip: req.ip });
  // Sin precios ni totales: esta ruta no pasa por ocultarMontosSupervisor y la pantalla recarga el centro.
  const data = {
    id: lista.id,
    estado: lista.estado,
    lineas: lista.lineas.map((l) => ({ productoId: l.productoId, cantidad: Number(l.cantidad) }))
  };
  return res.json({ ok: true, data: data, meta: {} });
}

module.exports = { editar };
