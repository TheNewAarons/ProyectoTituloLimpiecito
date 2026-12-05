import { Component } from '@angular/core';
import { BuscadorOpcionComponent } from '../../analytics/compartido/buscador-opcion/buscador-opcion.component';

/**
 * RF-BOD-03 (pedido del dueño): mismo buscador con autocompletado que Analytics (se escribe y la lista se acota,
 * sin distinguir mayúsculas ni tildes). Hereda la lógica de BuscadorOpcionComponent; la plantilla se repite
 * porque ese componente está declarado en AnalyticsModule y no puede declararse en otro módulo.
 * shortcut: plantilla copiada de buscador-opcion, si cambia allí hay que replicarla; mover ambos a un módulo compartido si se reutiliza más.
 */
@Component({
  selector: 'app-buscador-proveedor',
  template: `
    <mat-form-field class="w-100">
      <input matInput [placeholder]="placeholder" [(ngModel)]="texto" (ngModelChange)="filtrar()" (focus)="filtrar()"
             [matAutocomplete]="auto" (blur)="alSalir()" autocomplete="off" [attr.aria-label]="placeholder">
      <button *ngIf="valor !== null && valor !== undefined" matSuffix type="button" class="btn btn-link btn-sm p-0 m-0"
              (mousedown)="$event.preventDefault()" (click)="elegir(null)" [attr.aria-label]="'Quitar filtro de ' + placeholder"
              title="Quitar filtro"><i class="material-icons" style="font-size: 18px;">close</i></button>
      <mat-autocomplete #auto="matAutocomplete" (optionSelected)="elegir($event.option.value)">
        <mat-option [value]="null"><i>Todos</i></mat-option>
        <mat-option *ngFor="let o of filtradas" [value]="o[campoValor]">{{ o[campoTexto] }}</mat-option>
        <mat-option disabled *ngIf="filtradas.length === 0 && texto">Sin coincidencias para "{{ texto }}"</mat-option>
        <mat-option disabled *ngIf="hayMas">Escriba más para acotar la lista…</mat-option>
      </mat-autocomplete>
    </mat-form-field>
  `
})
export class BuscadorProveedorComponent extends BuscadorOpcionComponent {}
