import { Component, OnInit } from '@angular/core';
import { Router } from '@angular/router';
import { ActivatedRoute } from '@angular/router';
import { formatDate } from '@angular/common';

import * as html2pdf from 'html2pdf.js';

//SERVICIOS
import { CentroCostoService } from '../../../services/centro_costo/centro-costo.service';
import { ProductoService } from '../../../services/producto/producto.service';
import { TrabajadorService } from '../../../services/trabajador/trabajador.service';
import { CajaService } from '../../../services/caja/caja.service';
import { LoginService } from './../../../services/login/login.service';
import { LiquidacionService } from '../../../services/liquidacion/liquidacion.service';
import { HttpErrorResponse } from '@angular/common/http';

// Fila de trabajadores del CC con su liquidación (lo que usa el botón Reabrir).
interface CentroTrabajadorConLiquidacion {
  trabajadore: { nombre: string; apellido: string };
  liquidacione: { id: number; estado: number; estado_pago?: string };
}

//MODELOS
import { CentroTrabajador } from '../../../model/centroTrabajador';
import { CcEgreso } from '../../../model/ccEgreso';
import { CcIngreso } from '../../../model/ccIngreso';
import { ListaInsumo } from '../../../model/lista_insumo';
import { LineaInsumo } from '../../../model/linea_insumo';

declare const $: any;
import swal from 'sweetalert2';
import { AlertasService } from 'src/app/services/alertas/alertas.service';
import { forkJoin } from 'rxjs';
import { EgresoService } from '../../../services/egreso/egreso.service';
import { anularConCodigo } from '../../gestion/anular-con-codigo';
import { nuevaPaginacion } from '../../paginacion/paginacion';
import { esAdministrador } from 'src/app/services/sesion/roles';

@Component({
  selector: 'app-ver-centro',
  templateUrl: './ver-centro.component.html',
  styleUrls: ['./ver-centro.component.css']
})
export class VerCentroComponent implements OnInit {
  // AUT-024 (revisión): paginación de las listas que crecen con el uso
  pagTrabajadores = nuevaPaginacion();
  pagListasInsumo = nuevaPaginacion();
  pagEgresos = nuevaPaginacion();
  pagIngresos = nuevaPaginacion();
  public centro: any;
  public trabajadores;
  public liquidacionesModificadas: number[] = [];
  public listaInsumos;
  public egresos;
  public ingresos;
  public idCentro: any;
  public caja_activa;

  public usuario;

  //VARIABLES PARA LOS SELECTORES
  public productos = [];
  public trabajadoresActivos = [];

  //VARIABLES PARA LA CREACION
  public centroTrabajador: CentroTrabajador;
  public listaInsumo: ListaInsumo;
  public lineaInsumo: LineaInsumo;
  public egreso: CcEgreso;
  public ingreso: CcIngreso;
  public producto = null;
  public detalles = [];
  public total = 0;
  // AUT-045: corregir una lista En Espera (id de la lista que se edita y cantidades originales por producto)
  public editandoListaId: number = null;
  public cantidadesOriginales: { [productoId: number]: number } = {};
  public trabajadorElegido = null; // AUT-045: buscador de Asociar Trabajador

  //VARIABLE PARA VER LISTA DE INSUMO EN MODAL
  public viewLista;

  public utilidadMoment = 0;
  public total_costosMoment = 0;

  //PARA MOSTRAR
  public totalLista = 0;
  public totalLiquidacion = 0;
  public liquidacionesPorPagar = 0; // creadas y sin pagar: se muestran, pero no suman al costo
  public totalEgresos = 0;


  constructor(
    private centroCostoService: CentroCostoService, private trabajadorService: TrabajadorService,
    private productoService: ProductoService, private route: Router,
    private _route: ActivatedRoute, private cajaService: CajaService,
    private loginService: LoginService , private alertaService:AlertasService,
    private liquidacionService: LiquidacionService,
    private egresoService: EgresoService // AUT-037: anular con código
  ) {}

