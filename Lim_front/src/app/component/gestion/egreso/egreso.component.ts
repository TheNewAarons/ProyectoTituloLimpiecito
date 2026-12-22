import { Component, OnInit } from '@angular/core';
import { formatDate } from '@angular/common';
//MODELOS
import { Egreso } from '../../../model/egreso'
import { ResumenFacturas } from '../../../model/factura-pago';
//SERVICIOS
import { EgresoService } from '../../../services/egreso/egreso.service';
import { CajaService } from '../../../services/caja/caja.service';
import { LoginService } from '../../../services/login/login.service';

declare const $: any;
import swal from 'sweetalert2';
import { AlertasService } from 'src/app/services/alertas/alertas.service';
import { anularConCodigo } from '../anular-con-codigo';
import { esAdministrador } from 'src/app/services/sesion/roles';

@Component({
  selector: 'app-egreso',
  templateUrl: './egreso.component.html',
  styleUrls: ['./egreso.component.css']
})
export class EgresoComponent implements OnInit {

  public egreso:Egreso;
  public respuesta;
  public egresos;
  public usuario;
  public caja_activa;
  public page = 1;
  public pageSize = 12;
  //FILTROS DE LA LISTA (TEXTO Y ESTADO)
  public busqueda = '';
  public filtroEstado = '';
  public egresosFiltrados = [];

  //RF-FAC-01: estado de pago (facturas)
  public esAdmin = false;
  public resumenFacturas: ResumenFacturas;
  public hoy: string = EgresoComponent.hoySantiago();

  constructor(
    private egresoService:EgresoService,private cajaService:CajaService,
    private alertaService:AlertasService, private loginService: LoginService
  ) { }

  //RF-FAC-01: fecha de hoy en America/Santiago (no UTC, evita desincronizar "vencida" hasta 1 dia)
  private static hoySantiago(): string {
    const partes = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Santiago', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
    const anio = partes.filter(p => p.type === 'year')[0].value;
    const mes = partes.filter(p => p.type === 'month')[0].value;
    const dia = partes.filter(p => p.type === 'day')[0].value;
    return anio + '-' + mes + '-' + dia;
  }

  ngOnInit() {
    //cambiar estito pe
    this.usuario = this.loginService.obtenerDatosUsuario();
    const nombreRol = this.usuario && this.usuario.role && this.usuario.role.nombre;
    this.esAdmin = esAdministrador(nombreRol); // RNF-SEC-03: Administrador o Gerencial
    this.obtenerCaja();
    this.egreso = new Egreso(1,'0',"",null,1,null,1,null,null,null,null,null,'PAGADA',null);
    this.obtenerEgresos();
    if (this.esAdmin) {
      this.obtenerResumenFacturas();
    }
  }

  //RESUMEN DE FACTURAS POR COBRAR/POR PAGAR (INFORMATIVO)
  obtenerResumenFacturas(): void {
    this.egresoService.obtenerResumenFacturas().subscribe(
      response => { this.resumenFacturas = response.data; },
      error => { console.log(error); }
    );
  }

  //SI EL TIPO DE DOCUMENTO ES FACTURA, EL ESTADO DE PAGO POR DEFECTO ES PENDIENTE
  cambioTipoDocumento(): void {
    this.egreso.estado_pago = this.egreso.tipo_documento === 'FACTURA' ? 'PENDIENTE' : 'PAGADA';
  }

  //AUT-038: ANULADO = FACTURA CON estado_pago ANULADA O EGRESO SIN FACTURA CON estado -1 (ANULAR CON CODIGO, AUT-030)
  estaAnulado(egreso: Egreso): boolean {
    return egreso.estado_pago === 'ANULADA' || Number(egreso.estado) === -1;
  }

  //UN EGRESO ESTA VENCIDO SI ESTA PENDIENTE Y SU FECHA DE VENCIMIENTO YA PASO
  estaVencido(egreso: Egreso): boolean {
    return egreso.estado_pago === 'PENDIENTE' && !!egreso.fecha_vencimiento && egreso.fecha_vencimiento < this.hoy;
  }

