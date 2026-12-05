import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';

import { MaterialModule } from '../../app.module';
import { EntregaSolicitudComponent } from './entrega-solicitud.component';
import { ConfirmarRecepcionComponent } from './confirmar-recepcion.component';

// RF-BOD-04: módulo sin rutas para usar <app-entrega-solicitud> dentro del detalle de la solicitud.
@NgModule({
  imports: [CommonModule, FormsModule, MaterialModule],
  declarations: [EntregaSolicitudComponent, ConfirmarRecepcionComponent],
  exports: [EntregaSolicitudComponent, ConfirmarRecepcionComponent]
})
export class EntregaSolicitudModule {}
