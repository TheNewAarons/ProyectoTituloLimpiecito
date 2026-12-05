import { Component, EventEmitter, Input, NgModule, OnChanges, Output } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MaterialModule } from '../../app.module';

const normalizar = (s: any) => String(s == null ? '' : s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
const MAX_RESULTADOS = 50;

/**
 * AUT-045 (pedido del dueño): buscador con autocompletado para elegir un elemento de una lista
 * (se escribe y la lista se acota, sin distinguir mayúsculas ni tildes). A diferencia del de Analytics,
 * no tiene opción "Todos" y emite el objeto elegido completo (o null al quitarlo).
 * Uso: <app-buscador-simple [opciones]="productos" campoTexto="nombre" campoDetalle="stock" prefijoDetalle="Stock: "
 *        [valor]="producto" (cambio)="producto = $event"></app-buscador-simple>
 */
@Component({
  selector: 'app-buscador-simple',
  template: `
    <mat-form-field class="w-100">
      <input matInput [placeholder]="placeholder" [(ngModel)]="texto" (ngModelChange)="filtrar()" (focus)="filtrar()"
             [matAutocomplete]="auto" (blur)="alSalir()" autocomplete="off" [attr.aria-label]="placeholder" [name]="nombre">
      <button *ngIf="valor" matSuffix type="button" class="btn btn-link btn-sm p-0 m-0" (mousedown)="$event.preventDefault()"
              (click)="elegir(null)" [attr.aria-label]="'Quitar ' + placeholder" title="Quitar"><i class="material-icons" style="font-size: 18px;">close</i></button>
      <mat-autocomplete #auto="matAutocomplete" (optionSelected)="elegir($event.option.value)">
        <mat-option *ngFor="let o of filtradas" [value]="o">
          {{ o[campoTexto] }}<small class="text-muted" *ngIf="campoDetalle && o[campoDetalle] !== null && o[campoDetalle] !== undefined"> · {{ prefijoDetalle }}{{ o[campoDetalle] }}</small>
        </mat-option>
        <mat-option disabled *ngIf="filtradas.length === 0">{{ texto ? 'Sin coincidencias para "' + texto + '"' : 'Sin opciones' }}</mat-option>
        <mat-option disabled *ngIf="hayMas">Escriba más para acotar la lista…</mat-option>
      </mat-autocomplete>
    </mat-form-field>
  `
})
export class BuscadorSimpleComponent implements OnChanges {
  @Input() opciones: any[] = [];
  @Input() valor: any = null;
  @Input() placeholder = '';
  @Input() nombre = 'buscador';
  @Input() campoTexto = 'nombre';
  @Input() campoDetalle: string = null;
  @Input() prefijoDetalle = '';
  @Output() cambio = new EventEmitter<any>();

  texto = '';
  filtradas: any[] = [];
  hayMas = false;

  ngOnChanges(): void { this.texto = this.textoDe(this.valor); this.filtrar(); }

  private textoDe(o: any): string {
    return o ? String(o[this.campoTexto]) : '';
  }

  filtrar(): void {
    // Con un elemento elegido y su texto intacto se muestran todos (para cambiarlo sin borrar).
    const q = this.texto === this.textoDe(this.valor) ? '' : normalizar(this.texto);
    const todas = (this.opciones || []).filter((o) => !q || normalizar(o[this.campoTexto]).indexOf(q) !== -1 ||
      (this.campoDetalle && normalizar(o[this.campoDetalle]).indexOf(q) !== -1));
    this.hayMas = todas.length > MAX_RESULTADOS;
    this.filtradas = todas.slice(0, MAX_RESULTADOS);
  }

  elegir(o: any): void {
    this.texto = this.textoDe(o);
    this.filtrar();
    if (o !== this.valor) { this.valor = o; this.cambio.emit(o); }
  }

  // Al salir sin elegir: si se borró todo, quita la selección; si no, vuelve al texto del elegido.
  alSalir(): void {
    setTimeout(() => {
      if (!this.texto && this.valor) { this.elegir(null); return; }
      this.texto = this.textoDe(this.valor);
    }, 150);
  }
}

@NgModule({
  imports: [CommonModule, FormsModule, MaterialModule],
  declarations: [BuscadorSimpleComponent],
  exports: [BuscadorSimpleComponent]
})
export class BuscadorSimpleModule {}
