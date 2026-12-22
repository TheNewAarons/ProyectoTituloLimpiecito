import { Component, OnInit } from '@angular/core';
//SERVICIOS
import { ProductoService } from '../../../services/producto/producto.service';
import { LoginService } from '../../../services/login/login.service';
import { RecepcionBodegaService } from '../../../services/recepcion-bodega/recepcion-bodega.service';

//MODELOS
import { Producto } from './../../../model/producto';
import { Proveedor } from '../../../model/recepcion-bodega';
import { agruparProductos, filtrarFilas, hayTallaRepetida, aEntero } from './agrupar-productos';
import { FilaProducto, ProductoModelo, ProductoTalla } from '../../../model/producto-modelo';
import { ProductoModeloService } from '../../../services/producto/producto-modelo.service';

declare const $: any;
import swal from 'sweetalert2';
import { AlertasService } from 'src/app/services/alertas/alertas.service';
import { esAdministrador } from 'src/app/services/sesion/roles';

@Component({
  selector: 'app-producto',
  templateUrl: './producto.component.html',
  styleUrls: ['./producto.component.css']
})
export class ProductoComponent implements OnInit {
  public producto: Producto; //Instancia para la creacion de producto nuevo
  public productos; //Almacena productos
  public productosInactivos; // Almacena productos inactivos
  public respuesta; // respuesta de peticiones
  public usuario;
  public productoEdit;
  public busqueda = '';
  public categoriaFiltro = ''; // '' = todas | INSUMO | EPP

  public page = 1;
  public pageSize = 12;
  public page1 = 1;
  public pageSize1 = 12;

  public loading: Boolean = false;
  public proveedores: Proveedor[] = []; // activos; vacío si el rol no tiene acceso a proveedores
  public proveedorId: number = null; // opcional al crear
  public proveedorEditId: number = null;
  public proveedorEditOriginal: number = null; // para no llamar al PATCH si no cambió

  // RF-BOD-10: filas del listado (un artículo con tallas ocupa una sola)
  public modelos: ProductoModelo[] = [];
  public filasActivas: FilaProducto[] = [];
  public filasInactivas: FilaProducto[] = [];
  public conTallas = false;
  public filasTalla: { key: number, talla: string, stock: string, precio: string }[] = [{ key: 0, talla: '', stock: '0', precio: '' }];
  public creandoModelo = false;
  private siguienteFila = 1;
  // RF-BOD-10: ponerle talla a un producto suelto desde "Editar"
  public editConTalla = false;
  public editTalla = '';
  public filasEdit: { key: number, talla: string, stock: string, precio: string }[] = []; // tallas además de la del producto
  public editStock = '0'; // lo que conserva el producto original al repartir
  public editStockTotal = 0; // stock que hay que repartir exacto
  public editando = false; // un segundo envío pisaría el nombre de la talla recién creada

  constructor(
    private productoService: ProductoService, private loginService: LoginService,
    private alertaService:AlertasService, private recepcionBodegaService: RecepcionBodegaService,
    private productoModeloService: ProductoModeloService
  ) {}

