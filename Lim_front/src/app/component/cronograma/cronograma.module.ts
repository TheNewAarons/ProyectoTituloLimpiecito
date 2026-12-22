import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { NgbModule } from '@ng-bootstrap/ng-bootstrap';
import { FormsModule, ReactiveFormsModule } from '@angular/forms';
import { CrearCronogramaComponent } from './crear-cronograma/crear-cronograma.component';
import { VerCronogramasComponent } from './ver-cronogramas/ver-cronogramas.component';
import { RouterModule } from '@angular/router';
import { CronogramaRoutes } from './cronograma.routing';
import { VerClientesComponent } from './ver-clientes/ver-clientes.component';
import { MaterialModule } from 'src/app/app.module';
import { VerCronogramaComponent } from './ver-cronograma/ver-cronograma.component';
import { MesPipe } from 'src/app/pipe/mes.pipe';
import { DialogCronogramaComponent } from './dialog-cronograma/dialog-cronograma.component';
import { EditarCronogramaComponent } from './editar-cronograma/editar-cronograma.component';
import { DialogAgregarComponent } from './dialog-agregar/dialog-agregar.component';
import { EstadoCronogramaPipe } from 'src/app/pipe/estado-cronograma.pipe';
import { AsignacionesCronogramaComponent } from './asignaciones-cronograma/asignaciones-cronograma.component'; // RF-PEV-02 (obs. 12)
import { PaginacionModule } from '../paginacion/paginacion';
import { TicketsCronogramaComponent } from './tickets-cronograma/tickets-cronograma.component'; // RF-PEV-03
import { ProcesosActividadComponent } from './procesos-actividad/procesos-actividad.component'; // RF-PEV-03
import { TicketsDiaComponent } from './tickets-dia/tickets-dia.component'; // RF-PEV-03: procesos en el diálogo del día
import { CierreCronogramaComponent } from './cierre-cronograma/cierre-cronograma.component'; // AUT-057: finalizar / reabrir
import { CronogramaVencidoPipe } from 'src/app/pipe/cronograma-vencido.pipe'; // AUT-057

@NgModule({
  declarations: [
    CrearCronogramaComponent,
    AsignacionesCronogramaComponent,
    TicketsCronogramaComponent,
    ProcesosActividadComponent,
    TicketsDiaComponent,
    CierreCronogramaComponent,
    CronogramaVencidoPipe,
    VerClientesComponent,
    VerCronogramasComponent,
    VerCronogramaComponent,
    MesPipe,
    DialogCronogramaComponent,
    EditarCronogramaComponent,
    DialogAgregarComponent,
    EstadoCronogramaPipe
  ],
  entryComponents:[DialogCronogramaComponent, DialogAgregarComponent],
  imports: [
    CommonModule,
    PaginacionModule, // AUT-024: tablas paginadas
    FormsModule,
    ReactiveFormsModule,
    NgbModule,
    MaterialModule,
    RouterModule.forChild(CronogramaRoutes)
  ]
})
export class CronogramaModule { }
