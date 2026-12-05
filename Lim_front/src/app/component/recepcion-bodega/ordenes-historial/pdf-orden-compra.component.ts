import { Component, Input } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';

import { OrdenesHistorialService, DocumentoOrden } from '../../../services/recepcion-bodega/ordenes-historial.service';
import { AlertasService } from '../../../services/alertas/alertas.service';
import { LoginService } from '../../../services/login/login.service';
import { ETIQUETA_ORDEN } from '../../../model/recepcion-bodega';
import { mostrarErrorBodega } from '../../solicitudes-bodega/solicitudes-bodega.errores';
import { descargarPdfLimpiecito, fechaEmision } from './pdf-limpiecito';

// RF-BOD-03 (pedido del dueño): botón "Descargar PDF" de una orden puntual, con el diseño Limpiecito.
@Component({
  selector: 'app-pdf-orden-compra',
  templateUrl: './pdf-orden-compra.component.html',
  styleUrls: ['../../solicitudes-bodega/solicitudes-bodega.css', './ordenes-historial-pdf.css']
})
export class PdfOrdenCompraComponent {
  @Input() ordenId: number;

  doc: DocumentoOrden | null = null;
  generando = false;
  emision = '';
  etiqueta = ETIQUETA_ORDEN;

  constructor(
    private historialService: OrdenesHistorialService,
    private alertas: AlertasService,
    private loginService: LoginService
  ) {}

  descargar() {
    if (this.generando || !this.ordenId) { return; }
    this.generando = true;
    this.alertas.loading();
    const terminar = () => {
      this.doc = null;
      this.generando = false;
      this.alertas.cerrarAlerta();
    };
    this.historialService.documento(this.ordenId).subscribe(
      (r) => {
        this.emision = fechaEmision();
        this.doc = r.data;
        // Esperar a que Angular dibuje el documento antes de capturarlo.
        setTimeout(() => descargarPdfLimpiecito(document.getElementById('pdf-orden-' + this.ordenId),
          'Orden_compra_' + this.ordenId + '.pdf', 'Aseo Limpiecito · Orden de compra N° ' + this.ordenId).then(terminar, terminar));
      },
      (e: HttpErrorResponse) => {
        terminar();
        mostrarErrorBodega(e, this.alertas, this.loginService);
      }
    );
  }
}
