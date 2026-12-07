# Ajustes del dashboard financiero (BI) — diseño corto

**Intención:** Admin cambia desde un engranaje en el dashboard financiero las metas y parámetros de medición, sin tocar código.

## Alcance (Fase 1)
Parámetros editables (clave en tabla `configuracion`, default = comportamiento actual):

| Clave | Default | Validación |
|---|---|---|
| `bi.meta_margen_pct` | 15 | número 0–100 |
| `bi.min_runway_meses` | 3 | entero 1–60 |
| `bi.umbral_utilidad_baja` (ya existe) | 0 | entero CLP ≥ 0 |
| `bi.costos_fijos_mensuales` | 0 | entero CLP ≥ 0 |
| `bi.costo_variable_pct` | 0 | número 0–99 |

Punto de equilibrio mensual = `costos_fijos / (1 − costo_variable_pct/100)`. Si costos_fijos = 0 → "no configurado" (no se muestra).

## Backend
- `GET /api/v1/analytics/financiero/configuracion` y `PUT` (mismo gate ADMIN + `revalidarUsuario` ya existente en `routes.js`; hoy el router es solo-GET, se documenta el PUT).
- Servicio en `services/analytics/financiero-config.js`: lee/valida/upsert en `Configuracion`; claves faltantes → default. Sin migración de esquema (no hay DDL; las filas se crean en el primer PUT).
- `resumen` incluye `config` y `punto_equilibrio` para que el front no haga una 2ª llamada. `obtenerUmbral` se reutiliza.
- Respuesta `{ ok, data, meta }`; error `{ ok:false, error }`; handlers con `asyncHandler`. Moneda CLP entera.

## Frontend
- Engranaje (`mat-icon-button`) en el header del card → panel/diálogo Material con 5 campos y Guardar, según `GUIA-ESTILO-UI.md`.
- `salud-financiera.ts`: `META_MARGEN_PCT` / `MIN_RUNWAY_MESES` pasan a argumentos (default = valores actuales).
- KPI "Punto de equilibrio" (ingresos del mes vs. equilibrio) y línea en el gráfico de tendencia.

## Fuera de alcance
Clasificación real fijo/variable por categoría de egreso (Fase 2), histórico de cambios, ajustes de otros dashboards.

## Enfoques considerados
1. **Montos a mano en `configuracion` (elegido):** sin migración, reversible, rápido; riesgo: valores desactualizados.
2. Clasificar categorías de egreso: exacto pero toca la caja en producción; se difiere a Fase 2.
3. Promedio histórico: descartado, engañoso.

## Ramas
Backend y frontend en ramas separadas, sufijo `-aaron`: `feature/RF-BI-06-config-backend-aaron`, `feature/RF-BI-06-config-front-aaron` (código RF a confirmar).
