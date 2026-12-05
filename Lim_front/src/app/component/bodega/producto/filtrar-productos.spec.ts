import { filtrarProductos } from './filtrar-productos';

describe('filtrarProductos', () => {
  const lista: any[] = [
    { nombre: 'Guantes de nitrilo', descripcion: 'Talla M', categoria: 'EPP', precio: '2500', stock: 40 },
    { nombre: 'Cloro', descripcion: 'Bidón 5 litros', categoria: 'INSUMO' },
    { nombre: 'Paño', descripcion: null, categoria: null }
  ];
  const nombres = (texto: string, categoria: string): string[] => filtrarProductos(lista, texto, categoria).map((p) => p.nombre);

  it('sin texto ni categoría devuelve todo', () => {
    expect(nombres('', '')).toEqual(['Guantes de nitrilo', 'Cloro', 'Paño']);
    expect(nombres(undefined, '')).toEqual(['Guantes de nitrilo', 'Cloro', 'Paño']);
  });

  it('busca en nombre y descripción sin distinguir mayúsculas ni tildes', () => {
    expect(nombres('NITRILO', '')).toEqual(['Guantes de nitrilo']);
    expect(nombres('bidon', '')).toEqual(['Cloro']);
    expect(nombres(' pano ', '')).toEqual(['Paño']);
  });

  it('encuentra por precio y por stock', () => {
    expect(nombres('2500', '')).toEqual(['Guantes de nitrilo']);
    expect(nombres('40', '')).toEqual(['Guantes de nitrilo']);
  });

  it('filtra por categoría; sin categoría cuenta como Insumo', () => {
    expect(nombres('', 'EPP')).toEqual(['Guantes de nitrilo']);
    expect(nombres('', 'INSUMO')).toEqual(['Cloro', 'Paño']);
  });

  it('combina texto y categoría', () => {
    expect(nombres('cloro', 'EPP')).toEqual([]);
  });

  it('lista aún no cargada devuelve vacío', () => {
    expect(filtrarProductos(undefined, 'x', '')).toEqual([]);
  });
});
