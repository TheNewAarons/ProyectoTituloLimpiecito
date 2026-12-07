import { Component, OnDestroy, OnInit } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { Subscription } from 'rxjs';
import { ConfigFinanciera, PuntoTendencia, RangoPeriodo, ResumenFinanciero, SerieGrafico } from '../../../model/analytics';
import { AnalyticsService } from '../../../services/analytics/analytics.service';
import { AlertasService } from '../../../services/alertas/alertas.service';
import { generarMeses, mesActualSantiago, rangoDesdeQuery } from '../compartido/filtro-periodo/filtro-periodo.component';
import { descargarCsv, Variacion, variacionMensual } from '../compartido/csv';
import {
  Diagnostico, diagnosticos, indexados, margenes, META_MARGEN_PCT, MIN_RUNWAY_MESES, Runway, runwayActual, serieRunway
} from './salud-financiera';

// RF-BI-01: Dashboard financiero. KPI del mes `hasta`; la tendencia (desde–hasta, 12 meses por defecto) llega después y no bloquea los KPI.
@Component({
  selector: 'app-dashboard-financiero',
  templateUrl: './dashboard-financiero.component.html',
  styleUrls: ['../inicio/analytics-inicio.component.css'] // reusa estilo de avisos flotantes del inicio
})
export class DashboardFinancieroComponent implements OnInit, OnDestroy {
  private subs = new Subscription();
  private subsGuardado = new Subscription(); // aparte de `subs`: cambiar de período no debe cancelar un guardado en curso
  hasta = mesActualSantiago();
  desde = generarMeses(this.hasta, 12)[11];
  resumen: ResumenFinanciero | null = null;
  alertaCerrada = false;
  cargando = true;
  etiquetas: string[] = [];
  series: SerieGrafico[] = [];
  puntos: PuntoTendencia[] = [];
  variacionUtilidad: Variacion | null = null; // utilidad del mes "hasta" vs el mes anterior (sale de la tendencia)
  // Salud financiera (todo sale de la misma tendencia)
  // RF-BI-06: metas y parámetros editables desde el engranaje (defaults = metas históricas hasta que llegue el resumen)
  config: ConfigFinanciera = {
    metaMargenPct: META_MARGEN_PCT, minRunwayMeses: MIN_RUNWAY_MESES, umbralUtilidadBaja: 0, costosFijosMensuales: 0, costoVariablePct: 0
  };
  form: ConfigFinanciera = Object.assign({}, this.config);
  ajustesAbiertos = false;
  guardandoAjustes = false;
  puntoEquilibrio: number | null = null;
  runway: Runway | null = null;
  margenActual: number | null = null;
  diagnosticos: Diagnostico[] = [];
  seriesMargen: SerieGrafico[] = [];
  seriesRunway: SerieGrafico[] = [];
  seriesIndexadas: SerieGrafico[] = [];
  baseIndice: string | null = null;

  get metaMargen(): number { return this.config.metaMargenPct; }
  get minRunway(): number { return this.config.minRunwayMeses; }

  constructor(private analyticsService: AnalyticsService, private alertas: AlertasService, private route: ActivatedRoute) {}

  ngOnInit(): void {
    const rango = rangoDesdeQuery(this.route.snapshot.queryParamMap);
    if (rango) {
      this.desde = rango.desde;
      this.hasta = rango.hasta;
    }
    this.cargar();
  }

  cambiarPeriodo(rango: RangoPeriodo): void {
    this.desde = rango.desde;
    this.hasta = rango.hasta;
    this.cargar();
  }

  ngOnDestroy(): void {
    this.subs.unsubscribe();
    this.subsGuardado.unsubscribe();
  }

  cargar(): void {
    // Cambios rápidos de período: solo vale la última respuesta; el gráfico no conserva el rango anterior si la tendencia falla.
    this.subs.unsubscribe();
    this.subs = new Subscription();
    this.cargando = true;
    this.etiquetas = [];
    this.series = [];
    this.puntos = [];
    this.variacionUtilidad = null;
    this.calcularSalud([]);
    this.subs.add(this.analyticsService.resumenFinanciero(this.hasta).subscribe(
      (r) => {
        this.resumen = r.data;
        this.config = r.data.config || this.config;
        this.puntoEquilibrio = r.data.punto_equilibrio === undefined ? null : r.data.punto_equilibrio;
        this.cargando = false;
        this.cargarTendencia();
      },
      () => {
        this.cargando = false;
        this.alertas.showNotification('No se pudo cargar el dashboard financiero', 'danger');
      }
    ));
  }

