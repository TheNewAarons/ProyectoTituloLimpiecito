/**
 * RF-FAC-01 — Estado de pago de documentos (cc_ingresos / egresos). Mismo patrón de
 * services/liquidaciones/pago.js: transacción + lock de fila + auditoría. `egresos` (caja) tiene
 * impacto directo en el saldo de caja (columna cajaId); `cc_ingresos` no impacta caja hoy
 * (services/caja/saldo.js usa centro_costos.precio_servicio, no cc_ingresos), así que solo se
 * exige caja ABIERTA cuando `impactaCaja` es true.
 */

const db = require('../../database/database');
const Sequelize = require('sequelize');
const AppError = require('../../libs/app-error');
const fecha = require('../../libs/fecha');
const Caja = require('../../modelos/sistema_base/Caja');
const { auditar } = require('../auditoria');
const { buscarCajaPorPeriodo } = require('../caja/periodo');
const { reintentarTransaccion } = require('../caja/cierre');
const { CAJA_ABIERTA } = require('../constantes');
const CentroCosto = require('../../modelos/sistema_base/Centro_costo');
const { cuentaPorCobro } = require('../caja/corte-cobrado');
const CENTRO_ABIERTO = 1;

/**
 * AUT-037: anular un ingreso/egreso de un centro de costo exige el centro ABIERTO (cerrado, sus montos ya
 * están en la caja). Bloquea el centro después de la fila (mismo orden que el borrado legacy).
 */
async function exigirCentroAbierto(centroCostoId, t) {
  const centro = await CentroCosto.findById(centroCostoId, { transaction: t, lock: t.LOCK.UPDATE });
  if (!centro || Number(centro.estado) !== CENTRO_ABIERTO) {
    throw new AppError('CENTRO_CERRADO', 'El centro de costo ' + (centro ? 'N° ' + centro.numero_cc + ' ' : '') +
      'está cerrado: reábralo para anular este registro.', 409, { centroCostoId: centroCostoId });
  }
}

const READ_COMMITTED = Sequelize.Transaction.ISOLATION_LEVELS.READ_COMMITTED;

/**
 * @param {string} fechaPago
 */
function validarFechaPago(fechaPago) {
  if (!fecha.esFechaValida(fechaPago)) {
    throw new AppError('FECHA_PAGO_INVALIDA', 'fecha_pago invalida, formato esperado YYYY-MM-DD: ' + fechaPago, 400, { fecha_pago: fechaPago });
  }
  if (fecha.compararFechas(fechaPago, fecha.hoySantiago()) > 0) {
    throw new AppError('FECHA_PAGO_INVALIDA', 'fecha_pago no puede ser futura: ' + fechaPago, 400, { fecha_pago: fechaPago });
  }
}

/**
 * Caja del periodo de `fechaPago`; exige que exista y esté ABIERTA (si no, 409 MES_CERRADO: hay
 * que reabrir el mes primero, igual que RF-CAJA-01 regla 6).
 * @param {string} fechaPago
 * @param {object} t
 * @returns {Promise<object>}
 */
async function cajaAbiertaDeFechaPago(fechaPago, t) {
  const periodo = fechaPago.slice(0, 7);
  const caja = await buscarCajaPorPeriodo(periodo, { transaction: t, lock: t.LOCK.SHARE });
  if (!caja) {
    throw new AppError('CAJA_NO_EXISTE', 'no existe caja para el periodo ' + periodo, 404, { periodo: periodo });
  }
  if (caja.estado !== CAJA_ABIERTA) {
    throw new AppError('MES_CERRADO', 'la caja de ' + periodo + ' esta cerrada, reabrir primero', 409, { periodo: periodo });
  }
  return caja;
}

/**
 * AUT-043: fecha que decide en qué caja cuenta un ingreso cobrado: `fecha_pago`; las filas legacy PAGADA
 * sin fecha_pago cuentan en el mes de su `fecha` (igual que services/caja/saldo.js).
 * @param {object} fila
 * @returns {string} 'YYYY-MM-DD' (solo importa el mes)
 */
