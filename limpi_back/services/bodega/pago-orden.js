/**
 * RF-BOD-03 — Estado de pago de la orden de compra (D-BOD-03-PAGO-1).
 * Envío/recepción y pago son caminos independientes: una orden ENVIADA, RECIBIDA_PARCIAL o RECIBIDA se puede
 * pagar antes o después de recibirla. Pagarla crea un egreso PAGADO (tipo general) en la caja del mes de
 * fecha_pago (debe estar ABIERTA) y lo enlaza en ordenes_compra.egreso_id. Hasta entonces la orden no toca la caja.
 * Deshacer un pago: anular el egreso con el flujo existente (código por correo); la orden vuelve a "por pagar".
 */
const db = require('../../database/database');
const AppError = require('../../libs/app-error');
const Orden = require('../../modelos/sistema_bodega/Orden_compra');
const Item = require('../../modelos/sistema_bodega/Orden_compra_item');
const Proveedor = require('../../modelos/sistema_bodega/Proveedor');
const Egreso = require('../../modelos/sistema_base/Egreso');
const { auditar } = require('../auditoria');
const { buscarCajaPorPeriodo } = require('../caja/periodo');
const { validarFechaPago } = require('../facturas/pago');
const { CAJA_ABIERTA, EGRESO_ANULADO } = require('../constantes');

const PAGABLES = ['ENVIADA', 'RECIBIDA_PARCIAL', 'RECIBIDA'];
const EGRESO_TIPO_GENERAL = 1; // mismo tipo que los egresos que se crean desde Gestión > Egresos
const TIPOS_DOCUMENTO = ['FACTURA', 'BOLETA', 'OTRO'];
const MONTO_MAX = 999999999999;

const entero = (v) => Math.round(Number(v) || 0);

// Un egreso anulado (estado -1 o estado_pago ANULADA) ya no paga la orden; se conserva como registro.
const egresoVigente = (e) => !!e && e.estado_pago !== 'ANULADA' && Number(e.estado) !== EGRESO_ANULADO;
// La orden está pagada solo si su egreso está PAGADO; uno revertido (PENDIENTE) se vuelve a pagar en el mismo egreso.
const egresoPagado = (e) => egresoVigente(e) && e.estado_pago === 'PAGADA';

/** Totales de la orden: lo pedido y lo recibido valorizados al costo unitario de cada línea (sin costo = no suma). */
function totales(items) {
  let pedido = 0;
  let recibido = 0;
  let sinCosto = 0;
  items.forEach((i) => {
    if (i.costo_unitario === null || i.costo_unitario === undefined) { sinCosto += 1; return; }
    pedido += entero(i.cantidad) * entero(i.costo_unitario);
    recibido += entero(i.cantidad_recibida) * entero(i.costo_unitario);
  });
  return { pedido: pedido, recibido: recibido, lineas_sin_costo: sinCosto };
}

/** Estado de pago de la orden { estado: 'POR_PAGAR'|'PAGADA'|'NO_APLICA', pagable, egreso, totales, recibido_menor_que_pagado }. */
async function estadoPago(ordenId) {
  const orden = await Orden.findById(ordenId);
  if (!orden) throw new AppError('NOT_FOUND', 'orden de compra no encontrada', 404);
  const items = await Item.findAll({ where: { orden_id: ordenId }, attributes: ['cantidad', 'cantidad_recibida', 'costo_unitario'] });
  const t = totales(items);
  const egreso = orden.egreso_id ? await Egreso.findById(orden.egreso_id) : null;
  const pagada = egresoPagado(egreso);
  const pagable = PAGABLES.indexOf(orden.estado) !== -1;
  return {
    estado: pagada ? 'PAGADA' : (pagable ? 'POR_PAGAR' : 'NO_APLICA'),
    pagable: pagable && !pagada,
    pago_revertido: !pagada && egresoVigente(egreso), // se revirtió desde Facturas: al pagar se reutiliza ese egreso
    egreso: pagada ? {
      id: egreso.id, monto: entero(egreso.monto), fecha_pago: egreso.fecha_pago,
      tipo_documento: egreso.tipo_documento, numero_documento: egreso.numero_documento
    } : null,
    totales: t,
    // Se pagó antes de recibir y llegó menos: queda a favor con el proveedor (solo aviso; notas de crédito = otro requerimiento).
    recibido_menor_que_pagado: pagada && orden.estado !== 'ENVIADA' && t.recibido < entero(egreso.monto)
  };
}

