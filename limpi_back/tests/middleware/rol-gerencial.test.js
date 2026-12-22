/**
 * RNF-SEC-03 (AUT-056) — Gerencial pasa donde pasa Administrador; los demás roles siguen igual.
 */
const { requerirRol } = require('../../middleware/auth');
const { ROL_ADMIN_NOMBRES } = require('../../services/constantes');

const pasa = (rol) => {
  let error;
  requerirRol.apply(null, ROL_ADMIN_NOMBRES)({ usuario: { rol_nombre: rol } }, {}, (e) => { error = e; });
  return !error;
};

test('Administrador y Gerencial tienen permisos de administrador', () => {
  expect(pasa('Administrador')).toBe(true);
  expect(pasa('Gerencial')).toBe(true);
  expect(pasa('GERENCIAL')).toBe(true);
});

test('los demás roles no', () => {
  ['Supervisor', 'RRHH', 'Operaciones', 'APOYO_LVL_1', ''].forEach((r) => expect(pasa(r)).toBe(false));
});