  ngOnInit() {
    this.obtenerDatosUsuario();
    this.obtenerProductos();
    this.obtenerProductosInactivos();
    this.obtenerProveedores();
    this.obtenerModelos();
    this.producto = new Producto(1, '', '', 1, 1, '0', '0');
    this.productoEdit = new Producto(1, '', '', 1, 1, '0', '0');
  }
  //OBTENER DATOS DEL USUARIO LOGEADO
  obtenerDatosUsuario() {
    this.usuario = this.loginService.obtenerDatosUsuario();
  }
  //PROVEEDORES ACTIVOS PARA EL FORMULARIO DE CREAR (el backend acepta limite <= 100)
  obtenerProveedores(): void {
    this.recepcionBodegaService.listarProveedores(1, 1, 100).subscribe(
      (r) => { this.proveedores = r.data || []; },
      () => { this.proveedores = []; } // sin permiso (no Admin/Operaciones): se oculta el campo
    );
  }
  //ASIGNA PROVEEDOR AL PRODUCTO (PATCH v1: valida rol, proveedor activo y audita)
  private asignarProveedor(productoId: number, proveedorId: number | null, error: string): void {
    this.recepcionBodegaService.asignarProveedorProducto(productoId, proveedorId).subscribe(
      () => {
        // la lista puede haberse recargado antes del PATCH: se corrige en memoria para el próximo "Editar"
        const p = (this.productos || []).find((x) => x.id === productoId);
        if (p) p.proveedor_id = proveedorId;
      },
      () => this.alertaService.alertaErrorMsj(error, 'Asígnelo desde Proveedores → Productos.')
    );
  }
  //EL PROVEEDOR ACTUAL NO ESTÁ ENTRE LOS ACTIVOS (inactivo): se muestra igual para no dejar el campo en blanco
  proveedorEditInactivo(): boolean {
    return !!this.proveedorEditOriginal && !this.proveedores.some((p) => p.id === this.proveedorEditOriginal);
  }
  get puedeGestionarTallas(): boolean {
    const rol: string = this.usuario && this.usuario.role ? this.usuario.role.nombre : '';
    return esAdministrador(rol) || rol === 'Operaciones'; // RNF-SEC-03
  }
  get productosAgrupables(): ProductoTalla[] {
    return (this.productos || []).filter((p) => !p.modelo_id);
  }
  recargarTodo(): void {
    this.obtenerModelos();
    this.obtenerProductos(); // cada uno invierte `loading`: van en par
    this.obtenerProductosInactivos();
  }
  //ARTICULOS CON TALLAS; si falla, cada talla se muestra como producto suelto
  obtenerModelos(): void {
    this.productoModeloService.listar().subscribe(
      (r) => { this.modelos = r.data || []; this.armarFilas(); },
      () => { this.modelos = []; this.armarFilas(); }
    );
  }
  private armarFilas(): void {
    this.filasActivas = agruparProductos(this.productos, this.modelos);
    this.filasInactivas = agruparProductos(this.productosInactivos, this.modelos);
  }
  trackFila(i: number, fila: FilaProducto): string {
    return (fila.modelo ? 'm' + fila.modelo.id : 'p' + fila.producto.id);
  }
  //FILAS DE TALLAS DEL FORMULARIO DE CREAR; la nueva copia el precio de la anterior
  agregarFilaTalla(): void {
    const ultima = this.filasTalla[this.filasTalla.length - 1];
    this.filasTalla.push({ key: this.siguienteFila++, talla: '', stock: '0', precio: ultima ? ultima.precio : '' });
  }
  quitarFilaTalla(indice: number): void {
    this.filasTalla.splice(indice, 1);
  }
  agregarFilaEdit(): void {
    const ultima = this.filasEdit[this.filasEdit.length - 1];
    const precio = ultima ? ultima.precio : this.productoEdit.precio;
    this.filasEdit.push({ key: this.siguienteFila++, talla: '', stock: '0', precio: precio });
  }
  private crearConTallas(): void {
    if (this.creandoModelo) { return; }
    this.creandoModelo = true;
    const numero = (v: string): number => Number(String(v).replace(/,/g, ''));
    this.productoModeloService.crear({
      nombre: this.producto.nombre,
      descripcion: this.producto.descripcion,
      categoria: this.producto.categoria,
      proveedor_id: this.proveedorId || undefined,
      tallas: this.filasTalla.map((f) => ({ talla: f.talla, stock: numero(f.stock), precio: numero(f.precio) }))
    }).subscribe(
      () => {
        this.creandoModelo = false;
        this.conTallas = false;
        this.filasTalla = [{ key: this.siguienteFila++, talla: '', stock: '0', precio: '' }];
        this.proveedorId = null;
        this.producto = new Producto(1, '', '', 1, 1, '0', '0');
        this.loading = !this.loading; // obtenerProductos lo vuelve a invertir
        this.obtenerModelos();
        this.obtenerProductos();
        $('#createModal').modal('hide');
        this.alertaService.alertaExitoMsj('Artículo creado con sus tallas');
      },
      (error) => {
        this.creandoModelo = false;
        const detalle = error.error && error.error.error ? error.error.error.message : 'Intente nuevamente.';
        this.alertaService.alertaErrorMsj('No se pudo crear el artículo', detalle);
      }
    );
  }
  //CREAR PRODUCTO
  crearProducto(valid) {
    if (valid && this.conTallas) {
      if (this.filasTalla.length) { this.crearConTallas(); }
    } else if (valid) {
      this.loading = !this.loading;
      this.producto.stock = this.producto.stock.replace(/,/g, '');
      this.producto.precio = this.producto.precio.replace(/,/g, '');
      this.productoService.crearProducto(this.producto).subscribe(
        (response: any) => {
          if (response.producto) {
            if (this.proveedorId) this.asignarProveedor(response.producto.id, this.proveedorId, 'Producto creado sin proveedor');
            this.proveedorId = null;
            this.producto = new Producto(1, '', '', 1, 1, '0', '0');
            this.obtenerProductos();
            $('#createModal').modal('hide');
            this.alertaService.alertaExitoMsj('Producto Creado Correctamante')
          } else {
            this.loading = !this.loading;
            this.alertaService.alertaErrorMsj('No se guardó', response.mensaje || 'Por favor escriba otro nombre para el producto')
          }
        },
        (error) => {
          console.log(error);
        }
      );
    }
  }
  //OBTENER PRODUCTOS ACTIVOS
  obtenerProductos() {
    this.productoService.obtenerProductos().subscribe(
      (response: any) => {
        this.productos = response.productos;
        this.armarFilas();
        this.loading = !this.loading;
      },
      (error) => {
        console.log(error);
      }
    );
  }
  //OBTENER PRODUCTOS INACTIVOS
  obtenerProductosInactivos() {
    this.productoService.obtenerProductosInactivos().subscribe(
      (response: any) => {
        this.productosInactivos = response.productosInactivos;
        this.armarFilas();
        this.loading = !this.loading;
        //console.log(response);
      },
      (error) => {
        console.log(error);
      }
    );
  }
  //ELIMINAR PRODUCTO
  eliminarProducto(id) {
    swal.fire({
      title: '¿Estas seguro?',
      text: '',
      icon: 'warning',
      showCancelButton: true,
      confirmButtonColor: 'btn btn-success',
      cancelButtonColor: 'btn btn-danger',
      confirmButtonText: 'Si, ¡Desactivar!',
      cancelButtonText: 'Cancelar',
    }).then((result) => {
      if (result.value) {
        this.productoService.eliminarProducto(id).subscribe(
          (response: any) => {
            this.obtenerProductos();
            this.obtenerProductosInactivos();
            this.alertaService.alertaExitoMsj('Tu producto ha sido desactivado.')
          },
          (error) => {
            console.log(error);
          }
        );
      }
    });
  }
  //ACTIVAR PRODUCTO
  activarProducto(id) {
    swal.fire({
      title: '¿Estas seguro?',
      text: '',
      icon: 'warning',
      showCancelButton: true,
      confirmButtonColor: 'btn btn-success',
      cancelButtonColor: 'btn btn-danger',
      confirmButtonText: 'Si, ¡Activar!',
      cancelButtonText: 'Cancelar',
    }).then((result) => {
      if (result.value) {
        this.productoService.activarProducto(id).subscribe(
          (response: any) => {
            this.obtenerProductos();
            this.obtenerProductosInactivos();
            this.alertaService.alertaExitoMsj('Tu Producto Ha Sido Activado.')
          },
          (error) => {
            console.log(error);
          }
        );
      }
    });
  }
  //BORRAR PRODUCTO
  borrarProducto(id) {
    swal.fire({
      title: '¿Estas seguro?',
      text: '',
      icon: 'warning',
      showCancelButton: true,
      confirmButtonColor: 'btn btn-success',
      cancelButtonColor: 'btn btn-danger',
      confirmButtonText: 'Si, ¡Borrar!',
      cancelButtonText: 'Cancelar',
    }).then((result) => {
      if (result.value) {
        this.productoService.borrarProducto(id).subscribe(
          (response: any) => {
            this.obtenerProductos();
            this.obtenerProductosInactivos();
            this.alertaService.alertaExitoMsj('Tu Producto Ha Sido Borrado.')
          },
          (error) => {
            console.log(error);
          }
        );
      }
    });
  }

