import { Component, EventEmitter, Input, OnChanges, Output } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import swal from 'sweetalert2';
import { CronogramaTicketsService, ResumenCierre } from '../../../services/cronograma-tickets/cronograma-tickets.service';
import { AlertasService } from '../../../services/alertas/alertas.service';
import { LoginService } from '../../../services/login/login.service';
import { mostrarErrorBodega as mostrarError } from '../../solicitudes-bodega/solicitudes-bodega.errores';

const escapar = (s: any) => String(s === null || s === undefined ? '' : s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const ddmm = (iso: string) => iso ? iso.slice(8, 10) + '/' + iso.slice(5, 7) + '/' + iso.slice(0, 4) : '';

/** Texto del resumen que se confirma antes de finalizar. Exportado para test. */
export function textoConfirmacion(r: ResumenCierre): string {
  const partes: string[] = [];
  if (r.antes_de_termino) { partes.push('<p><b>El cronograma termina el ' + ddmm(r.fecha_termino) + '.</b> ¿Finalizar igual?</p>'); }
  if (r.dias_sin_registro || r.tareas_incompletas) {
    partes.push('<p>Quedan <b>' + r.dias_sin_registro + '</b> día(s) a trabajar sin tickets y <b>' + r.tareas_incompletas + '</b> tarea(s) incompleta(s).</p>');
    const filas = r.pendientes.map((p) => '<tr><td>' + ddmm(p.fecha) + '</td><td>' + escapar(p.tarea) + '</td><td>' +
      (p.estado === 'SIN_REGISTRO' ? 'Sin tickets' : 'Incompleta') + '</td></tr>').join('');
    partes.push('<div style="max-height:200px;overflow:auto"><table class="table table-sm"><tbody>' + filas + '</tbody></table></div>');
  }
  if (!partes.length) { partes.push('<p>Todas las tareas marcadas están completas.</p>'); }
  partes.push('<p class="text-muted small">Un Administrador o Gerencial puede reabrirlo después.</p>');
  return partes.join('');
}

// RF-PEV-03 (AUT-057): reemplaza el botón Finalizar de Ver Cronograma (confirmación, reabrir y quién lo finalizó).
@Component({
  selector: 'app-cierre-cronograma',
  templateUrl: './cierre-cronograma.component.html'
})
export class CierreCronogramaComponent implements OnChanges {
  @Input() cronogramaId: number;
  @Input() estado: number;
  @Output() cambio = new EventEmitter<void>();
  resumen: ResumenCierre;

  constructor(private servicio: CronogramaTicketsService, private alertas: AlertasService, private login: LoginService) {}

  ngOnChanges() { if (this.cronogramaId) { this.cargar(); } }

  get ultimoCierre() {
    const h = this.resumen && this.resumen.historial[0];
    return h && h.accion === 'FINALIZAR' && this.estado === 2 ? h : null;
  }

  cargar() {
    this.servicio.resumenCierre(this.cronogramaId).subscribe((r) => this.resumen = r.data, () => this.resumen = null);
  }

  finalizar() {
    this.alertas.loading();
    this.servicio.resumenCierre(this.cronogramaId).subscribe((r) => {
      this.alertas.cerrarAlerta();
      const res = r.data;
      if (res.listas_abiertas.pev || res.listas_abiertas.supervisor) {
        this.alertas.alertaErrorMsj('Hay ' + res.listas_abiertas.pev + ' lista(s) de chequeo y ' + res.listas_abiertas.supervisor + ' lista(s) de supervisor sin cerrar');
        return;
      }
      swal.fire({
        title: '¿Finalizar cronograma?', html: textoConfirmacion(res), icon: 'warning', input: 'text',
        inputPlaceholder: 'Motivo (opcional)', showCancelButton: true, confirmButtonText: 'Finalizar', cancelButtonText: 'Cancelar'
      }).then((x) => {
        if (x.dismiss) { return; }
        this.servicio.finalizar(this.cronogramaId, x.value || undefined).subscribe(
          () => { this.alertas.showNotification('Cronograma finalizado', 'success'); this.listo(); },
          (e: HttpErrorResponse) => mostrarError(e, this.alertas, this.login)
        );
      });
    }, (e: HttpErrorResponse) => { this.alertas.cerrarAlerta(); mostrarError(e, this.alertas, this.login); });
  }

  reabrir() {
    swal.fire({
      title: 'Reabrir cronograma', text: 'Vuelve a quedar en curso. Queda registrado quién lo reabrió y por qué.',
      input: 'text', inputPlaceholder: 'Motivo (obligatorio)', showCancelButton: true, confirmButtonText: 'Reabrir', cancelButtonText: 'Cancelar',
      inputValidator: (v) => (!v || !v.trim()) ? 'Escribe el motivo' : null
    }).then((x) => {
      if (!x.value) { return; }
      this.servicio.reabrir(this.cronogramaId, x.value.trim()).subscribe(
        () => { this.alertas.showNotification('Cronograma reabierto', 'success'); this.listo(); },
        (e: HttpErrorResponse) => mostrarError(e, this.alertas, this.login)
      );
    });
  }

  private listo() { this.cambio.emit(); this.cargar(); }
}
