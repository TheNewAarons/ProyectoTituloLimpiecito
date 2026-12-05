import { Component, OnInit } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { forkJoin } from 'rxjs';

import { SolicitudBodegaService } from '../services/solicitud-bodega/solicitud-bodega.service';
import { AlertasService } from '../services/alertas/alertas.service';
import { LoginService } from '../services/login/login.service';
import { SolicitudBodega, BADGE_ESTADO } from '../model/solicitud-bodega';
import { mostrarErrorBodega } from '../component/solicitudes-bodega/solicitudes-bodega.errores';

// RF-BOD-01: Inicio del Supervisor (pedir insumos y seguir sus solicitudes; sin montos ni stock)
@Component({
  selector: 'app-inicio-supervisor',
  templateUrl: './inicio-supervisor.component.html'
})
export class InicioSupervisorComponent implements OnInit {
  readonly badge = BADGE_ESTADO;
  porAprobar = 0;
  enProceso = 0;
  porConfirmar: SolicitudBodega[] = [];
  totalPorConfirmar = 0;
  ultimas: SolicitudBodega[] = [];
  loading = false;

  constructor(
    private solicitudService: SolicitudBodegaService,
    private alertas: AlertasService,
    private loginService: LoginService
  ) {}

  ngOnInit(): void {
    this.loading = true;
    forkJoin(
      this.solicitudService.listarMias('PENDIENTE', 1, 1),
      this.solicitudService.listarMias('PARCIAL,LISTA_ENTREGA', 1, 1),
      this.solicitudService.listarMias('EN_TRANSITO', 1, 100),
      this.solicitudService.listarMias('', 1, 5)
    ).subscribe(
      ([pendientes, proceso, transito, ultimas]) => {
        this.porAprobar = pendientes.meta.total || 0;
        this.enProceso = proceso.meta.total || 0;
        this.porConfirmar = transito.data;
        this.totalPorConfirmar = transito.meta.total || 0;
        this.ultimas = ultimas.data;
        this.loading = false;
      },
      (error: HttpErrorResponse) => {
        this.loading = false;
        mostrarErrorBodega(error, this.alertas, this.loginService);
      }
    );
  }
}
