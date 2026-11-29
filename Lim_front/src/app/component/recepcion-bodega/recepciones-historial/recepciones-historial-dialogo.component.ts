import { Component, Inject, OnInit } from '@angular/core';
import { MatDialogRef, MAT_DIALOG_DATA } from '@angular/material';
import { HttpErrorResponse } from '@angular/common/http';
import { RecepcionBodegaService } from '../../../services/recepcion-bodega/recepcion-bodega.service';
import { RecepcionHistorial, DOCUMENTOS_RECEPCION } from '../../../model/recepcion-bodega';
import { fechaHoraSantiago } from '../../historial/historial-formato';

interface Fila { fecha: string; quien: string; accion: string; documento: string; motivo: string; lineas: string[]; }

// Historial de recepciones de una OC con el mismo formato que app-historial (RNF-SEC-02).
// La auditoría no guarda el motivo de la recepción parcial (va en la observación), por eso se arma desde las recepciones.
@Component({
  selector: 'app-recepciones-historial-dialogo',
  template: `
    <h2 mat-dialog-title>Historial · Orden N° {{ data.ordenId }}</h2>
    <div mat-dialog-content>
      <p *ngIf="cargando" class="text-muted">Cargando historial…</p>
      <p *ngIf="error" class="text-danger">{{ error }}</p>
      <p *ngIf="!cargando && !error && filas.length === 0" class="text-muted">La orden aún no tiene recepciones.</p>
      <div class="table-responsive" *ngIf="filas.length > 0">
        <table class="table table-sm">
          <thead class="text-primary">
            <tr><th>Fecha</th><th>Quién</th><th>Acción</th><th>Detalle</th></tr>
          </thead>
          <tbody>
            <tr *ngFor="let f of filas">
              <td class="text-nowrap">{{ f.fecha }}</td>
              <td>{{ f.quien }}</td>
              <td><strong>{{ f.accion }}</strong></td>
              <td>
                <div *ngIf="f.motivo"><small><strong>Motivo:</strong> {{ f.motivo }}</small></div>
                <div><small>Documento: <strong>{{ f.documento }}</strong></small></div>
                <div *ngFor="let l of f.lineas"><small>{{ l }}</small></div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
    <div mat-dialog-actions class="justify-content-end">
      <button mat-raised-button type="button" class="btn btn-danger btn-sm" (click)="dialogRef.close()">Cerrar</button>
    </div>
  `
})
export class RecepcionesHistorialDialogoComponent implements OnInit {
  filas: Fila[] = [];
  cargando = true;
  error = '';

  constructor(
    public dialogRef: MatDialogRef<RecepcionesHistorialDialogoComponent>,
    @Inject(MAT_DIALOG_DATA) public data: { ordenId: number },
    private recepcionService: RecepcionBodegaService
  ) {}

  ngOnInit(): void {
    this.recepcionService.detalleRecepcion(this.data.ordenId).subscribe(
      (r) => {
        this.cargando = false;
        // Parcial = tras esa recepción (acumulando en orden) alguna línea de la OC sigue con pendiente
        const acumulado: { [itemId: number]: number } = {};
        this.filas = (r.data.recepciones || []).map((rec: RecepcionHistorial) => {
          if (rec.estado !== 'ANULADA') {
            rec.items.forEach((li) => {
              acumulado[li.item_id] = (acumulado[li.item_id] || 0) + li.cantidad + (li.cantidad_rechazada || 0);
            });
          }
          const parcial = r.data.items.some((l) => (acumulado[l.item_id] || 0) < l.cantidad);
          return this.fila(rec, parcial);
        });
      },
      (e: HttpErrorResponse) => {
        this.cargando = false;
        this.error = e.status === 401 ? 'Su sesión expiró. Vuelva a iniciar sesión.'
          : e.status === 403 ? 'No tiene permiso para ver el historial.'
          : 'No se pudo cargar el historial. Intente nuevamente.';
      }
    );
  }

  private fila(rec: RecepcionHistorial, parcial: boolean): Fila {
    return {
      fecha: fechaHoraSantiago(rec.fecha_recepcion),
      quien: rec.usuario || '—',
      accion: rec.historica ? 'Recepción histórica' : (parcial ? 'Recibido parcial' : 'Recibido'),
      documento: rec.documento_tipo ? this.nombreDocumento(rec.documento_tipo) + ' ' + rec.documento_numero : 'Sin documento',
      motivo: rec.observacion || '',
      lineas: rec.items.map((li) => (li.producto || 'Producto #' + li.producto_id) + ': ' + li.cantidad + ' recibida(s)'
        + (li.cantidad_rechazada ? ', ' + li.cantidad_rechazada + ' rechazada(s) — ' + li.motivo_rechazo : ''))
    };
  }

  private nombreDocumento(tipo: string): string {
    const d = DOCUMENTOS_RECEPCION.filter((x) => x.valor === tipo)[0];
    return d ? d.nombre : tipo;
  }
}
