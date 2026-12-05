/**
 * RF-BOD-01 — Lógica de solicitudes de insumos/EPP (Docs/bodega-solicitudes.md).
 * Recibe datos ya validados por el controlador (api/v1/bodega). Escrituras en transacción + auditoría.
 * Propiedad: el creador se guarda en trabajador_id (contexto acceso_trabajadores) o usuario_id (contexto usuarios)
 * y solo se compara contra la columna de su mismo contexto. Sin asociaciones Sequelize: consultas explícitas.
 */

const Op = require('sequelize').Op;

const db = require('../../database/database');
const AppError = require('../../libs/app-error');
const { auditar } = require('../auditoria');
const { reintentarTransaccion } = require('../caja/cierre');
const cruceStock = require('./cruceStock');
const Solicitud = require('../../modelos/sistema_bodega/Solicitud_bodega');
const Item = require('../../modelos/sistema_bodega/Solicitud_item');
const Producto = require('../../modelos/sistema_base/Producto');
const Centro = require('../../modelos/sistema_base/Centro_costo');
const CentroTrabajador = require('../../modelos/sistema_base/Centro_costo_trabajadore');
const Cliente = require('../../modelos/sistema_base/Cliente');
const Trabajadore = require('../../modelos/sistema_base/Trabajadore');
const Usuario = require('../../modelos/sistema_base/Usuario');
const UsuarioCentro = require('../../modelos/sistema_base/Usuario_centro_costo');
const { ESTADOS_SOLICITUD: E, ETIQUETA_ESTADO, PRODUCTO_ACTIVO, CENTRO_ABIERTO } = require('./constantes');

const CONTEXTO_SUPERVISOR = 'acceso_trabajadores';
const CONTEXTO_USUARIO = 'usuarios';
// RF-BOD-13: en tránsito ya salió de bodega; lo que no llegue se resuelve como incidencia.
const ESTADOS_FINALES = [E.EN_TRANSITO, E.ENTREGADA, E.ANULADA];

// Supervisor = restringido (propias, sin stock, solo sus centros). Puede ser trabajador o usuario con rol (D-204);
// la columna del dueño depende solo del contexto.
const esSupervisor = (u) => u.contexto === CONTEXTO_SUPERVISOR || !!u.es_supervisor;
const columnaDueno = (u) => (u.contexto === CONTEXTO_SUPERVISOR ? 'trabajador_id' : 'usuario_id');

function esDueno(solicitud, usuario) {
  if (usuario.contexto === CONTEXTO_SUPERVISOR) return solicitud.trabajador_id !== null && Number(solicitud.trabajador_id) === Number(usuario.id);
  if (usuario.contexto === CONTEXTO_USUARIO) return solicitud.usuario_id !== null && Number(solicitud.usuario_id) === Number(usuario.id);
  return false;
}

const actor = (usuario) => ({ id: usuario.id, contexto: usuario.contexto });
const porId = (filas) => filas.reduce((m, f) => { m[f.id] = f; return m; }, {});
const unicos = (lista) => Array.from(new Set(lista.filter((v) => v !== null && v !== undefined)));

// Trabajador supervisor: sus fichas en el centro. Usuario con rol Supervisor: asignación en Gestión > Usuarios (D-204).
async function centrosAsignados(usuario, transaction) {
  if (usuario.contexto === CONTEXTO_SUPERVISOR) {
    const filas = await CentroTrabajador.findAll({ where: { trabajadoreId: usuario.id }, attributes: ['centroCostoId'], transaction: transaction });
    return unicos(filas.map((f) => f.centroCostoId));
  }
  const filas = await UsuarioCentro.findAll({ where: { usuario_id: usuario.id }, attributes: ['centro_costo_id'], transaction: transaction });
  return unicos(filas.map((f) => f.centro_costo_id));
}

async function etiquetasCentros(centros) {
  const clientes = porId(await Cliente.findAll({ where: { id: { [Op.in]: unicos(centros.map((c) => c.clienteId)) } }, attributes: ['id', 'representante'] }));
  return centros.map((c) => ({ id: c.id, numero_cc: c.numero_cc, cliente: clientes[c.clienteId] ? clientes[c.clienteId].representante : null }));
}

