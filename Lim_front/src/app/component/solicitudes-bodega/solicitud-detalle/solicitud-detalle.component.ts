import { Component, OnInit } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { HttpErrorResponse } from '@angular/common/http';
import swal from 'sweetalert2';

import { RecepcionBodegaService } from '../../../services/recepcion-bodega/recepcion-bodega.service';
import { SolicitudBodegaService } from '../../../services/solicitud-bodega/solicitud-bodega.service';
import { AlertasService } from '../../../services/alertas/alertas.service';
import { LoginService } from '../../../services/login/login.service';
import { SolicitudBodega, AccionesSolicitud, BADGE_ESTADO, RespuestaBodega, ItemSolicitud, CategoriaProducto, SECCIONES_CATEGORIA, ETIQUETA_TIPO_INCIDENCIA, ETIQUETA_ESTADO_INCIDENCIA, ETIQUETA_RESOLUCION, IncidenciaEntrega, ResolucionIncidencia } from '../../../model/solicitud-bodega';
import { mostrarErrorBodega } from '../solicitudes-bodega.errores';

// RF-BOD-01: detalle con ítems; aprobación y anulación según meta.acciones (lo decide el backend)
@Component({
  selector: 'app-solicitud-detalle',
  templateUrl: './solicitud-detalle.component.html',
  styleUrls: ['../solicitudes-bodega.css']
})
export class SolicitudDetalleComponent implements OnInit {
  solicitud: SolicitudBodega = null;
  acciones: AccionesSolicitud = { puede_anular: false, puede_aprobar: false };
  badge = BADGE_ESTADO;
  readonly tipoIncidencia = ETIQUETA_TIPO_INCIDENCIA;
  readonly estadoIncidencia = ETIQUETA_ESTADO_INCIDENCIA;
  readonly etiquetaResolucion = ETIQUETA_RESOLUCION;
  readonly secciones = SECCIONES_CATEGORIA;
  loading = false;
  enviando = false;
  esSupervisor = false;

  constructor(
    private route: ActivatedRoute,
    private router: Router,
    private solicitudService: SolicitudBodegaService,
    private recepcionService: RecepcionBodegaService,
    private alertas: AlertasService,
    private loginService: LoginService
  ) {}

  ngOnInit() {
    this.esSupervisor = this.loginService.esSupervisor();
    this.cargar();
  }

  //OBTENER LA SOLICITUD DE LA URL
  cargar() {
    const id = Number(this.route.snapshot.paramMap.get('id'));
    this.loading = true;
    this.solicitudService.obtener(id).subscribe(
      (r) => {
        this.aplicar(r);
        this.loading = false;
      },
      (error: HttpErrorResponse) => {
        this.loading = false;
        mostrarErrorBodega(error, this.alertas, this.loginService);
      }
    );
  }

  private aplicar(r: RespuestaBodega<SolicitudBodega>) {
    this.solicitud = r.data;
    this.acciones = r.meta.acciones || { puede_anular: false, puede_aprobar: false };
  }

  //APROBAR: DESCUENTA STOCK Y LO FALTANTE QUEDA "A COMPRAR"
  aprobar() {
    swal.fire({
      title: '¿Aprobar la solicitud?',
      text: 'Se descontará del stock lo disponible y lo faltante quedará para comprar.',
      icon: 'question',
      showCancelButton: true,
      buttonsStyling: false,
      allowOutsideClick: false,
      allowEscapeKey: false,
      customClass: { confirmButton: 'btn btn-success', cancelButton: 'btn btn-danger' },
      confirmButtonText: 'Si, ¡Aprobar!',
      cancelButtonText: 'Cancelar'
    }).then((resultado) => {
      if (!resultado.value) { return; }
      this.enviando = true;
      this.solicitudService.aprobar(this.solicitud.id).subscribe(
        (r) => {
          this.aplicar(r);
          this.enviando = false;
          this.alertas.alertaExitoMsj('Solicitud aprobada');
        },
        (error: HttpErrorResponse) => {
          this.enviando = false;
          mostrarErrorBodega(error, this.alertas, this.loginService);
        }
      );
    });
  }

