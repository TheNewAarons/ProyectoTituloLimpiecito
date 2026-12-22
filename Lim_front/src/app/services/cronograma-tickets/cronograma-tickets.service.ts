import { Injectable } from '@angular/core';
import { HttpClient, HttpHeaders, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import { LoginService } from '../login/login.service';

// RF-PEV-03 (AUT-055) — tickets por proceso del cronograma (/api/v1/cronograma-tickets).
export interface Respuesta<T> { ok: boolean; data: T; meta?: any; }
export interface ProcesoTarea { id: number; nombre: string; orden: number; estado?: number; columna_legacy?: string; }
export interface TicketProceso {
  id: number; actividad_paso_id: number; estado: string; trabajador_id: number;
  trabajador: string; marcado_por: string; marcado_at: string;
  corregible: boolean; // registrado hoy: se puede corregir o anular
}
export interface RepeticionTarea { repeticion: number; estado: string; tickets: TicketProceso[]; }
export interface LineaTickets {
  linea_id: number; tarea_id: number; tarea: string; actividad_id: number;
  pasos: ProcesoTarea[]; repeticiones: RepeticionTarea[];
  trabajadores: { id: number; nombre: string }[]; // asignados en PEV a la tarea ese día

}
export interface HistorialTicket {
  accion: string; fecha: string; usuario: string; motivo: string;
  trabajador_antes: string; trabajador_despues: string; estado_despues: string;
}

@Injectable({ providedIn: 'root' })
export class CronogramaTicketsService {
  private url = environment.url + '/api/v1/cronograma-tickets';

  constructor(private http: HttpClient, private loginService: LoginService) {}

  private opciones(params?: HttpParams) {
    return { headers: new HttpHeaders({ 'x-access-token': this.loginService.getToken() || '' }), params: params };
  }

  tablero(cronogramaId: number, fecha: string): Observable<Respuesta<LineaTickets[]>> {
    return this.http.get<Respuesta<LineaTickets[]>>(this.url + '/' + cronogramaId + '/tickets', this.opciones(new HttpParams().set('fecha', fecha)));
  }

  deLinea(lineaId: number, fecha: string): Observable<Respuesta<LineaTickets>> {
    return this.http.get<Respuesta<LineaTickets>>(this.url + '/lineas/' + lineaId + '/tickets', this.opciones(new HttpParams().set('fecha', fecha)));
  }

  marcar(lineaId: number, pasoId: number, repeticion: number, trabajadorId: number, fecha: string): Observable<Respuesta<any>> {
    return this.http.post<Respuesta<any>>(this.url + '/tickets',
      { linea_cronograma_id: lineaId, actividad_paso_id: pasoId, repeticion: repeticion, trabajador_id: trabajadorId, fecha: fecha }, this.opciones());
  }

  cambiarTrabajador(ticketId: number, trabajadorId: number, motivo?: string): Observable<Respuesta<any>> {
    return this.http.patch<Respuesta<any>>(this.url + '/tickets/' + ticketId, { trabajador_id: trabajadorId, motivo: motivo }, this.opciones());
  }

  anular(ticketId: number, motivo?: string): Observable<Respuesta<any>> {
    return this.http.patch<Respuesta<any>>(this.url + '/tickets/' + ticketId, { anular: true, motivo: motivo }, this.opciones());
  }

  historial(ticketId: number): Observable<Respuesta<HistorialTicket[]>> {
    return this.http.get<Respuesta<HistorialTicket[]>>(this.url + '/tickets/' + ticketId + '/historial', this.opciones());
  }

  procesos(actividadId: number): Observable<Respuesta<{ actividad: { id: number; nombre: string }; procesos: ProcesoTarea[] }>> {
    return this.http.get<Respuesta<any>>(this.url + '/actividades/' + actividadId + '/procesos', this.opciones());
  }

  crearProceso(actividadId: number, nombre: string): Observable<Respuesta<ProcesoTarea>> {
    return this.http.post<Respuesta<ProcesoTarea>>(this.url + '/actividades/' + actividadId + '/procesos', { nombre: nombre }, this.opciones());
  }

  editarProceso(id: number, cambios: { nombre?: string; estado?: number }): Observable<Respuesta<ProcesoTarea>> {
    return this.http.patch<Respuesta<ProcesoTarea>>(this.url + '/procesos/' + id, cambios, this.opciones());
  }

  // AUT-057: finalizar con confirmación / reabrir.
  resumenCierre(cronogramaId: number): Observable<Respuesta<ResumenCierre>> {
    return this.http.get<Respuesta<ResumenCierre>>(this.url + '/' + cronogramaId + '/cierre', this.opciones());
  }

  finalizar(cronogramaId: number, motivo?: string): Observable<Respuesta<any>> {
    return this.http.post<Respuesta<any>>(this.url + '/' + cronogramaId + '/finalizar', { motivo: motivo }, this.opciones());
  }

  reabrir(cronogramaId: number, motivo: string): Observable<Respuesta<any>> {
    return this.http.post<Respuesta<any>>(this.url + '/' + cronogramaId + '/reabrir', { motivo: motivo }, this.opciones());
  }
}

export interface ResumenCierre {
  cronograma_id: number; estado: number; fecha_termino: string; hoy: string; antes_de_termino: boolean;
  listas_abiertas: { pev: number; supervisor: number };
  dias_sin_registro: number; tareas_incompletas: number;
  pendientes: { linea: number; tarea: string; fecha: string; estado: 'SIN_REGISTRO' | 'INCOMPLETA' }[];
  puede_reabrir: boolean;
  historial: { accion: 'FINALIZAR' | 'REABRIR'; fecha: string; usuario: string; motivo: string }[];
}
