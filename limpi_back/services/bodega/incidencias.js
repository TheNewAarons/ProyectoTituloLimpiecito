/**
 * RF-BOD-13 — Resolución de incidencias de entrega (dañado / no llegó). Decide Admin u Operaciones, una sola vez.
 * Lo que se envía se carga al centro de costo en una lista nueva; reponer o devolver pasa por el kardex.
 * Orden de locks: solicitud -> incidencia -> centro -> producto.
 */

const Op = require('sequelize').Op;

const db = require('../../database/database');
const AppError = require('../../libs/app-error');
const { auditar } = require('../auditoria');
const { reintentarTransaccion } = require('../caja/cierre');
const kardex = require('./kardex');
const { cargarCentro, exigirCentroAbierto } = require('./consumo');
const Solicitud = require('../../modelos/sistema_bodega/Solicitud_bodega');
const Incidencia = require('../../modelos/sistema_bodega/Entrega_incidencia');
const Producto = require('../../modelos/sistema_base/Producto');
const Centro = require('../../modelos/sistema_base/Centro_costo');
const { TIPOS_MOVIMIENTO: M, TIPOS_INCIDENCIA: TI, ESTADOS_INCIDENCIA: EI, RESOLUCIONES: R } = require('./constantes');

const REFERENCIA = 'entrega_incidencias';
const SOLO_NO_LLEGO = [R.ENVIAR_DE_BODEGA, R.DEVOLVER_A_STOCK];
const CON_CARGO = [R.REPONER, R.ENVIAR_DE_BODEGA, R.RECHAZAR];

const porId = (filas) => filas.reduce((m, f) => { m[f.id] = f; return m; }, {});

async function serializar(filas) {
  const solicitudes = porId(await Solicitud.findAll({ where: { id: { [Op.in]: filas.map((i) => i.solicitud_id) } }, attributes: ['id', 'centro_costo_id'] }));
  const centros = porId(await Centro.findAll({ where: { id: { [Op.in]: Object.keys(solicitudes).map((k) => solicitudes[k].centro_costo_id) } }, attributes: ['id', 'numero_cc'] }));
  const productos = porId(await Producto.findAll({ where: { id: { [Op.in]: filas.map((i) => i.producto_id) } }, attributes: ['id', 'nombre'] }));
  return filas.map((i) => {
    const s = solicitudes[i.solicitud_id];
    const centro = s ? centros[s.centro_costo_id] : null;
    return {
      id: i.id, solicitud_id: i.solicitud_id, numero_cc: centro ? centro.numero_cc : null,
      producto_id: i.producto_id, producto: productos[i.producto_id] ? productos[i.producto_id].nombre : null,
      tipo: i.tipo, cantidad: i.cantidad, motivo: i.motivo, estado: i.estado,
      resolucion: i.resolucion || null, resolucion_motivo: i.resolucion_motivo || null,
      costo_unitario: Number(i.costo_unitario), valor: Number(i.valor), created_at: i.created_at, resuelta_at: i.resuelta_at || null
    };
  });
}

// GET /incidencias — administración; las más antiguas primero (son las que esperan hace más).
async function listar({ estado, page, limit }) {
  const r = await Incidencia.findAndCountAll({ where: estado ? { estado: estado } : {}, order: [['id', 'ASC']], limit: limit, offset: (page - 1) * limit });
  return { data: await serializar(r.rows), meta: { page: page, limit: limit, total: r.count } };
}

// Salida o devolución en el kardex. Nunca referencia 'solicitudes_bodega': rompería valorKardex (entrega.js).
async function moverStock(incidencia, producto, tipo, cantidad, extra, usuario, t) {
  return kardex.registrar(Object.assign({
    transaction: t, producto: producto, tipo: tipo, cantidad: cantidad,
    referenciaTipo: REFERENCIA, referenciaId: incidencia.id, usuario: usuario
  }, extra));
}

/**
 * POST /incidencias/:id/resolver
 * @param {number} id
 * @param {{resolucion:string, motivo?:string}} entrada
 * @param {{id:number, contexto:string}} usuario solo `usuarios` (usuarioCreaId de la lista es FK a usuarios)
 * @param {string} [ip]
 */
