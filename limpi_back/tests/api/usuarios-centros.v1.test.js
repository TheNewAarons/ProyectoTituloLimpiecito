/** RF-BOD-01 / D-204 — /api/v1/usuarios/:id/centros-costo con modelos simulados (sin BD). */
const express = require('express');
const jwt = require('jsonwebtoken');
const request = require('supertest');

jest.mock('../../database/database', () => ({
  sequelize: { transaction: jest.fn(async (fn) => fn({ LOCK: { UPDATE: 'UPDATE' } })), define: jest.fn(() => ({})) }
}));
// auth-bodega va real (un mock ocultó que no exportaba esRolSupervisor); solo se simulan sus modelos.
jest.mock('../../modelos/sistema_base/Trabajadore', () => ({}));
jest.mock('../../modelos/sistema_intranet/acceso_laboral', () => ({}));
jest.mock('../../services/auditoria', () => ({ auditar: jest.fn(async () => ({})) }));
jest.mock('../../modelos/sistema_base/Role', () => ({ findById: jest.fn(async (id) => ({ nombre: id === 1 ? 'Administrador' : 'Supervisor' })) }));
jest.mock('../../modelos/sistema_base/Usuario', () => ({ findById: jest.fn(async (id) => ({ id: id, roleId: id === 110 ? 3 : 1 })) }));
jest.mock('../../modelos/sistema_base/Centro_costo', () => ({ findAll: jest.fn() }));
jest.mock('../../modelos/sistema_base/Cliente', () => ({ findAll: jest.fn(async () => []) }));
jest.mock('../../modelos/sistema_base/Usuario_centro_costo', () => ({ findAll: jest.fn(), bulkCreate: jest.fn(), destroy: jest.fn() }));

const Centro = require('../../modelos/sistema_base/Centro_costo');
const UsuarioCentro = require('../../modelos/sistema_base/Usuario_centro_costo');

process.env.SECRET_KEY = 'prueba';
const app = express();
app.use(express.json());
app.use('/u', require('../../api/v1/usuarios/routes'));
app.use(require('../../middleware/errores').manejadorErrores);

const token = (roleId) => jwt.sign({ id: 1, roleId: roleId }, 'prueba');
const guardar = (usuarioId, ids, roleId) => request(app).put('/u/' + usuarioId + '/centros-costo')
  .set('x-access-token', token(roleId || 1)).send({ centro_costo_ids: ids });

beforeEach(() => {
  jest.clearAllMocks();
  UsuarioCentro.findAll.mockImplementation(async () => [{ centro_costo_id: 10 }]);
  Centro.findAll.mockImplementation(async (o) => (o.where.estado === 1 ? [{ id: 11 }] : []));
});

it('agrega los nuevos y quita los que ya no vienen', async () => {
  await guardar(110, [11]).expect(200);
  expect(UsuarioCentro.bulkCreate.mock.calls[0][0]).toEqual([{ usuario_id: 110, centro_costo_id: 11 }]);
  expect(UsuarioCentro.destroy).toHaveBeenCalled();
});

it('rechaza centros cerrados o inexistentes, usuarios no supervisor, entradas inválidas y roles sin permiso', async () => {
  expect((await guardar(110, [10, 12, 13]).expect(400)).body.error.code).toBe('CENTRO_NO_DISPONIBLE');
  expect((await guardar(5, [11]).expect(400)).body.error.code).toBe('USUARIO_NO_SUPERVISOR');
  await guardar(110, ['11']).expect(400);
  await guardar(110, [11], 3).expect(403);
  expect(UsuarioCentro.bulkCreate).not.toHaveBeenCalled();
});
