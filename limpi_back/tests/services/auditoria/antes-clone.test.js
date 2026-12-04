/**
 * AUT-042: en Sequelize v4, `instancia.get({ plain: true })` (sin include) devuelve la MISMA referencia a
 * dataValues; el update() posterior la muta y la auditoría guardaba valores_antes == valores_despues.
 * Las fotos "antes" de services/ usan `{ plain: true, clone: true }`.
 */
const fs = require('fs');
const path = require('path');
const Sequelize = require('sequelize');

describe('AUT-042: la foto "antes" de la auditoría no cambia con el update', () => {
  const sequelize = new Sequelize('x', 'x', 'x', { dialect: 'mysql', logging: false, operatorsAliases: false });
  const Modelo = sequelize.define('modelo_prueba', { estado_pago: Sequelize.STRING });

  test('get({ plain: true }) comparte dataValues (por eso hace falta clone)', () => {
    const fila = Modelo.build({ id: 1, estado_pago: 'PENDIENTE' }, { isNewRecord: false });
    const antes = fila.get({ plain: true });
    fila.set('estado_pago', 'ANULADA');
    expect(antes.estado_pago).toBe('ANULADA');
  });

  test('get({ plain: true, clone: true }) conserva el valor anterior', () => {
    const fila = Modelo.build({ id: 1, estado_pago: 'PENDIENTE' }, { isNewRecord: false });
    const antes = fila.get({ plain: true, clone: true });
    fila.set('estado_pago', 'ANULADA');
    expect(antes.estado_pago).toBe('PENDIENTE');
  });

  test('ningún service toma la foto "antes" sin clone', () => {
    const raiz = path.join(__dirname, '..', '..', '..', 'services');
    const sinClone = /const antes\w* = \w+\.get\(\{ plain: true \}\)/;
    const malos = [];
    (function recorrer(dir) {
      fs.readdirSync(dir).forEach((f) => {
        const p = path.join(dir, f);
        if (fs.statSync(p).isDirectory()) return recorrer(p);
        if (!f.endsWith('.js')) return;
        fs.readFileSync(p, 'utf8').split('\n').forEach((l, i) => {
          if (sinClone.test(l)) malos.push(path.relative(raiz, p) + ':' + (i + 1));
        });
      });
    })(raiz);
    expect(malos).toEqual([]);
  });
});
