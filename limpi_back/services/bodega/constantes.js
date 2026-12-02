// RF-BOD-01 — Constantes de bodega. Estados según la spec §7; la UI agrupa PARCIAL y LISTA_ENTREGA como "En proceso".
const { ROL_ADMIN_NOMBRES, ROL_OPERACIONES_NOMBRES } = require('../constantes');

const ESTADOS_SOLICITUD = {
  PENDIENTE: 'PENDIENTE',
  PARCIAL: 'PARCIAL',
  LISTA_ENTREGA: 'LISTA_ENTREGA',
  ENTREGADA: 'ENTREGADA',
  ANULADA: 'ANULADA'
};

// RF-BOD-02: movimientos_bodega.tipo (VARCHAR validado aquí, D-052).
const TIPOS_MOVIMIENTO = {
  ENTRADA_COMPRA: 'ENTRADA_COMPRA',
  SALIDA_SOLICITUD: 'SALIDA_SOLICITUD',
  AJUSTE: 'AJUSTE',
  REVERSA: 'REVERSA',
  // RF-BOD-06: punto de partida del kardex valorizado y entradas sin orden de compra (stock rápido)
  SALDO_INICIAL: 'SALDO_INICIAL',
  ENTRADA_MANUAL: 'ENTRADA_MANUAL'
};

// productos.categoria (VARCHAR validado aquí); separa las secciones de la solicitud.
const CATEGORIAS_PRODUCTO = ['INSUMO', 'EPP'];

module.exports = {
  ESTADOS_SOLICITUD,
  TIPOS_MOVIMIENTO,
  CATEGORIAS_PRODUCTO,
  // Etiqueta para la UI (Jira SCRUM-8: Pendiente / En proceso / Entregada).
  ETIQUETA_ESTADO: {
    PENDIENTE: 'Por aprobar',
    PARCIAL: 'En proceso',
    LISTA_ENTREGA: 'En proceso',
    ENTREGADA: 'Entregada',
    ANULADA: 'Anulada'
  },
  // accesos_laborales.tipo: 0 = Trabajador General, 1 = Trabajador y Supervisor (ver-trabajador.component.ts).
  TIPO_ACCESO_SUPERVISOR: 1,
  // Producto activo (productos.estado).
  PRODUCTO_ACTIVO: 1,
  CENTRO_ABIERTO: 1,
  // Admin/Dueño + Subjefe de Operaciones (spec §2.3).
  ROL_BODEGA_ADMIN_NOMBRES: ROL_ADMIN_NOMBRES.concat(ROL_OPERACIONES_NOMBRES)
};
