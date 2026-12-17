/**
 * Precio y stock fuera del rango de la columna INTEGER: MySQL (modo estricto) rechaza el INSERT/UPDATE, el legacy
 * responde texto plano con 200 ('error' + excepción) y la pantalla de productos queda con el cargando pegado.
 * Se corta antes con { mensaje }, que las pantallas de crear y editar ya saben mostrar. Montado en '/producto'.
 */
const MAXIMO = 2147483647; // tope de INT con signo en MySQL

const CAMPOS = ['precio', 'stock'];

function campoFueraDeRango(producto) {
  return CAMPOS.find(function (c) {
    const v = producto[c];
    if (v === undefined || v === null || v === '') return false;
    const n = Number(v);
    return !Number.isFinite(n) || Math.abs(n) > MAXIMO;
  });
}

function limiteProducto(req, res, next) {
  if (req.method !== 'POST' && req.method !== 'PUT') return next();
  let producto;
  try {
    producto = JSON.parse(req.body && req.body.producto);
  } catch (e) {
    return next(); // cuerpo que no es de crear/editar: lo resuelve el legacy como antes
  }
  if (!producto || typeof producto !== 'object') return next();
  const campo = campoFueraDeRango(producto);
  if (!campo) return next();
  return res.json({ mensaje: 'El ' + campo + ' no es valido: debe ser un numero de hasta ' + MAXIMO.toLocaleString('es-CL') + '.' });
}

module.exports = limiteProducto;
module.exports.MAXIMO = MAXIMO;
