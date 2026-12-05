import { Component, EventEmitter, Input, NgModule, OnChanges, Output, SimpleChanges } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import swal from 'sweetalert2';

import { MaterialModule } from '../../../app.module';
import { BuscadorSimpleModule } from '../../buscador-simple/buscador-simple';
import { RecepcionBodegaService } from '../../../services/recepcion-bodega/recepcion-bodega.service';
import { OrdenBorradorService } from '../../../services/recepcion-bodega/orden-borrador.service';
import { AlertasService } from '../../../services/alertas/alertas.service';
import { LoginService } from '../../../services/login/login.service';
import { ProductoOc } from '../../../model/recepcion-bodega';
import { mostrarErrorBodega } from '../../solicitudes-bodega/solicitudes-bodega.errores';

/**
 * RF-BOD-03 (pedido de Aarón): agregar productos a una orden en borrador desde su detalle.
 * Solo ofrece productos con el proveedor de la orden asignado (la misma regla que valida el backend).
 * Si el producto ya está en la orden, el backend suma la cantidad.
 */
@Component({
  selector: 'app-agregar-producto-borrador',
  templateUrl: './agregar-producto-borrador.component.html',
  styleUrls: ['../../solicitudes-bodega/solicitudes-bodega.css']
})
export class AgregarProductoBorradorComponent implements OnChanges {
  @Input() ordenId: number;
  @Input() hayCambios = false; // cambios de cantidad sin guardar en el borrador (se perderían al recargar)
  @Output() agregado = new EventEmitter<void>();

  proveedorId: number = null;
  productos: ProductoOc[] = [];
  producto: ProductoOc = null;
  cantidad: number = 1;
  costo: number = null;
  enviando = false;

  constructor(
    private recepcionService: RecepcionBodegaService,
    private borradorService: OrdenBorradorService,
    private alertas: AlertasService,
    private loginService: LoginService
  ) {}

  // Solo recarga si cambia la orden (no cuando cambia hayCambios al editar una cantidad).
  ngOnChanges(changes: SimpleChanges): void {
    if (!changes.ordenId || !this.ordenId) { return; }
    this.borradorService.obtener(this.ordenId).subscribe(
      (r) => {
        this.proveedorId = r.data.proveedor_id;
        this.recepcionService.listarProductosActivos().subscribe(
          (p) => { this.productos = p.data.filter((x) => (x.proveedores || []).some((rel) => rel.proveedor_id === this.proveedorId)); },
          (e: HttpErrorResponse) => mostrarErrorBodega(e, this.alertas, this.loginService)
        );
      },
      (e: HttpErrorResponse) => mostrarErrorBodega(e, this.alertas, this.loginService)
    );
  }

  // Precarga el precio de este proveedor o, si no hay, el costo del producto (editable).
  elegir(p: ProductoOc): void {
    this.producto = p;
    if (!p) { this.costo = null; return; }
    const rel = (p.proveedores || []).find((r) => r.proveedor_id === this.proveedorId);
    const precio = rel && rel.precio !== null ? rel.precio : p.costo_unitario;
    this.costo = precio === null || precio === undefined ? null : Number(precio);
  }

  get valido(): boolean {
    const costoOk = this.costo === null || (Number.isInteger(Number(this.costo)) && Number(this.costo) >= 0);
    return !!this.producto && Number.isInteger(Number(this.cantidad)) && Number(this.cantidad) > 0 && costoOk;
  }

  agregar(): void {
    if (!this.valido || this.enviando) { return; }
    if (this.hayCambios) {
      swal.fire({
        icon: 'warning',
        title: 'Tienes cambios sin guardar',
        text: 'Guarda los cambios de cantidades antes de agregar productos; si no, se perderán.',
        buttonsStyling: false,
        customClass: { confirmButton: 'btn btn-info' }
      });
      return;
    }
    this.enviando = true;
    const costo = this.costo === null || (this.costo as any) === '' ? null : Number(this.costo);
    this.borradorService.agregar(this.ordenId, [{ producto_id: this.producto.id, cantidad: Number(this.cantidad), costo_unitario: costo }]).subscribe(
      () => {
        this.enviando = false;
        this.alertas.showNotification('Producto agregado a la orden');
        this.producto = null;
        this.cantidad = 1;
        this.costo = null;
        this.agregado.emit();
      },
      (e: HttpErrorResponse) => {
        this.enviando = false;
        mostrarErrorBodega(e, this.alertas, this.loginService);
      }
    );
  }
}

@NgModule({
  imports: [CommonModule, FormsModule, MaterialModule, BuscadorSimpleModule],
  declarations: [AgregarProductoBorradorComponent],
  exports: [AgregarProductoBorradorComponent]
})
export class AgregarProductoBorradorModule {}
