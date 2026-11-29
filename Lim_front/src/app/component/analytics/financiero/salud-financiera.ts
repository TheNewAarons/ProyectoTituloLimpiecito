import { PuntoTendencia } from '../../../model/analytics';

// RF-BI-01: indicadores de "Salud financiera" para tomar decisiones. Funciones puras sobre la tendencia mensual.
// shortcut: metas fijas en el front; si la empresa quiere ajustarlas, moverlas a `configuraciones` como el umbral de utilidad.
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

/** Ingresos y egresos indexados (base 100 = primer mes con ambos > 0); null antes de la base. */
export function indexados(puntos: PuntoTendencia[]): { ingresos: Serie; egresos: Serie; base: string | null } {
  const b = puntos.find((p: PuntoTendencia): boolean => p.ingresos > 0 && p.egresos > 0);
  const idx = b ? puntos.indexOf(b) : -1;
  const serie = (v: (p: PuntoTendencia) => number): Array<number | null> =>
    puntos.map((p: PuntoTendencia, i: number): number | null => b && i >= idx ? Math.round(v(p) / v(b) * 1000) / 10 : null);
  return {
    ingresos: serie((p: PuntoTendencia): number => p.ingresos),
    egresos: serie((p: PuntoTendencia): number => p.egresos),
    base: b ? b.periodo : null
  };
}

function ultimo(valores: Array<number | null>): number | null {
  for (let i = valores.length - 1; i >= 0; i--) {
    if (valores[i] !== null) { return valores[i]; }
  }
  return null;
}

const uno = (n: number): string => n.toLocaleString('es-CL', { maximumFractionDigits: 1 });

/** Frases accionables para el rango; vacío si no hay datos suficientes. */
export function diagnosticos(puntos: PuntoTendencia[]): Diagnostico[] {
  const out: Diagnostico[] = [];
  const r = runwayActual(puntos);
  if (r) {
    out.push(r.meses < MIN_RUNWAY_MESES
      ? { tipo: 'warning', texto: 'La caja cubre ' + uno(r.meses) + ' meses de gastos (mínimo recomendado: ' + MIN_RUNWAY_MESES + ').' +
        ' Conviene postergar gastos no urgentes y acelerar cobros.' }
      : { tipo: 'success', texto: 'La caja cubre ' + uno(r.meses) + ' meses de gastos: hay holgura para invertir o comprar stock.' });
  }
  const m = ultimo(margenes(puntos));
  if (m !== null) {
    out.push(m < META_MARGEN_PCT
      ? { tipo: 'warning', texto: 'Margen del último mes con ingresos: ' + uno(m) + ' % (meta ' + META_MARGEN_PCT + ' %).' +
        ' Revisar precios o costos.' }
      : { tipo: 'success', texto: 'Margen del último mes con ingresos: ' + uno(m) + ' %, sobre la meta de ' + META_MARGEN_PCT + ' %.' });
  }
  const ix = indexados(puntos);
  const ii = ultimo(ix.ingresos);
  const ie = ultimo(ix.egresos);
  if (ix.base && ii !== null && ie !== null && ii !== 100) {
    const brecha = ie - ii;
    out.push(brecha > 0
      ? { tipo: 'warning', texto: 'Desde ' + ix.base + ' los egresos crecieron ' + uno(brecha) + ' puntos más que los ingresos:' +
        ' los costos escalan más rápido que las ventas.' }
      : { tipo: 'success', texto: 'Desde ' + ix.base + ' los ingresos crecieron al menos al ritmo de los egresos.' });
  }
  return out;
}
