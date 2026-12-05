import { Component, OnInit } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { HttpErrorResponse } from '@angular/common/http';

import {
  OrdenesHistorialService, HistorialOrdenes, OrdenHistorial, GastoProveedor
} from '../../../services/recepcion-bodega/ordenes-historial.service';
import { AlertasService } from '../../../services/alertas/alertas.service';
import { LoginService } from '../../../services/login/login.service';
import { ETIQUETA_ORDEN, BADGE_ORDEN } from '../../../model/recepcion-bodega';
import { mostrarErrorBodega } from '../../solicitudes-bodega/solicitudes-bodega.errores';
import { mesActualSantiago, generarMeses } from '../../analytics/compartido/filtro-periodo/filtro-periodo.component';
import { descargarCsv, Columna } from '../../analytics/compartido/csv';
import { nuevaPaginacion } from '../../paginacion/paginacion';
import { descargarPdfLimpiecito, fechaEmision } from './pdf-limpiecito';

const NOMBRES_MES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
const MESES_CORTOS = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
const MESES_EN_LISTA = 24; // igual al rango máximo del backend

// RF-BOD-03 (pedido del dueño): historial completo de órdenes de compra, filtrable por mes, proveedor y estado.
// Los filtros viven en la URL (?desde&hasta&proveedor&estado): al volver desde el detalle de una orden se conservan.
@Component({
  selector: 'app-ordenes-historial',
  templateUrl: './ordenes-historial.component.html',
  styleUrls: ['../../solicitudes-bodega/solicitudes-bodega.css', './ordenes-historial-pdf.css']
})
export class OrdenesHistorialComponent implements OnInit {
  meses: { valor: string, nombre: string }[] = [];
  estados = [{ valor: '', nombre: 'Todos los estados' }].concat(
    Object.keys(ETIQUETA_ORDEN).map((k) => ({ valor: k, nombre: ETIQUETA_ORDEN[k] }))
  );
  etiqueta = ETIQUETA_ORDEN;
  badge = BADGE_ORDEN;

  desde = mesActualSantiago();
  hasta = mesActualSantiago();
  proveedorId: number | null = null;
  estado = '';

  datos: HistorialOrdenes | null = null;
  pag = nuevaPaginacion(20);
  readonly TOPE_PROVEEDORES = 5; // "Gasto por proveedor" muestra los 5 de mayor gasto; el resto con "Ver todos"
  verTodosProveedores = false;

  // PDF: datos con detalle de productos, solo mientras se genera (el bloque imprimible se renderiza fuera de pantalla).
  pdf: HistorialOrdenes | null = null;
  generandoPdf = false;
  emision = '';
  mesPdf = '';
  selectorAbierto = false;
  desdeAnalytics = false; // ?origen=analytics: se entró desde la tarjeta de Analytics
  mesElegido = '';
  anioSelector = 0;
  loading = false;
  error = false;

  constructor(
    private historialService: OrdenesHistorialService,
    private alertas: AlertasService,
    private loginService: LoginService,
    private route: ActivatedRoute,
    private router: Router
  ) {}

  ngOnInit() {
    this.meses = generarMeses(mesActualSantiago(), MESES_EN_LISTA).map((m) => ({ valor: m, nombre: this.nombreMes(m) }));
    const q = this.route.snapshot.queryParamMap;
    const valido = (m: string | null) => !!m && this.meses.some((x) => x.valor === m);
    if (valido(q.get('hasta'))) { this.hasta = q.get('hasta'); }
    if (valido(q.get('desde'))) { this.desde = q.get('desde'); }
    if (this.desde > this.hasta) { this.desde = this.hasta; }
    const proveedor = Number(q.get('proveedor'));
    this.proveedorId = proveedor > 0 ? proveedor : null;
    this.estado = this.estados.some((e) => e.valor === q.get('estado')) ? q.get('estado') : '';
    this.desdeAnalytics = q.get('origen') === 'analytics';
    this.cargar();
  }

  nombreMes(periodo: string): string {
    return NOMBRES_MES[Number(periodo.slice(5, 7)) - 1] + ' ' + periodo.slice(0, 4);
  }

  get titulo(): string {
    return this.desde === this.hasta ? this.nombreMes(this.desde) : this.nombreMes(this.desde) + ' a ' + this.nombreMes(this.hasta);
  }

  // Al cambiar "Desde" más allá de "Hasta" (o al revés) se arrastra el otro: nunca queda un rango imposible.
  cambiarDesde() {
    if (this.desde > this.hasta) { this.hasta = this.desde; }
    this.filtrar();
  }

  cambiarHasta() {
    if (this.hasta < this.desde) { this.desde = this.hasta; }
    this.filtrar();
  }

  filtrar() {
    this.router.navigate([], {
      relativeTo: this.route,
      replaceUrl: true,
      queryParams: {
        desde: this.desde, hasta: this.hasta, proveedor: this.proveedorId || null, estado: this.estado || null,
        origen: this.desdeAnalytics ? 'analytics' : null // se conserva al filtrar para que "Volver" siga llevando a Analytics
      }
    });
    this.cargar();
  }