// Productos activos, sin stock ni precio (regla 6: el supervisor no los ve).
async function listarProductosSolicitables() {
  const filas = await Producto.findAll({ where: { estado: PRODUCTO_ACTIVO }, attributes: ['id', 'nombre', 'descripcion', 'tipo', 'categoria'], order: [['nombre', 'ASC']] });
  return filas.map((p) => ({ id: p.id, nombre: p.nombre, descripcion: p.descripcion, tipo: p.tipo, categoria: p.categoria }));
}

// Supervisor: sus centros abiertos (centro_costo_trabajadores). Usuario intranet: todos los abiertos.
async function listarCentrosPermitidos(usuario) {
  const where = { estado: CENTRO_ABIERTO };
  if (esSupervisor(usuario)) {
    const ids = await centrosAsignados(usuario);
    if (ids.length === 0) return [];
    where.id = { [Op.in]: ids };
  }
  const centros = await Centro.findAll({ where: where, attributes: ['id', 'numero_cc', 'clienteId'], order: [['numero_cc', 'ASC']] });
  return etiquetasCentros(centros);
}

/**
 * @param {{centro_costo_id:number, items:Array<{producto_id:number,cantidad:number}>, observacion:(string|null)}} entrada
 *   items sin productos repetidos (el controlador suma cantidades, regla 4)
 */
async function crear(entrada, usuario, ip) {
  const id = await reintentarTransaccion(() => db.sequelize.transaction(async (t) => {
    const centro = await Centro.findById(entrada.centro_costo_id, { attributes: ['id', 'estado'], transaction: t });
    if (!centro || Number(centro.estado) !== CENTRO_ABIERTO) {
      throw new AppError('CENTRO_NO_DISPONIBLE', 'el centro de costo no existe o esta cerrado', 400, { centro_costo_id: entrada.centro_costo_id });
    }
    if (esSupervisor(usuario) && (await centrosAsignados(usuario, t)).indexOf(centro.id) === -1) {
      throw new AppError('CENTRO_NO_PERMITIDO', 'el centro de costo no esta asignado al supervisor', 403, { centro_costo_id: centro.id });
    }

    const pedidos = entrada.items.map((i) => i.producto_id);

    // Se bloquean los productos (id ASC) para validar "activo" sobre las mismas filas que referencian los items.
    // El cruce de stock ya no corre aquí: la solicitud queda PENDIENTE hasta que un admin la apruebe (aprobar()).
    const productosLock = await Producto.findAll({
      where: { id: { [Op.in]: unicos(pedidos).sort((a, b) => a - b) } }, order: [['id', 'ASC']], lock: t.LOCK.UPDATE, transaction: t
    });
    const bloqueadosPorId = porId(productosLock);
    const faltan = pedidos.filter((p) => !bloqueadosPorId[p] || Number(bloqueadosPorId[p].estado) !== PRODUCTO_ACTIVO);
    if (faltan.length) {
      throw new AppError('PRODUCTO_NO_SOLICITABLE', 'hay productos inexistentes o inactivos', 400, { producto_ids: faltan });
    }

    const datos = { centro_costo_id: centro.id, estado: E.PENDIENTE, observacion: entrada.observacion || null };
    datos[columnaDueno(usuario)] = usuario.id;
    const solicitud = await Solicitud.create(datos, { transaction: t });

    const items = [];
    for (const i of entrada.items) {
      items.push(await Item.create({ solicitud_id: solicitud.id, producto_id: i.producto_id, cantidad_pedida: i.cantidad }, { transaction: t }));
    }
    await auditar({
      transaction: t, usuario: actor(usuario), entidad: 'solicitudes_bodega', entidad_id: solicitud.id, accion: 'CREAR',
      antes: null, despues: { solicitud: solicitud.get({ plain: true }), items: items.map((x) => x.get({ plain: true })) }, ip: ip
    });

    return solicitud.id;
  }));
  return obtener(id, usuario);
}