  //ANULAR (NO SE BORRA; QUEDA EN AUDITORIA CON EL MOTIVO)
  anular() {
    swal.fire({
      title: '¿Estas seguro?',
      text: 'La solicitud quedará anulada. Esta acción no se puede deshacer.',
      icon: 'warning',
      input: 'text',
      inputPlaceholder: 'Motivo (opcional)',
      inputAttributes: { maxlength: '500' },
      showCancelButton: true,
      buttonsStyling: false,
      allowOutsideClick: false,
      allowEscapeKey: false,
      customClass: { confirmButton: 'btn btn-success', cancelButton: 'btn btn-danger' },
      confirmButtonText: 'Si, ¡Anular!',
      cancelButtonText: 'Cancelar'
    }).then((resultado) => {
      if (resultado.dismiss || resultado.value === undefined) { return; }
      this.enviando = true;
      this.solicitudService.anular(this.solicitud.id, resultado.value || '').subscribe(
        (r) => {
          this.aplicar(r);
          this.enviando = false;
          this.alertas.alertaExitoMsj('Solicitud anulada');
        },
        (error: HttpErrorResponse) => {
          this.enviando = false;
          mostrarErrorBodega(error, this.alertas, this.loginService);
        }
      );
    });
  }

  //RF-BOD-13: DECIDIR UNA DIFERENCIA (SOLO ADMINISTRACION; LO VALIDA EL BACKEND)
  resolver(incidencia: IncidenciaEntrega): void {
    const opciones: ResolucionIncidencia[] = incidencia.tipo === 'NO_LLEGO'
      ? ['REPONER', 'SIN_REPOSICION', 'ENVIAR_DE_BODEGA', 'DEVOLVER_A_STOCK', 'RECHAZAR']
      : ['REPONER', 'SIN_REPOSICION', 'RECHAZAR'];
    const comun = {
      showCancelButton: true,
      buttonsStyling: false,
      allowOutsideClick: false,
      allowEscapeKey: false,
      customClass: { confirmButton: 'btn btn-success', cancelButton: 'btn btn-danger' },
      cancelButtonText: 'Cancelar'
    };
    swal.fire(Object.assign({}, comun, {
      title: 'Resolver incidencia',
      input: 'select' as 'select',
      inputOptions: opciones.reduce((m: { [r: string]: string }, r) => { m[r] = ETIQUETA_RESOLUCION[r]; return m; }, {}),
      confirmButtonText: 'Continuar'
    })).then((eleccion) => {
      if (eleccion.dismiss || !eleccion.value) { return; }
      const resolucion = eleccion.value as ResolucionIncidencia;
      swal.fire(Object.assign({}, comun, {
        title: ETIQUETA_RESOLUCION[resolucion],
        text: 'Esta decisión no se puede cambiar.',
        input: 'text' as 'text',
        inputPlaceholder: resolucion === 'RECHAZAR' ? 'Motivo del rechazo' : 'Motivo (opcional)',
        inputAttributes: { maxlength: '255' },
        confirmButtonText: 'Si, Resolver',
        inputValidator: (valor: string) => resolucion === 'RECHAZAR' && !valor.trim() ? 'Indica el motivo' : null
      })).then((motivo) => {
        if (motivo.dismiss || motivo.value === undefined) { return; }
        this.enviando = true;
        this.recepcionService.resolverIncidencia(incidencia.id, resolucion, String(motivo.value).trim()).subscribe(
          () => {
            this.enviando = false;
            this.alertas.alertaExitoMsj('Incidencia resuelta');
            this.cargar();
          },
          (error: HttpErrorResponse) => {
            this.enviando = false;
            mostrarErrorBodega(error, this.alertas, this.loginService);
          }
        );
      });
    });
  }

  itemsDe(categoria: CategoriaProducto): ItemSolicitud[] {
    // Sin categoría (producto inexistente) se muestra en Insumos, el valor por defecto de productos.categoria
    return (this.solicitud.items || []).filter((i) => (i.categoria || 'INSUMO') === categoria);
  }

  volver(): void {
    // Vuelve a la pantalla de origen si la pasó en state (p. ej. Inicio Bodega); si no, a la lista
    this.router.navigateByUrl((history.state && history.state.volver) || '/bodega/solicitudes');
  }
}
