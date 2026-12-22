import { Component, OnDestroy, OnInit } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { ActivatedRoute, Router } from '@angular/router';
import { Observable, Subject } from 'rxjs';
import { takeUntil } from 'rxjs/operators';
import swal from 'sweetalert2';

import { ProductoService } from '../../../services/producto/producto.service';
import { ProductoModeloService } from '../../../services/producto/producto-modelo.service';
import { LoginService } from '../../../services/login/login.service';
import { AlertasService } from '../../../services/alertas/alertas.service';
import { RecepcionBodegaService } from '../../../services/recepcion-bodega/recepcion-bodega.service';
import { ProductoModelo, ProductoTalla } from '../../../model/producto-modelo';
import { Proveedor } from '../../../model/recepcion-bodega';
import { mostrarErrorBodega } from '../../solicitudes-bodega/solicitudes-bodega.errores';
import { esAdministrador } from 'src/app/services/sesion/roles';

declare const $: any;

interface FormularioTalla { talla: string; stock: string; precio: string; proveedorId: number | null; }

// RF-BOD-10: tallas de un artículo, cada una con su stock y precio
@Component({
  selector: 'app-modelo-detalle',
  templateUrl: './modelo-detalle.component.html'
})
export class ModeloDetalleComponent implements OnInit, OnDestroy {
  modelo: ProductoModelo = null;
  tallas: ProductoTalla[] = [];
  proveedores: Proveedor[] = [];
  loading = false;
  enviando = false;
  page = 1;
  pageSize = 12;
  nueva: FormularioTalla = { talla: '', stock: '0', precio: '', proveedorId: null };
  edicion = { nombre: '', descripcion: '', categoria: 'INSUMO' };
  cleaveOptions = { numeral: true, delimiter: ',', blocks: [3] };

  private id: number;
  private rol = '';
  private destruido$ = new Subject<void>();

  constructor(
    private route: ActivatedRoute,
    private router: Router,
    private productoService: ProductoService,
    private modeloService: ProductoModeloService,
    private recepcionService: RecepcionBodegaService,
    private loginService: LoginService,
    private alertas: AlertasService
  ) {}

  ngOnInit(): void {
    this.id = Number(this.route.snapshot.paramMap.get('id'));
    const usuario: any = this.loginService.obtenerDatosUsuario();
    this.rol = usuario && usuario.role ? usuario.role.nombre : '';
    this.cargar();
    if (this.puedeGestionarTallas) {
      this.recepcionService.listarProveedores(1, 1, 100).pipe(takeUntil(this.destruido$)).subscribe(
        (r) => { this.proveedores = r.data || []; },
        () => { this.proveedores = []; }
      );
    }
  }

  ngOnDestroy(): void {
    this.destruido$.next();
    this.destruido$.complete();
  }

  get puedeGestionarTallas(): boolean {
    return esAdministrador(this.rol) || this.rol === 'Operaciones'; // RNF-SEC-03
  }

  // Misma regla que el listado de productos para desactivar, activar y borrar
  get puedeCambiarEstado(): boolean {
    return this.rol !== 'APOYO_LVL_1';
  }

  cargar(): void {
    this.loading = !this.modelo;
    this.modeloService.obtener(this.id).pipe(takeUntil(this.destruido$)).subscribe(
      (r) => {
        this.modelo = r.data;
        this.tallas = r.data.tallas || [];
        this.loading = false;
        const ultima = Math.max(1, Math.ceil(this.tallas.length / this.pageSize));
        if (this.page > ultima) { this.page = ultima; }
      },
      (error: HttpErrorResponse) => {
        this.loading = false;
        mostrarErrorBodega(error, this.alertas, this.loginService);
      }
    );
  }

  volver(): void {
    this.router.navigateByUrl('/bodega/producto');
  }

  verKardex(talla: ProductoTalla): void {
    this.router.navigate(['/bodega/productos', talla.id, 'kardex'], { state: { volver: this.router.url } });
  }