  // Supervisor no ve montos del CC (spec: restricción de vistas del Supervisor)
  esSupervisor(): boolean {
    return !!(this.usuario && this.usuario.role && this.usuario.role.nombre === 'Supervisor');
  }
  esAdmin(): boolean {
    return !!(this.usuario && this.usuario.role && esAdministrador(this.usuario.role.nombre)); // RNF-SEC-03
  }
  //REABRIR LIQUIDACION CERRADA: PIDE MOTIVO (QUEDA EN LA AUDITORIA)
  reabrirLiquidacion(trabajador: CentroTrabajadorConLiquidacion): void {
    swal.fire({
      title: 'Reabrir liquidación de ' + trabajador.trabajadore.nombre + ' ' + trabajador.trabajadore.apellido,
      text: 'Ingresa el motivo de la reapertura.',
      input: 'text',
      inputPlaceholder: 'Motivo',
      showCancelButton: true,
      buttonsStyling: false,
      customClass: { confirmButton: 'btn btn-warning', cancelButton: 'btn btn-default' },
      confirmButtonText: 'Si, Reabrir!',
      cancelButtonText: 'Cancelar',
      inputValidator: (valor: string) => {
        const longitud = valor ? valor.trim().length : 0;
        return longitud < 5 || longitud > 500 ? 'El motivo debe tener entre 5 y 500 caracteres' : null;
      }
    }).then(result => {
      if (result.value) {
        this.alertaService.loading();
        this.liquidacionService.pedirCodigoReaperturaLiquidacion(trabajador.liquidacione.id, result.value.trim()).subscribe(
          (respuesta: { data: { correo: string } }) => {
            this.alertaService.cerrarAlerta();
            this.confirmarReaperturaConCodigo(trabajador.liquidacione.id, respuesta.data.correo);
          },
          (error: HttpErrorResponse) => {
            this.alertaService.cerrarAlerta();
            this.alertaService.alertaErrorMsj('No se pudo reabrir la liquidación', this.mensajeError(error));
          }
        );
      }
    });
  }
  //PIDE EL CODIGO ENVIADO AL CORREO; SI ES INCORRECTO MUESTRA EL ERROR SIN CERRAR EL DIALOGO
  private confirmarReaperturaConCodigo(idLiquidacion: number, correo: string): void {
    swal.fire({
      title: 'Código de confirmación',
      text: 'Enviamos un código de 6 dígitos a ' + correo + '. Vence en 10 minutos.',
      input: 'text',
      inputPlaceholder: '000000',
      inputAttributes: { maxlength: '6', inputmode: 'numeric', autocomplete: 'one-time-code' },
      showCancelButton: true,
      buttonsStyling: false,
      customClass: { confirmButton: 'btn btn-warning', cancelButton: 'btn btn-default' },
      confirmButtonText: 'Confirmar',
      cancelButtonText: 'Cancelar',
      showLoaderOnConfirm: true,
      allowOutsideClick: () => !swal.isLoading(),
      inputValidator: (valor: string) => /^\d{6}$/.test((valor || '').trim()) ? null : 'Ingresa los 6 dígitos del código',
      preConfirm: (valor: string) =>
        this.liquidacionService.reabrirLiquidacion(idLiquidacion, valor.trim()).toPromise().catch((error: HttpErrorResponse) => {
          swal.showValidationMessage(this.mensajeError(error));
        })
    }).then(result => {
      if (result.value) {
        this.alertaService.loading();
        this.obtenerDatosCentroCosto('Liquidación Reabierta Correctamente!');
      }
    });
  }
  private mensajeError(error: HttpErrorResponse): string {
    const mensaje = error && error.error && error.error.error && error.error.error.message;
    return mensaje || 'Ha ocurrido un problema al procesar la solicitud.';
  }

