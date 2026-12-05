/**
 * RF-BOD-13 — Confirmación de recepción: el supervisor dueño (o un administrador en su nombre) declara, una sola vez,
 * qué llegó bien, dañado o no llegó. Se carga al centro de costo solo lo OK y cada diferencia queda como incidencia
 * PENDIENTE. No mueve stock (ya salió de bodega).
 */

const db = require('../../database/database');
const AppError = require('../../libs/app-error');
const { auditar } = require('../auditoria');
const { reintentarTransaccion } = require('../caja/cierre');
const solicitudes = require('./solicitudes');
const { lineasDespachadas } = require('./entrega');
const { repartir, cargarCentro } = require('./consumo');
const Item = require('../../modelos/sistema_bodega/Solicitud_item');
const Incidencia = require('../../modelos/sistema_bodega/Entrega_incidencia');
const { ESTADOS_SOLICITUD: E, TIPOS_INCIDENCIA: TI, ESTADOS_INCIDENCIA: EI } = require('./constantes');

// Reparto declarado de un ítem; sin declaración, todo llegó bien. Valida antes de escribir.
function declarar(item, enviado, declarado) {
  const d = declarado || { ok: enviado, danado: 0, no_llego: 0 };
  if (d.ok + d.danado + d.no_llego !== enviado) {
    throw new AppError('CANTIDADES_NO_CUADRAN', 'ok + dañado + no llegó debe ser igual a lo enviado (' + enviado + ')', 400, { item_id: item.id, enviado: enviado });
  }
  const motivo = String(d.motivo || '').trim();
  if ((d.danado || d.no_llego) && !motivo) {
    throw new AppError('MOTIVO_REQUERIDO', 'indica el motivo de lo dañado o no llegado', 400, { item_id: item.id });
  }
  return { ok: d.ok, danado: d.danado, no_llego: d.no_llego, motivo: motivo };
}

/**
 * POST /solicitudes/:id/confirmar-recepcion — EN_TRANSITO -> ENTREGADA.
 * @param {number} id
 * @param {{item_id:number, ok:number, danado:number, no_llego:number, motivo?:string}[]|null} items omitidos = todo OK
 * @param {{id:number, contexto:string}} usuario supervisor dueño o gestor de bodega (permisos en routes.js)
 * @param {string} [ip]
 */
async function confirmar(id, items, usuario, ip) {
  const quien = { id: usuario.id, contexto: usuario.contexto };
  await reintentarTransaccion(() => db.sequelize.transaction(async (t) => {
    const s = await solicitudes.bloquear(id, usuario, t);
    if (s.estado !== E.EN_TRANSITO) {
      throw new AppError('ESTADO_NO_PERMITE_CONFIRMAR', 'solo se confirma una solicitud en tránsito (esta en ' + s.estado + ')', 409, { estado: s.estado });
    }
    const filas = await Item.findAll({ where: { solicitud_id: s.id }, order: [['id', 'ASC']], transaction: t });
    const declarados = {};
    (items || []).forEach((i) => {
      if (!filas.some((f) => f.id === i.item_id)) throw new AppError('ITEM_NO_EXISTE', 'el item no es de esta solicitud', 400, { item_id: i.item_id });
      declarados[i.item_id] = i;
    });
    // Mismo orden y filtro que lineasDespachadas: lineas[n] corresponde a enviados[n].
    const enviados = filas.filter((f) => Number(f.cantidad_asignada) > 0);
    filas.filter((f) => enviados.indexOf(f) === -1 && declarados[f.id]).forEach((f) => declarar(f, 0, declarados[f.id]));
    const repartos = enviados.map((f) => declarar(f, Number(f.cantidad_asignada), declarados[f.id]));
    const lineas = await lineasDespachadas(s.id, filas, t);

    const recibidas = [];
    const incidencias = [];
    enviados.forEach((item, n) => {
      const linea = lineas[n];
      const d = repartos[n];
      const partes = repartir(linea.total, [d.ok, d.danado, d.no_llego]);
      if (d.ok > 0) {
        recibidas.push({ producto_id: linea.producto_id, producto: linea.producto, cantidad: d.ok, precio: Math.round(partes[0] / d.ok), origen: linea.origen, total: partes[0] });
      }
      [[TI.DANADO, d.danado, partes[1]], [TI.NO_LLEGO, d.no_llego, partes[2]]].filter((x) => x[1] > 0).forEach(([tipo, cantidad, valor]) => {
        incidencias.push({
          solicitud_id: s.id, solicitud_item_id: item.id, producto_id: item.producto_id, tipo: tipo, cantidad: cantidad,
          motivo: d.motivo, estado: EI.PENDIENTE, costo_unitario: linea.precio, valor: valor
        });
      });
    });

    const lista = await cargarCentro({ solicitud: s, lineas: recibidas, usuarioId: s.despachada_por, transaction: t });
    for (const i of incidencias) await Incidencia.create(i, { transaction: t });

    const antes = s.get({ plain: true, clone: true });
    const cambios = {
      estado: E.ENTREGADA, entregada_at: new Date(), lista_insumo_id: lista ? lista.id : null,
      confirmada_por: usuario.id, confirmada_contexto: usuario.contexto
    };
    await s.update(cambios, { transaction: t });
    await auditar({
      transaction: t, usuario: quien, entidad: 'solicitudes_bodega', entidad_id: s.id, accion: 'ENTREGA', antes: antes,
      despues: Object.assign({ total: recibidas.reduce((acc, l) => acc + l.total, 0), lineas: recibidas, incidencias: incidencias }, cambios), ip: ip
    });
  }));
  return solicitudes.obtener(id, usuario);
}

module.exports = { confirmar };