function fechaDelCobro(fila) {
  if (fila.fecha_pago) return String(fila.fecha_pago).slice(0, 10);
  return fecha.periodoSantiago(fila.fecha) + '-01';
}

/**
 * AUT-043: si `config.cajaDelCobro`, deshacer un cobro (anular o revertir un ingreso PAGADA) exige la caja
 * del mes del cobro ABIERTA; el lock de la caja va antes que el de la fila (orden global cajas -> filas).
 */
async function exigirCajaDelCobro(config, filaSinLock, t) {
  if (!config.cajaDelCobro || filaSinLock.estado_pago !== 'PAGADA') return;
  const fechaCobro = fechaDelCobro(filaSinLock);
  // Cobros anteriores al corte: la caja de ese mes no los cuenta (regla histórica), no se exige su caja.
  if (!cuentaPorCobro(fechaCobro.slice(0, 7))) return;
  await cajaAbiertaDeFechaPago(fechaCobro, t);
}

/** AUT-043: tras bloquear la fila, el cobro no debe haber cambiado respecto de la caja ya revisada. */
function verificarCobroSinCambios(config, filaSinLock, fila) {
  if (!config.cajaDelCobro) return;
  if (fila.estado_pago !== filaSinLock.estado_pago || String(fila.fecha_pago) !== String(filaSinLock.fecha_pago)) {
    throw new AppError('CAJA_CAMBIO_CONCURRENTE', 'el pago del registro cambio durante la operacion, reintentar', 409, { id: fila.id });
  }
}

/**
 * Bloquea (SHARE) la caja REAL asignada al egreso (`fila.cajaId`, la que fija `pagar()`), no la
 * derivada del periodo de `fecha_pago`. Devuelve el `cajaId` bloqueado para verificar que no cambió
 * tras bloquear la fila. Debe llamarse ANTES de bloquear la fila (orden global de locks:
 * cajas -> egresos).
 * @param {object} fila lectura sin lock del egreso
 * @param {number} id
 * @param {object} t transacción activa
 * @returns {Promise<number>} cajaId bloqueado
 */
async function bloquearCajaRealDelEgreso(fila, id, t) {
  if (fila.cajaId === null || fila.cajaId === undefined) {
    throw new AppError('CAJA_NO_ASIGNADA', 'el registro ' + id + ' no tiene caja asignada', 409, { id: id });
  }
  if (fila.fecha_pago === null || fila.fecha_pago === undefined) {
    throw new AppError('FECHA_PAGO_INVALIDA', 'el registro ' + id + ' no tiene fecha_pago registrada', 409, { id: id });
  }
  const caja = await Caja.findById(fila.cajaId, { transaction: t, lock: t.LOCK.SHARE });
  if (!caja) {
    throw new AppError('CAJA_NO_EXISTE', 'no existe la caja ' + fila.cajaId + ' asignada al registro ' + id, 404, { cajaId: fila.cajaId });
  }
  if (caja.estado !== CAJA_ABIERTA) {
    throw new AppError('MES_CERRADO', 'la caja de ' + caja.periodo + ' esta cerrada, reabrir primero', 409, { periodo: caja.periodo });
  }
  return fila.cajaId;
}

/**
 * Marca PENDIENTE -> PAGADA. Si `config.impactaCaja`, fija `cajaId` a la caja del periodo de
 * `fecha_pago` (debe estar ABIERTA).
 * @param {object} config {modelo, entidad, impactaCaja}
 * @param {number} id
 * @param {{fecha_pago: string, usuario: {id:number, contexto:string}, ip?: string}} datos
 */