  ngOnInit() {
    this.obtenerDatos();
    this.obtenerInformacion()
    this.centroTrabajador = new CentroTrabajador(1, null, null, null);
    this.listaInsumo = new ListaInsumo(1, null, null, null, null,null,null);
    this.lineaInsumo = new LineaInsumo(1, null, null, null, '', null, null);
    this.egreso = new CcEgreso(1, '1', '', null, null);
    this.ingreso = new CcIngreso(1, '1', '', null, null);
  }
  //OBTENER DATOS DEL USUARIO LOGEADO
  obtenerDatos() {
    this.usuario = this.loginService.obtenerDatosUsuario();
    this.idCentro = this._route.snapshot.paramMap.get('id');
  }
  //OBTENER CAJA ACTIVA, CENTRO COSTO,PRODUCTOS Y TRABAJADORES
  obtenerInformacion(){
    this.alertaService.loading()
    let caja_service = this.cajaService.obtenerCajaActiva()
    let producto_service = this.productoService.obtenerStockProductos()
    let trabajador_service = this.trabajadorService.obtenerTrabajadoresActivos()
    let centro_service = this.centroCostoService.obtenerCentroId(this.idCentro)
    forkJoin([caja_service,producto_service,trabajador_service,centro_service]).subscribe(
      (response:any)=>{
        this.alertaService.cerrarAlerta()
        this.caja_activa = response[0].caja
        this.productos = response[1].productos
        this.trabajadoresActivos = response[2].trabajadores
        this.transformar()
        this.centro = response[3].centro;
        this.trabajadores = this.centro.centro_costo_trabajadores;
        this.marcarLiquidacionesModificadas();
        this.listaInsumos = this.centro.lista_insumos;
        this.egresos = this.centro.cc_egresos;
        this.ingresos = this.centro.cc_ingresos;
        this.obtenerTotalFicticio();
      },
      error => {
        this.alertaService.cerrarAlerta()
      }
    )
  }
  //OBTENER INFORMACION DEL CENTRO DE COSTO
  // mensajeExito se muestra al terminar la recarga: cerrarAlerta() cerraba el aviso de éxito apenas aparecía
  // alTerminar corre después de la recarga (haya resultado o no), para un aviso que no debe cerrarse con ella.
  obtenerDatosCentroCosto(mensajeExito?: string, alTerminar?: () => void): void {
    this.centroCostoService.obtenerCentroId(this.idCentro).subscribe(
      (response: any) => {
        if (mensajeExito) {
          this.alertaService.alertaExitoMsj(mensajeExito)
        } else {
          this.alertaService.cerrarAlerta()
        }
        this.centro = response.centro;
        this.trabajadores = this.centro.centro_costo_trabajadores;
        this.marcarLiquidacionesModificadas();
        this.listaInsumos = this.centro.lista_insumos;
        this.egresos = this.centro.cc_egresos;
        this.ingresos = this.centro.cc_ingresos;
        this.obtenerTotalFicticio();
        if (alTerminar) { alTerminar(); }
      },
      (error) => {
        this.alertaService.cerrarAlerta()
        console.log(error);
        if (alTerminar) { alTerminar(); }
      }
    );
  }
  //PUNTO AMARILLO: liquidaciones reabiertas o editadas (si falla, simplemente no se marcan)
  marcarLiquidacionesModificadas(): void {
    const ids = (this.trabajadores || [])
      .filter((t: CentroTrabajadorConLiquidacion) => t.liquidacione)
      .map((t: CentroTrabajadorConLiquidacion) => t.liquidacione.id);
    this.liquidacionesModificadas = [];
    if (ids.length === 0) {
      return;
    }
    this.liquidacionService.obtenerLiquidacionesModificadas(ids).subscribe(
      respuesta => this.liquidacionesModificadas = respuesta.data.ids,
      () => this.liquidacionesModificadas = []
    );
  }
  //transformar array xd
  transformar() {
    this.trabajadoresActivos.forEach((element) => {
      element.nombre = element.nombre + ' ' + element.apellido;
    });
  }
  //LIMPIAR DATOS
  limpiar() {
    this.centroTrabajador = new CentroTrabajador(1, null, null, null);
    this.listaInsumo = new ListaInsumo(1, null, null, null, null,null,null);
    this.lineaInsumo = new LineaInsumo(1, null, null, null, '', null, null);
    this.egreso = new CcEgreso(1, '1', '', null, null);
    this.ingreso = new CcIngreso(1, '1', '', null, null);
    this.producto = null;
    this.detalles = [];
    this.total = 0;
    this.editandoListaId = null;
    this.cantidadesOriginales = {};
    this.trabajadorElegido = null;
  }
  //CREAR ASOCIACION
  crearAsociacion(valid) {
    let existe = 0;
    this.centroTrabajador.centroCostoId = this.idCentro;
    this.trabajadores.forEach((element) => {
      if (element.trabajadoreId == this.centroTrabajador.trabajadoreId && element.centroCostoId == this.idCentro) {
        existe = 1;
      }
    });
    if (existe == 0) {
      if (valid) {
        this.alertaService.loading()
        this.centroCostoService.crearAsociacion(this.centroTrabajador).subscribe(
          (response: any) => {
            this.obtenerDatosCentroCosto();
            this.centroTrabajador = new CentroTrabajador(1, null, null, null);
            $('#createAsociacion').modal('hide');
            this.alertaService.showNotification('Asociación Creada Correctamente')
          },
          (error) => {
            this.alertaService.cerrarAlerta()
            console.log(error);
          }
        );
      }
    } else {
      $('#createAsociacion').modal('hide');
      alert('¡Trabajador ya asociado!');
    }
  }
  //AGREGAR LINEAS AL DETALLE
  // AUT-045: lo disponible descuenta lo que ya está en la lista y, al editar, suma lo que la lista ya tenía reservado.
  agregarDetalle() {
    const cantidad = Number(this.lineaInsumo.cantidad);
    const max = this.disponible(this.producto);
    if (Number.isInteger(cantidad) && cantidad > 0 && cantidad <= max) {
      const existente = this.detalles.find((d) => d.productoId === this.producto.id);
      if (existente) {
        // El mismo producto otra vez: se suma a su línea en vez de duplicarla.
        existente.cantidad = Number(existente.cantidad) + cantidad;
        existente.total_linea = existente.cantidad * existente.precio;
        this.total += cantidad * existente.precio;
      } else {
        this.lineaInsumo.cantidad = cantidad;
        this.lineaInsumo.nombre = this.producto.nombre;
        this.lineaInsumo.precio = this.producto.precio;
        this.lineaInsumo.total_linea = cantidad * this.lineaInsumo.precio;
        this.lineaInsumo.productoId = this.producto.id;
        this.detalles.push(this.lineaInsumo);
        this.total += this.lineaInsumo.total_linea;
      }
      this.producto = null;
      this.lineaInsumo = new LineaInsumo(1, null, null, null, '', null, null);
    } else {
      this.alertaService.showNotification(max > 0 ? 'Puede agregar hasta ' + max + ' unidades de ' + this.producto.nombre : 'No queda stock disponible de ' + this.producto.nombre);
    }
  }

