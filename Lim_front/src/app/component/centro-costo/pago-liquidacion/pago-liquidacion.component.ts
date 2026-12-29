import { Component, EventEmitter, Input, OnInit, Output } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { formatDate } from '@angular/common';
import swal from 'sweetalert2';
import { LiquidacionService } from '../../../services/liquidacion/liquidacion.service';
import { AlertasService } from '../../../services/alertas/alertas.service';
import { LoginService } from '../../../services/login/login.service';
import { esAdministrador } from '../../../services/sesion/roles';

const escapar = (s: string) => String(s || '').replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');
const ROLES_RRHH = ['RRHH', 'Recursos Humanos']; // igual que ROL_RRHH_NOMBRES del backend

interface LiquidacionFila {
  id: number; estado: number; estado_pago?: string; liquido_pagar: number;
  fecha_pago?: string; fecha_creacion?: string; egreso_id?: number;
}

/** Fecha de pago: obligatoria, no futura y no anterior a la liquidación. Devuelve el error o null. Exportado para test. */
export function errorFechaPago(valor: string, desde: string, hoy: string): string | null {
  const ddmm = (f: string) => f.split('-').reverse().join('/');
  if (!valor) { return 'La fecha de pago es obligatoria'; }
  if (valor > hoy) { return 'La fecha de pago no puede ser futura'; }
  if (desde && valor < desde) { return 'La fecha de pago no puede ser anterior a la de la liquidación (' + ddmm(desde) + ')'; }
  return null;
}

// RF-CAJA-02: cerrar, pagar y revertir la liquidación desde la fila del trabajador en Ver Centro (mismos endpoints que Liquidaciones).
@Component({
  selector: 'app-pago-liquidacion',
  template: `
    <button *ngIf="liquidacion.estado == 1 && centroAbierto" mat-raised-button type="button" matTooltip="Cerrar Liquidación"
      aria-label="Cerrar Liquidación" class="btn btn-warning btn-round" (click)="cerrar()"><i class="material-icons">lock</i></button>
    <button *ngIf="liquidacion.estado == 0 && liquidacion.estado_pago == 'EN_ESPERA' && puedePagar" mat-raised-button type="button"
      matTooltip="Pagar Liquidación" aria-label="Pagar Liquidación" class="btn btn-success btn-round" (click)="pagar()"><i class="material-icons">attach_money</i></button>
    <button *ngIf="pagada && liquidacion.egreso_id && centroAbierto && esAdmin" mat-raised-button type="button"
      matTooltip="Revertir Pago" aria-label="Revertir Pago" class="btn btn-warning btn-round" (click)="revertir()"><i class="material-icons">undo</i></button>
  `
})
export class PagoLiquidacionComponent implements OnInit {
  @Input() liquidacion: LiquidacionFila;
  @Input() trabajador: string;
  @Input() centroAbierto: boolean;
  @Output() cambio = new EventEmitter<string>(); // mensaje de éxito: la pantalla recarga y lo muestra
  esAdmin = false;
  puedePagar = false;

  constructor(private servicio: LiquidacionService, private alertas: AlertasService, private login: LoginService) {}

  ngOnInit(): void {
    const usuario = this.login.obtenerDatosUsuario();
    const rol = usuario && usuario.role && usuario.role.nombre;
    this.esAdmin = esAdministrador(rol);
    this.puedePagar = this.esAdmin || ROLES_RRHH.indexOf(rol) !== -1;
  }

  get pagada(): boolean { return this.liquidacion.estado_pago === 'PAGADA'; }

  private get monto(): string { return '$' + (Number(this.liquidacion.liquido_pagar) || 0).toLocaleString('es-CL'); }

  cerrar(): void {
    swal.fire(this.dialogo('¿Cerrar la liquidación?', 'Cerrar', 'btn btn-warning', {
      html: 'Liquidación de <b>' + escapar(this.trabajador) + '</b> por <b>' + this.monto + '</b>.<br>Una vez cerrada no se edita y queda lista para pagar.'
    })).then((r) => {
      if (!r.value) { return; }
      this.alertas.loading();
      this.servicio.cerrarLiquidacion(this.liquidacion.id).subscribe(
        () => this.cambio.emit('Liquidación cerrada. Ya se puede pagar.'),
        (e: HttpErrorResponse) => this.error('No se pudo cerrar la liquidación', e)
      );
    });
  }

