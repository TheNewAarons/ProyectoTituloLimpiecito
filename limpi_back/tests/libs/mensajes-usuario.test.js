const { mensajeUsuario } = require('../../libs/mensajes-usuario');
const AppError = require('../../libs/app-error');
const { manejadorErrores } = require('../../middleware/errores');

describe('mensajes de error para el usuario (RNF-API-02)', () => {
  it.each([
    ['la caja de 2026-11 esta cerrada, reabrir primero', 'La caja de noviembre 2026 está cerrada. Reábrela para continuar.'],
    ['no existe caja para el periodo 2026-01', 'No hay una caja creada para enero 2026.'],
    ['la liquidacion 12 no esta cerrada', 'La liquidación N° 12 está abierta. Ciérrala antes de pagarla.'],
    ['la liquidacion 12 no esta EN_ESPERA', 'La liquidación N° 12 ya fue pagada o anulada. Actualiza la página.'],
    ['liquido_pagar invalido para la liquidacion 12', 'El líquido a pagar de la liquidación N° 12 debe ser mayor a $0. Revisa sus montos.'],
    ['fecha_pago no puede ser futura: 2027-01-01', 'La fecha de pago no puede ser futura.'],
    ['periodo invalido, formato esperado YYYY-MM: x', 'El mes seleccionado no es válido.'],
    ['la orden no se puede enviar en estado RECIBIDA', 'La orden no se puede enviar en su estado actual. Actualiza la página para ver su estado.'],
    ['la cantidad debe ser un entero mayor que 0 (línea 3)', 'La cantidad debe ser un número entero mayor a 0 (línea 3).'],
    ['proveedor_id debe ser un entero o null', 'Hay un dato que no es válido. Actualiza la página e intenta de nuevo.'],
    ['Unexpected token } in JSON at position 4', 'Hay un dato que no es válido. Actualiza la página e intenta de nuevo.']
  ])('%s', (interno, esperado) => expect(mensajeUsuario(interno)).toBe(esperado));

  it('un mensaje sin regla conserva su contenido: solo mayúscula inicial y tildes', () => {
    expect(mensajeUsuario('el proveedor esta inactivo')).toBe('El proveedor está inactivo');
    expect(mensajeUsuario('La reserva no existe.')).toBe('La reserva no existe.');
    expect(mensajeUsuario('no hay stock suficiente de Cloro: disponible 2')).toBe('No hay stock suficiente de Cloro: disponible 2');
  });

  it('sin mensaje devuelve un texto genérico', () => {
    expect(mensajeUsuario(undefined)).toBe('No se pudo completar la acción.');
  });

  it('el manejador central traduce el texto, conserva code/estado/details y deja el original en el log', () => {
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});
    const res = { status: jest.fn().mockReturnThis(), json: jest.fn().mockReturnThis() };
    manejadorErrores(new AppError('MES_CERRADO', 'la caja de 2026-02 esta cerrada, reabrir primero', 409, { periodo: '2026-02' }), { method: 'GET', originalUrl: '/x' }, res, () => {});
    expect(res.status).toHaveBeenCalledWith(409);
    expect(res.json.mock.calls[0][0].error).toMatchObject({
      code: 'MES_CERRADO', message: 'La caja de febrero 2026 está cerrada. Reábrela para continuar.', details: { periodo: '2026-02' }
    });
    expect(log.mock.calls[0].join(' ')).toContain('la caja de 2026-02 esta cerrada');
    log.mockRestore();
  });
});
