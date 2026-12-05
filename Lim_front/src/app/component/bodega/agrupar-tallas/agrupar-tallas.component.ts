import { Component, EventEmitter, Input, OnDestroy, Output } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { Subscription } from 'rxjs';
import swal from 'sweetalert2';

import { ProductoModeloService } from '../../../services/producto/producto-modelo.service';
import { AlertasService } from '../../../services/alertas/alertas.service';
import { LoginService } from '../../../services/login/login.service';
import { ProductoTalla } from '../../../model/producto-modelo';
import { filtrarProductos } from '../producto/filtrar-productos';
import { mostrarErrorBodega } from '../../solicitudes-bodega/solicitudes-bodega.errores';

declare const $: any;

// RF-BOD-10: convierte productos existentes en tallas de un artículo (conservan id, stock e historial)
@Component({
  selector: 'app-agrupar-tallas',
  templateUrl: './agrupar-tallas.component.html'
})
export class AgruparTallasComponent implements OnDestroy {
  @Input() productos: ProductoTalla[] = []; // activos y sin artículo
  @Output() agrupado = new EventEmitter<void>();

  nombre = '';
  busqueda = '';
  seleccion: { [id: number]: string } = {}; // id del producto -> talla
  enviando = false;

  private peticion: Subscription;

  constructor(
    private modeloService: ProductoModeloService,
    private alertas: AlertasService,
    private loginService: LoginService
  ) {}

  ngOnDestroy(): void {
    if (this.peticion) { this.peticion.unsubscribe(); }
  }

  get filtrados(): ProductoTalla[] {
    return filtrarProductos(this.productos, this.busqueda, '') as ProductoTalla[];
  }

  get elegidos(): ProductoTalla[] {
    return (this.productos || []).filter((p) => this.estaElegido(p.id));
  }

  get puedeAgrupar(): boolean {
    const elegidos = this.elegidos;
    return !this.enviando && !!this.nombre.trim() && !!elegidos.length && elegidos.every((p) => !!this.seleccion[p.id].trim());
  }

  estaElegido(id: number): boolean {
    return this.seleccion[id] !== undefined;
  }

  marcar(id: number, marcado: boolean): void {
    if (marcado) {
      this.seleccion[id] = '';
    } else {
      delete this.seleccion[id];
    }
  }

  confirmar(): void {
    if (!this.puedeAgrupar) { return; }
    const elegidos = this.elegidos;
    // Elementos con textContent: los nombres son texto del usuario, no HTML
    const lista = document.createElement('ul');
    lista.className = 'text-left';
    elegidos.forEach((p) => {
      const item = document.createElement('li');
      item.textContent = p.nombre + ' → ' + this.nombre.trim() + ' - ' + this.seleccion[p.id].trim();
      lista.appendChild(item);
    });
    swal.fire({
      title: 'Los productos cambiarán de nombre',
      html: lista,
      icon: 'warning',
      showCancelButton: true,
      confirmButtonText: 'Sí, agrupar',
      cancelButtonText: 'Cancelar'
    }).then((resultado) => {
      if (resultado.value) { this.enviar(elegidos); }
    });
  }

  private enviar(elegidos: ProductoTalla[]): void {
    if (this.enviando) { return; }
    this.enviando = true;
    this.peticion = this.modeloService.agrupar({
      nombre: this.nombre,
      productos: elegidos.map((p) => ({ producto_id: p.id, talla: this.seleccion[p.id] }))
    }).subscribe(
      () => {
        this.enviando = false;
        this.nombre = '';
        this.busqueda = '';
        this.seleccion = {};
        $('#agruparModal').modal('hide');
        this.alertas.alertaExitoMsj('Productos agrupados como tallas');
        this.agrupado.emit();
      },
      (error: HttpErrorResponse) => {
        this.enviando = false; // el modal queda abierto con la selección
        mostrarErrorBodega(error, this.alertas, this.loginService);
      }
    );
  }
}