async function pagar(config, id, datos) {
  validarFechaPago(datos.fecha_pago);
  return reintentarTransaccion(function () {
    return db.sequelize.transaction({ isolationLevel: READ_COMMITTED }, async function (t) {
      let caja = null;
      if (config.impactaCaja) {
        caja = await cajaAbiertaDeFechaPago(datos.fecha_pago, t);
      }
      // AUT-043: el cobro cuenta en la caja del mes de fecha_pago: debe estar abierta (desde el corte;
      // una fecha anterior no cambia ninguna caja, igual que antes de AUT-043).
      if (config.cajaDelCobro && cuentaPorCobro(datos.fecha_pago.slice(0, 7))) await cajaAbiertaDeFechaPago(datos.fecha_pago, t);
      const fila = await config.modelo.findById(id, { transaction: t, lock: t.LOCK.UPDATE });
      if (!fila) {
        throw new AppError('REGISTRO_NO_EXISTE', 'no existe el registro ' + id + ' en ' + config.entidad, 404, { id: id });
      }
      if (fila.estado_pago !== 'PENDIENTE') {
        throw new AppError('ESTADO_PAGO_INVALIDO', 'el registro ' + id + ' no esta PENDIENTE', 409, {
          id: id,
          estado_pago: fila.estado_pago
        });
      }
      const antes = fila.get({ plain: true, clone: true });
      const cambios = { estado_pago: 'PAGADA', fecha_pago: datos.fecha_pago };
      if (config.impactaCaja) cambios.cajaId = caja.id;
      await fila.update(cambios, { transaction: t });
      await auditar({
        transaction: t,
        usuario: datos.usuario,
        entidad: config.entidad,
        entidad_id: id,
        accion: 'PAGO',
        antes: antes,
        despues: fila,
        ip: datos.ip
      });
      return fila;
    });
  });
}

/**
 * Anula un registro (PENDIENTE o PAGADA -> ANULADA, terminal). Nunca borra la fila (RNF/spec).
 * Si estaba PAGADA e `impactaCaja`, exige que la caja donde impacta (su `cajaId` actual) esté
 * ABIERTA antes de anular (si no, 409 MES_CERRADO).
 * @param {object} config
 * @param {number} id
 * @param {{motivo: string, usuario: object, ip?: string}} datos
 */
async function anular(config, id, datos) {
  if (!datos.motivo) {
    throw new AppError('MOTIVO_REQUERIDO', 'la anulacion requiere motivo', 400);
  }
  return reintentarTransaccion(function () {
    return db.sequelize.transaction({ isolationLevel: READ_COMMITTED }, async function (t) {
      // Lectura sin lock para decidir si hay que bloquear caja (orden global: cajas -> egresos).
      const filaSinLock = await config.modelo.findById(id, { transaction: t });
      if (!filaSinLock) {
        throw new AppError('REGISTRO_NO_EXISTE', 'no existe el registro ' + id + ' en ' + config.entidad, 404, { id: id });
      }
      if (filaSinLock.estado_pago === 'ANULADA') {
        throw new AppError('ESTADO_PAGO_INVALIDO', 'el registro ' + id + ' ya esta ANULADA', 409, { id: id });
      }
      let cajaIdBloqueada = null;
      if (config.impactaCaja && filaSinLock.estado_pago === 'PAGADA') {
        cajaIdBloqueada = await bloquearCajaRealDelEgreso(filaSinLock, id, t);
      }
      await exigirCajaDelCobro(config, filaSinLock, t); // AUT-043
      const fila = await config.modelo.findById(id, { transaction: t, lock: t.LOCK.UPDATE });
      if (!fila) {
        throw new AppError('REGISTRO_NO_EXISTE', 'no existe el registro ' + id + ' en ' + config.entidad, 404, { id: id });
      }
      if (fila.estado_pago === 'ANULADA') {
        throw new AppError('ESTADO_PAGO_INVALIDO', 'el registro ' + id + ' ya esta ANULADA', 409, { id: id });
      }
      verificarCobroSinCambios(config, filaSinLock, fila); // AUT-043
      if (cajaIdBloqueada !== null && fila.cajaId !== cajaIdBloqueada) {
        throw new AppError('CAJA_CAMBIO_CONCURRENTE', 'la caja del registro cambio durante la operacion, reintentar', 409, { id: id });
      }
      if (config.centroAbierto) await exigirCentroAbierto(fila.centroCostoId, t);
      const antes = fila.get({ plain: true, clone: true });
      await fila.update({ estado_pago: 'ANULADA' }, { transaction: t });
      // AUT-037: la caja cuenta los ingresos vía centro_costos.precio_servicio (crear lo incrementa): anular lo descuenta.
      if (config.descontarPrecioCentro) {
        await CentroCosto.decrement('precio_servicio', { by: antes.monto, where: { id: antes.centroCostoId }, transaction: t });
      }
      await auditar({
        transaction: t,
        usuario: datos.usuario,
        entidad: config.entidad,
        entidad_id: id,
        accion: 'ANULAR',
        antes: antes,
        despues: fila,
        motivo: datos.motivo,
        ip: datos.ip
      });
      return fila;
    });
  });
}