  private cargarTendencia(): void {
    this.subs.add(this.analyticsService.tendenciaFinanciera(this.desde, this.hasta).subscribe(
      (r) => {
        const puntos: PuntoTendencia[] = r.data;
        this.puntos = puntos;
        this.variacionUtilidad = variacionMensual(puntos, (p: PuntoTendencia): number => p.utilidad);
        this.etiquetas = puntos.map((p: PuntoTendencia): string => p.periodo);
        this.series = [
          { etiqueta: 'Ingresos', datos: puntos.map((p: PuntoTendencia): number => p.ingresos), color: 'warning' },
          { etiqueta: 'Egresos', datos: puntos.map((p: PuntoTendencia): number => p.egresos), color: 'danger' },
          { etiqueta: 'Utilidad', datos: puntos.map((p: PuntoTendencia): number => p.utilidad), color: 'success' }
        ];
        if (this.puntoEquilibrio !== null) {
          const pe = this.puntoEquilibrio;
          // sin color: el de chart.js por defecto (D-150)
          this.series.push({ etiqueta: 'Punto de equilibrio', datos: puntos.map((): number => pe) });
        }
        this.calcularSalud(puntos);
      },
      () => this.alertas.showNotification('No se pudo cargar la tendencia', 'danger')
    ));
  }

  calcularSalud(puntos: PuntoTendencia[]): void {
    const margen = margenes(puntos);
    const ix = indexados(puntos);
    const constante = (v: number): number[] => puntos.map((): number => v);
    this.runway = runwayActual(puntos);
    this.margenActual = margen.length ? margen[margen.length - 1] : null;
    this.diagnosticos = diagnosticos(puntos, this.metaMargen, this.minRunway);
    this.baseIndice = ix.base;
    this.seriesMargen = puntos.length ? [
      {
        etiqueta: 'Margen %',
        datos: margen.map((m: number | null): number | null => m === null ? null : Math.round(m * 10) / 10),
        color: 'success'
      },
      { etiqueta: 'Meta ' + this.metaMargen + ' %', datos: constante(this.metaMargen), color: 'danger' }
    ] : [];
    this.seriesRunway = puntos.length ? [
      { etiqueta: 'Meses de caja', datos: serieRunway(puntos), color: 'success' },
      { etiqueta: 'Mínimo ' + this.minRunway + ' meses', datos: constante(this.minRunway), color: 'danger' }
    ] : [];
    this.seriesIndexadas = ix.base ? [
      { etiqueta: 'Ingresos (índice)', datos: ix.ingresos, color: 'warning' },
      { etiqueta: 'Egresos (índice)', datos: ix.egresos, color: 'danger' }
    ] : [];
  }

  abrirAjustes(): void {
    // Sin resumen los valores del front son defaults, no los guardados: guardar así pisaría la configuración real.
    if (!this.resumen) { return; }
    this.form = Object.assign({}, this.config);
    this.ajustesAbiertos = !this.ajustesAbiertos;
  }

  guardarAjustes(): void {
    this.guardandoAjustes = true;
    this.subsGuardado.add(this.analyticsService.guardarConfigFinanciera(this.form).subscribe(
      (r) => {
        this.guardandoAjustes = false;
        this.config = r.data;
        this.ajustesAbiertos = false;
        this.alertas.showNotification('Ajustes guardados', 'success');
        this.cargar();
      },
      (e) => {
        this.guardandoAjustes = false;
        const msg = e && e.error && e.error.error && e.error.error.message;
        this.alertas.showNotification(msg ? 'No se guardaron los ajustes: ' + msg : 'No se pudieron guardar los ajustes', 'danger');
      }
    ));
  }

  exportar(): void {
    descargarCsv('financiero-' + this.desde + '_' + this.hasta,
      [['Período', 'periodo'], ['Ingresos', 'ingresos'], ['Egresos', 'egresos'], ['Utilidad', 'utilidad']], this.puntos);
  }

  get proyeccionUtilidad(): number | null {
    const p = this.resumen && this.resumen.proyeccion;
    return p && !p.insuficiente && p.promedio_movil ? p.promedio_movil.utilidad : null;
  }

  /** Regresión lineal sobre 6 meses: null si no hay historia suficiente (el backend la omite con < 6 meses). */
  get proyeccionRegresion(): number | null {
    const p = this.resumen && this.resumen.proyeccion;
    return p && !p.insuficiente && p.regresion ? p.regresion.utilidad : null;
  }
}
