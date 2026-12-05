// RF-BOD-10: artículo con tallas. Cada talla es un producto con stock y precio propios.
export interface ProductoModelo {
  id: number;
  nombre: string;
  descripcion: string;
  categoria: string;
  tallas?: ProductoTalla[];
}

export interface ProductoTalla {
  id: number;
  nombre: string;
  descripcion: string;
  categoria: string;
  stock: number;
  precio: number;
  estado: number;
  modelo_id: number | null;
  talla: string | null;
  proveedor_id: number | null;
}

// Una fila del listado: un artículo con sus tallas o un producto suelto.
export interface FilaProducto {
  modelo: ProductoModelo | null;
  producto: ProductoTalla;
  tallas: ProductoTalla[];
  nombre: string;
  descripcion: string;
  categoria: string;
  stock: number;
  precioMin: number;
  precioMax: number;
}
