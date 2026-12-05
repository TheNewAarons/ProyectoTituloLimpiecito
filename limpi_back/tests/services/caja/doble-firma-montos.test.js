/** Aprobación de montos sobre el tope: crear centro, crear cliente y editar la facturación de un cliente. */
jest.mock('../../../database/database', () => ({ sequelize: { transaction: jest.fn((fn) => fn('t')) } }));
jest.mock('../../../services/auditoria', () => ({ auditar: jest.fn() }));
jest.mock('../../../services/centro-costo/codigo-reapertura', () => ({ consumirCodigo: jest.fn() }));
jest.mock('../../../services/caja/doble-firma-precio', () => ({
  tope: () => 50000000,
  requiereDobleFirma: (p) => p > 50000000,
  emitirCodigoAprobacion: jest.fn()
}));
jest.mock('../../../modelos/sistema_base/Cliente', () => ({ findById: jest.fn() }));

const { auditar } = require('../../../services/auditoria');
const codigo = require('../../../services/centro-costo/codigo-reapertura');
const dobleFirma = require('../../../services/caja/doble-firma-precio');
const Cliente = require('../../../modelos/sistema_base/Cliente');
const { exigirAprobacion, pedirCodigo, precioDe } = require('../../../services/caja/doble-firma-montos');

const reqCentro = (precio, header) => ({
  body: { centro_costo: JSON.stringify({ precio_servicio: precio, clienteId: 3 }) }, params: {},
  usuario: { id: 1, nombre: 'Bastián', contexto: 'usuarios' }, ip: '::1',
  get: (h) => (h === 'x-codigo-doble-firma' ? header : undefined)
});
const reqCliente = (valor, id, header) => ({
  body: { cliente: JSON.stringify({ valor_factura: valor, representante: 'Puerto' }) }, params: id ? { id: String(id) } : {},
  usuario: { id: 1, nombre: 'Bastián', contexto: 'usuarios' }, ip: '::1',
  get: (h) => (h === 'x-codigo-doble-firma' ? header : undefined)
});
const res = () => {
  const r = { status: jest.fn(() => r), json: jest.fn(() => r) };
  return r;
};

beforeEach(() => jest.clearAllMocks());

test('monto legacy en texto: solo cuentan los dígitos', () => {
  expect(precioDe('60.000.000')).toBe(60000000);
  expect(precioDe(null)).toBe(0);
});

test('centro hasta el tope: pasa sin pedir código', async () => {
  const next = jest.fn();
  await exigirAprobacion('centro')(reqCentro('50000000'), res(), next);
  expect(next).toHaveBeenCalled();
  expect(codigo.consumirCodigo).not.toHaveBeenCalled();
});

test('centro sobre el tope sin código: 409 con lo necesario para pedirlo, y no guarda', async () => {
  const next = jest.fn();
  const r = res();
  await exigirAprobacion('centro')(reqCentro('60000000'), r, next);
  expect(next).not.toHaveBeenCalled();
  expect(r.status).toHaveBeenCalledWith(409);
  expect(r.json.mock.calls[0][0].error).toMatchObject({
    code: 'DOBLE_FIRMA_REQUERIDA', details: { tipo: 'centro', cliente_id: 3, precio: 60000000, tope: 50000000 }
  });
});

test('centro sobre el tope con código válido: consume la clave del caso, audita la aprobación y sigue', async () => {
  codigo.consumirCodigo.mockReturnValue('contrato anual');
  const next = jest.fn();
  await exigirAprobacion('centro')(reqCentro('60000000', '123456'), res(), next);
  expect(codigo.consumirCodigo).toHaveBeenCalledWith(1, 'aprobar:centro:3:60000000', '123456');
  expect(auditar).toHaveBeenCalledWith(expect.objectContaining({ accion: 'APROBAR', entidad: 'centro_costos', transaction: 't' }));
  expect(next).toHaveBeenCalled();
});

test('código inválido: responde el error, no audita y no guarda', async () => {
  codigo.consumirCodigo.mockImplementation(() => {
    const e = new Error('código incorrecto'); e.code = 'CODIGO_INVALIDO'; e.httpStatus = 400; throw e;
  });
  const next = jest.fn();
  const r = res();
  await exigirAprobacion('centro')(reqCentro('60000000', '000000'), r, next);
  expect(next).not.toHaveBeenCalled();
  expect(r.status).toHaveBeenCalledWith(400);
  expect(auditar).not.toHaveBeenCalled();
});

test('cliente nuevo sobre el tope: pide aprobación; hasta el tope pasa', async () => {
  const r = res();
  await exigirAprobacion('cliente_nuevo')(reqCliente('70000000'), r, jest.fn());
  expect(r.json.mock.calls[0][0].error.details).toMatchObject({ tipo: 'cliente_nuevo', cliente_id: null, precio: 70000000 });
  const next = jest.fn();
  await exigirAprobacion('cliente_nuevo')(reqCliente('9000000'), res(), next);
  expect(next).toHaveBeenCalled();
});

test('editar cliente: solo pide aprobación si la facturación CAMBIA a un monto sobre el tope', async () => {
  Cliente.findById.mockResolvedValue({ id: 5, valor_factura: 60000000 });
  const sinCambio = jest.fn();
  await exigirAprobacion('cliente')(reqCliente('60000000', 5), res(), sinCambio);
  expect(sinCambio).toHaveBeenCalled();

  const r = res();
  await exigirAprobacion('cliente')(reqCliente('80000000', 5), r, jest.fn());
  expect(r.status).toHaveBeenCalledWith(409);
  expect(r.json.mock.calls[0][0].error.details).toMatchObject({ tipo: 'cliente', cliente_id: 5, precio: 80000000 });

  const baja = jest.fn();
  await exigirAprobacion('cliente')(reqCliente('10000000', 5), res(), baja);
  expect(baja).toHaveBeenCalled();
});

test('pedir código: valida tipo, monto y motivo, y envía con la misma clave que se consume', async () => {
  Cliente.findById.mockResolvedValue({ id: 3, representante: 'Puerto Arica' });
  dobleFirma.emitirCodigoAprobacion.mockResolvedValue({ correo: 'otro administrador…' });
  await pedirCodigo({ id: 1, nombre: 'Bastián' }, { tipo: 'centro', cliente_id: 3, precio: 60000000, motivo: 'contrato anual' });
  expect(dobleFirma.emitirCodigoAprobacion).toHaveBeenCalledWith(
    { id: 1, nombre: 'Bastián' },
    expect.objectContaining({ clave: 'aprobar:centro:3:60000000', descripcion: expect.stringContaining('Puerto Arica') }),
    'contrato anual'
  );
  await pedirCodigo({ id: 1 }, { tipo: 'cliente_nuevo', precio: 70000000, motivo: 'contrato anual' });
  expect(dobleFirma.emitirCodigoAprobacion.mock.calls[1][1].clave).toBe('aprobar:cliente_nuevo:0:70000000');

  await expect(pedirCodigo({ id: 1 }, { tipo: 'otro', precio: 60000000, motivo: 'contrato anual' })).rejects.toMatchObject({ code: 'TIPO_INVALIDO' });
  await expect(pedirCodigo({ id: 1 }, { tipo: 'centro', cliente_id: 3, precio: 1000, motivo: 'contrato anual' }))
    .rejects.toMatchObject({ code: 'NO_REQUIERE_DOBLE_FIRMA' });
  await expect(pedirCodigo({ id: 1 }, { tipo: 'centro', cliente_id: 3, precio: 60000000, motivo: 'x' }))
    .rejects.toMatchObject({ code: 'MOTIVO_REQUERIDO' });
});
