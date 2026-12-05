/**
 * RF-CAJA-01 (AUT-043, pedido del dueño): editar el precio del contrato de un centro de costo abierto sin
 * tener que anular y crear facturas a mano. En una transacción y auditado:
 *  - centro_costos.precio_servicio pasa al precio nuevo (lo facturado: utilidad, PDF, rentabilidad);
 *  - la factura de contrato PENDIENTE se ajusta por la diferencia (si queda en 0 o menos, se anula);
 *  - sin factura de contrato pendiente y el precio sube: nueva factura "Ajuste de contrato" PENDIENTE;
 *  - sin pendiente y el precio baja: no se toca lo ya cobrado (devolución o nota de crédito, aparte).
 * Orden de bloqueo: facturas -> centro (el mismo de crear y anular ingresos) para no cruzarse.
 */
const db = require('../../database/database');
const AppError = require('../../libs/app-error');
const Centro = require('../../modelos/sistema_base/Centro_costo');
const CcIngreso = require('../../modelos/sistema_base/CcIngreso');
const { auditar } = require('../auditoria');
const { COMENTARIO_CONTRATO } = require('./ingreso-contrato');

const COMENTARIO_CORTE = 'Factura de contrato (saldo al corte AUT-043)';
const COMENTARIO_AJUSTE = 'Ajuste de contrato';
const COMENTARIOS_CONTRATO = [COMENTARIO_CONTRATO, COMENTARIO_CORTE, COMENTARIO_AJUSTE];
const CENTRO_ABIERTO = 1;
const PRECIO_MAX = 999999999999;

/** @returns {number} entero CLP > 0 */
function validarPrecio(valor) {
  const precio = Number(valor);
  if (!Number.isSafeInteger(precio) || precio <= 0 || precio > PRECIO_MAX) {
    throw new AppError('PRECIO_INVALIDO', 'el precio debe ser un entero mayor a 0', 400, { precio: valor });
  }
  return precio;
}

/**
 * @param {number} id centro_costos.id
 * @param {number} precioNuevo ya validado
 * @param {{usuario:object, motivo:string, ip?:string}} ctx
 * @returns {Promise<{precio_anterior:number, precio:number, ajuste:{tipo:string, monto:number, ingresoId?:number}}>}
 */
async function editarPrecioCentro(id, precioNuevo, ctx) {
  return db.sequelize.transaction(async (t) => {
    const contratos = await CcIngreso.findAll({
      where: { centroCostoId: id, comentario: COMENTARIOS_CONTRATO, estado_pago: 'PENDIENTE' },
      order: [['id', 'ASC']], transaction: t, lock: t.LOCK.UPDATE
    });
    const centro = await Centro.findById(id, { transaction: t, lock: t.LOCK.UPDATE });
    if (!centro) throw new AppError('NOT_FOUND', 'el centro de costo no existe', 404);
    if (Number(centro.estado) !== CENTRO_ABIERTO) {
      throw new AppError('CENTRO_CERRADO', 'El centro de costo N° ' + centro.numero_cc + ' está cerrado: reábralo para cambiar su precio.', 409);
    }
    const anterior = Number(centro.precio_servicio) || 0;
    const delta = precioNuevo - anterior;
    if (delta === 0) throw new AppError('SIN_CAMBIO', 'el precio nuevo es igual al actual', 400);

    const motivo = ctx.motivo + ' (precio ' + anterior + ' -> ' + precioNuevo + ')';
    const centroAntes = centro.get({ plain: true, clone: true });
    await centro.update({ precio_servicio: precioNuevo }, { transaction: t });
    await auditar({ transaction: t, usuario: ctx.usuario, entidad: 'centro_costos', entidad_id: id, accion: 'EDITAR',
      antes: centroAntes, despues: centro, motivo: motivo, ip: ctx.ip });

    const ajustarFactura = async (factura, monto) => {
      const previo = factura.get({ plain: true, clone: true });
      await factura.update(monto > 0 ? { monto: monto } : { estado_pago: 'ANULADA' }, { transaction: t });
      await auditar({ transaction: t, usuario: ctx.usuario, entidad: 'cc_ingresos', entidad_id: factura.id,
        accion: monto > 0 ? 'EDITAR' : 'ANULAR', antes: previo, despues: factura, motivo: motivo, ip: ctx.ip });
    };

    let ajuste;
    if (contratos.length && delta > 0) {
      const monto = Number(contratos[0].monto) + delta;
      await ajustarFactura(contratos[0], monto);
      ajuste = { tipo: 'FACTURA_AJUSTADA', monto: monto, ingresoId: contratos[0].id };
    } else if (contratos.length) {
      // Baja: se descuenta de las facturas pendientes, de la más nueva a la más antigua; lo ya cobrado no se toca.
      let resto = -delta;
      const tocadas = [];
      for (let i = contratos.length - 1; i >= 0 && resto > 0; i--) {
        const actual = Number(contratos[i].monto);
        const descuento = Math.min(actual, resto);
        await ajustarFactura(contratos[i], actual - descuento);
        tocadas.push(contratos[i].id);
        resto -= descuento;
      }
      ajuste = { tipo: 'FACTURA_AJUSTADA', monto: delta, ingresoIds: tocadas, sin_descontar: resto };
    } else if (delta > 0) {
      const nueva = await CcIngreso.create({
        fecha: new Date(), monto: delta, comentario: COMENTARIO_AJUSTE, estado_pago: 'PENDIENTE', fecha_pago: null, centroCostoId: id
      }, { transaction: t });
      await auditar({ transaction: t, usuario: ctx.usuario, entidad: 'cc_ingresos', entidad_id: nueva.id, accion: 'CREAR',
        despues: nueva, motivo: motivo, ip: ctx.ip });
      ajuste = { tipo: 'FACTURA_CREADA', monto: delta, ingresoId: nueva.id };
    } else {
      ajuste = { tipo: 'SIN_FACTURA_PENDIENTE', monto: 0, sin_descontar: -delta };
    }
    return { precio_anterior: anterior, precio: precioNuevo, ajuste: ajuste };
  });
}

/** Chequeo previo (sin bloqueo) antes de enviar el código: centro existe, abierto y con otro precio. */
async function verificarPrecioEditable(id, precioNuevo) {
  const centro = await Centro.findById(id, { attributes: ['id', 'numero_cc', 'estado', 'precio_servicio'] });
  if (!centro) throw new AppError('NOT_FOUND', 'el centro de costo no existe', 404);
  if (Number(centro.estado) !== CENTRO_ABIERTO) {
    throw new AppError('CENTRO_CERRADO', 'El centro de costo N° ' + centro.numero_cc + ' está cerrado: reábralo para cambiar su precio.', 409);
  }
  if (Number(centro.precio_servicio) === precioNuevo) throw new AppError('SIN_CAMBIO', 'el precio nuevo es igual al actual', 400);
  return centro;
}

module.exports = { editarPrecioCentro, validarPrecio, verificarPrecioEditable, COMENTARIOS_CONTRATO };