  //CLASE DEL BADGE SEGUN EL ESTADO DE PAGO
  claseBadgeEstadoPago(egreso: Egreso): string {
    if (this.estaAnulado(egreso)) { return 'badge badge-danger'; }
    if (egreso.estado_pago === 'PAGADA') { return 'badge badge-success'; }
    if (egreso.estado_pago === 'ANULADA') { return 'badge badge-danger'; }
    return this.estaVencido(egreso) ? 'badge badge-danger' : 'badge badge-warning';
  }

  //TEXTO DEL BADGE SEGUN EL ESTADO DE PAGO
  textoBadgeEstadoPago(egreso: Egreso): string {
    if (this.estaAnulado(egreso)) { return 'Anulada'; }
    if (egreso.estado_pago === 'PAGADA') { return 'Pagada'; }
    if (egreso.estado_pago === 'ANULADA') { return 'Anulada'; }
    return this.estaVencido(egreso) ? 'Vencida' : 'Pendiente';
  }

  //MOSTRAR EL ERROR ENTREGADO POR EL BACKEND (spec §2.6)
  private mostrarErrorBackend(error): void {
    this.alertaService.cerrarAlerta();
    const mensaje = (error && error.error && error.error.error && error.error.error.message)
      ? error.error.error.message
      : 'Ha ocurrido un problema al procesar la solicitud.';
    this.alertaService.alertaErrorMsj(mensaje);
  }

  //MARCAR UN EGRESO (FACTURA) COMO PAGADO
  marcarComoPagado(egreso: Egreso): void {
    swal.fire({
      title: 'Marcar como pagado',
      html: '<label>Fecha de pago</label>' +
        '<input type="date" id="swal-fecha-pago-egreso" class="swal2-input" value="' + this.hoy + '">',
      showCancelButton: true,
      buttonsStyling: false,
      allowOutsideClick: false,
      allowEscapeKey: false,
      customClass: { confirmButton: 'btn btn-success', cancelButton: 'btn btn-danger' },
      confirmButtonText: 'Si, Marcar Pagado!',
      cancelButtonText: 'Cancelar',
      preConfirm: () => {
        const campo = document.getElementById('swal-fecha-pago-egreso') as HTMLInputElement;
        if (!campo || !campo.value) {
          swal.showValidationMessage('La fecha de pago es obligatoria');
          return false;
        }
        return campo.value;
      }
    }).then(result => {
      if (result.value) {
        this.alertaService.loading();
        this.egresoService.marcarComoPagado(egreso.id, result.value).subscribe(
          () => {
            this.alertaService.cerrarAlerta();
            this.alertaService.alertaExitoMsj('Egreso marcado como pagado.');
            this.obtenerEgresos();
            this.obtenerResumenFacturas();
          },
          error => this.mostrarErrorBackend(error)
        );
      }
    });
  }

  //ANULAR UN EGRESO (FACTURA): REEMPLAZA ELIMINAR, NUNCA SE BORRA EL REGISTRO
  // AUT-029 (RNF-SEC-02): anular es irreversible -> motivo y código por correo.
  anularEgreso(egreso: Egreso): void {
    anularConCodigo({
      tipo: 'egresos', id: egreso.id, titulo: 'Anular egreso',
      advertencia: 'La anulación no se puede deshacer' + (egreso.estado_pago === 'PAGADA' ? ' y el monto saldrá de la caja.' : '.'),
      exito: 'Egreso anulado correctamente.',
      servicio: this.egresoService, alertas: this.alertaService,
      alTerminar: () => { this.obtenerEgresos(); this.obtenerResumenFacturas(); }
    });
  }

