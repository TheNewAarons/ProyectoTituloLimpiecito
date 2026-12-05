/** AUT-043: cambiar el precio pide código por correo y el código queda ligado al precio pedido. */
jest.mock('../../services/centro-costo/codigo-reapertura', () => ({ emitirCodigo: jest.fn(), consumirCodigo: jest.fn() }));
jest.mock('../../services/caja/precio-centro', () => ({
  validarPrecio: jest.fn(Number),
  verificarPrecioEditable: jest.fn(),
  editarPrecioCentro: jest.fn()
}));
jest.mock('../../modelos/sistema_base/Usuario', () => ({ findById: jest.fn() }));

const codigo = require('../../services/centro-costo/codigo-reapertura');
const servicio = require('../../services/caja/precio-centro');
const Usuario = require('../../modelos/sistema_base/Usuario');
const { pedirCodigo, confirmar } = require('../../api/v1/centros-costo/precio');

const res = () => ({ json: jest.fn() });
const req = (body) => ({ params: { id: '7' }, body: body, usuario: { id: 1, contexto: 'usuarios', rol_nombre: 'Administrador' }, ip: '::1' });

beforeEach(() => jest.clearAllMocks());

test('pedir código: valida, describe el cambio con montos y liga la clave al precio', async () => {
  servicio.verificarPrecioEditable.mockResolvedValue({ numero_cc: 12, precio_servicio: 500000 });
  Usuario.findById.mockResolvedValue({ nombre: 'Admin', correo: 'a@b.cl' });
  codigo.emitirCodigo.mockResolvedValue({ correo: 'a***@b.cl' });
  await pedirCodigo(req({ precio: 600000, motivo: 'renegociado' }), res());
  expect(codigo.emitirCodigo).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
    clave: 'precio:7:600000', descripcion: 'del centro de costo N° 12 de $500.000 a $600.000', accion: 'cambiar el precio'
  }), 'renegociado');
  expect(servicio.editarPrecioCentro).not.toHaveBeenCalled();
});

test('pedir código sin motivo: 400 y no envía nada', async () => {
  await expect(pedirCodigo(req({ precio: 600000, motivo: 'x' }), res())).rejects.toMatchObject({ code: 'MOTIVO_REQUERIDO' });
  expect(codigo.emitirCodigo).not.toHaveBeenCalled();
});

test('confirmar: consume el código del mismo precio y cambia con el motivo del correo', async () => {
  codigo.consumirCodigo.mockReturnValue('renegociado');
  servicio.editarPrecioCentro.mockResolvedValue({ precio: 600000 });
  await confirmar(req({ precio: 600000, codigo: '123456' }), res());
  expect(codigo.consumirCodigo).toHaveBeenCalledWith(1, 'precio:7:600000', '123456');
  expect(servicio.editarPrecioCentro).toHaveBeenCalledWith(7, 600000, expect.objectContaining({
    motivo: 'renegociado [confirmado con código por correo]'
  }));
});

test('confirmar con código inválido: no cambia el precio', async () => {
  codigo.consumirCodigo.mockImplementation(() => { const e = new Error('x'); e.code = 'CODIGO_INVALIDO'; throw e; });
  await expect(confirmar(req({ precio: 999999, codigo: '123456' }), res())).rejects.toMatchObject({ code: 'CODIGO_INVALIDO' });
  expect(servicio.editarPrecioCentro).not.toHaveBeenCalled();
});

test('un rol que no es Administrador recibe 403 en ambos pasos', async () => {
  const supervisor = Object.assign(req({ precio: 600000, motivo: 'renegociado', codigo: '123456' }), { usuario: { id: 2, rol_nombre: 'Supervisor' } });
  await expect(pedirCodigo(supervisor, res())).rejects.toMatchObject({ code: 'FORBIDDEN' });
  await expect(confirmar(supervisor, res())).rejects.toMatchObject({ code: 'FORBIDDEN' });
  expect(codigo.emitirCodigo).not.toHaveBeenCalled();
  expect(codigo.consumirCodigo).not.toHaveBeenCalled();
});
