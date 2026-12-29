import { Component, OnInit } from '@angular/core';
import { Router } from '@angular/router';
import { ActivatedRoute } from '@angular/router';

import * as html2pdf from 'html2pdf.js';

//SERVICIOS 
import { CentroCostoService } from '../../../services/centro_costo/centro-costo.service';
import { CajaService } from '../../../services/caja/caja.service';


@Component({
  selector: 'app-pdf-centro',
  templateUrl: './pdf-centro.component.html',
  styleUrls: ['./pdf-centro.component.css']
})
export class PdfCentroComponent implements OnInit {

  public respuesta;
  public centro:any;
  public trabajadores;
  public listaInsumos;
  public lineaInsumos; //No se ocupa por ahora
  public egresos;
  public ingresos;
  public idCentro:any;

  public utilidadMoment = 0;
  public total_costosMoment = 0;
  //PARA MOSTRAR 
  public totalLista = 0;
  public totalLiquidacion = 0;
  public totalEgresos = 0;
  public periodoCaja = ''; // AUT-037: 'YYYY-MM' de la caja del centro, para el nombre del PDF

  constructor(
    private centroCostoService: CentroCostoService, private route:Router,
    private _route:ActivatedRoute,
    private cajaService: CajaService
  ) { }

  ngOnInit() {
    this.obtenerId();
  }
  //OBTENER ID DE CENTRO COSTO DE LA RUTA
  obtenerId(){
    this.idCentro = this._route.snapshot.paramMap.get('id');
    this.obtenerDatosCentroCosto();
  }

  //OBTENER INFORMACION DEL CENTRO DE COSTO
  obtenerDatosCentroCosto(){
    this.centroCostoService.obtenerCentroId(this.idCentro).subscribe(
      response =>{
        this.respuesta = response;
        this.centro = this.respuesta.centro;
        this.trabajadores = this.centro.centro_costo_trabajadores;
        this.listaInsumos = this.centro.lista_insumos;
        this.egresos = this.centro.cc_egresos;
        this.ingresos = this.centro.cc_ingresos;
        this.obtenerTotalFicticio();
        this.obtenerPeriodoCaja();
        //console.log(this.centro);
      },
      error => {
        console.log(error);
      }
    )
  }
  //VOLVER A CENTROS DE COSTO CON SU ID 
  volver(){
    this.route.navigate(['/ver/',this.idCentro]);
  }
  //METODO PARA IMPRIMIR O EXPORTAR PDF
  imprimir(){
    const options = {
      filename: this.nombreArchivo(),
      margin: [10,10,10,10],
      html2canvas: {},
      jsPDF: { orientation:'portrait',format:'letter'}
    }
    const content: Element = document.getElementById('imprimir');
    html2pdf()
      .from(content)
      .set(options)
      .save();
  }
  //AUT-037: MES Y AÑO DE LA CAJA DEL CENTRO (periodo; las cajas antiguas sin periodo usan su fecha_inicio)
  obtenerPeriodoCaja(){
    if (!this.centro || !this.centro.cajaId) { return; }
    this.cajaService.obtenerCajaId(this.centro.cajaId).subscribe(
      (r: any) => {
        const caja = r && r.caja;
        if (!caja) { return; }
        this.periodoCaja = caja.periodo || (caja.fecha_inicio ? String(caja.fecha_inicio).substring(0, 7) : '');
      },
      error => { console.log(error); } // sin periodo el PDF se descarga igual, con el nombre base
    );
  }
  //AUT-037: Centro_Costo_N<numero>_<YYYY-MM>.pdf
  nombreArchivo(){
    let nombre = 'Centro_Costo';
    if (this.centro && this.centro.numero_cc) { nombre += '_N' + this.centro.numero_cc; }
    if (this.periodoCaja) { nombre += '_' + this.periodoCaja; }
    return nombre + '.pdf';
  }
  //OBTENER DATOS FICTICIOS PARA EL CENTRO DE COSTO
  obtenerTotalFicticio(){
    this.totalLiquidacion = 0;
    this.trabajadores.forEach(element => {
      if(element.liquidacione && element.liquidacione.estado_pago === 'PAGADA'){ // AUT-058: suma al pagarse
        this.totalLiquidacion += element.liquidacione.liquido_pagar;
      }
    });
    this.totalLista = 0;
    this.listaInsumos.forEach(elemento => {
      if(elemento.estado == 1){
        this.totalLista += elemento.total;
      }
    });
    let totalEgresos = 0;
    this.egresos.forEach(elemen => {
      if (elemen.estado_pago === 'ANULADA') { return; } // AUT-037: un egreso anulado no es costo del centro
      this.totalEgresos += elemen.monto;
    });
    this.total_costosMoment = this.totalLiquidacion+this.totalEgresos;
    this.utilidadMoment= this.centro.precio_servicio - this.total_costosMoment;
  }

}