  //REVERTIR EL PAGO DE UN EGRESO (SOLO ADMIN)
  revertirPagoEgreso(egreso: Egreso): void {
    swal.fire({
      title: 'Revertir pago',
      text: 'Ingresa el motivo de la reversión.',
      input: 'text',
      inputPlaceholder: 'Motivo',
      showCancelButton: true,
      buttonsStyling: false,
      allowOutsideClick: false,
      allowEscapeKey: false,
      customClass: { confirmButton: 'btn btn-danger', cancelButton: 'btn btn-default' },
      confirmButtonText: 'Si, Revertir!',
      cancelButtonText: 'Cancelar',
      inputValidator: (valor: string) => (!valor || valor.trim().length === 0) ? 'El motivo es obligatorio' : null
    }).then(result => {
      if (result.value) {
        this.alertaService.loading();
        this.egresoService.revertirPagoEgreso(egreso.id, result.value).subscribe(
          () => {
            this.alertaService.cerrarAlerta();
            this.alertaService.alertaExitoMsj('Pago revertido correctamente.');
            this.obtenerEgresos();
            this.obtenerResumenFacturas();
          },
          error => this.mostrarErrorBackend(error)
        );
      }
    });
  }

  //OBTENER CAJA ACTIVA
  obtenerCaja(){
    this.cajaService.obtenerCajaActiva().subscribe(
      response => {
        this.respuesta = response;
        this.caja_activa = this.respuesta.caja;
      },
      error => {
        console.log(error)
      }
    )
  }
  //CREAR EGRESO
  crearEgreso(valid){
    this.egreso.monto = this.egreso.monto.replace(/,/g,'');
    if(valid){
      this.egreso.cajaId = this.caja_activa.id;
      this.egreso.fecha = formatDate(new Date(),'yyyy-MM-dd HH:mm:ss','en-US');
      this.egresoService.crearEgreso(this.egreso).subscribe(
        response => {
          this.obtenerEgresos();
          this.obtenerResumenFacturas();
          this.egreso = new Egreso(1,'0',"",null,1,null,1,5,null,null,null,null,'PAGADA',null);
          $("#createModal").modal('hide');
          this.alertaService.alertaExitoMsj('Egreso Creado Correctamente')
        },
        error => this.mostrarErrorBackend(error)
      );
    }
  }
  //OBTENER TODOS LOS EGRESOS
  obtenerEgresos(){
    this.egresoService.obtenerEgresos().subscribe(
      response => {
        this.respuesta = response;
        this.egresos = this.respuesta.egresos;
        this.filtrarEgresos();
      },
      error => {
        console.log(error);
      }
    )
  }
  //FILTRAR POR TEXTO (USUARIO, DESCRIPCION, DOCUMENTO) Y POR ESTADO (TEXTO DEL BADGE)
  filtrarEgresos(): void {
    const texto = this.busqueda.trim().toLowerCase();
    this.egresosFiltrados = (this.egresos || []).filter((e: Egreso & { usuario?: { nombre: string } }) => {
      if (this.filtroEstado && this.textoBadgeEstadoPago(e) !== this.filtroEstado) { return false; }
      if (!texto) { return true; }
      const campos = [e.usuario && e.usuario.nombre, e.comentario, e.tipo_documento, e.numero_documento];
      return campos.some(c => !!c && String(c).toLowerCase().indexOf(texto) !== -1);
    });
    this.page = 1;
  }
  //ANULAR EGRESO SIN DOCUMENTO (ANTES "ELIMINAR"): AUT-030, MISMO FLUJO CON MOTIVO Y CODIGO QUE LAS FACTURAS.
  // El backend lo anula con estado -1 (sale de la caja) y avisa si la caja está cerrada o es pago de liquidación.
  eliminarEgreso(id: number): void {
    const egreso = (this.egresos || []).find((e: Egreso) => e.id === id);
    anularConCodigo({
      tipo: 'egresos', id: id, titulo: 'Anular egreso',
      advertencia: 'La anulación no se puede deshacer y el monto' + (egreso && egreso.monto ? ' ($' + Number(egreso.monto).toLocaleString('es-CL') + ')' : '') + ' saldrá de la caja.',
      exito: 'Egreso anulado correctamente.',
      servicio: this.egresoService, alertas: this.alertaService,
      alTerminar: () => { this.obtenerEgresos(); if (this.esAdmin) { this.obtenerResumenFacturas(); } }
    });
  }
  //OPCIONES PARA QUE FORMATEE VALOR EN INPUT
  cleaveOptions = {
    numeral: true,
    delimiter: ',',
    blocks: [3]
  }

}
