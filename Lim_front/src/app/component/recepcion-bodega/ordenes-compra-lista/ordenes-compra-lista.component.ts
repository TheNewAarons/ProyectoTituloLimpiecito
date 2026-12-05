import { Component, OnInit } from '@angular/core';
import { Router } from '@angular/router';
import { MatDialog } from '@angular/material';
import { HttpErrorResponse } from '@angular/common/http';
import swal from 'sweetalert2';

import { RecepcionBodegaService } from '../../../services/recepcion-bodega/recepcion-bodega.service';
import { AlertasService } from '../../../services/alertas/alertas.service';
import { LoginService } from '../../../services/login/login.service';
import { OrdenResumen, FILTROS_ORDEN, ETIQUETA_ORDEN, BADGE_ORDEN } from '../../../model/recepcion-bodega';
import { ResultadoGenerarOrdenes } from '../../../model/recepcion-bodega';
import { RecepcionesHistorialDialogoComponent } from '../recepciones-historial/recepciones-historial-dialogo.component';
import { GenerarOrdenesDialogoComponent } from '../generar-ordenes/generar-ordenes-dialogo.component';
import { mostrarErrorBodega } from '../../solicitudes-bodega/solicitudes-bodega.errores';

// RF-BOD-04: órdenes de compra para confirmar recepción (por defecto, las que están por recibir)
@Component({
  selector: 'app-ordenes-compra-lista',
  templateUrl: './ordenes-compra-lista.component.html',
  styleUrls: ['../../solicitudes-bodega/solicitudes-bodega.css']
})
export class OrdenesCompraListaComponent implements OnInit {
  ordenes: OrdenResumen[] = [];
  filtros = FILTROS_ORDEN;
  etiqueta = ETIQUETA_ORDEN;
  badge = BADGE_ORDEN;
  estado = FILTROS_ORDEN[0].valor;
  page = 1;
  pageSize = 20;
  total = 0;
  loading = false;
  enviando = false;

  constructor(
    private recepcionService: RecepcionBodegaService,
    private alertas: AlertasService,
    private loginService: LoginService,
    private router: Router,
    private dialog: MatDialog
  ) {}

  ngOnInit() {
    this.estado = ''; // Abre en "Todas" (la más reciente primero, por id DESC en el backend) para que la OC recién creada se vea
    this.cargar();
  }

  cargar() {
    this.loading = true;
    this.recepcionService.listarOrdenes(this.estado, this.page, this.pageSize).subscribe(
      (r) => {
        this.ordenes = r.data;
        this.total = r.meta.total || 0;
        this.loading = false;
      },
      (error: HttpErrorResponse) => {
        this.loading = false;
        this.ordenes = [];
        mostrarErrorBodega(error, this.alertas, this.loginService);
      }
    );
  }

  filtrar() {
    this.page = 1;
    this.cargar();
  }

  // RF-BOD-03: OC manual, sin depender del stock
  nueva(): void {
    this.router.navigate(['/bodega/ordenes-compra/nueva']);
  }

  ver(id: number) {
    this.router.navigate(['/bodega/ordenes-compra', id]);
  }

  // Historial de recepciones (quién, motivos de parcial, documentos y rechazos) con el formato de app-historial
  historial(o: OrdenResumen): void {
    this.dialog.open(RecepcionesHistorialDialogoComponent, { width: '760px', maxWidth: '95vw', data: { ordenId: o.id } });
  }

  // RF-BOD-03: crea una OC BORRADOR por proveedor con los faltantes de la lista de compra
  // RF-BOD-08: si algún faltante tiene un proveedor alternativo, primero se pregunta a quién pedirlo
  generar(): void {
    this.enviando = true;
    this.recepcionService.listaCompra().subscribe(
      (r) => {
        const hayAlternativas = r.data.some((f) => f.proveedores.some((p) => p.activo && p.proveedor_id !== f.proveedor_id));
        if (!hayAlternativas) { this.crearOrdenes({}); return; }
        this.dialog.open(GenerarOrdenesDialogoComponent, { width: '800px', maxWidth: '95vw', data: r.data }).afterClosed()
          .subscribe((asignaciones) => {
            if (asignaciones) { this.crearOrdenes(asignaciones); } else { this.enviando = false; }
          });
      },
      (error: HttpErrorResponse) => {
        this.enviando = false;
        mostrarErrorBodega(error, this.alertas, this.loginService);
      }
    );
  }

