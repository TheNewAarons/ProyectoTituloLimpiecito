import { Injectable } from '@angular/core';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import { LoginService } from '../login/login.service';
import { RespuestaBodega } from '../../model/solicitud-bodega';
import { ProductoModelo, ProductoTalla } from '../../model/producto-modelo';

export interface DatosTalla {
  talla: string;
  stock: number;
  precio: number;
}

export interface DatosModelo {
  nombre: string;
  descripcion?: string;
  categoria?: string;
}

// ARTÍCULOS CON TALLAS (RF-BOD-10) — /api/v1/bodega/producto-modelos
@Injectable({
  providedIn: 'root'
})
export class ProductoModeloService {
  private url: string;

  constructor(private http: HttpClient, private loginService: LoginService) {
    this.url = environment.url + '/api/v1/bodega';
  }

  private opciones(): { headers: HttpHeaders } {
    return { headers: new HttpHeaders({ 'x-access-token': this.loginService.getToken() || '' }) };
  }

  listar(): Observable<RespuestaBodega<ProductoModelo[]>> {
    return this.http.get<RespuestaBodega<ProductoModelo[]>>(this.url + '/producto-modelos', this.opciones());
  }

  obtener(id: number): Observable<RespuestaBodega<ProductoModelo>> {
    return this.http.get<RespuestaBodega<ProductoModelo>>(this.url + '/producto-modelos/' + id, this.opciones());
  }

  crear(datos: DatosModelo & { tallas: DatosTalla[], proveedor_id?: number }): Observable<RespuestaBodega<ProductoModelo>> {
    return this.http.post<RespuestaBodega<ProductoModelo>>(this.url + '/producto-modelos', datos, this.opciones());
  }

  agrupar(datos: DatosModelo & {
    productos: { producto_id: number, talla: string, stock?: number }[], nuevas?: DatosTalla[], proveedor_id?: number
  }): Observable<RespuestaBodega<ProductoModelo>> {
    return this.http.post<RespuestaBodega<ProductoModelo>>(this.url + '/producto-modelos/agrupar', datos, this.opciones());
  }

  editar(id: number, datos: DatosModelo): Observable<RespuestaBodega<ProductoModelo>> {
    return this.http.patch<RespuestaBodega<ProductoModelo>>(this.url + '/producto-modelos/' + id, datos, this.opciones());
  }

  agregarTalla(id: number, datos: DatosTalla & { proveedor_id?: number }): Observable<RespuestaBodega<ProductoTalla>> {
    return this.http.post<RespuestaBodega<ProductoTalla>>(this.url + '/producto-modelos/' + id + '/tallas', datos, this.opciones());
  }

  // Saca la talla del artículo; el producto no se borra.
  quitarTalla(id: number, productoId: number): Observable<RespuestaBodega<ProductoTalla>> {
    return this.http.delete<RespuestaBodega<ProductoTalla>>(this.url + '/producto-modelos/' + id + '/tallas/' + productoId, this.opciones());
  }

  editarPrecio(productoId: number, precio: number): Observable<RespuestaBodega<ProductoTalla>> {
    return this.http.put<RespuestaBodega<ProductoTalla>>(this.url + '/productos/' + productoId, { precio: precio }, this.opciones());
  }
}
