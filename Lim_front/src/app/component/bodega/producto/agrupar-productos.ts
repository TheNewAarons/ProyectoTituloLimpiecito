import { FilaProducto, ProductoModelo, ProductoTalla } from '../../../model/producto-modelo';
import { filtrarProductos } from './filtrar-productos';

// Junta las tallas de un artículo en una fila. Un producto sin artículo conocido queda suelto: nunca se pierde.
export function agruparProductos(lista: ProductoTalla[], modelos: ProductoModelo[]): FilaProducto[] {
  const filas: FilaProducto[] = [];
  const porModelo: { [id: number]: FilaProducto } = {};
  (lista || []).forEach((p) => {
    const modelo = (modelos || []).find((m) => m.id === p.modelo_id) || null;
    const stock = Number(p.stock) || 0;
    const precio = Number(p.precio) || 0;
    const fila = modelo ? porModelo[modelo.id] : undefined;
    if (fila) {
      fila.tallas.push(p);
      fila.stock += stock;
      fila.precioMin = Math.min(fila.precioMin, precio);
      fila.precioMax = Math.max(fila.precioMax, precio);
      return;
    }
    const origen = modelo || p;
    const nueva: FilaProducto = {
      modelo: modelo, producto: p, tallas: [p], nombre: origen.nombre, descripcion: origen.descripcion,
      categoria: origen.categoria, stock: stock, precioMin: precio, precioMax: precio
    };
    if (modelo) { porModelo[modelo.id] = nueva; }
    filas.push(nueva);
  });
  return filas;
}

// Una fila pasa si alguna de sus tallas pasa; los totales no cambian con la búsqueda.
export function filtrarFilas(filas: FilaProducto[], texto: string, categoria: string): FilaProducto[] {
  return (filas || []).filter((f) => filtrarProductos(f.tallas, texto, categoria).length > 0);
}

export function hayTallaRepetida(tallas: string[]): boolean {
  const claves = tallas.map((t) => t.trim().toLowerCase()); // igual que la comparación del backend
  return claves.some((c, i) => claves.indexOf(c) !== i);
}

// Valor de un input con separador de miles ("1,000") a entero.
export function aEntero(valor: string | number): number {
  return Number(String(valor).replace(/,/g, ''));
}