  //ASIGNAR VARIABLE PARA EDITAR
  asignarEditar(producto_editar) {
    this.productoEdit = Object.assign({}, producto_editar);
    this.proveedorEditId = this.proveedorEditOriginal = producto_editar.proveedor_id || null;
    this.editConTalla = false;
    this.editTalla = '';
    this.filasEdit = [];
    this.editStock = String(producto_editar.stock);
    this.editStockTotal = aEntero(this.editStock);
  }
  get repartido(): number {
    return this.filasEdit.reduce((suma, f) => suma + aEntero(f.stock), aEntero(this.editStock));
  }
  //EDITAR PRODUCTO
  editarProducto(valid) {
    if (valid && !this.editando) {
      // antes de guardar nada: una talla repetida dejaría el artículo a medias
      if (this.editConTalla && hayTallaRepetida([this.editTalla].concat(this.filasEdit.map((f) => f.talla)))) {
        this.alertaService.alertaErrorMsj('No se guardó', 'Hay tallas repetidas.');
        return;
      }
      if (this.editConTalla && this.repartido !== this.editStockTotal) {
        this.alertaService.alertaErrorMsj('No se guardó', 'Las tallas deben sumar exactamente ' + this.editStockTotal + '.');
        return;
      }
      this.editando = true;
      this.loading = !this.loading;
      this.productoEdit.stock = this.productoEdit.stock.replace(/,/g, '');
      this.productoEdit.precio = this.productoEdit.precio.replace(/,/g, '');
      // al repartir, el stock lo mueve `agrupar`: aquí no viaja
      const datos = this.editConTalla ? Object.assign({}, this.productoEdit, { stock: undefined }) : this.productoEdit;
      this.productoService.editarProducto(datos, this.productoEdit.id).subscribe(
        (response: any) => {
          // `filas` es [n] y n = 0 si nada cambió (p. ej. solo se agregan tallas); el rechazo llega sin `filas`
          if (response.filas) {
            if (this.proveedores.length && this.proveedorEditId !== this.proveedorEditOriginal) {
              this.asignarProveedor(this.productoEdit.id, this.proveedorEditId, 'No se pudo cambiar el proveedor');
            }
            if (this.editConTalla) { this.asignarTalla(); return; }
            this.editando = false;
            this.obtenerProductos();
            $('#editModal').modal('hide');
            this.alertaService.alertaExitoMsj('Producto Editado Correctamente!')
          } else {
            this.editando = false;
            this.loading = !this.loading;
            this.alertaService.alertaErrorMsj('No se guardó', response.mensaje || 'Intente nuevamente.')
          }
        },
        (error) => {
          this.editando = false;
          console.log(error);
        }
      );
    }
  }
  //EL PRODUCTO PASA A SER UNA TALLA DE UN ARTICULO CON SU NOMBRE (conserva id e historial); todo o nada
  private asignarTalla(): void {
    const proveedor = this.proveedorEditInactivo() ? undefined : this.proveedorEditId || undefined;
    this.productoModeloService.agrupar({
      nombre: this.productoEdit.nombre,
      descripcion: this.productoEdit.descripcion,
      productos: [{ producto_id: this.productoEdit.id, talla: this.editTalla, stock: aEntero(this.editStock) }],
      nuevas: this.filasEdit.length
        ? this.filasEdit.map((f) => ({ talla: f.talla, stock: aEntero(f.stock), precio: aEntero(f.precio) }))
        : undefined,
      proveedor_id: proveedor
    }).subscribe(
      () => {
        this.editando = false;
        this.obtenerModelos();
        this.obtenerProductos();
        $('#editModal').modal('hide');
        this.alertaService.alertaExitoMsj('Producto guardado con sus tallas');
      },
      (error) => {
        this.editando = false; // el modal queda abierto para corregir
        this.obtenerProductos(); // los demás datos sí se guardaron
        const fallo = error.error && error.error.error;
        if (fallo && fallo.code === 'STOCK_NO_CUADRA') { $('#editModal').modal('hide'); } // reabrir toma el stock nuevo
        this.alertaService.alertaErrorMsj('Datos guardados, pero no se asignaron las tallas', fallo ? fallo.message : 'Intente nuevamente.');
      }
    );
  }
  //OPCIONES PARA QUE FORMATEE VALOR EN INPUT
  cleaveOptions = {
    numeral: true,
    delimiter: ',',
    blocks: [3]
  };

  //BUSCADOR Y FILTRO (sobre las listas ya cargadas, aplican a ambas pestañas)
  get activosFiltrados(): FilaProducto[] {
    return filtrarFilas(this.filasActivas, this.busqueda, this.categoriaFiltro);
  }
  get inactivosFiltrados(): FilaProducto[] {
    return filtrarFilas(this.filasInactivas, this.busqueda, this.categoriaFiltro);
  }
  volverAPrimeraPagina(): void {
    this.page = this.page1 = 1;
  }
}
