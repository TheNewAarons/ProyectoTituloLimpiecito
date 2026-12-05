import { Component, Inject, Input, NgModule, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { Observable } from 'rxjs';
import { MatDialog, MatDialogModule, MatDialogRef, MatTooltipModule, MAT_DIALOG_DATA } from '@angular/material';
import swal from 'sweetalert2';
import { RecepcionBodegaService } from '../../../services/recepcion-bodega/recepcion-bodega.service';
import { AlertasService } from '../../../services/alertas/alertas.service';
import { LoginService } from '../../../services/login/login.service';
import { Proveedor, ProductoOc } from '../../../model/recepcion-bodega';
import { mostrarErrorBodega } from '../../solicitudes-bodega/solicitudes-bodega.errores';
import { PaginacionModule, nuevaPaginacion } from '../../paginacion/paginacion';

// Productos que se le pueden pedir a un proveedor. RF-BOD-08: un producto puede tener varios y uno preferido.
@Component({
  selector: 'app-productos-proveedor-dialogo',
  template: `
    <h2 mat-dialog-title>Productos de {{ data.nombre }}</h2>
    <p class="text-muted mb-2">Un producto puede tener varios proveedores. «Generar Órdenes» propone el preferido y permite cambiarlo.</p>
    <div mat-dialog-content>
      <p *ngIf="cargando" class="text-muted">Cargando productos…</p>
      <ng-container *ngIf="!cargando">
        <div class="row align-items-end" *ngIf="data.activo">
          <div class="col-12 col-md-5">
            <label class="d-block" for="pp-buscar">Buscar producto</label>
            <input id="pp-buscar" class="form-control" [(ngModel)]="filtro" placeholder="Nombre del producto" maxlength="60">
          </div>
          <div class="col-12 col-md-5">
            <label class="d-block" for="pp-producto">Producto a agregar</label>
            <select id="pp-producto" class="form-control" [(ngModel)]="productoId">
              <option [ngValue]="null">— Elija un producto ({{ candidatos().length }}) —</option>
              <option *ngFor="let p of candidatos()" [ngValue]="p.id">{{ p.nombre }}</option>
            </select>
          </div>
          <div class="col-12 col-md-2">
            <button mat-raised-button type="button" class="btn btn-success btn-block" (click)="agregar()" [disabled]="!productoId || enviando">Agregar</button>
          </div>
        </div>
        <p class="text-warning mt-2" *ngIf="!data.activo">El proveedor está inactivo: actívelo para asignarle productos.</p>
        <div class="table-responsive mt-3">
          <table class="table">
            <thead class="text-primary">
              <tr><th>Producto</th><th class="text-right">Stock</th><th class="text-right">Precio</th><th>Preferido</th><th class="text-right">Acción</th></tr>
            </thead>
            <tbody>
              <tr *ngFor="let p of asignados() | paginar: pag; trackBy: porId">
                <td>{{ p.nombre }}</td>
                <td class="text-right">{{ p.stock }}</td>
                <td class="text-right">
                  <input #precioInput type="number" min="0" step="1" class="form-control text-right" [value]="precio(p)"
                    [attr.aria-label]="'Precio de ' + p.nombre" [disabled]="enviando || !data.activo" (change)="guardarPrecio(p, precioInput)">
                </td>
                <td>
                  <span class="badge badge-success" *ngIf="p.proveedor_id === data.id">Preferido</span>
                  <button mat-raised-button type="button" class="btn btn-info btn-sm" *ngIf="p.proveedor_id !== data.id && data.activo"
                    [attr.aria-label]="'Marcar como preferido para ' + p.nombre" (click)="marcarPreferido(p)" [disabled]="enviando">Marcar preferido</button>
                </td>
                <td class="td-actions text-right">
                  <button mat-raised-button type="button" class="btn btn-danger btn-round" matTooltip="Quitar de este proveedor"
                    [attr.aria-label]="'Quitar ' + p.nombre + ' de este proveedor'" (click)="quitar(p)" [disabled]="enviando">
                    <i class="material-icons">remove_circle_outline</i>
                  </button>
                </td>
              </tr>
              <tr *ngIf="asignados().length === 0"><td colspan="5" class="text-center text-muted">Este proveedor aún no tiene productos asignados.</td></tr>
            </tbody>
          </table>
          <app-paginacion [estado]="pag" [total]="asignados().length"></app-paginacion>
        </div>
      </ng-container>
    </div>
    <div mat-dialog-actions class="justify-content-end">
      <button mat-raised-button type="button" class="btn btn-danger btn-sm" (click)="dialogRef.close()">Cerrar</button>
    </div>
  `
})
export class ProductosProveedorDialogoComponent implements OnInit {
  productos: ProductoOc[] = [];
  cargando = true;
  enviando = false;
  filtro = '';
  productoId: number = null;
  pag = nuevaPaginacion();

  constructor(
    public dialogRef: MatDialogRef<ProductosProveedorDialogoComponent>,
    @Inject(MAT_DIALOG_DATA) public data: Proveedor,
    private recepcionService: RecepcionBodegaService,
    private alertas: AlertasService,
    private loginService: LoginService
  ) {}

  ngOnInit() { this.cargar(); }

  cargar(silencioso: boolean = false): void {
    this.cargando = !silencioso;
    this.recepcionService.listarProductosActivos().subscribe(
      (r) => { this.productos = r.data || []; this.cargando = false; this.enviando = false; },
      (e: HttpErrorResponse) => { this.cargando = false; this.enviando = false; mostrarErrorBodega(e, this.alertas, this.loginService); }
    );
  }

  private ofrece(p: ProductoOc): boolean {
    return p.proveedores.some((r) => r.proveedor_id === this.data.id);
  }

  asignados(): ProductoOc[] {
    return this.productos.filter((p) => this.ofrece(p));
  }

  candidatos(): ProductoOc[] {
    const f = this.filtro.trim().toLowerCase();
    return this.productos.filter((p) => !this.ofrece(p) && (!f || p.nombre.toLowerCase().indexOf(f) !== -1));
  }

  porId(_: number, p: ProductoOc): number {
    return p.id;
  }

  precio(p: ProductoOc): number | string {
    const r = p.proveedores.find((x) => x.proveedor_id === this.data.id);
    return r && r.precio !== null ? r.precio : '';
  }

  agregar(): void {
    const p = this.productos.find((x) => x.id === this.productoId);
    if (!p) { return; }
    // la API deja como preferido al primer proveedor del producto
    this.enviar(this.recepcionService.guardarProveedorProducto(p.id, this.data.id, {}), 'Producto agregado a ' + this.data.nombre);
  }

  guardarPrecio(p: ProductoOc, input: HTMLInputElement): void {
    const precio = input.value === '' ? null : Number(input.value);
    // badInput: el navegador entrega '' ante texto inválido; no se debe borrar el precio guardado
    if (input.validity.badInput || (precio !== null && (!Number.isInteger(precio) || precio < 0))) {
      input.value = String(this.precio(p));
      this.alertas.showNotification('El precio debe ser un entero mayor o igual a 0');
      return;
    }
    this.enviar(this.recepcionService.guardarProveedorProducto(p.id, this.data.id, { precio: precio }), 'Precio guardado');
  }

  marcarPreferido(p: ProductoOc): void {
    this.enviar(this.recepcionService.guardarProveedorProducto(p.id, this.data.id, { preferido: true }), 'Proveedor preferido actualizado');
  }

  quitar(p: ProductoOc): void {
    swal.fire({
      titleText: '¿Quitar "' + p.nombre + '"?', // titleText: el nombre se muestra como texto, no como HTML
      text: p.proveedor_id === this.data.id ? 'Quedará sin proveedor preferido.' : 'Ya no se le podrá pedir a este proveedor.',
      icon: 'warning', showCancelButton: true, confirmButtonText: 'Quitar', cancelButtonText: 'Cancelar',
      buttonsStyling: false, customClass: { confirmButton: 'btn btn-success', cancelButton: 'btn btn-danger' },
      allowOutsideClick: false, allowEscapeKey: false
    }).then((r) => {
      if (r.value) { this.enviar(this.recepcionService.quitarProveedorProducto(p.id, this.data.id), 'Producto quitado del proveedor'); }
    });
  }

  private enviar(peticion: Observable<{}>, mensaje: string): void {
    this.enviando = true;
    peticion.subscribe(
      () => {
        this.productoId = null;
        this.alertas.showNotification(mensaje);
        this.cargar(true);
      },
      (e: HttpErrorResponse) => {
        this.enviando = false;
        mostrarErrorBodega(e, this.alertas, this.loginService);
        this.cargar(); // repinta los valores guardados
      }
    );
  }
}

// Botón de la fila de Proveedores: abre el modal de productos de ese proveedor.
@Component({
  selector: 'app-productos-proveedor',
  template: `
    <button mat-raised-button type="button" class="btn btn-info btn-round" matTooltip="Productos de este proveedor" (click)="abrir()">
      <i class="material-icons">category</i>
    </button>
  `
})
export class ProductosProveedorComponent {
  @Input() proveedor: Proveedor;

  constructor(private dialog: MatDialog) {}

  abrir(): void {
    this.dialog.open(ProductosProveedorDialogoComponent, { width: '800px', maxWidth: '95vw', data: this.proveedor });
  }
}

@NgModule({
  imports: [CommonModule, FormsModule, MatDialogModule, MatTooltipModule, PaginacionModule],
  declarations: [ProductosProveedorDialogoComponent, ProductosProveedorComponent],
  entryComponents: [ProductosProveedorDialogoComponent],
  exports: [ProductosProveedorComponent]
})
export class ProductosProveedorModule {}
