/**
 * Trabajador: sueldo base sobre $10.000.000 se rechaza con 400 SUELDO_INVALIDO antes de tocar la BD.
 */
jest.mock('../../api/apartado_base/trabajador/logica', () => ({
  crearTrabajadorDB: jest.fn(), editarTrabajadorDB: jest.fn(), buscarTrabajadorIdDB: jest.fn(), editarDatoLiquidacionDB: jest.fn()
}));
jest.mock('../../services/validacion/fechas-rango', () => ({
  responderSiInvalidas: jest.fn(() => false), responderSiInvalidasAlEditar: jest.fn(async () => false)
}));

const logica = require('../../api/apartado_base/trabajador/logica');
const controlador = require('../../api/apartado_base/trabajador/controlador');

function resMock() {
  const res = {};
  res.status = jest.fn(() => res);
  res.json = jest.fn(() => res);
  res.send = jest.fn(() => res);
  return res;
}

beforeEach(() => jest.clearAllMocks());

describe('trabajador: sueldo máximo', () => {
  it('crear rechaza sueldo 10.000.001', async () => {
    const res = resMock();
    const req = { body: { trabajadore: JSON.stringify({}), dato_liquidacione: JSON.stringify({ sueldo_base: '10000001' }) } };
    await controlador.crearTrabajador(req, res);
    expect(logica.crearTrabajadorDB).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json.mock.calls[0][0].error.code).toBe('SUELDO_INVALIDO');
  });

  it('editar rechaza sueldo con comas sobre el tope', async () => {
    const res = resMock();
    const req = { params: { id: 1 }, body: { trabajadore: JSON.stringify({ dato_liquidacione: { sueldo_base: '1,000,000,000' } }) } };
    await controlador.editarTrabajador(req, res);
    expect(logica.editarTrabajadorDB).not.toHaveBeenCalled();
    expect(res.json.mock.calls[0][0].error.code).toBe('SUELDO_INVALIDO');
  });

  it('editar acepta 10.000.000 exacto', async () => {
    logica.buscarTrabajadorIdDB.mockResolvedValue({ datoLiquidacioneId: 5 });
    logica.editarTrabajadorDB.mockResolvedValue([1]);
    logica.editarDatoLiquidacionDB.mockResolvedValue([1]);
    const res = resMock();
    const req = { params: { id: 1 }, body: { trabajadore: JSON.stringify({ dato_liquidacione: { sueldo_base: '10000000' } }) } };
    await controlador.editarTrabajador(req, res);
    expect(logica.editarDatoLiquidacionDB).toHaveBeenCalled();
    expect(res.status).not.toHaveBeenCalled();
  });
});
