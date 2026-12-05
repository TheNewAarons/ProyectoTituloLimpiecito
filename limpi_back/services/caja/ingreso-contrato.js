/**
 * RF-CAJA-01 (AUT-043, pedido del dueño): la caja cuenta lo cobrado. El precio del contrato de un centro de
 * costo se registra como una factura/ingreso PENDIENTE al crear el centro; entra a la caja cuando se marca
 * pagada (services/facturas/pago.js). `precio_servicio` sigue siendo lo facturado (utilidad del centro, PDF,
 * rentabilidad), por eso aquí NO se incrementa.
 */
const db = require('../../database/database');
const Centro = require('../../modelos/sistema_base/Centro_costo');
const CcIngreso = require('../../modelos/sistema_base/CcIngreso');
const { auditar } = require('../auditoria');

const COMENTARIO_CONTRATO = 'Factura de contrato';

/** Datos del ingreso PENDIENTE del contrato; null si el centro no tiene precio. */
function datosIngresoContrato(centro) {
  const monto = Number(centro.precio_servicio) || 0;
  if (monto <= 0) return null;
  return {
    fecha: centro.fecha_inicio,
    monto: monto,
    comentario: COMENTARIO_CONTRATO,
    estado_pago: 'PENDIENTE',
    fecha_pago: null,
    centroCostoId: centro.id
  };
}

/**
 * Crea el centro y su factura de contrato PENDIENTE en una transacción (o ninguno de los dos).
 * @param {object} centroData mismos datos que crearCentroCostoDB
 * @param {{usuario?: object, ip?: string}} [ctx] actorDeRequest(req)
 */
async function crearCentroConContrato(centroData, ctx) {
  const contexto = ctx || {};
  const usuario = contexto.usuario || { id: null, contexto: 'sistema' };
  return db.sequelize.transaction(async (t) => {
    const centro = await Centro.create(centroData, { transaction: t });
    const datos = datosIngresoContrato(centro);
    if (datos) {
      const ingreso = await CcIngreso.create(datos, { transaction: t });
      await auditar({ transaction: t, usuario, entidad: 'cc_ingresos', entidad_id: ingreso.id, accion: 'CREAR', despues: ingreso, ip: contexto.ip });
    }
    return centro;
  });
}

module.exports = { crearCentroConContrato, datosIngresoContrato, COMENTARIO_CONTRATO };
