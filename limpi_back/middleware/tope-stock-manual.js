/**
 * Tope de stock por producto para el INGRESO MANUAL (lo que una persona tipea), mientras el negocio define uno por
 * producto: STOCK_MAXIMO_PRODUCTO, 50.000 por defecto. Recepción de OC, conteos y reparto en tallas NO se limitan
 * (mercadería comprada o contada de verdad). Rutas cubiertas:
 *  - legacy POST /producto/crear y PUT /producto/editar/:id (stock absoluto; al editar, un stock que no cambia pasa
 *    aunque supere el tope, p. ej. el que dejó una recepción): responde 200 { mensaje }, que la pantalla ya muestra.
 *  - legacy POST /stock/crear y v1 POST /bodega/stock-rapido (suma al stock actual): 400.
 *  - v1 POST /bodega/producto-modelos (tallas[].stock) y POST /bodega/producto-modelos/:id/tallas (stock): 400.
 * shortcut: se compara con el stock leído fuera de la transacción del servicio; dos ingresos simultáneos podrían
 * pasar juntos el tope. Moverlo dentro de la transacción (requiere AUT) si el tope pasa a ser una regla dura.
 */
const Op = require('sequelize').Op;
const Producto = require('../modelos/sistema_base/Producto');
const AppError = require('../libs/app-error');

const POR_DEFECTO = 50000;

function tope() {
  const n = Number(process.env.STOCK_MAXIMO_PRODUCTO);
  return Number.isSafeInteger(n) && n > 0 ? n : POR_DEFECTO;
}

function numero(v) {
  if (v === undefined || v === null || v === '') return null;
  const n = Number(String(v).replace(/,/g, ''));
  return Number.isFinite(n) ? n : null;
}

function parsear(texto) {
  try { return JSON.parse(texto); } catch (e) { return undefined; }
}

function mensaje(nombre, quedaria, max) {
  return 'El stock de ' + (nombre ? '"' + nombre + '"' : 'un producto') + ' quedaria en ' + quedaria +
    ' y el maximo por producto es ' + max + '.';
}

/** [{ id, cantidad }] → primer producto cuyo stock actual + lo ingresado supera el tope, o null. */
async function primeroSobreTope(entradas, max) {
  const suma = {};
  entradas.forEach(function (e) {
    const id = Number(e.id);
    const c = numero(e.cantidad);
    if (Number.isSafeInteger(id) && id > 0 && c !== null) suma[id] = (suma[id] || 0) + c;
  });
  const ids = Object.keys(suma).map(Number);
  if (!ids.length) return null;
  const productos = await Producto.findAll({ where: { id: { [Op.in]: ids } }, attributes: ['id', 'nombre', 'stock'], raw: true });
  for (let i = 0; i < productos.length; i++) {
    const p = productos[i];
    const quedaria = (Number(p.stock) || 0) + suma[p.id];
    if (quedaria > max) return { nombre: p.nombre, quedaria: quedaria };
  }
  return null;
}

/** Legacy /producto: crear y editar mandan el stock absoluto en req.body.producto (texto JSON). */
async function legacyProducto(req, res, next) {
  try {
    if (req.method !== 'POST' && req.method !== 'PUT') return next();
    const p = parsear(req.body && req.body.producto);
    const stock = p && typeof p === 'object' ? numero(p.stock) : null;
    const max = tope();
    if (stock === null || stock <= max) return next();
    const id = /^\/editar\/(\d+)/.exec(req.path);
    if (id) {
      const actual = await Producto.findById(Number(id[1]), { attributes: ['stock'], raw: true });
      if (actual && Number(actual.stock) === stock) return next(); // no se está cambiando el stock
    }
    return res.json({ mensaje: mensaje(p.nombre, stock, max) });
  } catch (e) {
    return next(e);
  }
}

/** Legacy POST /stock/crear: req.body.stocks = texto JSON [{ productoId, cantidad, ... }]. */
async function legacyStock(req, res, next) {
  try {
    if (req.method !== 'POST') return next();
    const lista = parsear(req.body && req.body.stocks);
    if (!Array.isArray(lista)) return next();
    const max = tope();
    const sobre = await primeroSobreTope(lista.map(function (s) { return { id: s && s.productoId, cantidad: s && s.cantidad }; }), max);
    if (!sobre) return next();
    return res.status(400).json({ mensaje: mensaje(sobre.nombre, sobre.quedaria, max) });
  } catch (e) {
    return next(e);
  }
}

/** v1 POST /bodega/stock-rapido y tallas de /bodega/producto-modelos: error estándar { ok:false, error }. */
async function v1Bodega(req, res, next) {
  try {
    if (req.method !== 'POST') return next();
    const b = req.body || {};
    const max = tope();
    const ruta = (req.baseUrl || '') + req.path; // se monta en /bodega/stock-rapido y /bodega/producto-modelos
    let fuera = null;
    if (/\/stock-rapido\/?$/.test(ruta) && Array.isArray(b.items)) {
      fuera = await primeroSobreTope(b.items.map(function (i) { return { id: i && i.producto_id, cantidad: i && i.cantidad }; }), max);
    } else if (/\/producto-modelos\/?$/.test(ruta) && Array.isArray(b.tallas)) {
      const t = b.tallas.find(function (x) { return x && numero(x.stock) !== null && numero(x.stock) > max; });
      if (t) fuera = { nombre: (b.nombre || '') + ' - ' + t.talla, quedaria: numero(t.stock) };
    } else if (/\/producto-modelos\/\d+\/tallas\/?$/.test(ruta) &&numero(b.stock) !== null && numero(b.stock) > max) {
      fuera = { nombre: 'talla ' + (b.talla || ''), quedaria: numero(b.stock) };
    }
    if (!fuera) return next();
    return next(new AppError('STOCK_SOBRE_TOPE', mensaje(fuera.nombre, fuera.quedaria, max), 400, { maximo: max, quedaria: fuera.quedaria }));
  } catch (e) {
    return next(e);
  }
}

module.exports = { legacyProducto: legacyProducto, legacyStock: legacyStock, v1Bodega: v1Bodega, tope: tope, POR_DEFECTO: POR_DEFECTO };
