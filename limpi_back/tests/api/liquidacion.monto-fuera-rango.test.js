/**
 * Liquidación con monto sobre el máximo INT: el controlador responde 400 JSON en vez de 200 'error'.
 */
jest.mock('../../api/apartado_base/liquidacion/logica', () => ({ crearLiquidacionDB: jest.fn(), editarLiquidacionDB: jest.fn() }));
jest.mock('../../services/auditoria/actor', () => ({ actorDeRequest: jest.fn(() => ({})) }));

const logica = require('../../api/apartado_base/liquidacion/logica');
const controlador = require('../../api/apartado_base/liquidacion/controlador');

function resMock() {
  const res = {};
  res.status = jest.fn(() => res);
  res.json = jest.fn(() => res);
  res.send = jest.fn(() => res);
  return res;
}
const req = (liq) => ({ body: { liquidacion: JSON.stringify(liq) }, params: { id: 1, idCentroTrabajador: 2 } });

beforeEach(() => jest.clearAllMocks());

describe('liquidacion: monto fuera de rango', () => {
  it('crear rechaza con 400 antes de tocar la BD', async () => {
    const res = resMock();
    await controlador.crearLiquidacion(req({ dias_trabajados: 30, sueldo_base: 100, total_haber: 3000000000 }), res);
    expect(logica.crearLiquidacionDB).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json.mock.calls[0][0].error.code).toBe('MONTO_FUERA_RANGO');
  });

  it('sueldo base sobre 10.000.000 se rechaza con SUELDO_INVALIDO; 10.000.000 exacto pasa', async () => {
    const res = resMock();
    await controlador.crearLiquidacion(req({ dias_trabajados: 30, sueldo_base: 10000001 }), res);
    expect(logica.crearLiquidacionDB).not.toHaveBeenCalled();
    expect(res.json.mock.calls[0][0].error.code).toBe('SUELDO_INVALIDO');

    logica.crearLiquidacionDB.mockResolvedValue({ id: 1 });
    const ok = resMock();
    await controlador.crearLiquidacion(req({ dias_trabajados: 30, sueldo_base: 10000000 }), ok);
    expect(logica.crearLiquidacionDB).toHaveBeenCalled();
    expect(ok.status).not.toHaveBeenCalled();
  });

  it('editar traduce ER_WARN_DATA_OUT_OF_RANGE de MySQL a 400', async () => {
    logica.editarLiquidacionDB.mockRejectedValue({ name: 'SequelizeDatabaseError', original: { code: 'ER_WARN_DATA_OUT_OF_RANGE' } });
    const res = resMock();
    await controlador.editarLiquidacion(req({ dias_trabajados: 30, sueldo_base: 100 }), res);
    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json.mock.calls[0][0].error.code).toBe('MONTO_FUERA_RANGO');
  });

  it('otro error de BD responde 500 JSON, no 200 texto', async () => {
    logica.crearLiquidacionDB.mockRejectedValue(new Error('boom'));
    const res = resMock();
    jest.spyOn(console, 'error').mockImplementation(() => {});
    await controlador.crearLiquidacion(req({ dias_trabajados: 30, sueldo_base: 100 }), res);
    expect(res.send).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json.mock.calls[0][0].ok).toBe(false);
  });
});