  // Unidades de un producto que aún se pueden agregar a la lista que se crea o edita.
  disponible(producto): number {
    if (!producto) { return 0; }
    const enLista = this.detalles.filter((d) => d.productoId === producto.id).reduce((s, d) => s + Number(d.cantidad), 0);
    return Math.max(Number(producto.stock || 0) + (this.cantidadesOriginales[producto.id] || 0) - enLista, 0);
  }

  // Tope de cantidad de una fila del diálogo: lo que ya tiene más lo que aún queda disponible.
  maxCantidad(detalle): number {
    const producto = (this.productos || []).find((p) => p.id === detalle.productoId);
    if (!producto) { return Math.max(Number(detalle.cantidad), this.cantidadesOriginales[detalle.productoId] || 0); }
    return Number(detalle.cantidad) + this.disponible(producto);
  }

  // Cambiar la cantidad directo en la fila (entero entre 1 y el tope); recalcula subtotal y total.
  cambiarCantidad(detalle, input: HTMLInputElement) {
    const valor = Math.floor(Number(input.value));
    const max = this.maxCantidad(detalle);
    detalle.cantidad = Math.min(Math.max(isNaN(valor) ? Number(detalle.cantidad) : valor, 1), max);
    input.value = String(detalle.cantidad);
    detalle.total_linea = Number(detalle.precio) * detalle.cantidad;
    this.total = this.detalles.reduce((s, d) => s + Number(d.total_linea), 0);
  }

  // Abre el diálogo de la lista con sus productos para corregirla (solo listas En Espera).
  editarLista(lista) {
    this.limpiar();
    this.editandoListaId = lista.id;
    (lista.linea_insumos || []).forEach((l) => {
      this.cantidadesOriginales[l.productoId] = (this.cantidadesOriginales[l.productoId] || 0) + Number(l.cantidad);
      const nombre = l.producto ? l.producto.nombre : 'Producto ' + l.productoId;
      this.detalles.push(new LineaInsumo(l.id, Number(l.cantidad), Number(l.precio), Number(l.total_linea), nombre, l.productoId, lista.id));
      this.total += Number(l.total_linea);
    });
  }

