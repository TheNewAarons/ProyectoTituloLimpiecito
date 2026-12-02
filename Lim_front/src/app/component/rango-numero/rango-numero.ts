import { Directive, ElementRef, Input, NgModule, OnChanges, Renderer2 } from '@angular/core';
import { AbstractControl, NG_VALIDATORS, ValidationErrors, Validator } from '@angular/forms';

/**
 * Angular 8 no valida min/max en formularios de plantilla (llegó en Angular 12). Uso:
 *   <input type="number" [(ngModel)]="x.gratificacion" appRangoNumero [rangoMin]="0" [rangoMax]="25">
 * Pone min/max al input (flechas del navegador) y marca el campo inválido (error `rangoNumero` con el mensaje).
 */
@Directive({
  selector: '[appRangoNumero]',
  providers: [{ provide: NG_VALIDATORS, useExisting: RangoNumeroDirective, multi: true }]
})
export class RangoNumeroDirective implements Validator, OnChanges {
  @Input() rangoMin: number;
  @Input() rangoMax: number;
  private alCambiar: () => void = () => {};

  constructor(private el: ElementRef, private renderer: Renderer2) {}

  ngOnChanges() {
    this.renderer.setAttribute(this.el.nativeElement, 'min', String(this.rangoMin));
    this.renderer.setAttribute(this.el.nativeElement, 'max', String(this.rangoMax));
    this.alCambiar();
  }

  validate(c: AbstractControl): ValidationErrors | null {
    if (c.value === null || c.value === undefined || c.value === '') return null; // vacío lo controla `required`
    const v = Number(String(c.value).replace(/,/g, ''));
    if (isNaN(v) || v < this.rangoMin || v > this.rangoMax) {
      return { rangoNumero: 'Debe estar entre ' + this.rangoMin + ' y ' + this.rangoMax };
    }
    return null;
  }

  registerOnValidatorChange(fn: () => void) { this.alCambiar = fn; }
}

@NgModule({ declarations: [RangoNumeroDirective], exports: [RangoNumeroDirective] })
export class RangoNumeroModule {}