  private crearOrdenes(asignaciones: { [productoId: number]: number }): void {
    this.alertas.loading();
    this.recepcionService.generarOrdenes(asignaciones).subscribe(
      (r) => {
        this.enviando = false;
        const d = r.data;
        this.alertas.cerrarAlerta();
        this.mostrarResultadoGenerar(d); // AUT-026: el ícono depende del resultado y se listan los productos sin proveedor
        this.estado = 'BORRADOR';
        this.filtrar();
      },
      (error: HttpErrorResponse) => {
        this.enviando = false;
        mostrarErrorBodega(error, this.alertas, this.loginService);
      }
    );
  }

  // Retroalimentación: antes siempre salía el ticket de éxito, aunque no se creara nada.
  private mostrarResultadoGenerar(d: ResultadoGenerarOrdenes): void {
    const esc = (s: string) => String(s).replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');
    const sin = d.sin_proveedor.map((p: any) => esc(p.producto || 'Producto #' + p.producto_id));
    const partes: string[] = [];
    if (d.omitidas.length) { partes.push(d.omitidas.length + ' proveedor(es) ya tenían un borrador: revíselo antes de generar otro.'); }
    if (sin.length) {
      partes.push('<b>' + sin.length + ' producto(s) sin proveedor</b> no se pudieron pedir:' +
        '<ul class="text-left mt-2 mb-0">' + sin.map((n) => '<li>' + n + '</li>').join('') + '</ul>');
    }
    let titulo: string;
    let icono: 'success' | 'warning' | 'info';
    if (d.creadas.length) {
      titulo = d.creadas.length + ' orden(es) creada(s) en borrador';
      icono = sin.length ? 'warning' : 'success';
    } else if (sin.length) {
      titulo = 'No se pudo generar ninguna orden';
      icono = 'warning';
    } else if (d.omitidas.length) {
      titulo = 'No se crearon órdenes nuevas';
      icono = 'info';
    } else {
      titulo = 'No hay faltantes pendientes de compra';
      icono = 'info';
      partes.push('Las solicitudes de bodega no tienen productos por reponer.');
    }
    swal.fire({
      title: titulo,
      html: partes.join('<br>'),
      icon: icono,
      buttonsStyling: false,
      showCancelButton: sin.length > 0,
      confirmButtonText: 'Ok',
      cancelButtonText: 'Asignar proveedores',
      customClass: { confirmButton: 'btn btn-success', cancelButton: 'btn btn-info ml-2' }
    }).then((r) => {
      if (r.dismiss === swal.DismissReason.cancel) { this.router.navigate(['/bodega/proveedores']); }
    });
  }

  enviar(o: OrdenResumen): void {
    swal.fire({
      title: '¿Enviar la orden N° ' + o.id + '?',
      text: 'Se enviará por correo a ' + (o.proveedor || 'el proveedor') + ' y ya no podrá editarse.',
      icon: 'warning',
      showCancelButton: true,
      buttonsStyling: false,
      allowOutsideClick: false,
      allowEscapeKey: false,
      customClass: { confirmButton: 'btn btn-success', cancelButton: 'btn btn-danger' },
      confirmButtonText: 'Si, ¡Enviar!',
      cancelButtonText: 'Cancelar'
    }).then((resultado) => {
      if (!resultado.value) { return; }
      this.enviando = true;
      this.alertas.loading();
      this.recepcionService.enviarOrden(o.id).subscribe(
        () => {
          this.enviando = false;
          this.alertas.cerrarAlerta();
          this.alertas.alertaExitoMsj('Orden enviada al proveedor');
          this.cargar();
        },
        (error: HttpErrorResponse) => {
          this.enviando = false;
          mostrarErrorBodega(error, this.alertas, this.loginService);
        }
      );
    });
  }
}
