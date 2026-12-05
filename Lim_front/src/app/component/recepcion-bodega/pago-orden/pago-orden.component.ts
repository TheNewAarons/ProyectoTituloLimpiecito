import { Component, Input, NgModule, OnChanges } from '@angular/core';
import { CommonModule } from '@angular/common';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import swal from 'sweetalert2';

import { MaterialModule } from '../../../app.module';
import { environment } from '../../../../environments/environment';

interface EstadoPagoOrden {
  estado: 'POR_PAGAR' | 'PAGADA' | 'NO_APLICA';
  pagable: boolean;
  pago_revertido: boolean;
  egreso: { id: number, monto: number, fecha_pago: string, tipo_documento: string, numero_documento: string } | null;
  totales: { pedido: number, recibido: number, lineas_sin_costo: number };
  recibido_menor_que_pagado: boolean;
}

const clp = (n: number) => '$' + Math.round(Number(n) || 0).toLocaleString('es-CL');
const soloDigitos = (s: string) => Number(String(s || '').replace(/\D/g, ''));
const hoySantiago = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Santiago' }); // YYYY-MM-DD
const mensaje = (e: HttpErrorResponse) => (e && e.error && e.error.error && e.error.error.message) || 'No se pudo registrar el pago.';

/**
 * RF-BOD-03 — Estado de pago de la orden de compra (solo Administrador; para otros roles no se muestra).
 * Se paga antes o después de recibir; pagar crea un egreso en la caja del mes del pago.
 */
@Component({
  selector: 'app-pago-orden',
  template: `
    <div *ngIf="pago && pago.estado !== 'NO_APLICA'" class="mb-3 p-3" style="background:#fafafa;border:1px solid #e0e0e0;border-radius:4px">
      <div class="d-flex flex-wrap align-items-center justify-content-between">
        <div>
          <strong>Pago:</strong>
          <span *ngIf="pago.estado === 'POR_PAGAR'" class="badge badge-warning ml-1">Por pagar</span>
          <span *ngIf="pago.estado === 'PAGADA'" class="badge badge-success ml-1">Pagada</span>
          <small *ngIf="pago.pago_revertido" class="text-muted ml-2">(el pago anterior se revirtió; al pagar se actualiza el mismo egreso)</small>
          <span *ngIf="pago.egreso" class="ml-2">
            {{ pago.egreso.fecha_pago | date:'dd/MM/yyyy' }} · {{ pago.egreso.monto | currency:'CLP':'symbol':'1.0-0' }}
            <span *ngIf="pago.egreso.numero_documento"> · {{ pago.egreso.tipo_documento | titlecase }} N° {{ pago.egreso.numero_documento }}</span>
          </span>
          <div class="small text-muted mt-1">
            Pedido: {{ pago.totales.pedido | currency:'CLP':'symbol':'1.0-0' }} · Recibido: {{ pago.totales.recibido | currency:'CLP':'symbol':'1.0-0' }}
            <span *ngIf="pago.totales.lineas_sin_costo"> · {{ pago.totales.lineas_sin_costo }} producto(s) sin costo no suman</span>
          </div>
          <div class="small text-danger mt-1" *ngIf="pago.recibido_menor_que_pagado">
            Se recibió menos de lo pagado: la diferencia queda a favor con el proveedor.
          </div>
        </div>
        <button *ngIf="pago.pagable" mat-raised-button type="button" class="btn btn-success btn-sm" (click)="marcarPagada()">
          <i class="material-icons">attach_money</i> Marcar pagada
        </button>
      </div>
    </div>
  `
})
export class PagoOrdenComponent implements OnChanges {
  @Input() ordenId: number;
  @Input() estadoOrden: string; // al cambiar (recepción) se recarga: cambia lo recibido
  pago: EstadoPagoOrden = null;

  constructor(private http: HttpClient) {}

  private get url(): string {
    return environment.url + '/api/v1/bodega/ordenes-compra/' + this.ordenId + '/pago';
  }

  ngOnChanges() {
    this.cargar();
  }

