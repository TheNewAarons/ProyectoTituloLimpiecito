import { PuntoTendencia } from '../../../model/analytics';
import { crecimiento, diagnosticos, indexados, margenes, runwayActual, serieRunway } from './salud-financiera';

const p = (periodo: string, ingresos: number, egresos: number, saldo: number | null): PuntoTendencia =>
  ({ periodo: periodo, ingresos: ingresos, egresos: egresos, utilidad: ingresos - egresos, saldo: saldo });

describe('salud-financiera', () => {
  const puntos = [p('2026-01', 1000, 800, 3000), p('2026-02', 0, 0, null), p('2026-03', 1000, 900, 2000), p('2026-04', 1100, 1300, 1800)];

  it('margen % por mes; null sin ingresos', () => {
    expect(margenes(puntos)).toEqual([20, null, 10, (1100 - 1300) / 1100 * 100]);
  });

  it('runway usa los últimos 3 meses con caja (salta meses sin caja)', () => {
    const r = runwayActual(puntos);
    expect(r.periodo).toBe('2026-04');
    expect(r.egresoPromedio).toBe(1000); // (800 + 900 + 1300) / 3
    expect(r.meses).toBe(1.8);
    expect(serieRunway(puntos)).toEqual([3.8, null, 2.4, 1.8]); // 3000/800, 2000/850
  });

  it('runway nunca negativo y null sin egresos', () => {
    expect(runwayActual([p('2026-01', 0, 100, -500)]).meses).toBe(0);
    expect(runwayActual([p('2026-01', 100, 0, 500)])).toBeNull();
    expect(runwayActual([])).toBeNull();
  });

  it('indexados: 100 = promedio de los primeros 3 meses con ingresos y egresos', () => {
    const ix = indexados([p('2026-01', 0, 0, null), p('2026-02', 900, 100, 1), p('2026-03', 1000, 500, 1),
      p('2026-04', 1100, 900, 1), p('2026-05', 1500, 1000, 1)]);
    expect(ix.base).toBe('2026-02 a 2026-04');
    expect(ix.ingresos).toEqual([null, 90, 100, 110, 150]); // base ingresos 1000
    expect(ix.egresos).toEqual([null, 20, 100, 180, 200]); // base egresos 500: un mes bajo ya no infla el índice
    expect(indexados(puntos.slice(0, 2)).base).toBeNull();
  });

  it('crecimiento %: promedio últimos 3 vs primeros 3; null con menos de 6 meses', () => {
    const serie = ['01', '02', '03', '04', '05', '06'].map((m, i) => p('2026-' + m, 1000 + (i >= 3 ? 100 : 0), 500 + (i >= 3 ? 250 : 0), 1));
    const c = crecimiento(serie);
    expect(c.ingresosPct).toBeCloseTo(10, 5);
    expect(c.egresosPct).toBeCloseTo(50, 5);
    expect(c.base).toBe('2026-01 a 2026-03');
    expect(c.reciente).toBe('2026-04 a 2026-06');
    expect(crecimiento(serie.slice(0, 5))).toBeNull();
    const d = diagnosticos(serie);
    expect(d[d.length - 1].tipo).toBe('warning');
    expect(d[d.length - 1].texto).toContain('Ingresos +10 % y egresos +50 %');
  });

  it('diagnósticos: alerta de runway y margen (sin crecimiento con menos de 6 meses)', () => {
    const d = diagnosticos(puntos);
    expect(d.length).toBe(2);
    expect(d.every((x) => x.tipo === 'warning')).toBe(true);
    expect(d[0].texto).toContain('1,8 meses');
  });

  it('diagnósticos vacíos sin datos', () => {
    expect(diagnosticos([])).toEqual([]);
  });

  it('diagnosticos: metas parametrizables (sin argumentos = metas históricas 15 % y 3 meses)', () => {
    const uno = [p('2026-03', 1000, 900, 2000)]; // margen 10 %, caja para ~2,2 meses
    expect(diagnosticos(uno).map((d) => d.tipo)).toEqual(['warning', 'warning']);
    expect(diagnosticos(uno, 5, 1).map((d) => d.tipo)).toEqual(['success', 'success']);
  });
});
