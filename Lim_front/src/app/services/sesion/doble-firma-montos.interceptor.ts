import { Injectable, NgModule } from '@angular/core';
import { HTTP_INTERCEPTORS, HttpErrorResponse, HttpEvent, HttpHandler, HttpInterceptor, HttpRequest, HttpResponse } from '@angular/common/http';
import { Observable, from, of, throwError } from 'rxjs';
import { catchError, filter, switchMap } from 'rxjs/operators';
import swal from 'sweetalert2';
import { environment } from '../../../environments/environment';
import { esBackendPropio } from './token-sesion.interceptor';

/**
 * RF-CAJA-01 — Aprobación de montos sobre el tope, sin tocar las pantallas antiguas: crear centro de costo,
 * crear cliente y editar la facturación de un cliente.
 * Si el guardado responde 409 DOBLE_FIRMA_REQUERIDA: pide el motivo, envía el código a OTRO administrador
 * (/api/v1/centros-costo/doble-firma/codigo), pide ingresarlo y reintenta el guardado con el código.
 * La pantalla solo ve el resultado final (éxito, o el error si se cancela).
 */
export const HEADER_DOBLE_FIRMA = 'x-codigo-doble-firma';
const clp = (n: number) => '$' + Math.round(Number(n) || 0).toLocaleString('es-CL');
const mensaje = (e: any) => (e && e.error && e.error.error && e.error.error.message) || 'No se pudo completar la acción.';

export function esGuardadoConMonto(req: HttpRequest<any>): boolean {
  if (!esBackendPropio(req.url)) { return false; }
  const ruta = req.url.split('?')[0];
  return (req.method === 'POST' && /\/(centro|cliente)\/crear$/.test(ruta)) || (req.method === 'PUT' && /\/cliente\/editar\/\d+$/.test(ruta));
}

export function pideDobleFirma(e: any): boolean {
  return e instanceof HttpErrorResponse && e.status === 409 && !!e.error && !!e.error.error && e.error.error.code === 'DOBLE_FIRMA_REQUERIDA';
}

@Injectable()
export class DobleFirmaMontosInterceptor implements HttpInterceptor {
  intercept(req: HttpRequest<any>, next: HttpHandler): Observable<HttpEvent<any>> {
    if (!esGuardadoConMonto(req) || req.headers.has(HEADER_DOBLE_FIRMA)) { return next.handle(req); }
    return next.handle(req).pipe(catchError((e) => {
      if (!pideDobleFirma(e)) { return throwError(e); }
      return from(this.aprobar(req, next, e.error.error.details || {})).pipe(
        switchMap((r) => r ? of(r) : throwError(new HttpErrorResponse({
          status: 409, url: req.url,
          error: { ok: false, error: { code: 'DOBLE_FIRMA_CANCELADA', message: 'No se guardó: el monto supera el tope y no se aprobó.' } }
        })))
      );
    }));
  }

  private respuesta(next: HttpHandler, req: HttpRequest<any>): Promise<HttpResponse<any>> {
    return next.handle(req).pipe(filter((ev) => ev instanceof HttpResponse)).toPromise() as Promise<HttpResponse<any>>;
  }

  // Devuelve la respuesta del guardado aprobado, o null si se cancela.
  private async aprobar(req: HttpRequest<any>, next: HttpHandler, d: any): Promise<HttpResponse<any>> {
    const paso1: any = await swal.fire({
      icon: 'warning',
      title: 'Requiere aprobación',
      html: 'El monto <strong>' + clp(d.precio) + '</strong> supera <strong>' + clp(d.tope) + '</strong>. ' +
        'Se enviará un código a <strong>otro administrador</strong>: se guarda solo si te lo entrega.',
      input: 'text',
      inputPlaceholder: 'Motivo (ej: contrato anual con el cliente)',
      inputAttributes: { maxlength: '500' },
      showCancelButton: true,
      buttonsStyling: false,
      allowOutsideClick: false,
      customClass: { confirmButton: 'btn btn-info', cancelButton: 'btn btn-default' },
      confirmButtonText: 'Enviar código',
      cancelButtonText: 'Cancelar',
      showLoaderOnConfirm: true,
      inputValidator: (v: string) => (v || '').trim().length >= 5 ? null : 'Indique el motivo (mínimo 5 caracteres)',
      preConfirm: (motivo: string) => this.respuesta(next, new HttpRequest('POST', environment.url + '/api/v1/centros-costo/doble-firma/codigo',
        { tipo: d.tipo, cliente_id: d.cliente_id, precio: d.precio, motivo: motivo.trim() }, { headers: req.headers }))
        .then((r) => r.body.data.correo)
        .catch((err) => swal.showValidationMessage(mensaje(err)))
    });
    if (!paso1.value || typeof paso1.value !== 'string') { return null; }

    const paso2: any = await swal.fire({
      title: 'Código de aprobación',
      text: 'Enviamos un código de 6 dígitos a ' + paso1.value + ' (vence en 10 minutos).',
      input: 'text',
      inputPlaceholder: '000000',
      inputAttributes: { maxlength: '6', inputmode: 'numeric', autocomplete: 'one-time-code' },
      showCancelButton: true,
      buttonsStyling: false,
      allowOutsideClick: () => !swal.isLoading(),
      customClass: { confirmButton: 'btn btn-success', cancelButton: 'btn btn-default' },
      confirmButtonText: 'Aprobar y guardar',
      cancelButtonText: 'Cancelar',
      showLoaderOnConfirm: true,
      inputValidator: (v: string) => /^\d{6}$/.test((v || '').trim()) ? null : 'Ingresa los 6 dígitos del código',
      preConfirm: (codigo: string) => this.respuesta(next, req.clone({ setHeaders: { [HEADER_DOBLE_FIRMA]: codigo.trim() } }))
        .catch((err) => swal.showValidationMessage(mensaje(err)))
    });
    return paso2.value instanceof HttpResponse ? paso2.value : null;
  }
}

@NgModule({
  providers: [{ provide: HTTP_INTERCEPTORS, useClass: DobleFirmaMontosInterceptor, multi: true }]
})
export class DobleFirmaMontosHttpModule {}
