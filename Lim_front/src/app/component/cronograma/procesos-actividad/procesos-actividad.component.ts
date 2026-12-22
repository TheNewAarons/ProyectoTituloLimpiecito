import { Component, OnInit } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { Location } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import swal from 'sweetalert2';
import { CronogramaTicketsService, ProcesoTarea } from '../../../services/cronograma-tickets/cronograma-tickets.service';
import { AlertasService } from '../../../services/alertas/alertas.service';
import { LoginService } from '../../../services/login/login.service';
import { mostrarErrorBodega as mostrarError } from '../../solicitudes-bodega/solicitudes-bodega.errores';

// RF-PEV-03 (AUT-055): procesos (pasos) de una tarea. Solo admin/gerencial. Se desactivan, no se borran;
// los cambios aplican a todas las tareas de la misma actividad.
@Component({
  selector: 'app-procesos-actividad',
  templateUrl: './procesos-actividad.component.html'
})
export class ProcesosActividadComponent implements OnInit {
  actividadId: number;
  actividad: { id: number; nombre: string } = null;
  procesos: ProcesoTarea[] = [];
  nuevo = '';
  cargando = false;

  constructor(private route: ActivatedRoute, private location: Location, private servicio: CronogramaTicketsService,
    private alertas: AlertasService, private loginService: LoginService) {}

  ngOnInit() {
    this.actividadId = Number(this.route.snapshot.paramMap.get('id_actividad'));
    this.cargar();
  }

  volver() { this.location.back(); }

  cargar() {
    this.cargando = true;
    this.servicio.procesos(this.actividadId).subscribe(
      (r) => { this.actividad = r.data.actividad; this.procesos = r.data.procesos; this.cargando = false; },
      (e: HttpErrorResponse) => { this.cargando = false; mostrarError(e, this.alertas, this.loginService); }
    );
  }

  agregar() {
    const nombre = (this.nuevo || '').trim();
    if (!nombre) { return; }
    this.servicio.crearProceso(this.actividadId, nombre).subscribe(
      () => { this.nuevo = ''; this.alertas.showNotification('Proceso agregado', 'success'); this.cargar(); },
      (e: HttpErrorResponse) => mostrarError(e, this.alertas, this.loginService)
    );
  }

  renombrar(p: ProcesoTarea) {
    swal.fire({
      title: 'Renombrar proceso', input: 'text', inputValue: p.nombre, showCancelButton: true,
      confirmButtonText: 'Guardar', cancelButtonText: 'Cancelar',
      inputValidator: (v) => (!v || !v.trim() || v.trim().length > 100) ? 'Escribe un nombre de 1 a 100 caracteres' : null
    }).then((r) => {
      if (!r.value || r.value.trim() === p.nombre) { return; }
      this.editar(p, { nombre: r.value.trim() }, 'Proceso renombrado');
    });
  }

  cambiarEstado(p: ProcesoTarea) {
    this.editar(p, { estado: p.estado === 1 ? 0 : 1 }, p.estado === 1 ? 'Proceso desactivado' : 'Proceso activado');
  }

  private editar(p: ProcesoTarea, cambios: { nombre?: string; estado?: number }, ok: string) {
    this.servicio.editarProceso(p.id, cambios).subscribe(
      () => { this.alertas.showNotification(ok, 'success'); this.cargar(); },
      (e: HttpErrorResponse) => mostrarError(e, this.alertas, this.loginService)
    );
  }
}
