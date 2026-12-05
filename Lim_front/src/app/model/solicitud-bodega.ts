// MODELOS E INTERFACES DE SOLICITUDES DE BODEGA (RF-BOD-01). Contrato: /api/v1/bodega (Docs/bodega-solicitudes.md)

export type EstadoSolicitud = 'PENDIENTE' | 'PARCIAL' | 'LISTA_ENTREGA' | 'EN_TRANSITO' | 'ENTREGADA' | 'ANULADA';

// Opciones del filtro: "En proceso" agrupa PARCIAL y LISTA_ENTREGA (Jira SCRUM-8)
export const FILTROS_ESTADO: { valor: string, nombre: string }[] = [
  { valor: '', nombre: 'Todas' },
  { valor: 'PENDIENTE', nombre: 'Por aprobar' },
  { valor: 'PARCIAL,LISTA_ENTREGA', nombre: 'En proceso' },
  { valor: 'EN_TRANSITO', nombre: 'En tránsito' },
  { valor: 'ENTREGADA', nombre: 'Entregada' },
  { valor: 'ANULADA', nombre: 'Anulada' }
];

export const ETIQUETA_ESTADO: { [estado: string]: string } = {
  PENDIENTE: 'Por aprobar',
  PARCIAL: 'En proceso',
  LISTA_ENTREGA: 'En proceso',
  EN_TRANSITO: 'En tránsito',
  ENTREGADA: 'Entregada',
  ANULADA: 'Anulada'
};

// Clase de badge (Bootstrap) por estado, sin colores nuevos
export const BADGE_ESTADO: { [estado: string]: string } = {
  PENDIENTE: 'badge badge-warning',
  PARCIAL: 'badge badge-info',
  LISTA_ENTREGA: 'badge badge-info',
  EN_TRANSITO: 'badge badge-warning',
  ENTREGADA: 'badge badge-success',
  ANULADA: 'badge badge-danger'
};

// productos.categoria: la solicitud muestra los productos en dos secciones (EPP primero)
export type CategoriaProducto = 'INSUMO' | 'EPP';

export const SECCIONES_CATEGORIA: { valor: CategoriaProducto, nombre: string }[] = [
  { valor: 'EPP', nombre: 'EPP' },
  { valor: 'INSUMO', nombre: 'Insumos' }
];

export interface ProductoSolicitable {
  id: number;
  nombre: string;
  descripcion?: string;
  tipo?: number;
  categoria: CategoriaProducto;
}

export interface CentroPermitido {
  id: number;
  numero_cc: number;
  cliente: string;
}

// D-204: centro asignado a un usuario Supervisor.
export interface CentroAsignado extends CentroPermitido {
  abierto: boolean;
}

export interface ItemSolicitud {
  id: number;
  producto_id: number;
  producto: string;
  categoria: CategoriaProducto;
  cantidad_pedida: number;
  cantidad_asignada?: number;
  cantidad_faltante?: number;
  cantidad_enviada?: number; // RF-BOD-13: solo en solicitudes despachadas
}

// RF-BOD-13: diferencia declarada al confirmar la recepción
export interface IncidenciaEntrega {
  id: number;
  item_id: number;
  producto_id: number;
  producto: string;
  tipo: 'DANADO' | 'NO_LLEGO';
  cantidad: number;
  motivo: string;
  estado: 'PENDIENTE' | 'RESUELTA' | 'RECHAZADA';
  resolucion: string;
  resolucion_motivo: string;
}

export const ETIQUETA_TIPO_INCIDENCIA: { [tipo: string]: string } = {
  DANADO: 'Dañado',
  NO_LLEGO: 'No llegó'
};

export const ETIQUETA_ESTADO_INCIDENCIA: { [estado: string]: string } = {
  PENDIENTE: 'Pendiente',
  RESUELTA: 'Resuelta',
  RECHAZADA: 'Reclamo rechazado'
};

export type ResolucionIncidencia = 'REPONER' | 'SIN_REPOSICION' | 'ENVIAR_DE_BODEGA' | 'DEVOLVER_A_STOCK' | 'RECHAZAR';

export const ETIQUETA_RESOLUCION: { [resolucion: string]: string } = {
  REPONER: 'Reponer',
  SIN_REPOSICION: 'No reponer',
  ENVIAR_DE_BODEGA: 'Seguía en bodega, enviarlo',
  DEVOLVER_A_STOCK: 'Seguía en bodega, devolver a stock',
  RECHAZAR: 'Rechazar reclamo'
};

export interface LineaConfirmacion {
  item_id: number;
  ok: number;
  danado: number;
  no_llego: number;
  motivo?: string;
}

export interface SolicitudBodega {
  id: number;
  estado: EstadoSolicitud;
  etiqueta_estado: string;
  centro_costo: { id: number, numero_cc: number, cliente: string };
  solicitante: { tipo: 'supervisor' | 'usuario', id: number, nombre: string };
  observacion: string;
  created_at: string;
  updated_at: string;
  despachada_at?: string;
  entregada_at: string;
  anulada_at: string;
  total_items: number;
  items?: ItemSolicitud[];
  incidencias?: IncidenciaEntrega[];
}

// Toda solicitud nace PENDIENTE; el admin la aprueba (cruce con stock RF-BOD-02) o la anula. La entrega es RF-BOD-04.
export interface AccionesSolicitud {
  puede_anular: boolean;
  puede_aprobar: boolean;
  puede_confirmar?: boolean;
  puede_resolver?: boolean;
}

export interface NuevaSolicitud {
  centro_costo_id: number;
  items: { producto_id: number, cantidad: number }[];
  observacion?: string;
}

export interface RespuestaBodega<T> {
  ok: true;
  data: T;
  meta: { page?: number, limit?: number, total?: number, acciones?: AccionesSolicitud };
}
