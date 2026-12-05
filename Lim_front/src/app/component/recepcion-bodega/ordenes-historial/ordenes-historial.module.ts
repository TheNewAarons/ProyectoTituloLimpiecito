import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { NgSelectModule } from '@ng-select/ng-select';

import { MaterialModule } from '../../../app.module';
import { LoadingModule } from 'src/app/loading/loading.module';
import { PaginacionModule } from '../../paginacion/paginacion';
import { OrdenesHistorialComponent } from './ordenes-historial.component';
import { BuscadorProveedorComponent } from './buscador-proveedor.component';
import { PdfOrdenCompraComponent } from './pdf-orden-compra.component';

// RF-BOD-03 (pedido del dueño): módulo propio para registrarlo en RecepcionBodegaModule agregando solo una línea.
// Exporta PdfOrdenCompraComponent para el detalle de la orden (OrdenRecepcionComponent).
@NgModule({
  imports: [CommonModule, FormsModule, RouterModule, NgSelectModule, MaterialModule, LoadingModule, PaginacionModule],
  declarations: [OrdenesHistorialComponent, BuscadorProveedorComponent, PdfOrdenCompraComponent],
  exports: [OrdenesHistorialComponent, PdfOrdenCompraComponent]
})
export class OrdenesHistorialModule {}
