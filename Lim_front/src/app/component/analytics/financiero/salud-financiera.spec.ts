import { PuntoTendencia } from '../../../model/analytics';
import { diagnosticos, indexados, margenes, runwayActual, serieRunway } from './salud-financiera';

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

  it('indexados con base en el primer mes con ingresos y egresos', () => {
    const ix = indexados([p('2026-01', 0, 0, null), p('2026-02', 1000, 500, 1), p('2026-03', 1100, 600, 1)]);
    expect(ix.base).toBe('2026-02');
    expect(ix.ingresos).toEqual([null, 100, 110]);
    expect(ix.egresos).toEqual([null, 100, 120]);
  });

  it('diagnósticos: alerta de runway, margen y costos que crecen más que ventas', () => {
    const d = diagnosticos(puntos);
    expect(d.length).toBe(3);
    expect(d.every((x) => x.tipo === 'warning')).toBe(true);
    expect(d[0].texto).toContain('1,8 meses');
  });

  it('diagnósticos vacíos sin datos', () => {
    expect(diagnosticos([])).toEqual([]);
  });
});