async function resolver(id, { resolucion, motivo }, usuario, ip) {
  if (usuario.contexto !== 'usuarios') {
    throw new AppError('FORBIDDEN', 'las incidencias las resuelve un usuario de administracion', 403);
  }
  const quien = { id: usuario.id, contexto: usuario.contexto };
  const texto = String(motivo || '').trim();
  const noExiste = () => new AppError('INCIDENCIA_NO_EXISTE', 'la incidencia no existe', 404, { id: id });
  const previa = await Incidencia.findById(id);
  if (!previa) throw noExiste();

  await reintentarTransaccion(() => db.sequelize.transaction(async (t) => {
    const s = await Solicitud.findById(previa.solicitud_id, { transaction: t, lock: t.LOCK.UPDATE });
    const i = await Incidencia.findById(id, { transaction: t, lock: t.LOCK.UPDATE });
    if (!s || !i) throw noExiste();
    if (i.estado !== EI.PENDIENTE) {
      throw new AppError('INCIDENCIA_YA_RESUELTA', 'la incidencia ya fue resuelta', 409, { estado: i.estado });
    }
    if (SOLO_NO_LLEGO.indexOf(resolucion) !== -1 && i.tipo !== TI.NO_LLEGO) {
      throw new AppError('RESOLUCION_NO_VALIDA', 'esa resolucion solo aplica a lo que no llego', 400, { tipo: i.tipo });
    }
    if (resolucion === R.RECHAZAR && !texto) {
      throw new AppError('MOTIVO_REQUERIDO', 'indica por que se rechaza el reclamo', 400);
    }
    const conCargo = CON_CARGO.indexOf(resolucion) !== -1;
    if (conCargo) await exigirCentroAbierto(s.centro_costo_id, t);

    let cargo = Number(i.valor);
    if (resolucion === R.REPONER || resolucion === R.DEVOLVER_A_STOCK) {
      const producto = await Producto.findById(i.producto_id, { transaction: t, lock: t.LOCK.UPDATE });
      if (resolucion === R.REPONER) {
        if (!producto || Number(producto.stock) < i.cantidad) {
          throw new AppError('STOCK_INSUFICIENTE', 'no hay stock suficiente para reponer', 409, { disponible: producto ? Number(producto.stock) : 0, requerido: i.cantidad });
        }
        const salida = await moverStock(i, producto, M.SALIDA_SOLICITUD, -i.cantidad, {}, quien, t);
        cargo = -Number(salida.valor_movimiento);
      } else {
        // shortcut: devuelve a costo unitario redondeado (sin `revierte`, la devolución puede ser parcial);
        // el valor puede diferir en pesos de `valor`. Si importa, enlazar con la salida original.
        await moverStock(i, producto, M.REVERSA, i.cantidad, { costoUnitario: Number(i.costo_unitario), motivo: texto || null }, quien, t);
      }
    }

    const lista = conCargo
      ? await cargarCentro({
        solicitud: s, usuarioId: usuario.id, transaction: t,
        lineas: [{ producto_id: i.producto_id, cantidad: i.cantidad, precio: Math.round(cargo / i.cantidad), total: cargo }]
      })
      : null;

    const antes = i.get({ plain: true, clone: true });
    const cambios = {
      estado: resolucion === R.RECHAZAR ? EI.RECHAZADA : EI.RESUELTA, resolucion: resolucion, resolucion_motivo: texto || null,
      lista_insumo_id: lista ? lista.id : null, resuelta_por: usuario.id, resuelta_at: new Date()
    };
    await i.update(cambios, { transaction: t });
    await auditar({
      transaction: t, usuario: quien, entidad: REFERENCIA, entidad_id: i.id, accion: 'RESOLVER',
      antes: antes, despues: cambios, motivo: texto || null, ip: ip
    });
  }));
  return (await serializar([await Incidencia.findById(id)]))[0];
}

module.exports = { listar, resolver };
