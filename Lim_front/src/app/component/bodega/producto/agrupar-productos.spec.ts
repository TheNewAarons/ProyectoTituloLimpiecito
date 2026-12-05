import { agruparProductos, filtrarFilas, hayTallaRepetida } from './agrupar-productos';
import { ProductoModelo, ProductoTalla } from '../../../model/producto-modelo';

describe('agruparProductos', () => {
  const producto = (datos: Partial<ProductoTalla>): ProductoTalla =>
    Object.assign({ id: 0, nombre: '', descripcion: '', categoria: 'EPP', stock: 0, precio: 0, estado: 1, modelo_id: null, talla: null, proveedor_id: null }, datos);
  const modelos: ProductoModelo[] = [{ id: 7, nombre: 'Zapato', descripcion: 'Punta de acero', categoria: 'EPP' }];
  const lista: ProductoTalla[] = [
    producto({ id: 1, nombre: 'Zapato - 42', modelo_id: 7, talla: '42', stock: 3, precio: 100 }),
    producto({ id: 2, nombre: 'Cloro', categoria: 'INSUMO', stock: 9, precio: 50 }),
    producto({ id: 3, nombre: 'Zapato - 43', modelo_id: 7, talla: '43', stock: 5, precio: 120 })
  ];

  it('junta las tallas en una fila con totales, en el lugar de la primera', () => {
    const filas = agruparProductos(lista, modelos);
    expect(filas.map((f) => f.nombre)).toEqual(['Zapato', 'Cloro']);
    expect(filas[0].tallas.length).toBe(2);
    expect([filas[0].stock, filas[0].precioMin, filas[0].precioMax]).toEqual([8, 100, 120]);
    expect(filas[0].producto.id).toBe(1);
    expect(filas[1].modelo).toBeNull();
  });

  it('sin artículos (falló la carga) no se pierde ningún producto', () => {
    expect(agruparProductos(lista, []).map((f) => f.producto.id)).toEqual([1, 2, 3]);
  });

  it('buscar una talla devuelve el artículo con sus totales completos', () => {
    const filas = filtrarFilas(agruparProductos(lista, modelos), '43', '');
    expect(filas.map((f) => [f.nombre, f.stock])).toEqual([['Zapato', 8]]);
  });

  it('el filtro de categoría excluye lo que no corresponde', () => {
    expect(filtrarFilas(agruparProductos(lista, modelos), '', 'EPP').map((f) => f.nombre)).toEqual(['Zapato']);
  });
});

describe('hayTallaRepetida', () => {
  it('ignora mayúsculas y espacios', () => {
    expect(hayTallaRepetida(['M', ' m '])).toBe(true);
    expect(hayTallaRepetida(['M', 'L'])).toBe(false);
  });
});
