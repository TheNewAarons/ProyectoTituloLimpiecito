import { HttpErrorResponse } from '@angular/common/http';
import swal from 'sweetalert2';
import { CronogramaTicketsService, TicketProceso } from '../../../services/cronograma-tickets/cronograma-tickets.service';
import { AlertasService } from '../../../services/alertas/alertas.service';
import { LoginService } from '../../../services/login/login.service';
import { mostrarErrorBodega as mostrarError } from '../../solicitudes-bodega/solicitudes-bodega.errores';

// RF-PEV-03: acciones sobre un ticket, compartidas por "Tickets del día" y el diálogo del día en Ver Cronograma.
export interface DepsTickets { servicio: CronogramaTicketsService; alertas: AlertasService; login: LoginService; }

export function corregirTicket(d: DepsTickets, t: TicketProceso, trabajadores: { id: number; nombre: string }[], listo: () => void) {
  const opciones = {};
  (trabajadores || []).forEach((x) => { opciones[x.id] = x.nombre; });
  swal.fire({
    title: 'Corregir trabajador', input: 'select', inputOptions: opciones, inputValue: String(t.trabajador_id),
    showCancelButton: true, confirmButtonText: 'Guardar', cancelButtonText: 'Cancelar',
    inputValidator: (v) => (!v || Number(v) === t.trabajador_id) ? 'Elige un trabajador distinto' : null
  }).then((r) => {
    if (!r.value) { return; }
    d.servicio.cambiarTrabajador(t.id, Number(r.value)).subscribe(
      () => { d.alertas.showNotification('Ticket corregido; el cambio quedó en el historial', 'success'); listo(); },
      (e: HttpErrorResponse) => mostrarError(e, d.alertas, d.login)
    );
  });
}

export function anularTicket(d: DepsTickets, t: TicketProceso, listo: () => void) {
  swal.fire({
    title: 'Anular ticket', text: 'El proceso quedará como no hecho. El ticket no se borra: queda en el historial.',
    input: 'text', inputPlaceholder: 'Motivo (opcional)', showCancelButton: true, confirmButtonText: 'Anular', cancelButtonText: 'Cancelar'
  }).then((r) => {
    if (r.dismiss) { return; }
    d.servicio.anular(t.id, r.value || undefined).subscribe(
      () => { d.alertas.showNotification('Ticket anulado', 'success'); listo(); },
      (e: HttpErrorResponse) => mostrarError(e, d.alertas, d.login)
    );
  });
}

export function verHistorial(d: DepsTickets, t: TicketProceso) {
  d.servicio.historial(t.id).subscribe(
    (r) => {
      const esc = (s) => String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');
      const filas = r.data.map((h) => '<tr><td>' + esc(new Date(h.fecha).toLocaleString('es-CL', { timeZone: 'America/Santiago' })) + '</td><td>' + esc(h.accion) +
        '</td><td>' + esc(h.usuario) + '</td><td>' + esc(h.trabajador_antes ? h.trabajador_antes + ' → ' : '') + esc(h.trabajador_despues) +
        (h.motivo ? '<br><small>' + esc(h.motivo) + '</small>' : '') + '</td></tr>').join('');
      swal.fire({
        title: 'Historial del ticket', width: 700,
        html: '<div class="table-responsive"><table class="table table-sm text-left"><thead><tr><th>Fecha</th><th>Acción</th><th>Usuario</th><th>Trabajador</th></tr></thead><tbody>' +
          (filas || '<tr><td colspan="4">Sin registros</td></tr>') + '</tbody></table></div>'
      });
    },
    (e: HttpErrorResponse) => mostrarError(e, d.alertas, d.login)
  );
}
