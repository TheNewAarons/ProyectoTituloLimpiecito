import { Injectable } from '@angular/core';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import { LoginService } from '../login/login.service';
import { RespuestaBodega } from '../../model/solicitud-bodega';

// RF-BOD-03 (pedido de Aarón): agregar productos a una orden de compra en borrador.
export interface ItemAgregarOc {
  producto_id: number;
  cantidad: number;
  costo_unitario: number | null;
}

@Injectable({
  providedIn: 'root'
})
export class OrdenBorradorService {
  private url = environment.url + '/api/v1/bodega/ordenes-compra/';

  constructor(private http: HttpClient, private loginService: LoginService) {}

  private cabeceras(): HttpHeaders {
    return new HttpHeaders({ 'x-access-token': this.loginService.getToken() || '' });
  }

  // GET /ordenes-compra/:id trae proveedor_id (el detalle de recepción solo trae el nombre).
  obtener(id: number): Observable<RespuestaBodega<{ id: number, estado: string, proveedor_id: number }>> {
    return this.http.get<RespuestaBodega<{ id: number, estado: string, proveedor_id: number }>>(this.url + id, { headers: this.cabeceras() });
  }

  agregar(id: number, items: ItemAgregarOc[]): Observable<RespuestaBodega<any>> {
    return this.http.post<RespuestaBodega<any>>(this.url + id + '/items', { items: items }, { headers: this.cabeceras() });
  }
}
