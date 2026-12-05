import { Component, EventEmitter, Input, Output } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import swal from 'sweetalert2';

import { RecepcionBodegaService } from '../../services/recepcion-bodega/recepcion-bodega.service';
import { AlertasService } from '../../services/alertas/alertas.service';
import { LoginService } from '../../services/login/login.service';
import { SolicitudBodega, LineaConfirmacion } from '../../model/solicitud-bodega';
import { mostrarErrorBodega } from '../solicitudes-bodega/solicitudes-bodega.errores';

interface FilaConfirmacion extends LineaConfirmacion {
  producto: string;
  enviado: number;
  motivo: string;
}

// RF-BOD-13: el supervisor (o un administrador en su nombre) declara una sola vez qué llegó.
@Component({
  selector: 'app-confirmar-recepcion',
  templateUrl: './confirmar-recepcion.component.html',
  styleUrls: ['../solicitudes-bodega/solicitudes-bodega.css']
})
export class ConfirmarRecepcionComponent {
  @Input() solicitud: SolicitudBodega;
  @Output() confirmada = new EventEmitter<SolicitudBodega>();
  filas: FilaConfirmacion[] = null;
  enviando = false;

  constructor(
    private recepcionService: RecepcionBodegaService,
    private alertas: AlertasService,
    private loginService: LoginService
  ) {}

  //ABRE EL DETALLE POR ITEM, PARTIENDO DE QUE TODO LLEGO BIEN
  abrirDiferencias(): void {
    this.filas = (this.solicitud.items || []).filter((i) => i.cantidad_enviada > 0).map((i) => ({
      item_id: i.id, producto: i.producto || ('Producto ' + i.producto_id), enviado: i.cantidad_enviada,
      ok: i.cantidad_enviada, danado: 0, no_llego: 0, motivo: ''
    }));
  }

  suma(f: FilaConfirmacion): number {
    return (f.ok || 0) + (f.danado || 0) + (f.no_llego || 0);
  }

  cuadra(f: FilaConfirmacion): boolean {
    return [f.ok, f.danado, f.no_llego].every((n) => Number.isInteger(n) && n >= 0) && this.suma(f) === f.enviado;
  }

  faltaMotivo(f: FilaConfirmacion): boolean {
    return (f.danado > 0 || f.no_llego > 0) && !f.motivo.trim();
  }

  get valida(): boolean {
    return !!this.filas && this.filas.every((f) => this.cuadra(f) && !this.faltaMotivo(f));
  }

  recibiTodo(): void {
    this.confirmar('Se registrará que llegó todo lo enviado.', null);
  }

  enviarDiferencias(): void {
    this.confirmar('Se registrará lo que llegó y las diferencias indicadas.', this.filas.map((f) => ({
      item_id: f.item_id, ok: f.ok, danado: f.danado, no_llego: f.no_llego, motivo: f.motivo.trim() || undefined
    })));
  }

  private confirmar(texto: string, items: LineaConfirmacion[] | null): void {
    swal.fire({
      title: '¿Confirmar la recepción?',
      text: texto + ' Solo se puede confirmar una vez.',
      icon: 'question',
      showCancelButton: true,
      buttonsStyling: false,
      allowOutsideClick: false,
      allowEscapeKey: false,
      customClass: { confirmButton: 'btn btn-success', cancelButton: 'btn btn-danger' },
      confirmButtonText: 'Si, Confirmar',
      cancelButtonText: 'Cancelar'
    }).then((resultado) => {
      if (!resultado.value) { return; }
      this.enviando = true;
      this.recepcionService.confirmarRecepcion(this.solicitud.id, items).subscribe(
        (r) => {
          this.enviando = false;
          this.filas = null;
          this.alertas.alertaExitoMsj('Recepción confirmada');
          this.confirmada.emit(r.data);
        },
        (error: HttpErrorResponse) => {
          this.enviando = false;
          mostrarErrorBodega(error, this.alertas, this.loginService);
        }
      );
    });
  }
}
