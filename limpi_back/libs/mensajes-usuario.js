/**
 * RNF-API-02 (AUT-059) — Texto que ve el usuario cuando algo falla. Los servicios lanzan mensajes internos
 * ("la liquidacion 12 no esta EN_ESPERA"); aquí se traducen a qué pasó y qué hacer. El original queda en el log
 * y el `code` del error no cambia. Un mensaje que ninguna regla reconoce sale igual, con mayúscula inicial y tildes.
 */
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const DATO_INVALIDO = 'Hay un dato que no es válido. Actualiza la página e intenta de nuevo.';
const SESION = 'Tu sesión ya no es válida. Vuelve a iniciar sesión.';

// La primera regla que calza gana: las específicas van antes que la genérica de datos inválidos.
const REGLAS = [
  // Sesión y permisos
  [/^(credenciales no validas|token inv[aá]lido|falta el token de autenticacion.*)$/i, SESION],
  [/^no tiene permiso para esta accion$/i, 'No tienes permiso para realizar esta acción.'],
  // Caja
  [/caja de (\S+) est[aá] cerrada, reabrir( el mes)? primero$/i, 'La caja de $1 está cerrada. Reábrela para continuar.'],
  [/^no existe caja para el periodo (\S+)$/i, 'No hay una caja creada para $1.'],
  [/^conflicto de concurrencia|cambio (durante|antes de|de estado mientras)/i, 'Otra persona modificó esto al mismo tiempo. Actualiza la página e intenta de nuevo.'],
  // Liquidaciones y facturas
  [/^no existe la liquidacion (\d+)$/, 'La liquidación N° $1 ya no existe. Actualiza la página.'],
  [/^la liquidacion (\d+) no esta cerrada$/, 'La liquidación N° $1 está abierta. Ciérrala antes de pagarla.'],
  [/^la liquidacion (\d+) no esta EN_ESPERA$/, 'La liquidación N° $1 ya fue pagada o anulada. Actualiza la página.'],
  [/^la liquidacion (\d+) no esta PAGADA$/, 'La liquidación N° $1 no está pagada, así que no hay un pago que revertir. Actualiza la página.'],
  [/^el pago historico de la liquidacion/, 'Este pago es anterior al sistema de pagos actual y no se puede revertir.'],
  [/^el egreso del pago de la liquidacion/, 'No se encontró el egreso de este pago, por eso no se puede revertir. Avisa al administrador.'],
  [/^liquido_pagar invalido para la liquidacion (\d+)$/, 'El líquido a pagar de la liquidación N° $1 debe ser mayor a $$0. Revisa sus montos.'],
  [/^el registro \d+ no esta PENDIENTE$/, 'Este registro ya fue pagado o anulado. Actualiza la página.'],
  [/^el registro \d+ no esta PAGADA$/, 'Este registro no está pagado. Actualiza la página.'],
  [/^el registro \d+ ya esta ANULADA$/, 'Este registro ya está anulado. Actualiza la página.'],
  [/^el registro \d+ no tiene fecha_pago/, 'Este registro no tiene fecha de pago. Avisa al administrador.'],
  // Fechas y cantidades
  [/^fecha_pago no puede ser futura/, 'La fecha de pago no puede ser futura.'],
  [/^fecha_pago no puede ser anterior/, 'La fecha de pago no puede ser anterior a la fecha de la liquidación.'],
  [/^fecha_pago invalida/, 'La fecha de pago no es válida.'],
  [/^fecha_hasta debe ser/, 'La fecha de término debe ser igual o posterior a la de inicio.'],
  [/^fecha debe ser YYYY-MM-DD$/, 'La fecha no es válida.'],
  [/formato esperado YYYY-MM/, 'El mes seleccionado no es válido.'],
  [/^cantidad debe ser un entero mayor a 0$/, 'La cantidad debe ser un número entero mayor a 0.'],
  [/^la cantidad debe ser un entero mayor que 0 \((línea \d+)\)$/, 'La cantidad debe ser un número entero mayor a 0 ($1).'],
  [/^motivo invalido$/, 'El motivo ingresado no es válido.'],
  [/^el precio debe ser un entero mayor a 0$/, 'El precio debe ser un monto sin decimales, mayor a $$0.'],
  [/^monto inv[aá]lido/, 'El monto debe ser mayor a $$0 y sin decimales.'],
  [/^costo_unitario debe ser/, 'El costo unitario debe ser un monto sin decimales, igual o mayor a $$0.'],
  [/^stock_minimo debe ser/, 'El stock mínimo debe ser un número.'],
  [/^proveedor_id es obligatorio$/, 'Selecciona un proveedor.'],
  [/^tipo_documento debe ser/, 'El tipo de documento debe ser factura, boleta u otro.'],
  [/^email con formato invalido$/, 'El correo no tiene un formato válido.'],
  // Bodega y PEV
  [/^(la (?:orden|solicitud) no se puede \S+) en estado \S+$/, '$1 en su estado actual. Actualiza la página para ver su estado.'],
  [/^solo se puede pagar una orden enviada o recibida/, 'Solo se puede pagar una orden enviada o recibida. Actualiza la página para ver su estado.'],
  [/^solo se recibe una orden ENVIADA/, 'Solo se puede recibir una orden enviada o recibida en parte. Actualiza la página para ver su estado.'],
  [/^el formato de entrega existe solo desde/, 'El formato de entrega estará disponible cuando la solicitud esté lista para entregar.'],
  [/^solo se entrega una solicitud LISTA_ENTREGA/, 'Esta solicitud no está lista para entregar. Actualiza la página para ver su estado.'],
  [/^solo se confirma una solicitud en tránsito/, 'Solo se puede confirmar una solicitud que está en tránsito. Actualiza la página para ver su estado.'],
  [/^la linea no esta asociada a una asignacion$/, 'Esta tarea no tiene una asignación de trabajador.'],
  // Cualquier otro mensaje con nombres de campos, ids o texto del lector de JSON: no le sirve al usuario
  [/[a-z]_[a-z]|\bids?\b|\bentero|YYYY|^\S+ inv[aá]lid[oa]$|^valor invalido|unexpected (token|end|string)|in JSON at/i, DATO_INVALIDO]
];

