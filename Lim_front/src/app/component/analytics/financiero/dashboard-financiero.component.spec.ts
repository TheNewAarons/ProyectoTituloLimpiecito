import { of, throwError } from 'rxjs';
import { DashboardFinancieroComponent } from './dashboard-financiero.component';
import { ResumenFinanciero } from '../../../model/analytics';

describe('DashboardFinancieroComponent', () => {
  it('se crea sin resumen y sin proyeccion', () => {
    const c = new DashboardFinancieroComponent(null, null, null);
    expect(c.proyeccionUtilidad).toBeNull();
    expect(c.proyeccionRegresion).toBeNull();
  });

  it('expone la regresión solo cuando el backend la entrega', () => {
    const c = new DashboardFinancieroComponent(null, null, null);
    const pm = { ingresos: 10, egresos: 4, utilidad: 6 };
    c.resumen = { proyeccion: { insuficiente: false, meses_historia: 4, promedio_movil: pm, regresion: null, estimacion: true } } as ResumenFinanciero;
    expect(c.proyeccionUtilidad).toBe(6);
    expect(c.proyeccionRegresion).toBeNull();
    c.resumen.proyeccion.regresion = { periodo: '2026-12', ingresos: 12, egresos: 5, utilidad: 7 };
    expect(c.proyeccionRegresion).toBe(7);
  });

  it('RF-BI-06: guardarAjustes envía el formulario, actualiza config y recarga', () => {
    const cfg = { metaMargenPct: 20, minRunwayMeses: 4, umbralUtilidadBaja: 0, costosFijosMensuales: 1000000, costoVariablePct: 40 };
    const servicio = { guardarConfigFinanciera: jasmine.createSpy('guardar').and.returnValue(of({ ok: true, data: cfg, meta: {} })) };
    const alertas = { showNotification: jasmine.createSpy('notif') };
    const c = new DashboardFinancieroComponent(servicio as any, alertas as any, null);
    spyOn(c, 'cargar');
    c.form = cfg;
    c.ajustesAbiertos = true;
    c.guardarAjustes();
    expect(servicio.guardarConfigFinanciera).toHaveBeenCalledWith(cfg);
    expect(c.config).toEqual(cfg);
    expect(c.metaMargen).toBe(20);
    expect(c.ajustesAbiertos).toBe(false);
    expect(c.cargar).toHaveBeenCalled();
  });

  it('RF-BI-06: error al guardar deja el panel abierto y avisa', () => {
    const fallo = { error: { error: { message: 'valor invalido para costoVariablePct' } } };
    const servicio = { guardarConfigFinanciera: () => throwError(fallo) };
    const alertas = { showNotification: jasmine.createSpy('notif') };
    const c = new DashboardFinancieroComponent(servicio as any, alertas as any, null);
    c.ajustesAbiertos = true;
    c.guardarAjustes();
    expect(c.ajustesAbiertos).toBe(true);
    expect(c.guardandoAjustes).toBe(false);
    expect(alertas.showNotification).toHaveBeenCalledWith(jasmine.stringMatching(/costoVariablePct/), 'danger');
  });

  it('RF-BI-06: sin resumen cargado el engranaje no abre el panel (evita pisar la config real con defaults)', () => {
    const c = new DashboardFinancieroComponent(null, null, null);
    c.abrirAjustes();
    expect(c.ajustesAbiertos).toBe(false);
    c.resumen = {} as ResumenFinanciero;
    c.abrirAjustes();
    expect(c.ajustesAbiertos).toBe(true);
  });
});
