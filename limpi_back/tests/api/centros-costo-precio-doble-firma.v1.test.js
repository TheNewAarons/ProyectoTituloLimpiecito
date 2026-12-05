/** Doble firma en el endpoint: sobre el tope, pedir código pasa por la aprobación de otro administrador. */
jest.mock('../../services/centro-costo/codigo-reapertura', () => ({ emitirCodigo: jest.fn(), consumirCodigo: jest.fn() }));
jest.mock('../../services/caja/precio-centro', () => ({
  validarPrecio: jest.fn(Number),
  verificarPrecioEditable: jest.fn(),
  editarPrecioCentro: jest.fn()
}));
jest.mock('../../services/caja/doble-firma-precio', () => ({
  requiereDobleFirma: jest.fn((p) => p > 50000000),
  emitirCodigoAprobacion: jest.fn()
}));
jest.mock('../../modelos/sistema_base/Usuario', () => ({ findById: jest.fn() }));

const codigo = require('../../services/centro-costo/codigo-reapertura');
const servicio = require('../../services/caja/precio-centro');
const dobleFirma = require('../../services/caja/doble-firma-precio');
const Usuario = require('../../modelos/sistema_base/Usuario');
const { pedirCodigo } = require('../../api/v1/centros-costo/precio');

const req = (body) => ({ params: { id: '7' }, body: body, usuario: { id: 1, contexto: 'usuarios', rol_nombre: 'Administrador' }, ip: '::1' });

beforeEach(() => {
  jest.clearAllMocks();
  servicio.verificarPrecioEditable.mockResolvedValue({ numero_cc: 12, precio_servicio: 500000 });
  Usuario.findById.mockResolvedValue({ nombre: 'Bastián', correo: 'b@limpiecito.cl' });
});

test('sobre el tope: el código va a los otros administradores (misma clave) y no al solicitante', async () => {
  dobleFirma.emitirCodigoAprobacion.mockResolvedValue({ correo: 'otro administrador…', doble_firma: true });
  const res = { json: jest.fn() };
  await pedirCodigo(req({ precio: 80000000, motivo: 'renegociado' }), res);
  expect(dobleFirma.emitirCodigoAprobacion).toHaveBeenCalledWith(
    { id: 1, nombre: 'Bastián' },
    { clave: 'precio:7:80000000', descripcion: 'del centro de costo N° 12 de $500.000 a $80.000.000' },
    'renegociado'
  );
  expect(codigo.emitirCodigo).not.toHaveBeenCalled();
  expect(res.json).toHaveBeenCalledWith({ ok: true, data: { correo: 'otro administrador…', doble_firma: true }, meta: {} });
});

test('hasta el tope: sigue el flujo normal (código al propio administrador)', async () => {
  codigo.emitirCodigo.mockResolvedValue({ correo: 'b***@limpiecito.cl' });
  await pedirCodigo(req({ precio: 50000000, motivo: 'renegociado' }), { json: jest.fn() });
  expect(codigo.emitirCodigo).toHaveBeenCalled();
  expect(dobleFirma.emitirCodigoAprobacion).not.toHaveBeenCalled();
});
