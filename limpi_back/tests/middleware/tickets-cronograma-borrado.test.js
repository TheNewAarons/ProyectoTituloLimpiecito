/**
 * RF-PEV-03 — los DELETE legacy de cronograma se cortan ANTES de borrar nada si hay tickets (FK RESTRICT).
 */
jest.mock('../../modelos/apartado_cronograma/cronogramaTicket', () => ({ count: jest.fn() }));
jest.mock('../../modelos/apartado_cronograma/Linea_cronograma', () => ({ findAll: jest.fn() }));
const express = require('express');
const request = require('supertest');
const Ticket = require('../../modelos/apartado_cronograma/cronogramaTicket');
const Linea = require('../../modelos/apartado_cronograma/Linea_cronograma');

const app = express();
const legacy = jest.fn((req, res) => res.json({ filas: 1 }));
app.use('/cronograma', require('../../middleware/tickets-cronograma-borrado'));
app.delete('/cronograma/*', legacy);

beforeEach(() => { legacy.mockClear(); Ticket.count.mockReset(); Linea.findAll.mockReset(); });

test('quitar una tarea con tickets: responde el aviso y no llega al borrado legacy', async () => {
  Ticket.count.mockResolvedValue(2);
  const r = await request(app).delete('/cronograma/eliminar-linea-cronograma/703/115/111/53');
  expect(r.body).toEqual({ error: true, mensaje: expect.stringContaining('tickets') });
  expect(Ticket.count).toHaveBeenCalledWith({ where: { linea_cronograma_id: 703 } });
  expect(legacy).not.toHaveBeenCalled();
});

test('sin tickets el borrado legacy sigue igual', async () => {
  Ticket.count.mockResolvedValue(0);
  const r = await request(app).delete('/cronograma/eliminar-linea-cronograma/703/115/111/53');
  expect(r.body).toEqual({ filas: 1 });
  Linea.findAll.mockResolvedValue([]);
  await request(app).delete('/cronograma/eliminar-cronograma/111');
  expect(legacy).toHaveBeenCalledTimes(2);
});

test('eliminar un cronograma con tickets en alguna línea queda bloqueado', async () => {
  Linea.findAll.mockResolvedValue([{ id: 703 }, { id: 704 }]);
  Ticket.count.mockResolvedValue(1);
  const r = await request(app).delete('/cronograma/eliminar-cronograma/111');
  expect(r.body.error).toBe(true);
  expect(Ticket.count).toHaveBeenCalledWith({ where: { linea_cronograma_id: [703, 704] } });
  expect(legacy).not.toHaveBeenCalled();
});
