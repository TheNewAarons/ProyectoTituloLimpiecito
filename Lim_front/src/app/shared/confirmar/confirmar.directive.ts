import { Directive, ElementRef, Input, NgModule, OnDestroy, OnInit } from '@angular/core';
import swal from 'sweetalert2';

/**
 * Retroalimentación (usabilidad): botones que borran o desactivan con un solo clic.
 * Agregando una línea a la etiqueta del botón, pide confirmación antes de ejecutar su (click) existente:
 *
 *   <button ... appConfirmar="¿Eliminar este acceso?" confirmarTexto="No se puede deshacer." confirmarBoton="Sí, eliminar"
 *           (click)="eliminarAcceso(acceso.id)">
 *
 * Escucha el clic en fase de captura (antes que el (click) de la plantilla) y lo detiene; si el usuario confirma,
 * repite el clic dejándolo pasar. La función de la pantalla no cambia.
 */
@Directive({ selector: '[appConfirmar]' })
export class ConfirmarDirective implements OnInit, OnDestroy {
  @Input() appConfirmar: string;
  @Input() confirmarTexto = '';
  @Input() confirmarBoton = 'Sí, continuar';

  private dejarPasar = false;
  private readonly alClic = (evento: Event) => this.interceptar(evento);

  constructor(private el: ElementRef) {}

  ngOnInit(): void {
    this.el.nativeElement.addEventListener('click', this.alClic, true);
  }

  ngOnDestroy(): void {
    this.el.nativeElement.removeEventListener('click', this.alClic, true);
  }

  private interceptar(evento: Event): void {
    if (this.dejarPasar) { return; }
    evento.stopImmediatePropagation();
    evento.preventDefault();
    swal.fire({
      title: this.appConfirmar || '¿Está seguro?',
      text: this.confirmarTexto,
      icon: 'warning',
      showCancelButton: true,
      focusCancel: true, // un Enter o un doble clic no confirma por accidente
      buttonsStyling: false,
      customClass: { confirmButton: 'btn btn-success', cancelButton: 'btn btn-danger' },
      confirmButtonText: this.confirmarBoton,
      cancelButtonText: 'Cancelar'
    }).then((resultado) => {
      if (!resultado.value) { return; }
      this.dejarPasar = true;
      try { this.el.nativeElement.click(); } finally { this.dejarPasar = false; }
    });
  }
}

@NgModule({ declarations: [ConfirmarDirective], exports: [ConfirmarDirective] })
export class ConfirmarModule {}
