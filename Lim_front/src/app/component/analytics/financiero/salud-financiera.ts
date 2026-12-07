import { PuntoTendencia } from '../../../model/analytics';

// RF-BI-01: indicadores de "Salud financiera" para tomar decisiones. Funciones puras sobre la tendencia mensual.
// RF-BI-06: estas son las metas por defecto; el dashboard las reemplaza con las de `configuracion` (engranaje de ajustes).
export const META_MARGEN_PCT = 15;
export const MIN_RUNWAY_MESES = 3;
const VENTANA_EGRESOS = 3; // meses para el egreso promedio del runway

type Serie = Array<number | null>;

export interface Diagnostico {
  tipo: 'success' | 'warning';
  texto: string;
}

export interface Runway {
  meses: number;
  saldo: number;
  egresoPromedio: number;
  periodo: string;
}

/** Margen % por mes (utilidad / ingresos); null si el mes no tuvo ingresos. */
export function margenes(puntos: PuntoTendencia[]): Array<number | null> {
  return puntos.map((p: PuntoTendencia): number | null => p.ingresos > 0 ? p.utilidad / p.ingresos * 100 : null);
}

/** Meses que cubre el saldo del mes i con el egreso promedio de los últimos meses con caja; null sin saldo o sin egresos. */
function runwayEn(puntos: PuntoTendencia[], i: number): Runway | null {
  const p = puntos[i];
  if (p.saldo === null) { return null; }
  const ventana = puntos.slice(0, i + 1).filter((x: PuntoTendencia): boolean => x.saldo !== null).slice(-VENTANA_EGRESOS);
  const egresoPromedio = ventana.reduce((acc: number, x: PuntoTendencia): number => acc + x.egresos, 0) / ventana.length;
  if (egresoPromedio <= 0) { return null; }
  return { meses: Math.max(0, p.saldo / egresoPromedio), saldo: p.saldo, egresoPromedio: egresoPromedio, periodo: p.periodo };
}

export function serieRunway(puntos: PuntoTendencia[]): Array<number | null> {
  return puntos.map((_: PuntoTendencia, i: number): number | null => {
    const r = runwayEn(puntos, i);
    return r ? Math.round(r.meses * 10) / 10 : null;
  });
}

/** Runway del último mes con caja del rango. */
export function runwayActual(puntos: PuntoTendencia[]): Runway | null {
  for (let i = puntos.length - 1; i >= 0; i--) {
    if (puntos[i].saldo !== null) { return runwayEn(puntos, i); }
  }
  return null;
}

const VENTANA_INDICE = 3; // meses promediados al inicio y al final del rango (suaviza meses atípicos o incompletos)

const conMovimiento = (puntos: PuntoTendencia[]): PuntoTendencia[] =>
  puntos.filter((p: PuntoTendencia): boolean => p.ingresos > 0 && p.egresos > 0);
const promedio = (ps: PuntoTendencia[], v: (p: PuntoTendencia) => number): number =>
  ps.reduce((acc: number, p: PuntoTendencia): number => acc + v(p), 0) / ps.length;
const etiquetaVentana = (ps: PuntoTendencia[]): string => ps[0].periodo + ' a ' + ps[ps.length - 1].periodo;

/** Ingresos y egresos indexados: 100 = promedio de los primeros 3 meses con ambos > 0; null antes de la base. */
export function indexados(puntos: PuntoTendencia[]): { ingresos: Serie; egresos: Serie; base: string | null } {
  const m = conMovimiento(puntos);
  if (m.length < VENTANA_INDICE) {
    const vacia = puntos.map((): null => null);
    return { ingresos: vacia, egresos: vacia, base: null };
  }
  const base = m.slice(0, VENTANA_INDICE);
  const idx = puntos.indexOf(base[0]);
  const serie = (v: (p: PuntoTendencia) => number): Serie => {
    const ref = promedio(base, v);
    return puntos.map((p: PuntoTendencia, i: number): number | null => i >= idx ? Math.round(v(p) / ref * 1000) / 10 : null);
  };
  return {
    ingresos: serie((p: PuntoTendencia): number => p.ingresos),
    egresos: serie((p: PuntoTendencia): number => p.egresos),
    base: etiquetaVentana(base)
  };
}

export interface Crecimiento {
  ingresosPct: number;
  egresosPct: number;
  base: string;
  reciente: string;
}

/** Crecimiento % del promedio de los últimos 3 meses vs los primeros 3 (meses con ingresos y egresos); null con menos de 6. */
export function crecimiento(puntos: PuntoTendencia[]): Crecimiento | null {
  const m = conMovimiento(puntos);
  if (m.length < VENTANA_INDICE * 2) { return null; }
  const ini = m.slice(0, VENTANA_INDICE);
  const fin = m.slice(-VENTANA_INDICE);
  const pct = (v: (p: PuntoTendencia) => number): number => (promedio(fin, v) / promedio(ini, v) - 1) * 100;
  return {
    ingresosPct: pct((p: PuntoTendencia): number => p.ingresos),
    egresosPct: pct((p: PuntoTendencia): number => p.egresos),
    base: etiquetaVentana(ini),
    reciente: etiquetaVentana(fin)
  };
}

function ultimo(valores: Array<number | null>): number | null {
  for (let i = valores.length - 1; i >= 0; i--) {
    if (valores[i] !== null) { return valores[i]; }
  }
  return null;
}

const uno = (n: number): string => n.toLocaleString('es-CL', { maximumFractionDigits: 1 });
const conSigno = (n: number): string => (n > 0 ? '+' : '') + uno(n);

/** Frases accionables para el rango; vacío si no hay datos suficientes. */
export function diagnosticos(
  puntos: PuntoTendencia[], metaMargen: number = META_MARGEN_PCT, minRunway: number = MIN_RUNWAY_MESES
): Diagnostico[] {
  const out: Diagnostico[] = [];
  const r = runwayActual(puntos);
  if (r) {
    out.push(r.meses < minRunway
      ? { tipo: 'warning', texto: 'La caja cubre ' + uno(r.meses) + ' meses de gastos (mínimo recomendado: ' + minRunway + ').' +
        ' Conviene postergar gastos no urgentes y acelerar cobros.' }
      : { tipo: 'success', texto: 'La caja cubre ' + uno(r.meses) + ' meses de gastos: hay holgura para invertir o comprar stock.' });
  }
  const m = ultimo(margenes(puntos));
  if (m !== null) {
    out.push(m < metaMargen
      ? { tipo: 'warning', texto: 'Margen del último mes con ingresos: ' + uno(m) + ' % (meta ' + metaMargen + ' %).' +
        ' Revisar precios o costos.' }
      : { tipo: 'success', texto: 'Margen del último mes con ingresos: ' + uno(m) + ' %, sobre la meta de ' + metaMargen + ' %.' });
  }
  const c = crecimiento(puntos);
  if (c) {
    const detalle = 'Ingresos ' + conSigno(c.ingresosPct) + ' % y egresos ' + conSigno(c.egresosPct) + ' % (promedio ' + c.reciente +
      ' vs ' + c.base + ')';
    out.push(c.egresosPct > c.ingresosPct
      ? { tipo: 'warning', texto: detalle + ': los costos crecen más rápido que las ventas.' }
      : { tipo: 'success', texto: detalle + ': las ventas crecen al menos al ritmo de los costos.' });
  }
  return out;
}
