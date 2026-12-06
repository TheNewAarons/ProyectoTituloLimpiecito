jest.mock('../../../modelos/sistema_base/Centro_costo', () => ({ findById: jest.fn() }));
const Centro = require('../../../modelos/sistema_base/Centro_costo');
const g = require('../../../services/caja/doble-firma-guardas');

function res() {
  const r = { statusCode: 200, handlers: {} };
  r.status = jest.fn((c) => { r.statusCode = c; return r; });
  r.json = jest.fn(() => r);
  r.on = jest.fn((ev, fn) => { r.handlers[ev] = fn; });
  return r;
}

beforeEach(() => { jest.clearAllMocks(); g._ultimoEnvio.clear(); });

describe('montoLegible', () => {
  it.each(['60000000', '60.000.000', '1,000', '', null, undefined, 5000])('acepta %p', (v) => expect(g.montoLegible(v)).toBe(true));
  it.each(['6e7', '12abc', '1-000', '-5', '0x10'])('rechaza %p', (v) => expect(g.montoLegible(v)).toBe(false));
});

describe('exigirMontoLegible', () => {
  const mw = g.exigirMontoLegible('cliente', 'valor_factura');
  it('400 con "6e7" y no sigue', () => {
    const r = res(); const next = jest.fn();
    mw({ body: { cliente: JSON.stringify({ valor_factura: '6e7' }) } }, r, next);
    expect(r.status).toHaveBeenCalledWith(400);
    expect(r.json.mock.calls[0][0].error.code).toBe('MONTO_INVALIDO');
    expect(next).not.toHaveBeenCalled();
  });
  it('sigue con monto normal o body ilegible (lo resuelve el legacy)', () => {
    const next = jest.fn();
    mw({ body: { cliente: JSON.stringify({ valor_factura: '60.000.000' }) } }, res(), next);
    mw({ body: { cliente: 'no-json' } }, res(), next);
    expect(next).toHaveBeenCalledTimes(2);
  });
});

describe('exigirPrecioSinCambio (PUT /centro/editar/:id)', () => {
  const req = (precio) => ({ params: { id: '3' }, body: { centro_costo: JSON.stringify(precio === undefined ? { nombre: 'x' } : { precio_servicio: precio }) } });
  it('409 si cambia el precio: se salta la doble firma', async () => {
    Centro.findById.mockResolvedValue({ id: 3, precio_servicio: 1 });
    const r = res(); const next = jest.fn();
    await g.exigirPrecioSinCambio(req(80000000), r, next);
    expect(r.status).toHaveBeenCalledWith(409);
    expect(r.json.mock.calls[0][0].error.code).toBe('PRECIO_POR_EDITAR_PRECIO');
    expect(next).not.toHaveBeenCalled();
  });
  it('sigue si el precio es el mismo (aunque venga con puntos) o no viene', async () => {
    Centro.findById.mockResolvedValue({ id: 3, precio_servicio: 1500000 });
    const next = jest.fn();
    await g.exigirPrecioSinCambio(req('1.500.000'), res(), next);
    await g.exigirPrecioSinCambio(req(undefined), res(), next);
    expect(next).toHaveBeenCalledTimes(2);
  });
  it('400 con precio ilegible', async () => {
    const r = res();
    await g.exigirPrecioSinCambio(req('6e7'), r, jest.fn());
    expect(r.status).toHaveBeenCalledWith(400);
  });
});

describe('/doble-firma/codigo', () => {
  it('403 a un rol que no crea centros ni clientes', () => {
    const r = res(); const next = jest.fn();
    g.exigirRolSolicitante({ usuario: { id: 1, rol_nombre: 'Supervisor' } }, r, next);
    expect(r.status).toHaveBeenCalledWith(403);
    expect(next).not.toHaveBeenCalled();
  });
  it('deja pasar a Administrador, RRHH y Operaciones', () => {
    const next = jest.fn();
    ['Administrador', 'rrhh', 'Operaciones'].forEach((rol) => g.exigirRolSolicitante({ usuario: { id: 1, rol_nombre: rol } }, res(), next));
    expect(next).toHaveBeenCalledTimes(3);
  });
  it('un envío por minuto por solicitante aunque cambie el monto; un fallo no cuenta', () => {
    const next = jest.fn();
    const r1 = res(); r1.statusCode = 400;
    g.limitarPorSolicitante({ usuario: { id: 7 } }, r1, next); r1.handlers.finish();
    const r2 = res();
    g.limitarPorSolicitante({ usuario: { id: 7 } }, r2, next); r2.handlers.finish();
    const r3 = res();
    g.limitarPorSolicitante({ usuario: { id: 7 } }, r3, next);
    expect(next).toHaveBeenCalledTimes(2);
    expect(r3.status).toHaveBeenCalledWith(429);
    const otro = jest.fn();
    g.limitarPorSolicitante({ usuario: { id: 8 } }, res(), otro);
    expect(otro).toHaveBeenCalled();
  });
});
