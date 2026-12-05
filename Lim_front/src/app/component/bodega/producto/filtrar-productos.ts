// Búsqueda y filtro de la pantalla Productos / EPP sobre las listas ya cargadas.
const normalizar = (valor: any): string =>
  String(valor == null ? '' : valor).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

export function filtrarProductos<T extends { [campo: string]: any }>(lista: T[], texto: string, categoria: string): T[] {
  const buscado = normalizar(texto);
  return (lista || []).filter(
    (p) =>
      (!categoria || (p.categoria === 'EPP' ? 'EPP' : 'INSUMO') === categoria) &&
      (!buscado || [p.nombre, p.descripcion, p.precio, p.stock].some((v) => normalizar(v).indexOf(buscado) !== -1))
  );
}