// Forma pública. El supervisor no ve asignado/faltante (dependen del stock, regla 6).
async function serializar(solicitudes, usuario, conItems) {
  const planas = solicitudes.map((s) => (s.get ? s.get({ plain: true }) : s));
  const ids = planas.map((s) => s.id);
  const items = ids.length ? await Item.findAll({ where: { solicitud_id: { [Op.in]: ids } }, order: [['id', 'ASC']] }) : [];
  const productos = conItems && items.length
    ? porId(await Producto.findAll({ where: { id: { [Op.in]: unicos(items.map((i) => i.producto_id)) } }, attributes: ['id', 'nombre', 'categoria'] }))
    : {};
  const centros = porId(await etiquetasCentros(await Centro.findAll({ where: { id: { [Op.in]: unicos(planas.map((s) => s.centro_costo_id)) } }, attributes: ['id', 'numero_cc', 'clienteId'] })));
  const trabajadores = porId(await Trabajadore.findAll({ where: { id: { [Op.in]: unicos(planas.map((s) => s.trabajador_id)) } }, attributes: ['id', 'nombre', 'apellido'] }));
  const usuarios = porId(await Usuario.findAll({ where: { id: { [Op.in]: unicos(planas.map((s) => s.usuario_id)) } }, attributes: ['id', 'nombre', 'apellido'] }));
  const nombre = (p) => (p ? [p.nombre, p.apellido].filter(Boolean).join(' ') : null);
  const verCruce = !esSupervisor(usuario);
  // RF-BOD-13: incidencias de las despachadas, sin costos (también las ve el supervisor). Carga diferida del modelo.
  const despachadas = conItems ? planas.filter((s) => s.despachada_at).map((s) => s.id) : [];
  const incidencias = despachadas.length
    ? await require('../../modelos/sistema_bodega/Entrega_incidencia').findAll({ where: { solicitud_id: { [Op.in]: despachadas } }, order: [['id', 'ASC']] })
    : [];

  return planas.map((s) => {
    const propios = items.filter((i) => i.solicitud_id === s.id);
    const salida = {
      id: s.id,
      estado: s.estado,
      etiqueta_estado: ETIQUETA_ESTADO[s.estado] || s.estado,
      centro_costo: centros[s.centro_costo_id] || { id: s.centro_costo_id, numero_cc: null, cliente: null },
      solicitante: s.trabajador_id !== null
        ? { tipo: 'supervisor', id: s.trabajador_id, nombre: nombre(trabajadores[s.trabajador_id]) }
        : { tipo: 'usuario', id: s.usuario_id, nombre: nombre(usuarios[s.usuario_id]) },
      observacion: s.observacion,
      created_at: s.created_at,
      updated_at: s.updated_at,
      despachada_at: s.despachada_at,
      entregada_at: s.entregada_at,
      anulada_at: s.anulada_at,
      total_items: propios.length
    };
    if (conItems) {
      salida.items = propios.map((i) => {
        const p = productos[i.producto_id];
        const fila = { id: i.id, producto_id: i.producto_id, producto: p ? p.nombre : null, categoria: p ? p.categoria : null, cantidad_pedida: i.cantidad_pedida };
        if (verCruce) { fila.cantidad_asignada = i.cantidad_asignada; fila.cantidad_faltante = i.cantidad_faltante; }
        if (s.despachada_at) fila.cantidad_enviada = Number(i.cantidad_asignada);
        return fila;
      });
      if (s.despachada_at) {
        salida.incidencias = incidencias.filter((x) => x.solicitud_id === s.id).map((x) => ({
          id: x.id, item_id: x.solicitud_item_id, producto_id: x.producto_id, producto: productos[x.producto_id] ? productos[x.producto_id].nombre : null,
          tipo: x.tipo, cantidad: x.cantidad, motivo: x.motivo, estado: x.estado, resolucion: x.resolucion || null, resolucion_motivo: x.resolucion_motivo || null
        }));
      }
    }
    return salida;
  });
}

async function paginar(where, filtros, usuario) {
  const r = await Solicitud.findAndCountAll({ where: where, order: [['created_at', 'DESC'], ['id', 'DESC']], limit: filtros.limit, offset: (filtros.page - 1) * filtros.limit });
  return { data: await serializar(r.rows, usuario, false), meta: { page: filtros.page, limit: filtros.limit, total: r.count } };
}

// Administración: todas, con filtros opcionales.
async function listar(filtros, usuario) {
  const where = {};
  if (filtros.estados) where.estado = { [Op.in]: filtros.estados };
  if (filtros.centro_costo_id) where.centro_costo_id = filtros.centro_costo_id;
  return paginar(where, filtros, usuario);
}