  private guardarEdicionLista() {
    this.alertaService.loading();
    const lineas = this.detalles.map((d) => ({ productoId: d.productoId, cantidad: Number(d.cantidad) }));
    this.centroCostoService.editarLista(this.editandoListaId, lineas).subscribe(
      () => {
        this.limpiar();
        this.obtenerDatosCentroCosto();
        $('#createLista').modal('hide');
        this.alertaService.showNotification('Lista corregida; el stock se ajustó con la diferencia');
      },
      (error: HttpErrorResponse) => {
        this.alertaService.cerrarAlerta();
        const mensaje = error.error && error.error.error && error.error.error.message;
        swal.fire({ icon: 'error', title: 'No se pudo corregir la lista', text: mensaje || 'Intente nuevamente.' });
      }
    );
  }
  //ELIMINAR LINEAS AL DETALLE
  eliminarDetalle(linea) {
    let pos = this.detalles.indexOf(linea);
    this.total -= this.detalles[pos].total_linea;
    this.detalles.splice(pos, 1);
  }
  //CREAR LISTA
  crearLista(valid) {
    if (this.editandoListaId) { this.guardarEdicionLista(); return; } // AUT-045
    if (valid) {
      this.alertaService.loading()
      this.listaInsumo.centroCostoId = this.centro.id;
      this.listaInsumo.total = this.total;
      this.listaInsumo.estado = 0;
      this.listaInsumo.usuarioCreaId = this.usuario.id;
      this.listaInsumo.fecha = formatDate(new Date(), 'yyyy-MM-dd HH:mm:ss', 'en-US');
      this.centroCostoService.crearLista(this.listaInsumo, this.detalles).subscribe(
        (response) => {
          this.limpiar();
          this.obtenerDatosCentroCosto();
          $('#createLista').modal('hide');
        },
        (error) => {
          this.alertaService.cerrarAlerta()
          console.log(error);
        }
      );
    }
  }
  //CREAR EGRESO, LLAMADO PERDIDA
  crearPerdida(valid) {
    if (valid) {
      this.alertaService.loading()
      this.egreso.monto = this.egreso.monto.replace(/,/g, '');
      this.egreso.fecha = formatDate(new Date(), 'yyyy-MM-dd HH:mm:ss', 'en-US');
      this.egreso.centroCostoId = this.centro.id;
      this.centroCostoService.crearEgreso(this.egreso).subscribe(
        (response: any) => {
          this.limpiar();
          this.obtenerDatosCentroCosto('Egreso Creado Correctamente');
          $('#createEgreso').modal('hide');
        },
        (error) => {
          this.alertaService.cerrarAlerta()
          console.log(error);
        }
      );
    }
  }
  //CREAR INGRESO
  crearIngreso(valid) {
    if (valid) {
      this.alertaService.loading()
      this.ingreso.monto = this.ingreso.monto.replace(/,/g, '');
      this.ingreso.fecha = formatDate(new Date(), 'yyyy-MM-dd HH:mm:ss', 'en-US');
      this.ingreso.centroCostoId = this.centro.id;
      this.centroCostoService.crearIngreso(this.ingreso).subscribe(
        (response: any) => {
          this.limpiar();
          this.obtenerDatosCentroCosto('Ingreso Creado Correctamente');
          $('#createIngreso').modal('hide');
        },
        (error) => {
          this.alertaService.alertaErrorMsj('No se pudo crear el ingreso', 'Intenta nuevamente o contacta al administrador.')
          console.log(error);
        }
      );
    }
  }
  //PASAR DATOS PARA DESPLEGAR
  verLista(listaInsumo) {
    this.viewLista = listaInsumo;
  }
  //APROBAR LISTA Y DESCONTAR STOCK EN PRODUCTOS
  aprobarLista(idLista) {
    swal.fire({
      title: '¿Estas seguro?',
      text: 'Vas a Aprobar la lista asociada al Centro de costo.',
      icon: 'warning',
      showCancelButton: true,
      confirmButtonColor: 'btn btn-success',
      cancelButtonColor: 'btn btn-danger',
      confirmButtonText: 'Si, Aprobar!',
      cancelButtonText: 'Cancelar',
    }).then((result) => {
      if (result.value) {
        this.alertaService.loading()
        this.centroCostoService.aprobarLista(idLista,this.usuario.id).subscribe(
          (response: any) => {
            this.obtenerDatosCentroCosto('La Lista ha sido Aprobada.');
          },
          (error) => {
            this.alertaService.cerrarAlerta()
            console.log(error);
          }
        );
      }
    });
  }
  //ELIMINAR EGRESO
  //AUT-037: YA NO SE BORRA FISICAMENTE: SE ANULA CON MOTIVO Y CODIGO POR CORREO (MISMO FLUJO QUE GESTION > EGRESOS)
  eliminarEgreso(idEgreso) {
    anularConCodigo({
      tipo: 'egresos-cc', id: idEgreso, titulo: 'Anular egreso del centro de costo',
      advertencia: 'La anulación no se puede deshacer y el monto dejará de contar en el centro.',
      exito: 'Egreso anulado correctamente.',
      servicio: this.egresoService, alertas: this.alertaService,
      alTerminar: () => this.obtenerDatosCentroCosto()
    });
  }
  //ELIMINAR INGRESO
  //AUT-037: SE ANULA CON CODIGO Y SE DESCUENTA DEL TOTAL DEL CENTRO (precio_servicio)
  eliminarIngreso(idIngreso) {
    anularConCodigo({
      tipo: 'ingresos', id: idIngreso, titulo: 'Anular ingreso del centro de costo',
      advertencia: 'La anulación no se puede deshacer y el monto se descontará del total del centro.',
      exito: 'Ingreso anulado correctamente.',
      servicio: this.egresoService, alertas: this.alertaService,
      alTerminar: () => this.obtenerDatosCentroCosto()
    });
  }
  // AUT-043: la caja cuenta lo cobrado: el ingreso entra a la caja del mes de la fecha de pago (debe estar abierta).
  marcarIngresoPagado(ingreso: any): void {
    const hoy = formatDate(new Date(), 'yyyy-MM-dd', 'en-US');
    swal.fire({
      title: 'Marcar como pagado',
      html: '<p class="text-muted small">El monto entra a la caja del mes de la fecha de pago.</p>' +
        '<label>Fecha de pago</label><input type="date" id="swal-fecha-pago-cc" class="swal2-input" value="' + hoy + '" max="' + hoy + '">',
      showCancelButton: true,
      buttonsStyling: false,
      customClass: { confirmButton: 'btn btn-success', cancelButton: 'btn btn-danger' },
      confirmButtonText: 'Marcar Pagado',
      cancelButtonText: 'Cancelar',
      showLoaderOnConfirm: true,
      allowOutsideClick: () => !swal.isLoading(),
      preConfirm: () => {
        const campo = document.getElementById('swal-fecha-pago-cc') as HTMLInputElement;
        if (!campo || !campo.value) { swal.showValidationMessage('La fecha de pago es obligatoria'); return false; }
        return this.egresoService.cambiarEstadoIngreso(ingreso.id, 'pagar', { fecha_pago: campo.value }).toPromise()
          .catch((e: HttpErrorResponse) => swal.showValidationMessage(this.mensajeError(e)));
      }
    }).then((r) => {
      if (r.value) { this.obtenerDatosCentroCosto('Ingreso marcado como pagado.'); }
    });
  }
  // AUT-043: cambiar el precio del contrato (Admin): precio + motivo -> código por correo -> confirmar.
  // El backend ajusta la factura de contrato por cobrar por la diferencia; lo ya cobrado no se toca.
  editarPrecio(): void {
    const actual = Number(this.centro.precio_servicio) || 0;
    const clp = (n: number) => '$' + Math.round(Number(n) || 0).toLocaleString('es-CL');
    const soloDigitos = (s: string) => Number(String(s || '').replace(/\D/g, ''));
    swal.fire({
      title: 'Cambiar precio del contrato',
      html: '<p class="text-muted small mb-3">Precio actual: <strong>' + clp(actual) + '</strong>. La factura de contrato por cobrar ' +
        'se ajusta por la diferencia; lo ya cobrado no se modifica. Te enviaremos un código a tu correo para confirmar.</p>' +
        '<label class="d-block text-left mb-0">Precio nuevo</label>' +
        '<input type="text" inputmode="numeric" id="swal-precio-cc" class="swal2-input mt-1" value="' + clp(actual) + '">' +
        '<label class="d-block text-left mb-0">Motivo</label>' +
        '<input type="text" maxlength="500" id="swal-motivo-precio-cc" class="swal2-input mt-1" placeholder="Ej: el cliente renegoció el contrato">',
      showCancelButton: true,
      buttonsStyling: false,
      allowOutsideClick: false,
      customClass: { confirmButton: 'btn btn-info', cancelButton: 'btn btn-default' },
      confirmButtonText: 'Enviar código',
      cancelButtonText: 'Cancelar',
      showLoaderOnConfirm: true,
      didOpen: () => {
        // Separador de miles mientras se escribe ($1.250.000).
        const campo = document.getElementById('swal-precio-cc') as HTMLInputElement;
        campo.addEventListener('input', () => {
          const n = soloDigitos(campo.value);
          campo.value = n ? clp(n) : '';
        });
      },
      preConfirm: () => {
        const precio = soloDigitos((document.getElementById('swal-precio-cc') as HTMLInputElement).value);
        const motivo = ((document.getElementById('swal-motivo-precio-cc') as HTMLInputElement).value || '').trim();
        if (!(precio > 0)) { swal.showValidationMessage('Ingrese el precio nuevo'); return false; }
        if (precio === actual) { swal.showValidationMessage('El precio nuevo es igual al actual'); return false; }
        if (motivo.length < 5) { swal.showValidationMessage('Indique el motivo (mínimo 5 caracteres)'); return false; }
        return this.centroCostoService.pedirCodigoPrecio(this.centro.id, precio, motivo).toPromise()
          .then((r: any) => ({ precio: precio, correo: r.data.correo }))
          .catch((e: HttpErrorResponse) => swal.showValidationMessage(this.mensajeError(e)));
      }
    }).then((r: any) => {
      if (r.value && r.value.correo) { this.confirmarPrecioConCodigo(actual, r.value.precio, r.value.correo); }
    });
  }

