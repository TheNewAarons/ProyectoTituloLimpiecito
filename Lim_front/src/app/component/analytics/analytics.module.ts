import { NgModule } from '@angular/core';
import { RouterModule } from '@angular/router';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ChartsModule } from 'ng2-charts';

import { MaterialModule } from '../../app.module';
import { LoadingModule } from 'src/app/loading/loading.module';

import { AnalyticsRoutes } from './analytics.routing';
import { AnalyticsBodegaRoutes } from './analytics.routing';
import { AnalyticsProductividadRoutes } from './analytics.routing';
import { AnalyticsDemandaRoutes } from './analytics.routing';
import { DemandaReservasComponent } from './demanda/demanda-reservas.component';
import { AccionesReservaModule } from '../app_servicio/reserva/acciones-reserva';
import { ProductividadPevComponent } from './productividad/productividad-pev.component';
import { AnalyticsInicioComponent } from './inicio/analytics-inicio.component';
import { DashboardFinancieroComponent } from './financiero/dashboard-financiero.component';
import { RentabilidadComponent } from './rentabilidad/rentabilidad.component';
import { ConsumoBodegaComponent } from './bodega/consumo-bodega.component';
import { KpiCardComponent } from './compartido/kpi-card/kpi-card.component';
import { GraficoComponent } from './compartido/grafico/grafico.component';
import { FiltroPeriodoComponent } from './compartido/filtro-periodo/filtro-periodo.component';
import { SelectorCentroCostoComponent } from './compartido/selector-centro-costo/selector-centro-costo.component';
import { SelectorClienteComponent } from './compartido/selector-cliente/selector-cliente.component';
import { BuscadorOpcionComponent, BuscadorClienteComponent } from './compartido/buscador-opcion/buscador-opcion.component';
import { PaginacionModule } from '../paginacion/paginacion';
import { ObservacionesPevDialogoModule } from './productividad/observaciones-pev-dialogo';

// RF-BI-01a: módulo lazy de Analytics. ChartsModule solo aquí para que chart.js quede en este chunk (D-149).
@NgModule({
  imports: [
    CommonModule,
    PaginacionModule, // AUT-024: tablas paginadas
    ObservacionesPevDialogoModule, // retroalimentación: modal con el texto de las observaciones PEV
    FormsModule,
    RouterModule.forChild(AnalyticsRoutes),
    RouterModule.forChild(AnalyticsBodegaRoutes),
    RouterModule.forChild(AnalyticsProductividadRoutes),
    RouterModule.forChild(AnalyticsDemandaRoutes), // RF-BI-05
    AccionesReservaModule, // RF-BI-05: aprobar/rechazar/finalizar desde la Agenda del día
    MaterialModule,
    LoadingModule,
    ChartsModule
  ],
  declarations: [
    BuscadorOpcionComponent, // retroalimentación: buscadores con autocompletado (Productividad PEV)
    BuscadorClienteComponent,
    AnalyticsInicioComponent,
    DashboardFinancieroComponent,
    RentabilidadComponent,
    ConsumoBodegaComponent,
    ProductividadPevComponent,
    DemandaReservasComponent, // RF-BI-05
    KpiCardComponent,
    GraficoComponent,
    FiltroPeriodoComponent,
    SelectorCentroCostoComponent,
    SelectorClienteComponent
  ]
})
export class AnalyticsModule {}
