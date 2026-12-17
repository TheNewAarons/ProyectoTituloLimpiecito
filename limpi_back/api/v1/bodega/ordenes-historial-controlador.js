/**
 * RF-BOD-03 (pedido del dueño) — GET /api/v1/bodega/ordenes-compra/historial?desde=YYYY-MM&hasta=YYYY-MM&proveedor_id=&estado=&detalle=1
 * Por defecto el mes actual (Santiago). Rango máximo 24 meses. Lógica en services/bodega/ordenes-historial.js.
 */

const AppError = require('../../../libs/app-error');
const fecha = require('../../../libs/fecha');

const ESTADOS = ['BORRADOR', 'ENVIADA', 'RECIBIDA_PARCIAL', 'RECIBIDA', 'ANULADA'];
const MESES_MAX = 24;

const invalido = (mensaje, details) => new AppError('VALIDATION_ERROR', mensaje, 400, details);
const indice = (periodo) => Number(periodo.slice(0, 4)) * 12 + Number(periodo.slice(5, 7)) - 1;

/**
 * Valida la query y la deja normalizada.
 * @param {object} q req.query
 * @returns {{desde:string, hasta:string, proveedorId:(number|null), estado:(string|null)}}
 */
function validarFiltros(q) {
  const actual = fecha.hoySantiago().slice(0, 7);
  const hasta = q.hasta === undefined || q.hasta === '' ? actual : String(q.hasta);
  const desde = q.desde === undefined || q.desde === '' ? hasta : String(q.desde);
  if (!fecha.esPeriodoValido(desde)) throw invalido('desde debe tener formato YYYY-MM', { campo: 'desde' });
  if (!fecha.esPeriodoValido(hasta)) throw invalido('hasta debe tener formato YYYY-MM', { campo: 'hasta' });
  if (desde > hasta) throw invalido('desde no puede ser posterior a hasta', { campo: 'desde' });
  if (indice(hasta) - indice(desde) + 1 > MESES_MAX) throw invalido('el rango no puede superar ' + MESES_MAX + ' meses', { campo: 'desde' });

  let proveedorId = null;
  if (q.proveedor_id !== undefined && q.proveedor_id !== '') {
    if (!/^\d+$/.test(String(q.proveedor_id)) || Number(q.proveedor_id) < 1) throw invalido('proveedor_id debe ser un entero positivo', { campo: 'proveedor_id' });
    proveedorId = Number(q.proveedor_id);
  }
  let estado = null;
  if (q.estado !== undefined && q.estado !== '') {
    estado = String(q.estado);
    if (ESTADOS.indexOf(estado) === -1) throw invalido('estado no valido', { campo: 'estado', permitidos: ESTADOS });
  }
  // detalle=1: cada orden trae sus productos (para el PDF).
  return { desde: desde, hasta: hasta, proveedorId: proveedorId, estado: estado, detalle: q.detalle === '1' || q.detalle === 'true' };
}

async function historial(req, res) {
  const filtros = validarFiltros(req.query);
  // Carga diferida: los modelos requieren la BD real al cargarse (mismo patrón que recepcion-controlador).
  const data = await require('../../../services/bodega/ordenes-historial-pagado').historial(filtros);
  return res.json({ ok: true, data: data, meta: { desde: filtros.desde, hasta: filtros.hasta, proveedor_id: filtros.proveedorId, estado: filtros.estado } });
}

// GET /api/v1/bodega/ordenes-compra/:id/documento — datos del PDF de una orden puntual.
async function documento(req, res) {
  if (!/^\d+$/.test(String(req.params.id)) || Number(req.params.id) < 1) throw invalido('id debe ser un entero positivo', { campo: 'id' });
  const data = await require('../../../services/bodega/ordenes-historial').documentoOrden(Number(req.params.id));
  if (!data) throw new AppError('NOT_FOUND', 'La orden de compra no existe', 404);
  return res.json({ ok: true, data: data });
}

module.exports = { historial: historial, validarFiltros: validarFiltros, documento: documento };