  cargar(): void {
    if (!this.ordenId) { this.pago = null; return; }
    // Sin permiso (no Admin) u otro error: no se muestra el bloque.
    this.http.get<any>(this.url).subscribe((r) => this.pago = r.data, () => this.pago = null);
  }

  marcarPagada(): void {
    const sugerido = this.pago.totales.recibido > 0 ? this.pago.totales.recibido : this.pago.totales.pedido;
    swal.fire({
      title: 'Marcar orden N° ' + this.ordenId + ' como pagada',
      html: '<p class="text-muted small mb-3">Se registrará un egreso en la caja del mes de la fecha de pago. ' +
        'Monto sugerido: lo ' + (this.pago.totales.recibido > 0 ? 'recibido' : 'pedido') + ' al costo de cada producto; ajústalo a la factura.</p>' +
        '<label class="d-block text-left mb-0">Fecha de pago</label>' +
        '<input type="date" id="swal-oc-fecha" class="swal2-input mt-1" max="' + hoySantiago() + '" value="' + hoySantiago() + '">' +
        '<label class="d-block text-left mb-0">Monto pagado</label>' +
        '<input type="text" inputmode="numeric" id="swal-oc-monto" class="swal2-input mt-1" value="' + (sugerido ? clp(sugerido) : '') + '">' +
        '<label class="d-block text-left mb-0">Documento</label>' +
        '<select id="swal-oc-tipo" class="swal2-select mt-1" style="width:100%"><option value="FACTURA">Factura</option>' +
        '<option value="BOLETA">Boleta</option><option value="OTRO">Otro</option></select>' +
        '<input type="text" maxlength="30" id="swal-oc-numero" class="swal2-input mt-1" placeholder="N° de documento (opcional)">',
      showCancelButton: true,
      buttonsStyling: false,
      allowOutsideClick: false,
      customClass: { confirmButton: 'btn btn-success', cancelButton: 'btn btn-default' },
      confirmButtonText: 'Registrar pago',
      cancelButtonText: 'Cancelar',
      showLoaderOnConfirm: true,
      didOpen: () => {
        const campo = document.getElementById('swal-oc-monto') as HTMLInputElement;
        campo.addEventListener('input', () => {
          const n = soloDigitos(campo.value);
          campo.value = n ? clp(n) : '';
        });
      },
      preConfirm: () => {
        const valor = (id: string) => ((document.getElementById(id) as HTMLInputElement).value || '').trim();
        const fecha = valor('swal-oc-fecha');
        const monto = soloDigitos(valor('swal-oc-monto'));
        if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) { swal.showValidationMessage('Indique la fecha de pago'); return false; }
        if (fecha > hoySantiago()) { swal.showValidationMessage('La fecha de pago no puede ser futura'); return false; }
        if (!(monto > 0)) { swal.showValidationMessage('Indique el monto pagado'); return false; }
        return this.http.post<any>(this.url, {
          fecha_pago: fecha, monto: monto, tipo_documento: valor('swal-oc-tipo'), numero_documento: valor('swal-oc-numero')
        }).toPromise().catch((e: HttpErrorResponse) => swal.showValidationMessage(mensaje(e)));
      }
    }).then((r: any) => {
      if (!r.value || !r.value.data) { return; }
      swal.fire({
        icon: 'success',
        title: 'Pago registrado',
        html: 'Orden N° ' + this.ordenId + ': ' + clp(r.value.data.monto) + ' el ' + r.value.data.fecha_pago.split('-').reverse().join('/') +
          '.<br>Cuenta como egreso en la caja de ' + r.value.data.periodo + '.',
        buttonsStyling: false,
        customClass: { confirmButton: 'btn btn-success' },
        confirmButtonText: 'Entendido'
      });
      this.cargar();
    });
  }
}

@NgModule({
  imports: [CommonModule, MaterialModule],
  declarations: [PagoOrdenComponent],
  exports: [PagoOrdenComponent]
})
export class PagoOrdenModule {}