/**
 * Revierte PAGADA -> PENDIENTE (solo Admin, motivo obligatorio). Limpia `fecha_pago`; conserva
 * `cajaId` (irrelevante en PENDIENTE: no se suma al saldo).
 * @param {object} config
 * @param {number} id
 * @param {{motivo: string, usuario: object, ip?: string}} datos
 */
async function revertir(config, id, datos) {
  if (!datos.motivo) {
    throw new AppError('MOTIVO_REQUERIDO', 'la reversion requiere motivo', 400);
  }
  return reintentarTransaccion(function () {
    return db.sequelize.transaction({ isolationLevel: READ_COMMITTED }, async function (t) {
      // Lectura sin lock para decidir si hay que bloquear caja (orden global: cajas -> egresos).
      const filaSinLock = await config.modelo.findById(id, { transaction: t });
      if (!filaSinLock) {
        throw new AppError('REGISTRO_NO_EXISTE', 'no existe el registro ' + id + ' en ' + config.entidad, 404, { id: id });
      }
      if (filaSinLock.estado_pago !== 'PAGADA') {
        throw new AppError('ESTADO_PAGO_INVALIDO', 'el registro ' + id + ' no esta PAGADA', 409, {
          id: id,
          estado_pago: filaSinLock.estado_pago
        });
      }
      let cajaIdBloqueada = null;
      if (config.impactaCaja) {
        cajaIdBloqueada = await bloquearCajaRealDelEgreso(filaSinLock, id, t);
      }
      await exigirCajaDelCobro(config, filaSinLock, t); // AUT-043
      const fila = await config.modelo.findById(id, { transaction: t, lock: t.LOCK.UPDATE });
      if (!fila) {
        throw new AppError('REGISTRO_NO_EXISTE', 'no existe el registro ' + id + ' en ' + config.entidad, 404, { id: id });
      }
      if (fila.estado_pago !== 'PAGADA') {
        throw new AppError('ESTADO_PAGO_INVALIDO', 'el registro ' + id + ' no esta PAGADA', 409, {
          id: id,
          estado_pago: fila.estado_pago
        });
      }
      verificarCobroSinCambios(config, filaSinLock, fila); // AUT-043
      if (cajaIdBloqueada !== null && fila.cajaId !== cajaIdBloqueada) {
        throw new AppError('CAJA_CAMBIO_CONCURRENTE', 'la caja del registro cambio durante la operacion, reintentar', 409, { id: id });
      }
      const antes = fila.get({ plain: true, clone: true });
      await fila.update({ estado_pago: 'PENDIENTE', fecha_pago: null }, { transaction: t });
      await auditar({
        transaction: t,
        usuario: datos.usuario,
        entidad: config.entidad,
        entidad_id: id,
        accion: 'REVERSION_PAGO',
        antes: antes,
        despues: fila,
        motivo: datos.motivo,
        ip: datos.ip
      });
      return fila;
    });
  });
}

module.exports = {
  pagar: pagar,
  anular: anular,
  revertir: revertir
};
module.exports.exigirCentroAbierto = exigirCentroAbierto;
module.exports.fechaDelCobro = fechaDelCobro;
module.exports.validarFechaPago = validarFechaPago; // RF-BOD-03: el pago de una orden de compra usa la misma regla