  limpiar() {
    this.desde = mesActualSantiago();
    this.hasta = mesActualSantiago();
    this.proveedorId = null;
    this.estado = '';
    this.filtrar();
  }

  cargar() {
    this.loading = true;
    this.error = false;
    this.historialService.obtener({ desde: this.desde, hasta: this.hasta, proveedorId: this.proveedorId, estado: this.estado }).subscribe(
      (r) => {
        this.datos = r.data;
        this.pag.pagina = 1;
        this.loading = false;
      },
      (e: HttpErrorResponse) => {
        this.loading = false;
        this.error = true;
        mostrarErrorBodega(e, this.alertas, this.loginService);
      }
    );
  }

  // Ancho de la barra de gasto respecto del proveedor con más gasto.
  porcentaje(g: GastoProveedor): number {
    const max = this.datos && this.datos.resumen.por_proveedor.length ? this.datos.resumen.por_proveedor[0].monto : 0;
    return max > 0 ? Math.max(Math.round((g.monto / max) * 100), 2) : 0;
  }

  verProveedor(g: GastoProveedor) {
    this.proveedorId = g.proveedor_id;
    this.filtrar();
  }

  verOrden(o: OrdenHistorial) {
    // "Volver" del detalle regresa al historial con los mismos filtros (y origen Analytics, si aplica).
    this.router.navigate(['/bodega/ordenes-compra', o.id], { state: { volver: this.router.url } });
  }

  participacion(g: GastoProveedor): number {
    const total = this.pdf ? this.pdf.resumen.total_comprado : 0;
    return total > 0 ? (g.monto / total) * 100 : 0;
  }

  // Reporte mensual: primero se elige el mes en un panel (año + cuadrícula de meses); el PDF trae todo ese mes.
  descargarPdf() {
    if (this.generandoPdf) { return; }
    this.mesElegido = this.hasta;
    this.anioSelector = Number(this.hasta.slice(0, 4));
    this.selectorAbierto = true;
  }

  get aniosDisponibles(): number[] {
    return Array.from(new Set(this.meses.map((m) => Number(m.valor.slice(0, 4))))).sort();
  }

  cambiarAnio(paso: number) {
    const anios = this.aniosDisponibles;
    const i = anios.indexOf(this.anioSelector) + paso;
    if (i >= 0 && i < anios.length) { this.anioSelector = anios[i]; }
  }

  // Los 12 meses del año mostrado; solo se pueden elegir los que están en la lista (últimos 24 meses).
  get mesesDelAnio(): { valor: string, corto: string, habilitado: boolean }[] {
    return MESES_CORTOS.map((corto, i) => {
      const valor = this.anioSelector + '-' + (i < 9 ? '0' : '') + (i + 1);
      return { valor: valor, corto: corto, habilitado: this.meses.some((m) => m.valor === valor) };
    });
  }

  confirmarMes() {
    if (!this.mesElegido) { return; }
    this.selectorAbierto = false;
    this.generarReporte(this.mesElegido);
  }

  private generarReporte(mes: string) {
    this.generandoPdf = true;
    this.mesPdf = mes;
    this.alertas.loading();
    const terminar = () => {
      this.pdf = null;
      this.generandoPdf = false;
      this.alertas.cerrarAlerta();
    };
    this.historialService.obtener({ desde: mes, hasta: mes, proveedorId: null, estado: '' }, true).subscribe(
      (r) => {
        this.emision = fechaEmision();
        this.pdf = r.data;
        // Esperar a que Angular dibuje el bloque imprimible antes de capturarlo.
        setTimeout(() => descargarPdfLimpiecito(document.getElementById('pdf-ordenes'), 'Ordenes_compra_' + mes + '.pdf',
          'Aseo Limpiecito · Órdenes de compra ' + this.nombreMes(mes)).then(terminar, terminar));
      },
      (e: HttpErrorResponse) => {
        terminar();
        mostrarErrorBodega(e, this.alertas, this.loginService);
      }
    );
  }

  exportar() {
    if (!this.datos) { return; }
    const columnas: Columna[] = [
      ['N°', 'id'], ['Fecha', 'fecha'], ['Mes', 'mes'], ['Proveedor', 'proveedor'], ['Estado', 'estado'],
      ['Monto', 'monto'], ['Monto recibido', 'monto_recibido'], ['Unidades', 'unidades'],
      ['Unidades recibidas', 'unidades_recibidas'], ['Sin precio', 'sin_precio']
    ];
    const filas = this.datos.ordenes.map((o) => ({
      id: o.id,
      fecha: new Date(o.created_at).toLocaleDateString('es-CL', { timeZone: 'America/Santiago' }),
      mes: this.nombreMes(o.periodo),
      proveedor: o.proveedor,
      estado: this.etiqueta[o.estado] || o.estado,
      monto: o.monto,
      monto_recibido: o.monto_recibido,
      unidades: o.unidades,
      unidades_recibidas: o.unidades_recibidas,
      sin_precio: o.sin_precio ? 'Sí' : ''
    }));
    descargarCsv('ordenes-compra-' + this.desde + (this.desde === this.hasta ? '' : '_' + this.hasta), columnas, filas);
  }
}