const TILDES = {
  liquidacion: 'liquidación', asignacion: 'asignación', linea: 'línea', item: 'ítem', items: 'ítems', accion: 'acción', maximo: 'máximo',
  aun: 'aún', reversion: 'reversión', anulacion: 'anulación', recepcion: 'recepción', observacion: 'observación', resolucion: 'resolución',
  categoria: 'categoría', descripcion: 'descripción', articulo: 'artículo', administracion: 'administración', auditoria: 'auditoría',
  ningun: 'ningún', vacio: 'vacío'
};

/** @param {string} mensaje texto interno del error @returns {string} texto para el usuario */
function mensajeUsuario(mensaje) {
  if (typeof mensaje !== 'string' || !mensaje) return 'No se pudo completar la acción.';
  const regla = REGLAS.find((r) => r[0].test(mensaje));
  const texto = (regla ? mensaje.replace(new RegExp('^.*?(?:' + regla[0].source + ').*$', regla[0].flags + 's'), regla[1]) : mensaje)
    .replace(/\b(\d{4})-(0[1-9]|1[0-2])\b(?!-\d)/g, (_, anio, mes) => MESES[Number(mes) - 1] + ' ' + anio)
    .replace(/\besta (?=(ya |no )?(cerrad|inactiv|activ|asignad|repetid|vigente|firmad|disponible|configurad|registrad|en )|anulad)/g, 'está ')
    .replace(/\bse envio\b/g, 'se envió')
    .replace(new RegExp('\\b(' + Object.keys(TILDES).join('|') + ')\\b', 'g'), (p) => TILDES[p]);
  return texto.charAt(0).toUpperCase() + texto.slice(1);
}

module.exports = { mensajeUsuario };
