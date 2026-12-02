import { menuDelRol, rolesDeUrl, excluidoDeUrl } from './sidebar.component';

describe('Menú por rol', () => {
  const rutas = (rol: string): string[] => {
    const lista: string[] = [];
    menuDelRol(rol).forEach((item) => {
      lista.push(item.path);
      (item.children || []).forEach((hijo) => lista.push(item.path + '/' + hijo.path));
    });
    return lista;
  };

  it('Supervisor no ve pantallas que el backend le rechaza', () => {
    const r = rutas('Supervisor');
    expect(r).not.toContain('/bodega/solicitudes');
    expect(r).not.toContain('/cajas');
    expect(r).not.toContain('/analytics');
    expect(r).toContain('/bodega/producto');
    expect(r).toContain('/centro_costos');
    ['/colaborador', '/descuento', '/gestion', '/archivo', '/adm_servicio', '/pagina_web', '/carpeta'].forEach((p) =>
      expect(r).not.toContain(p)
    );
  });

  it('excluidoDeUrl bloquea al Supervisor módulos y pantallas con montos', () => {
    expect(excluidoDeUrl('/gestion/clientes/crear', 'Supervisor')).toBe(true);
    expect(excluidoDeUrl('/liquidacion/ver/3', 'Supervisor')).toBe(true);
    expect(excluidoDeUrl('/centro_costos/vista_previa/1', 'Supervisor')).toBe(true);
    expect(excluidoDeUrl('/centro_costos', 'Supervisor')).toBe(false);
    expect(excluidoDeUrl('/dashboard', 'Supervisor')).toBe(false);
    expect(excluidoDeUrl('/gestion/clientes', 'Administrador')).toBe(false);
  });

  it('Administrador ve todo', () => {
    const r = rutas('Administrador');
    expect(r).toContain('/bodega/solicitudes');
    expect(r).toContain('/cajas');
    expect(r).toContain('/pev/asignacion-masiva');
  });

  it('LVL_ARCHIVO no ve submenús que quedan vacíos', () => {
    expect(rutas('LVL_ARCHIVO')).not.toContain('/bodega');
  });

  it('rolesDeUrl compara por segmentos', () => {
    expect(rolesDeUrl('/bodega/solicitudes/5')).toEqual(['Administrador', 'Operaciones']);
    expect(rolesDeUrl('/bodega/productos/3/kardex')).toBeNull();
    expect(rolesDeUrl('/bodega/producto')).toBeNull();
    expect(rolesDeUrl('/cajas/ver/2?x=1')).toEqual(['Administrador']);
  });
});