  private confirmarPrecioConCodigo(actual: number, precio: number, correo: string): void {
    const clp = (n: number) => '$' + Math.round(Number(n) || 0).toLocaleString('es-CL');
    swal.fire({
      title: 'Código de confirmación',
      text: 'Cambiar el precio de ' + clp(actual) + ' a ' + clp(precio) + '. Enviamos un código de 6 dígitos a ' + correo + ' (vence en 10 minutos).',
      input: 'text',
      inputPlaceholder: '000000',
      inputAttributes: { maxlength: '6', inputmode: 'numeric', autocomplete: 'one-time-code' },
      showCancelButton: true,
      buttonsStyling: false,
      allowOutsideClick: () => !swal.isLoading(),
      customClass: { confirmButton: 'btn btn-success', cancelButton: 'btn btn-default' },
      confirmButtonText: 'Confirmar cambio',
      cancelButtonText: 'Cancelar',
      showLoaderOnConfirm: true,
      inputValidator: (valor: string) => /^\d{6}$/.test((valor || '').trim()) ? null : 'Ingresa los 6 dígitos del código',
      preConfirm: (valor: string) => this.centroCostoService.confirmarPrecio(this.centro.id, precio, valor.trim()).toPromise()
        .catch((e: HttpErrorResponse) => swal.showValidationMessage(this.mensajeError(e)))
    }).then((r: any) => {
      if (!r.value || !r.value.data) { return; }
      swal.fire({
        icon: 'success',
        title: 'Precio actualizado',
        html: this.resumenCambioPrecio(r.value.data),
        buttonsStyling: false,
        customClass: { confirmButton: 'btn btn-success' },
        confirmButtonText: 'Entendido'
      }).then(() => this.obtenerDatosCentroCosto());
    });
  }

