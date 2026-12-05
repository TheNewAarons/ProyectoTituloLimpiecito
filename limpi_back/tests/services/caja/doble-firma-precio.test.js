/** Doble firma: sobre el tope, el código del cambio de precio va a los OTROS administradores, nunca al que lo pide. */
jest.mock('../../../services/centro-costo/codigo-reapertura', () => ({ emitirCodigo: jest.fn() }));
jest.mock('../../../modelos/sistema_base/Role', () => ({ findAll: jest.fn() }));
jest.mock('../../../modelos/sistema_base/Usuario', () => ({ findAll: jest.fn() }));

const { Op } = require('sequelize');
const codigo = require('../../../services/centro-costo/codigo-reapertura');
const Role = require('../../../modelos/sistema_base/Role');
const Usuario = require('../../../modelos/sistema_base/Usuario');
const dobleFirma = require('../../../services/caja/doble-firma-precio');

const objetivo = { clave: 'precio:7:80000000', descripcion: 'del centro de costo N° 12 de $500.000 a $80.000.000' };

beforeEach(() => {
  jest.clearAllMocks();
  delete process.env.PRECIO_TOPE_DOBLE_FIRMA;
});

test('el tope por defecto es $50.000.000 (igual no exige, sobre sí) y se puede ajustar por variable de entorno', () => {
  expect(dobleFirma.requiereDobleFirma(50000000)).toBe(false);
  expect(dobleFirma.requiereDobleFirma(50000001)).toBe(true);
  process.env.PRECIO_TOPE_DOBLE_FIRMA = '10000000';
  expect(dobleFirma.requiereDobleFirma(20000000)).toBe(true);
  process.env.PRECIO_TOPE_DOBLE_FIRMA = 'basura';
  expect(dobleFirma.tope()).toBe(50000000);
});

test('envía el código a los otros administradores activos, con la misma clave del precio, y no al solicitante', async () => {
  Role.findAll.mockResolvedValue([{ id: 1 }]);
  Usuario.findAll.mockResolvedValue([
    { id: 2, nombre: 'Juan', apellido: 'Pérez', correo: 'juan@limpiecito.cl' },
    { id: 3, nombre: 'María', apellido: null, correo: 'maria@limpiecito.cl' },
    { id: 4, nombre: 'Sin', apellido: 'Correo', correo: '' }
  ]);
  codigo.emitirCodigo.mockResolvedValue({ correo: 'x', vigencia_segundos: 600 });

  const r = await dobleFirma.emitirCodigoAprobacion({ id: 1, nombre: 'Bastián' }, objetivo, 'renegociado');

  const where = Usuario.findAll.mock.calls[0][0].where;
  expect(where.id[Op.ne]).toBe(1);
  expect(where.estado).toBe(1);
  const [destino, obj, motivo] = codigo.emitirCodigo.mock.calls[0];
  expect(destino).toMatchObject({ id: 1, correo: 'juan@limpiecito.cl,maria@limpiecito.cl' });
  expect(obj.clave).toBe('precio:7:80000000');
  expect(obj.descripcion).toContain('lo pide Bastián');
  expect(motivo).toBe('renegociado [doble firma: código enviado a Juan Pérez, María]');
  expect(r).toMatchObject({ doble_firma: true, aprobadores: ['Juan Pérez', 'María'], tope: 50000000, vigencia_segundos: 600 });
  expect(r.correo).toContain('Juan Pérez (j***@limpiecito.cl) o María (m***@limpiecito.cl)');
  expect(r.correo).not.toContain('juan@');
});

test('sin otro administrador con correo: 409 SIN_APROBADOR y no envía nada', async () => {
  Role.findAll.mockResolvedValue([{ id: 1 }]);
  Usuario.findAll.mockResolvedValue([{ id: 4, nombre: 'Sin', correo: null }]);
  await expect(dobleFirma.emitirCodigoAprobacion({ id: 1, nombre: 'Bastián' }, objetivo, 'renegociado'))
    .rejects.toMatchObject({ code: 'SIN_APROBADOR' });
  expect(codigo.emitirCodigo).not.toHaveBeenCalled();
});
