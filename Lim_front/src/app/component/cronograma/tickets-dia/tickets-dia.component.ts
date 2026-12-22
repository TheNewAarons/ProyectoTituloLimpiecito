import { Component, Input, OnChanges } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { CronogramaTicketsService, LineaTickets, TicketProceso, ProcesoTarea } from '../../../services/cronograma-tickets/cronograma-tickets.service';
import { AlertasService } from '../../../services/alertas/alertas.service';
import { LoginService } from '../../../services/login/login.service';
import { mostrarErrorBodega as mostrarError } from '../../solicitudes-bodega/solicitudes-bodega.errores';
import { corregirTicket, anularTicket, verHistorial, DepsTickets } from '../tickets-cronograma/tickets-acciones';
import { ticketsEditables, abrirRepeticion, diaFuturo } from '../tickets-cronograma/tickets-cronograma.component';

// RF-PEV-03 (AUT-055): procesos de una tarea en un día, dentro del diálogo "Día a Trabajar" de Ver Cronograma.
@Component({
  selector: 'app-tickets-dia',
  templateUrl: './tickets-dia.component.html'
})
export class TicketsDiaComponent implements OnChanges {
  @Input() lineaId: number;
  @Input() fecha: string; // YYYY-MM-DD
  linea: LineaTickets = null;
  meta: any = {};
  rep = 1;
  trabajador: number;
  cargando = false;
  enviando = false;
  sinPermiso = false;
  private deps: DepsTickets;

  constructor(private servicio: CronogramaTicketsService, private alertas: AlertasService, private loginService: LoginService) {
    this.deps = { servicio: servicio, alertas: alertas, login: loginService };
  }

  ngOnChanges() { this.cargar(); }

  get editable(): boolean { return ticketsEditables(this.meta); }
  get futuro(): boolean { return diaFuturo(this.meta); }

  cargar() {
    if (!this.lineaId || !this.fecha) { return; }
    this.cargando = true;
    this.servicio.deLinea(this.lineaId, this.fecha).subscribe(
      (r) => {
        this.meta = r.meta;
        this.linea = r.data;
        const reps = this.linea ? this.linea.repeticiones.map((x) => x.repeticion) : [1];
        if (reps.indexOf(this.rep) === -1) { this.rep = reps[reps.length - 1]; }
        this.cargando = false;
      },
      (e: HttpErrorResponse) => {
        this.cargando = false;
        // Sin permiso para tickets (rol sin acceso): se oculta en vez de mostrar un error dentro del diálogo.
        if (e.status === 403) { this.sinPermiso = true; } else { mostrarError(e, this.alertas, this.loginService); }
      }
    );
  }

  repActual() {
    return this.linea ? this.linea.repeticiones.filter((r) => r.repeticion === this.rep)[0] : undefined;
  }

  ticket(p: ProcesoTarea): TicketProceso {
    const r = this.repActual();
    return r ? r.tickets.filter((t) => t.actividad_paso_id === p.id && t.estado === 'VIGENTE')[0] : undefined;
  }

  nuevaRepeticion() {
    if (abrirRepeticion(this.linea, this.alertas)) { this.rep = this.linea.repeticiones[this.linea.repeticiones.length - 1].repeticion; }
  }

  marcar(p: ProcesoTarea) {
    if (!this.trabajador) { this.alertas.showNotification('Elige primero el trabajador que hizo el proceso', 'warning'); return; }
    this.enviando = true;
    this.servicio.marcar(this.lineaId, p.id, this.rep, this.trabajador, this.fecha).subscribe(
      () => { this.enviando = false; this.cargar(); },
      (e: HttpErrorResponse) => { this.enviando = false; mostrarError(e, this.alertas, this.loginService); this.cargar(); }
    );
  }

  corregir(t: TicketProceso) { corregirTicket(this.deps, t, this.linea.trabajadores, () => this.cargar()); }
  anular(t: TicketProceso) { anularTicket(this.deps, t, () => this.cargar()); }
  historial(t: TicketProceso) { verHistorial(this.deps, t); }
}
