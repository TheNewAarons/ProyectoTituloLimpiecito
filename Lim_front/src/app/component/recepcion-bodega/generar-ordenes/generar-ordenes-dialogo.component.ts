import { Component, Inject } from '@angular/core';
import { MatDialogRef, MAT_DIALOG_DATA } from '@angular/material';
import { FilaListaCompra } from '../../../model/recepcion-bodega';

// RF-BOD-08: elegir a quién se le pide cada faltante antes de generar las órdenes.
// Cierra con las asignaciones cambiadas ({ producto_id: proveedor_id }) o undefined al cancelar.
@Component({
  selector: 'app-generar-ordenes-dialogo',
  template: `
    <h2 mat-dialog-title>Generar órdenes de compra</h2>
    <p class="text-muted mb-2">Cada producto va con su proveedor preferido. Cámbielo si quiere pedirlo a otro.</p>
    <div mat-dialog-content>
      <div class="table-responsive">
        <table class="table">
          <thead class="text-primary"><tr><th>Producto</th><th class="text-right">Cantidad</th><th>Proveedor</th></tr></thead>
          <tbody>
            <tr *ngFor="let f of filas">
              <td>{{ f.producto }}</td>
              <td class="text-right">{{ f.cantidad_a_comprar | number:'1.0-0' }}</td>
              <td>
                <select class="form-control" [(ngModel)]="elegido[f.producto_id]" [attr.aria-label]="'Proveedor de ' + f.producto">
                  <option *ngIf="!f.proveedor_id" [ngValue]="null">Sin proveedor</option>
                  <ng-container *ngFor="let p of f.proveedores">
                    <option *ngIf="p.activo || p.proveedor_id === f.proveedor_id" [ngValue]="p.proveedor_id">
                      {{ p.nombre }}{{ p.activo ? '' : ' (inactivo)' }}{{ p.precio !== null ? ' — $' + (p.precio | number:'1.0-0') : '' }}
                    </option>
                  </ng-container>
                </select>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
    <div mat-dialog-actions class="justify-content-end">
      <button mat-raised-button type="button" class="btn btn-danger btn-sm" (click)="dialogRef.close()">Cancelar</button>
      <button mat-raised-button type="button" class="btn btn-success btn-sm" (click)="confirmar()">Generar</button>
    </div>
  `
})
export class GenerarOrdenesDialogoComponent {
  elegido: { [productoId: number]: number | null } = {};

  constructor(
    public dialogRef: MatDialogRef<GenerarOrdenesDialogoComponent>,
    @Inject(MAT_DIALOG_DATA) public filas: FilaListaCompra[]
  ) {
    filas.forEach((f) => this.elegido[f.producto_id] = f.proveedor_id);
  }

  confirmar(): void {
    const asignaciones: { [productoId: number]: number } = {};
    this.filas.forEach((f) => {
      const id = this.elegido[f.producto_id];
      if (id && id !== f.proveedor_id) { asignaciones[f.producto_id] = id; }
    });
    this.dialogRef.close(asignaciones);
  }
}
