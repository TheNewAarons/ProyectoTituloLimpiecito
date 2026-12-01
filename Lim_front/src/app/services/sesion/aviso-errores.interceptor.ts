import { Injectable, NgModule } from '@angular/core';
import { HTTP_INTERCEPTORS, HttpErrorResponse, HttpEvent, HttpHandler, HttpInterceptor, HttpRequest, HttpResponse } from '@angular/common/http';
import { Observable, throwError } from 'rxjs';
import { catchError, tap } from 'rxjs/operators';
import swal from 'sweetalert2';
import { esBackendPropio } from './token-sesion.interceptor';
import { AlertasService } from '../alertas/alertas.service';

/**
 * Retroalimentación (usabilidad): muchas pantallas antiguas, ante un error, solo hacen console.log y el usuario no ve
 * nada (la revisión contó 147 casos), y el backend antiguo responde varios errores con 200 ('error' + mensaje o
 * { error }). Este interceptor muestra un aviso flotante en esos casos, sin tocar las pantallas:
 *  - solo para NUESTRO backend y rutas antiguas (las /api/v1 ya muestran sus errores);
 *  - si la pantalla ya abrió su propio aviso (SweetAlert o aviso flotante visible), no repite;
 *  - el mismo mensaje no se repite en 4 s (varias peticiones que fallan juntas).
 */
const ESPERA_MS = 400;
const REPETICION_MS = 4000;

// Textos que delatan una excepción o SQL: no se muestran al usuario.
const TECNICO = /sequelize|stack|<html|select |insert |update |typeerror|referenceerror|cannot read|undefined|is not a function|ER_[A-Z_]+/i;

const esc = (s: string) => String(s).replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');

export function esRutaNueva(url: string): boolean {
  return url.indexOf('/api/v1/') !== -1;
}

/** Respuesta 200 que en realidad es un error del backend antiguo. */
export function esErrorDisfrazado(body: any): boolean {
  if (typeof body === 'string') { return /^\s*error/i.test(body); }
  if (!body || typeof body !== 'object' || Array.isArray(body) || !body.error) { return false; }
  return Object.keys(body).every((k) => ['error', 'mensaje', 'message', 'msg'].indexOf(k) !== -1);
}

/** Mensaje para el usuario: el del backend si viene legible, o uno según el código HTTP. */
export function textoError(estado: number, cuerpo: any): string {
  const e = cuerpo && typeof cuerpo === 'object' ? cuerpo : null;
  // Texto plano que Angular no pudo leer como JSON (p. ej. 'Contraseña Incorrecta!'): usar el texto, no el SyntaxError.
  if (e && e.error instanceof Error) {
    // 'error' + excepción (res.send('error' + error) del backend antiguo) es técnico: se usa el mensaje genérico.
    if (typeof e.text === 'string' && e.text.length < 200 && !/^\s*error/i.test(e.text) && !TECNICO.test(e.text)) { return e.text; }
    cuerpo = null;
    if (estado < 400) { estado = 500; } // un 200 que no se pudo leer es una falla del servidor
  }
  const delBackend = e && ((e.error && typeof e.error === 'object' && e.error.message) || e.mensaje ||
    (typeof e.message === 'string' && e.message) || (typeof e.error === 'string' && e.error.length < 200 && e.error));
  if (cuerpo && delBackend && typeof delBackend === 'string' && !TECNICO.test(delBackend)) { return delBackend; }
  if (estado === 0) { return 'Sin conexión con el servidor. Revisa tu conexión e intenta de nuevo.'; }
  if (estado === 401) { return 'Tu sesión expiró o no iniciaste sesión. Vuelve a ingresar.'; }
  if (estado === 403) { return 'No tienes permiso para realizar esta acción.'; }
  if (estado === 404) { return 'No se encontró lo que buscabas.'; }
  if (estado === 409) { return 'No se pudo completar: el registro cambió o no está en un estado válido.'; }
  if (estado >= 500) { return 'Ocurrió un error en el servidor. Intenta de nuevo; si persiste, avisa al administrador.'; }
  return 'No se pudo completar la acción.';
}

@Injectable()
export class AvisoErroresInterceptor implements HttpInterceptor {
  private ultimo = { texto: '', cuando: 0 };

  constructor(private alertas: AlertasService) {}

  intercept(req: HttpRequest<any>, next: HttpHandler): Observable<HttpEvent<any>> {
    if (!esBackendPropio(req.url) || esRutaNueva(req.url)) { return next.handle(req); }
    return next.handle(req).pipe(
      tap((ev: HttpEvent<any>) => {
        if (ev instanceof HttpResponse && esErrorDisfrazado(ev.body)) {
          this.avisar(textoError(500, typeof ev.body === 'object' ? ev.body : null));
        }
      }),
      catchError((err: any) => {
        if (err instanceof HttpErrorResponse) { this.avisar(textoError(err.status, err.error)); }
        return throwError(err);
      })
    );
  }

  private avisar(texto: string): void {
    setTimeout(() => {
      if (swal.isVisible()) { return; } // la pantalla ya muestra su propio aviso
      if (document.querySelector('[data-notify="container"]')) { return; } // ídem, con aviso flotante (ej. login)
      const ahora = Date.now();
      if (texto === this.ultimo.texto && ahora - this.ultimo.cuando < REPETICION_MS) { return; }
      this.ultimo = { texto: texto, cuando: ahora };
      this.alertas.showNotification(esc(texto), 'danger');
    }, ESPERA_MS);
  }
}

@NgModule({
  providers: [{ provide: HTTP_INTERCEPTORS, useClass: AvisoErroresInterceptor, multi: true }]
})
export class AvisoErroresHttpModule {}
