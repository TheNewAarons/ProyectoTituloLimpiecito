/**
 * RF-BI-06 — Tests de services/analytics/financiero-config.js (Configuracion mockeada).
 */
const AppError = require('../../../libs/app-error');

jest.mock('../../../modelos/sistema_base/Configuracion', () => ({
  findAll: jest.fn(),
  upsert: jest.fn()
}));

const Configuracion = require('../../../modelos/sistema_base/Configuracion');
const cfg = require('../../../services/analytics/financiero-config');

beforeEach(() => {
  jest.clearAllMocks();
  Configuracion.findAll.mockResolvedValue([]);
  Configuracion.upsert.mockResolvedValue([{}, true]);
});

describe('obtener', () => {
  it('sin filas devuelve los defaults', async () => {
    expect(await cfg.obtener()).toEqual({
      metaMargenPct: 15, minRunwayMeses: 3, umbralUtilidadBaja: 0, costosFijosMensuales: 0, costoVariablePct: 0
    });
  });

  it('valor corrupto cae al default; valor válido se lee', async () => {
    Configuracion.findAll.mockResolvedValue([
      { clave: 'bi.meta_margen_pct', valor: 'abc' },
      { clave: 'bi.costos_fijos_mensuales', valor: '1000000' }
    ]);
    const c = await cfg.obtener();
    expect(c.metaMargenPct).toBe(15);
    expect(c.costosFijosMensuales).toBe(1000000);
  });
});

describe('guardar', () => {
  const invalidos = [
    { costoVariablePct: 100 },
    { costoVariablePct: -1 },
    { metaMargenPct: -1 },
    { metaMargenPct: 101 },
    { minRunwayMeses: 2.5 },
    { minRunwayMeses: 0 },
    { costosFijosMensuales: -5 },
    { umbralUtilidadBaja: 1.5 },
    { costosFijosMensuales: 'x' },
    { foo: 1 },
    JSON.parse('{"constructor":1}'),
    { costosFijosMensuales: 1e300 },
    { umbralUtilidadBaja: Number.MAX_SAFE_INTEGER + 2 }
  ];
  invalidos.forEach((c) => {
    it('rechaza ' + JSON.stringify(c) + ' sin escribir nada', async () => {
      await expect(cfg.guardar(Object.assign({ metaMargenPct: 20 }, c))).rejects.toMatchObject({ code: 'CONFIG_INVALIDA', httpStatus: 400 });
      expect(Configuracion.upsert).not.toHaveBeenCalled();
    });
  });

  it('parcial válido escribe solo esas claves', async () => {
    await cfg.guardar({ costosFijosMensuales: 1000000, costoVariablePct: 40 });
    expect(Configuracion.upsert).toHaveBeenCalledTimes(2);
    const claves = Configuracion.upsert.mock.calls.map((c) => c[0].clave).sort();
    expect(claves).toEqual(['bi.costo_variable_pct', 'bi.costos_fijos_mensuales']);
    expect(Configuracion.upsert.mock.calls[0][0].valor).toEqual(expect.any(String));
  });
});

describe('puntoEquilibrio', () => {
  it('fijos / (1 - variable%), entero', () => {
    expect(cfg.puntoEquilibrio({ costosFijosMensuales: 1000000, costoVariablePct: 40 })).toBe(1666667);
  });
  it('null sin costos fijos', () => {
    expect(cfg.puntoEquilibrio({ costosFijosMensuales: 0, costoVariablePct: 40 })).toBeNull();
  });
});