// Solo las creadas por quien consulta, en la columna de su propio contexto.
async function listarMias(filtros, usuario) {
  const where = {};
  where[columnaDueno(usuario)] = usuario.id;
  if (filtros.estados) where.estado = { [Op.in]: filtros.estados };
  return paginar(where, filtros, usuario);
}

// El supervisor que no es dueño recibe 404 (no se revela que existe).
async function obtener(id, usuario) {
  const s = await Solicitud.findById(id);
  if (!s || (esSupervisor(usuario) && !esDueno(s, usuario))) {
    throw new AppError('SOLICITUD_NO_EXISTE', 'la solicitud no existe', 404, { id: id });
  }
  return (await serializar([s], usuario, true))[0];
}

async function bloquear(id, usuario, t) {
  const s = await Solicitud.findById(id, { transaction: t, lock: t.LOCK.UPDATE });
  if (!s || (esSupervisor(usuario) && !esDueno(s, usuario))) {
    throw new AppError('SOLICITUD_NO_EXISTE', 'la solicitud no existe', 404, { id: id });
  }
  return s;
}

// Supervisor: la propia y solo PENDIENTE. Admin: cualquiera no finalizada.
async function anular(id, motivo, usuario, ip) {
  await reintentarTransaccion(() => db.sequelize.transaction(async (t) => {
    const s = await bloquear(id, usuario, t);
    const permitido = esSupervisor(usuario) ? s.estado === E.PENDIENTE : ESTADOS_FINALES.indexOf(s.estado) === -1;
    if (!permitido) {
      throw new AppError('ESTADO_NO_PERMITE_ANULAR', 'la solicitud no se puede anular en estado ' + s.estado, 409, { estado: s.estado });
    }
    const antes = s.get({ plain: true, clone: true });

    // RF-BOD-02 (D-062/D-063): repone lo asignado antes de marcar ANULADA (mismo orden de locks:
    // solicitud -> productos id ASC).
    const items = await Item.findAll({ where: { solicitud_id: s.id }, transaction: t });
    const productoIds = unicos(items.map((i) => i.producto_id)).sort((a, b) => a - b);
    if (productoIds.length) {
      const productosLock = await Producto.findAll({ where: { id: { [Op.in]: productoIds } }, order: [['id', 'ASC']], lock: t.LOCK.UPDATE, transaction: t });
      await cruceStock.revertir(s, items, productosLock, actor(usuario), t, ip);
    }

    await s.update({ estado: E.ANULADA, anulada_at: new Date() }, { transaction: t });
    await auditar({ transaction: t, usuario: actor(usuario), entidad: 'solicitudes_bodega', entidad_id: s.id, accion: 'ANULAR', antes: antes, despues: s, motivo: motivo || null, ip: ip });
  }));
  return obtener(id, usuario);
}

/**
 * Aprobación del admin (también para las que él mismo creó): solo desde PENDIENTE. Cruza con el stock en la
 * misma transacción (D-053) y deja la solicitud en PARCIAL o LISTA_ENTREGA. Orden de locks: solicitud -> productos id ASC.
 */
async function aprobar(id, usuario, ip) {
  await reintentarTransaccion(() => db.sequelize.transaction(async (t) => {
    const s = await bloquear(id, usuario, t);
    if (s.estado !== E.PENDIENTE) {
      throw new AppError('ESTADO_NO_PERMITE_APROBAR', 'la solicitud no se puede aprobar en estado ' + s.estado, 409, { estado: s.estado });
    }
    const items = await Item.findAll({ where: { solicitud_id: s.id }, order: [['id', 'ASC']], transaction: t });
    const productosLock = await Producto.findAll({
      where: { id: { [Op.in]: unicos(items.map((i) => i.producto_id)).sort((a, b) => a - b) } }, order: [['id', 'ASC']], lock: t.LOCK.UPDATE, transaction: t
    });
    await auditar({ transaction: t, usuario: actor(usuario), entidad: 'solicitudes_bodega', entidad_id: s.id, accion: 'APROBAR', antes: { estado: s.estado }, despues: null, ip: ip });
    await cruceStock.cruzar(s, items, productosLock, actor(usuario), t, ip);
  }));
  return obtener(id, usuario);
}

module.exports = {
  bloquear,
  listarProductosSolicitables,
  listarCentrosPermitidos,
  crear,
  listar,
  listarMias,
  obtener,
  anular,
  aprobar,
  esDueno
};
