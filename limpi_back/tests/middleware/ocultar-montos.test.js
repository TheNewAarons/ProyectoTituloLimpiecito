const { ocultarMontosSupervisor, denegarSupervisor, denegarSupervisorSalvoGet } = require('../../middleware/ocultar-montos');

function correr(rol, cuerpo) {
  const req = { usuario: rol ? { rol_nombre: rol } : undefined };
  let enviado;
  const res = { json: function (c) { enviado = c; return this; } };
  ocultarMontosSupervisor(req, res, function () {});
  res.json(cuerpo);
  return enviado;
}

describe('ocultar-montos', () => {
  const cuerpo = { centro: { id: 1, numero_cc: 7, precio_servicio: 1000, utilidad: 5,
    lista_insumos: [{ id: 2, total: 50, linea_insumos: [{ cantidad: 3, precio: 10, total_linea: 30 }] }],
    trabajadores: [{ id: 9, liquidacione: { id: 4, liquido_pagar: 99 } }] } };

  test('Supervisor no recibe montos y conserva el resto', () => {
    expect(correr('Supervisor', cuerpo)).toEqual({ centro: { id: 1, numero_cc: 7,
      lista_insumos: [{ id: 2, linea_insumos: [{ cantidad: 3 }] }], trabajadores: [{ id: 9 }] } });
  });

  test('otros roles y sin sesión reciben la respuesta intacta', () => {
    expect(correr('Administrador', cuerpo)).toBe(cuerpo);
    expect(correr(null, cuerpo)).toBe(cuerpo);
  });

  test('denegarSupervisor responde 403 solo al Supervisor', () => {
    const errores = [];
    denegarSupervisor({ usuario: { rol_nombre: 'supervisor' } }, {}, (e) => errores.push(e));
    denegarSupervisor({ usuario: { rol_nombre: 'RRHH' } }, {}, (e) => errores.push(e));
    expect(errores[0].httpStatus).toBe(403);
    expect(errores[1]).toBeUndefined();
  });

  test('denegarSupervisorSalvoGet deja solo las lecturas permitidas', () => {
    const mw = denegarSupervisorSalvoGet('/activos', '/busca-activo');
    const sup = { rol_nombre: 'Supervisor' };
    const casos = [['GET', '/activos', sup], ['GET', '/busca-activo/ana', sup], ['GET', '/todos', sup],
      ['POST', '/activos', sup], ['DELETE', '/eliminar/1', { rol_nombre: 'Administrador' }], ['GET', '/todos', undefined]];
    const bloqueado = casos.map(([method, path, usuario]) => {
      let err;
      mw({ method, path, usuario }, {}, (e) => { err = e; });
      return !!err;
    });
    expect(bloqueado).toEqual([false, false, true, true, false, false]);
  });
});