function validarDatos(datos) {
  const d = datos || {};
  validarFechaPago(d.fecha_pago);
  const monto = Number(d.monto);
  if (!Number.isSafeInteger(monto) || monto <= 0 || monto > MONTO_MAX) {
    throw new AppError('MONTO_INVALIDO', 'monto inválido: debe ser un entero CLP mayor a 0', 400);
  }
  const tipoDocumento = d.tipo_documento ? String(d.tipo_documento).toUpperCase() : 'FACTURA';
  if (TIPOS_DOCUMENTO.indexOf(tipoDocumento) === -1) {
    throw new AppError('TIPO_DOCUMENTO_INVALIDO', 'tipo_documento debe ser FACTURA, BOLETA u OTRO', 400);
  }
  const numero = typeof d.numero_documento === 'string' ? d.numero_documento.trim() : '';
  if (numero.length > 30) throw new AppError('NUMERO_DOCUMENTO_INVALIDO', 'número de documento: máximo 30 caracteres', 400);
  return { fecha_pago: d.fecha_pago, monto: monto, tipo_documento: tipoDocumento, numero_documento: numero || null };
}

/**
 * Marca la orden pagada. Orden de locks: caja (SHARE) -> orden (UPDATE), igual que los demás pagos.
 * @param {number} ordenId
 * @param {{fecha_pago, monto, tipo_documento?, numero_documento?}} datos
 * @param {{usuario: {id, contexto}, ip?: string}} ctx
 */
async function pagarOrden(ordenId, datos, ctx) {
  const d = validarDatos(datos);
  return db.sequelize.transaction(async (t) => {
    const periodo = d.fecha_pago.slice(0, 7);
    const caja = await buscarCajaPorPeriodo(periodo, { transaction: t, lock: t.LOCK.SHARE });
    if (!caja) throw new AppError('CAJA_NO_EXISTE', 'no existe caja para el periodo ' + periodo, 404, { periodo: periodo });
    if (caja.estado !== CAJA_ABIERTA) {
      throw new AppError('MES_CERRADO', 'la caja de ' + periodo + ' está cerrada, reabrir primero', 409, { periodo: periodo });
    }
    const orden = await Orden.findById(ordenId, { transaction: t, lock: t.LOCK.UPDATE });
    if (!orden) throw new AppError('NOT_FOUND', 'orden de compra no encontrada', 404);
    if (PAGABLES.indexOf(orden.estado) === -1) {
      throw new AppError('ORDEN_NO_PAGABLE', 'solo se puede pagar una orden enviada o recibida (estado actual: ' + orden.estado + ')', 409);
    }
    const previo = orden.egreso_id ? await Egreso.findById(orden.egreso_id, { transaction: t, lock: t.LOCK.UPDATE }) : null;
    if (egresoPagado(previo)) {
      throw new AppError('ORDEN_YA_PAGADA', 'la orden N° ' + ordenId + ' ya está pagada', 409, { egreso_id: orden.egreso_id });
    }
    const pago = {
      monto: d.monto,
      fecha: d.fecha_pago,
      tipo_documento: d.tipo_documento,
      numero_documento: d.numero_documento,
      estado_pago: 'PAGADA',
      fecha_pago: d.fecha_pago,
      cajaId: caja.id
    };
    const motivo = 'Pago de la orden de compra N° ' + ordenId;
    if (egresoVigente(previo)) {
      // Pago revertido (PENDIENTE): se vuelve a pagar el mismo egreso, no se crea otro.
      const antesEgreso = previo.get({ plain: true, clone: true });
      await previo.update(pago, { transaction: t });
      await auditar({ transaction: t, usuario: ctx.usuario, entidad: 'egresos', entidad_id: previo.id, accion: 'PAGO',
        antes: antesEgreso, despues: previo, motivo: motivo + ' (nuevo pago tras revertir)', ip: ctx.ip });
      return { orden_id: ordenId, egreso_id: previo.id, monto: d.monto, fecha_pago: d.fecha_pago, periodo: periodo, reutilizado: true };
    }
    // Sin pago o con el anterior anulado (queda como registro): egreso nuevo.
    const proveedor = await Proveedor.findById(orden.proveedor_id, { attributes: ['id', 'nombre'], transaction: t });
    const egreso = await Egreso.create(Object.assign({
      comentario: ('Orden de compra N° ' + ordenId + (proveedor ? ' - ' + proveedor.nombre : '')).slice(0, 255),
      estado: 1,
      tipo: EGRESO_TIPO_GENERAL,
      usuarioId: ctx.usuario.id
    }, pago), { transaction: t });
    const antes = orden.get({ plain: true, clone: true });
    await orden.update({ egreso_id: egreso.id }, { transaction: t });
    await auditar({ transaction: t, usuario: ctx.usuario, entidad: 'egresos', entidad_id: egreso.id, accion: 'CREAR',
      despues: egreso, motivo: motivo, ip: ctx.ip });
    await auditar({ transaction: t, usuario: ctx.usuario, entidad: 'ordenes_compra', entidad_id: ordenId, accion: 'PAGO',
      antes: antes, despues: orden, ip: ctx.ip });
    return { orden_id: ordenId, egreso_id: egreso.id, monto: d.monto, fecha_pago: d.fecha_pago, periodo: periodo, reutilizado: false };
  });
}

module.exports = { PAGABLES, totales, estadoPago, pagarOrden };
