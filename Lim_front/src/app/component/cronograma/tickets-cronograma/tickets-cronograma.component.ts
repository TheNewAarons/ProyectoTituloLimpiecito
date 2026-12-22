import { Component, OnInit } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { HttpErrorResponse } from '@angular/common/http';
import { CronogramaTicketsService, LineaTickets, TicketProceso, ProcesoTarea } from '../../../services/cronograma-tickets/cronograma-tickets.service';
import { AlertasService } from '../../../services/alertas/alertas.service';
import { LoginService } from '../../../services/login/login.service';
import { mostrarErrorBodega as mostrarError } from '../../solicitudes-bodega/solicitudes-bodega.errores';
import { corregirTicket, anularTicket, verHistorial, DepsTickets } from './tickets-acciones';

// RF-PEV-03 (AUT-055): tickets por proceso del día. El supervisor marca cada proceso por el trabajador que lo hizo;
// corregir o anular solo el mismo día (queda en el historial). Días anteriores: solo lectura.
@Component({
  selector: 'app-tickets-cronograma',
  templateUrl: './tickets-cronograma.component.html'
})
export class TicketsCronogramaComponent implements OnInit {
  idCliente: number;
  idCronograma: number;
  turno: string;
  fecha: string = null;
  meta: any = {};
  lineas: LineaTickets[] = [];
  repSel: { [lineaId: number]: number } = {};
  trabSel: { [lineaId: number]: number } = {};
  cargando = false;
  enviando = false;
  private deps: DepsTickets;

  constructor(private route: ActivatedRoute, private servicio: CronogramaTicketsService,
    private alertas: AlertasService, private loginService: LoginService) {
    this.deps = { servicio: servicio, alertas: alertas, login: loginService };
  }

  ngOnInit() {
    this.idCliente = Number(this.route.snapshot.paramMap.get('id_cliente'));
    this.idCronograma = Number(this.route.snapshot.paramMap.get('id_cronograma'));
    this.turno = this.route.snapshot.paramMap.get('turno');
    this.cargar();
  }

  get editable(): boolean {
    return ticketsEditables(this.meta);
  }

  get puedeEditarProcesos(): boolean {
    return puedeEditarProcesos(this.loginService);
  }

  cargar() {
    this.cargando = true;
    this.servicio.tablero(this.idCronograma, this.fecha || '').subscribe(
      (r) => {
        this.meta = r.meta;
        this.fecha = r.meta.fecha;
        this.lineas = r.data;
        this.lineas.forEach((l) => {
          const reps = l.repeticiones.map((x) => x.repeticion);
          if (reps.indexOf(this.repSel[l.linea_id]) === -1) { this.repSel[l.linea_id] = reps[reps.length - 1]; }
        });
        this.cargando = false;
      },
      (e: HttpErrorResponse) => { this.cargando = false; mostrarError(e, this.alertas, this.loginService); }
    );
  }

  repeticiones(l: LineaTickets): number[] {
    return l.repeticiones.map((r) => r.repeticion);
  }

  repActual(l: LineaTickets) {
    return l.repeticiones.filter((r) => r.repeticion === this.repSel[l.linea_id])[0];
  }

  ticket(l: LineaTickets, p: ProcesoTarea): TicketProceso {
    const rep = this.repActual(l);
    return rep ? rep.tickets.filter((t) => t.actividad_paso_id === p.id && t.estado === 'VIGENTE')[0] : undefined;
  }

  // AUT-057 (diseño): procesos marcados en la repetición elegida, para mostrar el avance "2/3".
  hechos(l: LineaTickets): number {
    return l.pasos.filter((p) => !!this.ticket(l, p)).length;
  }

  completadas(): number {
    return this.lineas.filter((l) => l.repeticiones.some((r) => r.estado === 'COMPLETADA')).length;
  }

  // Repetir la actividad en el día: abre una repetición nueva (se guarda al marcar su primer proceso).
  nuevaRepeticion(l: LineaTickets) {
    if (!abrirRepeticion(l, this.alertas)) { return; }
    this.repSel[l.linea_id] = l.repeticiones[l.repeticiones.length - 1].repeticion;
  }

  marcar(l: LineaTickets, p: ProcesoTarea) {
    const trabajador = this.trabSel[l.linea_id];
    if (!trabajador) { this.alertas.showNotification('Elige primero el trabajador que hizo el proceso', 'warning'); return; }
    this.enviando = true;
    this.servicio.marcar(l.linea_id, p.id, this.repSel[l.linea_id], trabajador, this.meta.fecha).subscribe(
      () => { this.enviando = false; this.cargar(); },
      (e: HttpErrorResponse) => { this.enviando = false; mostrarError(e, this.alertas, this.loginService); this.cargar(); }
    );
  }

  corregir(t: TicketProceso, l: LineaTickets) { corregirTicket(this.deps, t, l.trabajadores, () => this.cargar()); }
  anular(t: TicketProceso) { anularTicket(this.deps, t, () => this.cargar()); }
  historial(t: TicketProceso) { verHistorial(this.deps, t); }
}

/** Se marca hoy o un día pasado del cronograma en curso, nunca un día futuro (misma regla que el backend). */
export function ticketsEditables(meta: any): boolean {
  return !!meta && meta.estado_cronograma === 1 && meta.fecha <= meta.hoy && meta.fecha >= meta.fecha_inicio && meta.fecha <= meta.fecha_termino;
}

export function diaFuturo(meta: any): boolean {
  return !!meta && !!meta.fecha && meta.fecha > meta.hoy;
}

export function puedeEditarProcesos(login: LoginService): boolean {
  const u = login.obtenerDatosUsuario();
  const rol = u && u.role ? u.role.nombre : '';
  return rol === 'Administrador' || rol === 'Gerencial';
}

/** Agrega la repetición siguiente (máx. 20, como el backend). */
export function abrirRepeticion(l: LineaTickets, alertas: AlertasService): boolean {
  const siguiente = Math.max.apply(null, l.repeticiones.map((r) => r.repeticion)) + 1;
  if (siguiente > 20) { alertas.alertaErrorMsj('Límite alcanzado', 'Una tarea admite hasta 20 repeticiones por día.'); return false; }
  l.repeticiones.push({ repeticion: siguiente, estado: 'INCOMPLETA', tickets: [] });
  return true;
}
