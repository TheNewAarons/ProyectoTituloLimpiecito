import { Component, EventEmitter, Input, OnChanges, OnDestroy, OnInit, Output } from '@angular/core';
import { Subject } from 'rxjs';
import { takeUntil } from 'rxjs/operators';
import { ClienteService } from '../../../../services/cliente/cliente.service';

const normalizar = (s: any) => String(s == null ? '' : s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
const MAX_RESULTADOS = 50;

/**
 * Buscador con autocompletado (retroalimentación de usabilidad): se escribe y la lista se filtra al instante,
 * sin distinguir mayúsculas ni tildes; "Todos" (valor null) quita el filtro. Al salir del campo sin elegir,
 * vuelve a mostrar la opción vigente. Uso: [opciones] + campoValor / campoTexto (+ campoDetalle opcional).
 */
@Component({
  selector: 'app-buscador-opcion',
  template: `
    <mat-form-field class="w-100">
      <input matInput [placeholder]="placeholder" [(ngModel)]="texto" (ngModelChange)="filtrar()" (focus)="filtrar()"
             [matAutocomplete]="auto" (blur)="alSalir()" autocomplete="off" [attr.aria-label]="placeholder">
      <button *ngIf="valor !== null && valor !== undefined" matSuffix type="button" class="btn btn-link btn-sm p-0 m-0"
              (mousedown)="$event.preventDefault()" (click)="elegir(null)" [attr.aria-label]="'Quitar filtro de ' + placeholder"
              title="Quitar filtro"><i class="material-icons" style="font-size: 18px;">close</i></button>
      <mat-autocomplete #auto="matAutocomplete" (optionSelected)="elegir($event.option.value)">
        <mat-option [value]="null"><i>Todos</i></mat-option>
        <mat-option *ngFor="let o of filtradas" [value]="o[campoValor]">
          {{ o[campoTexto] }}<small class="text-muted" *ngIf="campoDetalle && o[campoDetalle] !== null && o[campoDetalle] !== undefined"> · {{ prefijoDetalle }}{{ o[campoDetalle] }}</small>
        </mat-option>
        <mat-option disabled *ngIf="filtradas.length === 0 && texto">Sin coincidencias para "{{ texto }}"</mat-option>
        <mat-option disabled *ngIf="hayMas">Escriba más para acotar la lista…</mat-option>
      </mat-autocomplete>
    </mat-form-field>
  `
})
export class BuscadorOpcionComponent implements OnChanges {
  @Input() opciones: any[] = [];
  @Input() valor: any = null;
  @Input() placeholder = '';
  @Input() campoValor = 'id';
  @Input() campoTexto = 'nombre';
  @Input() campoDetalle: string = null;
  @Input() prefijoDetalle = '';
  @Output() cambio = new EventEmitter<any>();

  texto = '';
  filtradas: any[] = [];
  hayMas = false;

  ngOnChanges(): void { this.texto = this.textoDe(this.valor); this.filtrar(); }

  private textoDe(valor: any): string {
    if (valor === null || valor === undefined) { return ''; }
    const o = (this.opciones || []).find((x) => x[this.campoValor] === valor);
    return o ? String(o[this.campoTexto]) : '';
  }

  filtrar(): void {
    // Con una opción elegida y su texto intacto, se muestran todas (para poder cambiarla sin borrar).
    const q = this.texto === this.textoDe(this.valor) ? '' : normalizar(this.texto);
    const todas = (this.opciones || []).filter((o) => !q || normalizar(o[this.campoTexto]).indexOf(q) !== -1 ||
      (this.campoDetalle && normalizar(o[this.campoDetalle]).indexOf(q) !== -1));
    this.hayMas = todas.length > MAX_RESULTADOS;
    this.filtradas = todas.slice(0, MAX_RESULTADOS);
  }

  elegir(valor: any): void {
    this.texto = this.textoDe(valor);
    this.filtrar();
    if (valor !== this.valor) { this.valor = valor; this.cambio.emit(valor); }
  }

  // Al salir sin elegir: si se borró todo, "Todos"; si no, vuelve al texto de la opción vigente.
  alSalir(): void {
    setTimeout(() => {
      if (!this.texto && this.valor !== null && this.valor !== undefined) { this.elegir(null); return; }
      this.texto = this.textoDe(this.valor);
    }, 150);
  }
}

// Forma legacy de GET /cliente/ver-activo (el servicio no se toca, D-151).
interface RespuestaClientesActivos { clientes: { id: number; representante: string }[]; }

/** Buscador de cliente activo (misma fuente que app-selector-cliente). "Todos" = null. */
@Component({
  selector: 'app-buscador-cliente',
  template: `<app-buscador-opcion placeholder="Cliente" [opciones]="clientes" [valor]="valor" (cambio)="cambio.emit($event)"></app-buscador-opcion>`
})
export class BuscadorClienteComponent implements OnInit, OnDestroy {
  @Input() valor: number | null = null;
  @Output() cambio = new EventEmitter<number | null>();
  clientes: { id: number; nombre: string }[] = [];
  private destruir$ = new Subject<void>();

  constructor(private clienteService: ClienteService) {}

  ngOnInit(): void {
    this.clienteService.obtenerClientesActivos().pipe(takeUntil(this.destruir$)).subscribe(
      (resp: RespuestaClientesActivos) => { this.clientes = (resp.clientes || []).map((c) => ({ id: c.id, nombre: c.representante })); },
      () => { this.clientes = []; }
    );
  }

  ngOnDestroy(): void { this.destruir$.next(); this.destruir$.complete(); }
}