  // Texto claro de lo que pasó con las facturas (lo arma con montos, sin datos del usuario: no hay HTML externo).
  private resumenCambioPrecio(d: any): string {
    const clp = (n: number) => '$' + Math.round(Number(n) || 0).toLocaleString('es-CL');
    const a = d.ajuste || {};
    const delta = d.precio - d.precio_anterior;
    const lineas = ['<p>Valor del servicio: <strong>' + clp(d.precio_anterior) + '</strong> → <strong>' + clp(d.precio) + '</strong></p>'];
    if (a.tipo === 'FACTURA_AJUSTADA' && delta > 0) {
      lineas.push('<p>La factura de contrato por cobrar subió ' + clp(delta) + ' y ahora es de <strong>' + clp(a.monto) + '</strong>.</p>');
    } else if (a.tipo === 'FACTURA_AJUSTADA') {
      const descontado = -delta - (a.sin_descontar || 0);
      lineas.push('<p>Se descontaron <strong>' + clp(descontado) + '</strong> de las facturas por cobrar' +
        ((a.ingresoIds || []).length > 1 ? ' (la que quedó en $0 se anuló)' : '') + '.</p>');
    } else if (a.tipo === 'FACTURA_CREADA') {
      lineas.push('<p>La factura de contrato ya estaba pagada: se creó un <strong>Ajuste de contrato</strong> por cobrar de <strong>' + clp(a.monto) + '</strong>.</p>');
    }
    if (a.sin_descontar > 0) {
      lineas.push('<p class="text-warning"><strong>' + clp(a.sin_descontar) + '</strong> ya estaban cobrados: la devolución o nota de crédito al cliente se gestiona aparte.</p>');
    }
    lineas.push('<p class="text-muted small mb-0">La caja suma estas facturas cuando se marcan como pagadas.</p>');
    return lineas.join('');
  }
  //ELIMINAR ASOCIACION
  eliminarAsociacion(idAsociacion) {
    swal.fire({
      title: '¿Estas seguro?',
      text: 'Vas a eliminar la Asociación de este Trabajador al Centro de costo.',
      icon: 'warning',
      showCancelButton: true,
      confirmButtonColor: 'btn btn-success',
      cancelButtonColor: 'btn btn-danger',
      confirmButtonText: 'Si, Eliminar!',
      cancelButtonText: 'Cancelar',
    }).then((result) => {
      if (result.value) {
        this.alertaService.loading()
        this.centroCostoService.eliminarAsociacion(idAsociacion).subscribe(
          (response: any) => {
            this.obtenerDatosCentroCosto('La Asociación ha sido eliminada.');
          },
          (error) => {
            this.alertaService.cerrarAlerta()
            console.log(error);
          }
        );
      }
    });
  }
  //ELIMINAR LISTA
  eliminarLista(idLista) {
    swal.fire({
      title: '¿Estas seguro?',
      text: 'Vas a eliminar la lista.',
      icon: 'warning',
      showCancelButton: true,
      confirmButtonColor: 'btn btn-success',
      cancelButtonColor: 'btn btn-danger',
      confirmButtonText: 'Si, Eliminar!',
      cancelButtonText: 'Cancelar',
    }).then((result) => {
      if (result.value) {
        this.alertaService.loading()
        this.centroCostoService.eliminarLista(idLista).subscribe(
          (response: any) => {
            this.obtenerDatosCentroCosto('La lista ha sido eliminada');
          },
          (error) => {
            this.alertaService.cerrarAlerta()
            console.log(error);
          }
        );
      }
    });
  }

  //METODO PARA IMPRIMIR O EXPORTAR PDF
  imprimir() {
    const options = {
      filename: 'Lista_insumo.pdf',
      html2canvas: {},
      jsPDF: { orientation: 'landscape' }
    };
    const content: Element = document.getElementById('imp');
    html2pdf().from(content).set(options).save();
  }

