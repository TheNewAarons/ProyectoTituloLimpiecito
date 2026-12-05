import { Injectable } from '@angular/core';
import { HttpClient, HttpHeaders, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import { LoginService } from '../login/login.service';
import { RespuestaBodega } from '../../model/solicitud-bodega';

// RF-BOD-03 (pedido del dueño): historial y resumen de órdenes de compra por mes y proveedor.
export interface OrdenHistorial {
  id: number;
  periodo: string;
  created_at: string;
  enviada_at: string | null;
  estado: string;
  proveedor_id: number;
  proveedor: string | null;
  monto: number;
  monto_recibido: number;
  sin_precio: boolean;
  unidades: number;
  unidades_recibidas: number;
  items?: ItemOrdenHistorial[]; // solo con detalle (PDF)
}

export interface ItemOrdenHistorial {
  producto_id: number;
  producto: string | null;
  cantidad: number;
  cantidad_recibida: number;
  costo_unitario: number | null;
  subtotal: number | null;
}

export interface GastoProveedor {
  proveedor_id: number;
  proveedor: string | null;
  monto: number;
  ordenes: number;
}

export interface HistorialOrdenes {
  ordenes: OrdenHistorial[];
  resumen: {
    total_comprado: number;
    total_recibido: number;
    ordenes: number;
    ordenes_compradas: number;
    por_recibir: number;
    borradores: number;
    sin_precio: number;
    por_proveedor: GastoProveedor[];
  };
  proveedores: { id: number, nombre: string }[];
}

// PDF de una orden puntual.
export interface DocumentoOrden {
  empresa: { nombre: string, rut: string };
  id: number;
  estado: string;
  created_at: string;
  enviada_at: string | null;
  proveedor: { nombre: string, rut: string, email: string, telefono: string, contacto: string } | null;
  items: ItemOrdenHistorial[];
  monto: number;
  monto_recibido: number;
  sin_precio: boolean;
  unidades: number;
  unidades_recibidas: number;
}

export interface FiltrosHistorial {
  desde: string;
  hasta: string;
  proveedorId: number | null;
  estado: string;
}

@Injectable({
  providedIn: 'root'
})
export class OrdenesHistorialService {
  private url = environment.url + '/api/v1/bodega/ordenes-compra/historial';

  constructor(private http: HttpClient, private loginService: LoginService) {}

  obtener(f: FiltrosHistorial, detalle: boolean = false): Observable<RespuestaBodega<HistorialOrdenes>> {
    let params = new HttpParams().set('desde', f.desde).set('hasta', f.hasta);
    if (detalle) { params = params.set('detalle', '1'); }
    if (f.proveedorId) { params = params.set('proveedor_id', String(f.proveedorId)); }
    if (f.estado) { params = params.set('estado', f.estado); }
    const headers = new HttpHeaders({ 'x-access-token': this.loginService.getToken() || '' });
    return this.http.get<RespuestaBodega<HistorialOrdenes>>(this.url, { headers: headers, params: params });
  }

  documento(id: number): Observable<RespuestaBodega<DocumentoOrden>> {
    const headers = new HttpHeaders({ 'x-access-token': this.loginService.getToken() || '' });
    return this.http.get<RespuestaBodega<DocumentoOrden>>(environment.url + '/api/v1/bodega/ordenes-compra/' + id + '/documento', { headers: headers });
  }
}
