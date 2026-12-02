import { NgModule } from '@angular/core';
import { RouterModule } from '@angular/router';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';

import { ColaboradorRoutes } from './colaborador.routing';
import { TrabajadorComponent } from './trabajador/trabajador.component';
import { LiquidacionComponent } from './liquidacion/liquidacion.component';
import { PdfLiquidacionComponent } from './pdf-liquidacion/pdf-liquidacion.component';
import { MaterialModule } from '../../app.module';
import { HistorialModule } from '../historial/historial.module'; // RNF-SEC-02: botón Historial
import { FechaRangoModule } from '../fecha-rango/fecha-rango';
import { RangoNumeroModule } from '../rango-numero/rango-numero'; // AUT-041: gratificación 0-25 %

import { CrearTrabajadorComponent } from './crear-trabajador/crear-trabajador.component';
import { EditarTrabajadorComponent } from './editar-trabajador/editar-trabajador.component';

import { NgxCleaveDirectiveModule } from 'ngx-cleave-directive';
import { Ng2Rut } from 'ng2-rut';
import { NgbModule } from '@ng-bootstrap/ng-bootstrap';
import { VerTrabajadorComponent } from './ver-trabajador/ver-trabajador.component';
import { CrearAccesoTrabajadorComponent } from './crear-acceso-trabajador/crear-acceso-trabajador.component';

@NgModule({
  imports: [
    CommonModule,
    FechaRangoModule, // AUT-026: límites de fechas del trabajador
    HistorialModule,
    RangoNumeroModule,
    RouterModule.forChild(ColaboradorRoutes),
    NgbModule,
    FormsModule,
    //NgSelectModule,
    //NgOptionHighlightModule,
    MaterialModule,
    NgxCleaveDirectiveModule,
    Ng2Rut
  ],
  declarations: [
    TrabajadorComponent,
    LiquidacionComponent,
    PdfLiquidacionComponent,
    CrearTrabajadorComponent,
    EditarTrabajadorComponent,
    VerTrabajadorComponent,
    CrearAccesoTrabajadorComponent
  ]
})
export class ColaboradorModule {}
