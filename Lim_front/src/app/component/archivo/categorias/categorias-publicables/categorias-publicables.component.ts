import { Component, NgModule, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import swal from 'sweetalert2';

import { MaterialModule } from '../../../../app.module';
import { environment } from '../../../../../environments/environment';
import { HistorialModule } from '../../../historial/historial.module';

interface CategoriaPublicable {
  id: number;
  nombre: string;
  activa: boolean;
  publicable: boolean;
  por_configuracion: boolean;
}

const mensaje = (e: HttpErrorResponse) => (e && e.error && e.error.error && e.error.error.message) || 'No se pudo guardar el cambio.';

/**
 * RNF-SEC-02 — Qué categorías de documentos se pueden publicar en la web (solo Administrador; para otros roles el
 * backend responde 403 y la tarjeta no se muestra). Cada cambio pide motivo y queda en el historial.
 */
@Component({
  selector: 'app-categorias-publicables',
  template: `
    <div class="card" *ngIf="categorias">
      <div class="card-header card-header-info card-header-icon">
        <div class="card-icon"><i class="material-icons">public</i></div>
        <h4 class="card-title">Categorías publicables en la web</h4>
        <p class="card-category text-muted">
          Solo habilita categorías cuyos documentos no puedan causar daño legal, financiero o reputacional, ni afectar la
          privacidad de las personas (contratos, cédulas, antecedentes o liquidaciones nunca).
        </p>
      </div>
      <div class="card-body">
        <div class="table-responsive">
          <table class="table">
            <thead><tr><th>Categoría</th><th class="text-right">Publicable en la web</th></tr></thead>
            <tbody>
              <tr *ngFor="let c of categorias">
                <td>
                  {{ c.nombre }}
                  <small *ngIf="!c.activa" class="text-muted"> (inactiva)</small>
                </td>
                <td>
                  <div class="d-flex align-items-center justify-content-end">
                    <small *ngIf="c.por_configuracion" class="text-muted mr-3">habilitada por configuración del servidor</small>
                    <mat-slide-toggle *ngIf="!c.por_configuracion" class="mr-3" [checked]="c.publicable" [disabled]="guardando"
                      (change)="cambiar(c, $event)"></mat-slide-toggle>
                    <!-- Quién habilitó o quitó la categoría, cuándo y con qué motivo (auditoría) -->
                    <app-historial entidad="categoria_documentos" [entidadId]="c.id"
                      [titulo]="'Categoría ' + c.nombre"></app-historial>
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
  `
})
export class CategoriasPublicablesComponent implements OnInit {
  categorias: CategoriaPublicable[] = null;
  guardando = false;
  private url = environment.url + '/api/v1/archivos/categorias';

  constructor(private http: HttpClient) {}

  ngOnInit() {
    this.cargar();
  }

  cargar() {
    this.http.get<any>(this.url).subscribe(
      (r) => { this.categorias = r.data; },
      () => { this.categorias = null; } // sin permiso o sin conexión: no se muestra
    );
  }

  async cambiar(c: CategoriaPublicable, evento: any) {
    const publicable = !!evento.checked;
    const r: any = await swal.fire({
      icon: publicable ? 'warning' : 'question',
      title: publicable ? 'Habilitar "' + c.nombre + '" en la web' : 'Quitar "' + c.nombre + '" de la web',
      html: publicable
        ? 'Sus documentos se podrán publicar en el sitio público. Confirma que <strong>ninguno</strong> contiene datos ' +
          'personales ni información legal o financiera de la empresa o de las personas.'
        : 'Los documentos de esta categoría que estén publicados <strong>dejarán de verse</strong> en la web al tiro.',
      input: 'text',
      inputPlaceholder: 'Motivo (queda en el historial)',
      inputAttributes: { maxlength: '500' },
      showCancelButton: true,
      buttonsStyling: false,
      customClass: { confirmButton: 'btn btn-info', cancelButton: 'btn btn-default' },
      confirmButtonText: publicable ? 'Habilitar' : 'Quitar',
      cancelButtonText: 'Cancelar',
      inputValidator: (v: string) => (v || '').trim().length >= 5 ? null : 'Indica el motivo (mínimo 5 caracteres)'
    });
    if (!r.value) {
      evento.source.checked = c.publicable; // cancelado: el interruptor vuelve a como estaba
      return;
    }
    this.guardando = true;
    this.http.patch<any>(this.url + '/' + c.id + '/publicable', { publicable: publicable, motivo: String(r.value).trim() }).subscribe(
      (res) => {
        this.guardando = false;
        c.publicable = res.data.publicable;
        swal.fire({ icon: 'success', title: publicable ? 'Categoría habilitada' : 'Categoría quitada de la web', timer: 1500, showConfirmButton: false });
      },
      (e: HttpErrorResponse) => {
        this.guardando = false;
        evento.source.checked = c.publicable;
        swal.fire({ icon: 'error', title: mensaje(e), buttonsStyling: false, customClass: { confirmButton: 'btn btn-success' } });
      }
    );
  }
}

@NgModule({
  imports: [CommonModule, MaterialModule, HistorialModule],
  declarations: [CategoriasPublicablesComponent],
  exports: [CategoriasPublicablesComponent]
})
export class CategoriasPublicablesModule {}
