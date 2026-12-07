/**
 * RF-BI-06 — Parámetros editables del dashboard financiero (tabla clave/valor `configuracion`).
 * Defaults = comportamiento histórico. `guardar` valida todo antes de escribir (nada parcial si hay un error).
 */
const AppError = require('../../libs/app-error');
const Configuracion = require('../../modelos/sistema_base/Configuracion');

// campo (camelCase API) -> clave BD, default, validador y descripción
const CAMPOS = {
  metaMargenPct: {
    clave: 'bi.meta_margen_pct', def: 15, descripcion: 'Meta de margen mensual (%) del dashboard financiero.',
    ok: (n) => n >= 0 && n <= 100
  },
  minRunwayMeses: {
    clave: 'bi.min_runway_meses', def: 3, descripcion: 'Meses mínimos de caja recomendados.',
    ok: (n) => Number.isInteger(n) && n >= 1 && n <= 60
  },
  umbralUtilidadBaja: {
    clave: 'bi.umbral_utilidad_baja', def: 0, descripcion: 'Umbral de utilidad mensual en CLP (entero). El dashboard alerta si la utilidad real o proyectada es menor.',
    ok: (n) => Number.isSafeInteger(n) && n >= 0
  },
  costosFijosMensuales: {
    clave: 'bi.costos_fijos_mensuales', def: 0, descripcion: 'Costos fijos mensuales en CLP (entero) para el punto de equilibrio.',
    ok: (n) => Number.isSafeInteger(n) && n >= 0
  },
  costoVariablePct: {
    clave: 'bi.costo_variable_pct', def: 0, descripcion: 'Costo variable como % de los ingresos (0 a menos de 100) para el punto de equilibrio.',
    ok: (n) => n >= 0 && n < 100
  }
};

const DEFAULTS = Object.keys(CAMPOS).reduce((acc, k) => { acc[k] = CAMPOS[k].def; return acc; }, {});

/** @returns {Promise<{metaMargenPct:number,minRunwayMeses:number,umbralUtilidadBaja:number,costosFijosMensuales:number,costoVariablePct:number}>} */
async function obtener() {
  const filas = await Configuracion.findAll({ where: { clave: Object.keys(CAMPOS).map((k) => CAMPOS[k].clave) } });
  const porClave = {};
  filas.forEach((f) => { porClave[f.clave] = f.valor; });
  const out = {};
  Object.keys(CAMPOS).forEach((k) => {
    const raw = porClave[CAMPOS[k].clave];
    const n = raw === undefined || raw === '' ? NaN : Number(raw);
    out[k] = isNaN(n) || !CAMPOS[k].ok(n) ? CAMPOS[k].def : n;
  });
  return out;
}

/**
 * @param {object} cambios subconjunto de los 5 campos
 * @returns {Promise<object>} configuración completa tras guardar
 * @throws {AppError} CONFIG_INVALIDA (400) si hay un campo desconocido o fuera de rango
 */
async function guardar(cambios) {
  const entradas = Object.keys(cambios || {});
  entradas.forEach((k) => {
    const v = cambios[k];
    if (!Object.prototype.hasOwnProperty.call(CAMPOS, k) || typeof v !== 'number' || !isFinite(v) || !CAMPOS[k].ok(v)) {
      throw new AppError('CONFIG_INVALIDA', 'valor invalido para ' + k, 400, { campo: k });
    }
  });
  await Promise.all(entradas.map((k) =>
    Configuracion.upsert({ clave: CAMPOS[k].clave, valor: String(cambios[k]), descripcion: CAMPOS[k].descripcion })));
  return obtener();
}

/** @returns {number|null} ingresos mensuales mínimos para no perder; null si no hay costos fijos configurados */
function puntoEquilibrio(cfg) {
  if (!cfg.costosFijosMensuales) return null;
  return Math.round(cfg.costosFijosMensuales / (1 - cfg.costoVariablePct / 100));
}

module.exports = { DEFAULTS: DEFAULTS, obtener: obtener, guardar: guardar, puntoEquilibrio: puntoEquilibrio };