  abrirTalla(): void {
    const ultima = this.tallas[this.tallas.length - 1];
    this.nueva = { talla: '', stock: '0', precio: ultima ? String(Number(ultima.precio)) : '', proveedorId: null };
    $('#tallaModal').modal('show');
  }

  agregarTalla(valido: boolean): void {
    if (!valido) { return; }
    this.enviar(
      this.modeloService.agregarTalla(this.id, {
        talla: this.nueva.talla,
        stock: this.numero(this.nueva.stock),
        precio: this.numero(this.nueva.precio),
        proveedor_id: this.nueva.proveedorId || undefined
      }),
      'Talla agregada',
      '#tallaModal'
    );
  }

  abrirEdicion(): void {
    this.edicion = { nombre: this.modelo.nombre, descripcion: this.modelo.descripcion || '', categoria: this.modelo.categoria };
    $('#modeloModal').modal('show');
  }

  editarModelo(valido: boolean): void {
    if (!valido) { return; }
    this.enviar(this.modeloService.editar(this.id, this.edicion), 'Artículo actualizado', '#modeloModal');
  }

  editarPrecio(talla: ProductoTalla): void {
    swal.fire({
      title: 'Precio de ' + talla.nombre,
      input: 'number',
      inputValue: String(Number(talla.precio)),
      showCancelButton: true,
      confirmButtonText: 'Guardar',
      cancelButtonText: 'Cancelar',
      inputValidator: (valor: string) => (/^\d+$/.test(valor) ? null : 'Ingrese un número entero, sin decimales.')
    }).then((resultado) => {
      if (resultado.value !== undefined) {
        this.enviar(this.modeloService.editarPrecio(talla.id, Number(resultado.value)), 'Precio actualizado');
      }
    });
  }

  quitar(talla: ProductoTalla): void {
    this.confirmar('Quitar del grupo', talla.nombre + ' quedará como producto suelto. Conserva nombre, stock y precio.', () =>
      this.enviar(this.modeloService.quitarTalla(this.id, talla.id), 'Talla quitada del grupo'));
  }

  desactivar(talla: ProductoTalla): void {
    this.confirmar('¿Desactivar ' + talla.nombre + '?', '', () =>
      this.enviar(this.productoService.eliminarProducto(talla.id) as Observable<object>, 'Talla desactivada'));
  }

  activar(talla: ProductoTalla): void {
    this.confirmar('¿Activar ' + talla.nombre + '?', '', () =>
      this.enviar(this.productoService.activarProducto(talla.id) as Observable<object>, 'Talla activada'));
  }

  borrar(talla: ProductoTalla): void {
    this.confirmar('¿Borrar ' + talla.nombre + '?', 'Dejará de mostrarse en los listados.', () =>
      this.enviar(this.productoService.borrarProducto(talla.id) as Observable<object>, 'Talla borrada'));
  }

  private confirmar(titulo: string, texto: string, accion: () => void): void {
    swal.fire({
      title: titulo,
      text: texto,
      icon: 'warning',
      showCancelButton: true,
      confirmButtonText: 'Sí, continuar',
      cancelButtonText: 'Cancelar'
    }).then((resultado) => {
      if (resultado.value) { accion(); }
    });
  }

  // Envía, avisa y recarga; en error el modal queda abierto con lo escrito
  private enviar(peticion: Observable<object>, mensaje: string, modal?: string): void {
    if (this.enviando) { return; }
    this.enviando = true;
    peticion.pipe(takeUntil(this.destruido$)).subscribe(
      () => {
        this.enviando = false;
        if (modal) { $(modal).modal('hide'); }
        this.alertas.alertaExitoMsj(mensaje);
        this.cargar();
      },
      (error: HttpErrorResponse) => {
        this.enviando = false;
        mostrarErrorBodega(error, this.alertas, this.loginService);
        this.cargar();
      }
    );
  }

  private numero(valor: string): number {
    return Number(String(valor).replace(/,/g, ''));
  }
}
