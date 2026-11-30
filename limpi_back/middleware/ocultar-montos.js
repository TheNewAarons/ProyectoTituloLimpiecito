/**
 * Restricción de vistas del Supervisor: no ve nada monetario del ERP.
 * - ocultarMontosSupervisor: quita del JSON de respuesta los campos de dinero (centro de costo, caja,
 *   egresos, listas de insumo). Otros roles y peticiones sin sesión responden igual que siempre.
 * - denegarSupervisor: 403 en módulos que son solo dinero (liquidaciones) y en los módulos ocultos de su menú.
 * Ambos van después de `identificarOpcional` (usan req.usuario.rol_nombre).
 */
const AppError = require('../libs/app-error');

// Campos de Caja, Centro_costo, Lista_insumo, Linea_insumo, Egreso/CcEgreso/CcIngreso, Producto y la liquidación anidada.
const CAMPOS_MONTO = [
  'precio_servicio', 'total_costos', 'utilidad', 'total', 'monto', 'precio', 'total_linea',
  'total_ingreso', 'total_egreso', 'total_perdida', 'total_cf',
  'saldo_inicial', 'saldo_final', 'saldo_provisional', 'liquidacione', 'liquido_pagar', 'valor_factura'
];

function esSupervisor(req) {
  return !!(req.usuario && req.usuario.rol_nombre && String(req.usuario.rol_nombre).trim().toLowerCase() === 'supervisor');
}

function quitarMontos(valor) {
  if (Array.isArray(valor)) return valor.map(quitarMontos);
  if (valor && typeof valor === 'object') {
    const limpio = {};
    Object.keys(valor).forEach(function (clave) {
      if (CAMPOS_MONTO.indexOf(clave) === -1) limpio[clave] = quitarMontos(valor[clave]);
    });
    return limpio;
  }
  return valor;
}

function ocultarMontosSupervisor(req, res, next) {
  if (!esSupervisor(req)) return next();
  const json = res.json.bind(res);
  res.json = function (cuerpo) {
    // JSON.stringify aplica toJSON de las instancias Sequelize antes de filtrar.
    return json(cuerpo === undefined ? cuerpo : quitarMontos(JSON.parse(JSON.stringify(cuerpo))));
  };
  return next();
}

function denegarSupervisor(req, res, next) {
  if (esSupervisor(req)) return next(new AppError('FORBIDDEN', 'no tiene permiso para esta accion', 403));
  return next();
}

/**
 * 403 al Supervisor salvo en las lecturas GET que aún usan sus pantallas visibles (módulos compartidos).
 * @param {...string} prefijos rutas relativas al montaje, ej. '/activos' (cubre '/activos' y '/activos/...')
 */
function denegarSupervisorSalvoGet(...prefijos) {
  return function (req, res, next) {
    const permitida = req.method === 'GET' && prefijos.some(function (p) {
      return req.path === p || req.path.indexOf(p + '/') === 0;
    });
    return permitida ? next() : denegarSupervisor(req, res, next);
  };
}

module.exports = {
  ocultarMontosSupervisor: ocultarMontosSupervisor,
  denegarSupervisor: denegarSupervisor,
  denegarSupervisorSalvoGet: denegarSupervisorSalvoGet,
  quitarMontos: quitarMontos
};