  //CERRAR CENTRO DE COSTO
  cerrarCentro() {
    swal.fire({
      title: '¿Estas seguro?',
      text: 'Vas a Cerrar el Centro de Costo.',
      icon: 'warning',
      showCancelButton: true,
      confirmButtonColor: 'btn btn-success',
      cancelButtonColor: 'btn btn-danger',
      confirmButtonText: 'Si, Cerrar!',
      cancelButtonText: 'Cancelar',
    }).then((result) => {
      if (result.value) {
        let verifica;
        verifica = this.verificarCierre();
        if (verifica == 1) {
          //ENTREGAR LOS DATOS FALTANTES DEL CC
          this.alertaService.loading()
          this.obtenerTotalCostos();
          this.centro.estado = 0;
          this.centro.fecha_cierre = formatDate(new Date(), 'yyyy-MM-dd HH:mm:ss', 'en-US');
          this.centroCostoService.cerrarCentro(this.centro, this.centro.id).subscribe((response: any) => {
            this.obtenerDatosCentroCosto('El Centro de Costo Ha Sido Cerrado.');
          }, (error) => {
            // El centro sigue abierto: deshacer el cambio local y mostrar el motivo.
            this.centro.estado = 1;
            this.centro.fecha_cierre = null;
            const detalle = error.error && error.error.error ? error.error.error.message : 'Intenta nuevamente.';
            this.obtenerDatosCentroCosto(undefined, () => this.alertaService.alertaErrorMsj('No se puede cerrar el Centro de Costo', detalle));
          });
        } else {
          this.alertaService.cerrarAlerta()
          const listasPendientes = this.listaInsumos.filter(l => l.estado != 1).length;
          const faltantes = [];
          // AUT-058: qué falta y de quién
          const agregar = (texto: string, filas: any[]) => {
            if (filas.length > 0) {
              faltantes.push(filas.length + ' liquidación(es) ' + texto + ' (' + filas.map(t => t.trabajadore.nombre + ' ' + t.trabajadore.apellido).join(', ') + ')');
            }
          };
          agregar('sin crear', this.trabajadores.filter(t => !t.liquidacione));
          agregar('sin cerrar', this.trabajadores.filter(t => t.liquidacione && t.liquidacione.estado != 0));
          agregar('sin pagar', this.trabajadores.filter(t => t.liquidacione && t.liquidacione.estado == 0 && t.liquidacione.estado_pago !== 'PAGADA'));
          if (listasPendientes > 0) {
            faltantes.push(listasPendientes + ' lista(s) de insumos sin aprobar');
          }
          this.alertaService.alertaErrorMsj('No se puede cerrar el Centro de Costo', 'Falta: ' + faltantes.join(' y ') + '.')
        }
      }
    });
  }
  //VERIFICAR SI SE PUEDE CERRAR EL CENTRO DE COSTO
  verificarCierre() {
    let listaReady = 0;
    let liquidacionReady = 0;
    // verifica si las liquidaciones estan cerradas y pagadas (AUT-058)
    this.trabajadores.forEach((element) => {
      if (element.liquidacione) {
        if (element.liquidacione.estado == 0 && element.liquidacione.estado_pago === 'PAGADA') {
          liquidacionReady++;
        }
      }
    });
    this.listaInsumos.forEach((elemento) => {
      if (elemento.estado == 1) {
        listaReady++;
      }
    });
    if (listaReady == this.listaInsumos.length && liquidacionReady == this.trabajadores.length) {
      return 1;
    } else {
      return 0;
    }
  }
  //OBTENER TOTAL COSTOS PARA EL CENTRO DE COSTO
  obtenerTotalCostos() {
    let totalLiquidacion = 0;
    this.trabajadores.forEach((element) => {
      if (element.liquidacione && element.liquidacione.estado_pago === 'PAGADA') { // AUT-058: suma al pagarse
        totalLiquidacion +=element.liquidacione.liquido_pagar;
      }
    });
    let totalEgresos = 0;
    this.egresos.forEach((elemen) => {
      if (elemen.estado_pago === 'ANULADA') { return; } // AUT-037: un egreso anulado no es costo del centro
      totalEgresos += elemen.monto;
    });
    this.centro.total_costos = totalLiquidacion + totalEgresos;
    this.centro.utilidad = this.centro.precio_servicio - this.centro.total_costos;
  }

  //OPCIONES PARA QUE FORMATEE VALOR EN INPUT
  cleaveOptions = {
    numeral: true,
    delimiter: ',',
    blocks: [3]
  };
  //VOLVER A CENTROS DE COSTOS
  volverCentros() {
    this.route.navigate(['/centro_costos']);
  }
  //VOLVER A CENTROS DE COSTOS
  volverCajasVer() {
    this.route.navigate(['/cajas/ver/', this.caja_activa.id]);
  }
  //OBTENER DATOS FICTICIOS PARA EL CENTRO DE COSTO
  obtenerTotalFicticio() {
    this.totalLiquidacion = 0;
    this.liquidacionesPorPagar = 0;
    this.trabajadores.forEach((element) => {
      if (element.liquidacione && element.liquidacione.estado_pago === 'PAGADA') { // AUT-058: suma al pagarse
        this.totalLiquidacion += element.liquidacione.liquido_pagar;
      } else if (element.liquidacione && element.liquidacione.estado_pago === 'EN_ESPERA') {
        this.liquidacionesPorPagar += element.liquidacione.liquido_pagar;
      }
    });
    this.totalLista = 0;
    this.listaInsumos.forEach((elemento) => {
      if (elemento.estado == 1) {
        this.totalLista += elemento.total;
      }
    });
    this.totalEgresos = 0;
    this.egresos.forEach((elemen) => {
      if (elemen.estado_pago === 'ANULADA') { return; } // AUT-037
      this.totalEgresos += elemen.monto;
    });
    this.total_costosMoment = this.totalLiquidacion + this.totalEgresos;
    this.utilidadMoment = this.centro.precio_servicio - this.total_costosMoment;
  }

  
}