  pagar(): void {
    const hoy = formatDate(new Date(), 'yyyy-MM-dd', 'en-US'); // hora local, no UTC
    const desde = String(this.liquidacion.fecha_creacion || '').slice(0, 10);
    swal.fire(this.dialogo('Pagar liquidación', 'Pagar', 'btn btn-success', {
      html: 'Pagar a <b>' + escapar(this.trabajador) + '</b> por <b>' + this.monto + '</b>.<br><br><label for="cc-fecha-pago">Fecha de pago</label>' +
        '<input type="date" id="cc-fecha-pago" class="swal2-input" value="' + hoy + '" max="' + hoy + '">',
      preConfirm: () => {
        const valor = (document.getElementById('cc-fecha-pago') as HTMLInputElement).value;
        const error = errorFechaPago(valor, desde, hoy);
        if (error) { swal.showValidationMessage(error); return false; }
        return valor;
      }
    })).then((r) => {
      if (!r.value) { return; }
      this.alertas.loading();
      this.servicio.marcarComoPagada(this.liquidacion.id, r.value).subscribe(
        () => this.cambio.emit('Liquidación pagada.'),
        (e: HttpErrorResponse) => this.error('No se pudo pagar la liquidación', e)
      );
    });
  }

  // Motivo -> código de 6 dígitos al correo -> revierte (el backend lo exige).
  revertir(): void {
    swal.fire(this.dialogo('Revertir pago', 'Enviar código', 'btn btn-danger', {
      text: 'La liquidación vuelve a quedar por pagar y se anula su egreso en la caja. Ingresa el motivo; te enviaremos un código a tu correo.',
      input: 'text', inputPlaceholder: 'Motivo',
      inputValidator: (v: string) => {
        const largo = (v || '').trim().length;
        return largo < 5 || largo > 500 ? 'El motivo debe tener entre 5 y 500 caracteres' : null;
      }
    })).then((r) => {
      if (!r.value) { return; }
      this.alertas.loading();
      this.servicio.pedirCodigoReversionPago(this.liquidacion.id, r.value.trim()).subscribe(
        (envio) => { this.alertas.cerrarAlerta(); this.confirmarReversion(envio.data.correo); },
        (e: HttpErrorResponse) => this.error('No se pudo enviar el código', e)
      );
    });
  }

  private confirmarReversion(correo: string): void {
    swal.fire(this.dialogo('Código de confirmación', 'Revertir', 'btn btn-danger', {
      text: 'Enviamos un código de 6 dígitos a ' + correo + '. Vence en 10 minutos.',
      input: 'text', inputPlaceholder: '000000',
      inputAttributes: { maxlength: '6', inputmode: 'numeric', autocomplete: 'one-time-code' },
      showLoaderOnConfirm: true,
      inputValidator: (v: string) => /^\d{6}$/.test((v || '').trim()) ? null : 'Ingresa los 6 dígitos del código',
      preConfirm: (v: string) => this.servicio.revertirPago(this.liquidacion.id, v.trim()).toPromise()
        .catch((e: HttpErrorResponse) => { swal.showValidationMessage(escapar(this.mensaje(e))); })
    })).then((r) => {
      if (r.value) { this.alertas.loading(); this.cambio.emit('Pago revertido. La liquidación quedó por pagar.'); }
    });
  }

  private dialogo(title: string, confirmar: string, clase: string, extra: object): any {
    return Object.assign({
      title, showCancelButton: true, buttonsStyling: false, allowOutsideClick: false,
      customClass: { confirmButton: clase, cancelButton: 'btn btn-default' },
      confirmButtonText: confirmar, cancelButtonText: 'Cancelar'
    }, extra);
  }

  private mensaje(e: HttpErrorResponse): string {
    return (e && e.error && e.error.error && e.error.error.message) || 'Ha ocurrido un problema. Intenta nuevamente.';
  }

  private error(titulo: string, e: HttpErrorResponse): void {
    this.alertas.cerrarAlerta();
    this.alertas.alertaErrorMsj(titulo, this.mensaje(e));
  }
}
