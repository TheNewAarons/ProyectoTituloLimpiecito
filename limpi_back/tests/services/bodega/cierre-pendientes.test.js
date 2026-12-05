/**
 * RF-BOD-13 — un centro de costo no se cierra con entregas en tránsito ni incidencias pendientes.
 */
jest.mock('../../../database/database', () => ({
  sequelize: { transaction: jest.fn((fn) => fn({ LOCK: { UPDATE: 'UPDATE' } })) }
}));
jest.mock('../../../modelos/sistema_base/Centro_costo', () => ({ findById: jest.fn(), update: jest.fn(async () => [1]) }));
jest.mock('../../../modelos/sistema_base/Caja', () => ({ findById: jest.fn() }));
jest.mock('../../../services/auditoria', () => ({ auditar: jest.fn() }));
jest.mock('../../../services/auditoria/actor', () => ({ actorDeRequest: () => ({ usuario: { id: 1, contexto: 'usuarios' } }) }));
jest.mock('../../../api/apartado_base/centro_costo/logica', () => ({ obtenerCentroCostoIdDB: jest.fn(), editarCentroCostoDB: jest.fn(async () => [1]) }));
jest.mock('../../../modelos/sistema_bodega/Solicitud_bodega', () => ({ findAll: jest.fn() }));
jest.mock('../../../modelos/sistema_bodega/Entrega_incidencia', () => ({ count: jest.fn() }));

const Centro = require('../../../modelos/sistema_base/Centro_costo');
const Solicitud = require('../../../modelos/sistema_bodega/Solicitud_bodega');
const Incidencia = require('../../../modelos/sistema_bodega/Entrega_incidencia');
const logica = require('../../../api/apartado_base/centro_costo/logica');
const { cerrarCentroCostoAuditado } = require('../../../services/centro-costo/cierre');
const controlador = require('../../../api/apartado_base/centro_costo/controlador');

const abierto = { estado: 1, cajaId: 14 };
const escenario = (solicitudes, pendientes) => {
  jest.clearAllMocks();
  Centro.findById.mockResolvedValue(Object.assign({ get: () => Object.assign({}, abierto) }, abierto));
  logica.obtenerCentroCostoIdDB.mockResolvedValue(Object.assign({}, abierto));
  Solicitud.findAll.mockResolvedValue(solicitudes);
  Incidencia.count.mockResolvedValue(pendientes);
};
const actor = { usuario: { id: 1, contexto: 'usuarios' } };
const respuesta = () => {
  const res = { status: jest.fn(() => res), json: jest.fn(() => res), send: jest.fn(() => res) };
  return res;
};
const peticion = (estado) => ({ params: { id: '3' }, body: { centro_costo: JSON.stringify({ estado: estado }) } });

it.each([
  ['una solicitud en tránsito', [{ id: 1, estado: 'EN_TRANSITO' }], 0, { en_transito: 1, incidencias: 0 }],
  ['una incidencia pendiente', [{ id: 1, estado: 'ENTREGADA' }], 2, { en_transito: 0, incidencias: 2 }]
])('con %s: 409 y el centro sigue abierto', async (_, solicitudes, pendientes, details) => {
  escenario(solicitudes, pendientes);
  await expect(cerrarCentroCostoAuditado(3, { estado: 0 }, actor))
    .rejects.toMatchObject({ code: 'CENTRO_CON_ENTREGAS_PENDIENTES', httpStatus: 409, details: details });
  expect(Centro.update).not.toHaveBeenCalled();
});

it('sin pendientes: cierra', async () => {
  escenario([{ id: 1, estado: 'ENTREGADA' }], 0);
  await expect(cerrarCentroCostoAuditado(3, { estado: 0 }, actor)).resolves.toEqual([1]);
});

it('centro sin solicitudes: no consulta incidencias y cierra', async () => {
  escenario([], 5);
  await expect(cerrarCentroCostoAuditado(3, { estado: 0 }, actor)).resolves.toEqual([1]);
  expect(Incidencia.count).not.toHaveBeenCalled();
});

it('el controlador de cierre responde 409 con { ok:false, error }', async () => {
  escenario([{ id: 1, estado: 'EN_TRANSITO' }], 0);
  const res = respuesta();
  await controlador.cerrarCentroCosto(peticion(0), res);
  expect(res.status).toHaveBeenCalledWith(409);
  expect(res.json).toHaveBeenCalledWith({ ok: false, error: expect.objectContaining({ code: 'CENTRO_CON_ENTREGAS_PENDIENTES', message: expect.any(String) }) });
});

it('editar no sirve para cerrar saltándose la guarda; editar sin cerrar sigue igual', async () => {
  escenario([{ id: 1, estado: 'EN_TRANSITO' }], 0);
  const res = respuesta();
  await controlador.editarCentroCosto(peticion(0), res);
  expect(res.status).toHaveBeenCalledWith(409);
  expect(logica.editarCentroCostoDB).not.toHaveBeenCalled();
  await controlador.editarCentroCosto(peticion(1), respuesta());
  expect(logica.editarCentroCostoDB).toHaveBeenCalled();
});
