/**
 * Nombre de quien actuó en filas con (usuario_id, contexto_usuario) polimórfico: auditoría, movimientos_bodega.
 */
const Op = require('sequelize').Op;
const Usuario = require('../../modelos/sistema_base/Usuario');
const Role = require('../../modelos/sistema_base/Role');

// Quien no es un usuario del ERP se muestra por su tipo (los ids de otras tablas no se resuelven aquí).
const ETIQUETA_CONTEXTO = {
  sistema: 'Sistema',
  acceso_clientes: 'Acceso de cliente',
  acceso_trabajadores: 'App laboral',
  usuario_apps: 'Usuario de la app'
};

async function nombresDeUsuarios(filas) {
  const ids = Array.from(new Set(filas.filter((f) => f.contexto_usuario === 'usuarios' && f.usuario_id).map((f) => f.usuario_id)));
  if (!ids.length) return {};
  const usuarios = await Usuario.findAll({ where: { id: { [Op.in]: ids } }, attributes: ['id', 'nombre', 'apellido', 'roleId'] });
  const rolIds = Array.from(new Set(usuarios.map((u) => u.roleId).filter(Boolean)));
  const roles = rolIds.length ? await Role.findAll({ where: { id: { [Op.in]: rolIds } }, attributes: ['id', 'nombre'] }) : [];
  const rolPorId = {};
  roles.forEach((r) => { rolPorId[r.id] = r.nombre; });
  const r = {};
  usuarios.forEach((u) => {
    r[u.id] = { nombre: [u.nombre, u.apellido].filter(Boolean).join(' ') || ('Usuario #' + u.id), rol: rolPorId[u.roleId] || null };
  });
  return r;
}

function quien(fila, nombres) {
  if (fila.contexto_usuario === 'usuarios' && fila.usuario_id) {
    return nombres[fila.usuario_id] || { nombre: 'Usuario #' + fila.usuario_id, rol: null };
  }
  const etiqueta = ETIQUETA_CONTEXTO[fila.contexto_usuario] || fila.contexto_usuario || 'Desconocido';
  return { nombre: fila.usuario_id ? etiqueta + ' #' + fila.usuario_id : etiqueta, rol: null };
}

module.exports = { nombresDeUsuarios, quien };
