# Ajustes del dashboard financiero — Plan de implementación

> **Para ejecutores:** usar superpowers:subagent-driven-development o superpowers:executing-plans. Pasos con `- [ ]`.

**Goal:** Admin edita desde un engranaje las metas y parámetros de punto de equilibrio del dashboard financiero.

**Architecture:** 5 claves en la tabla `configuracion` (sin migración, defaults en código). Servicio backend `financiero-config` lee/valida/guarda; `resumen` devuelve `config` + `punto_equilibrio`. Front: panel colapsable bajo el header (FormsModule ya está en `AnalyticsModule`), constantes de `salud-financiera.ts` pasan a parámetros.

**Tech Stack:** Express 4, Sequelize 4, jest (back, `npm test` en `limpi_back/`); Angular 8, TS 3.4, karma/jasmine (`npx ng test`).

**Spec:** `Docs/superpowers/specs/2026-12-07-ajustes-bi-financiero-design.md`

## Global Constraints
- Rutas bajo `/api/v1/analytics`, gate ADMIN + `revalidarUsuario` ya existente en `routes.js`; `asyncHandler`; respuesta `{ ok, data, meta }` / `{ ok:false, error }`; errores con `AppError(code, msg, status, detalle)`.
- CLP entero; sin `any` en TS nuevo; sin hex/estilos inline (`Docs/GUIA-ESTILO-UI.md`); sin dependencias nuevas.
- Defaults = comportamiento actual (margen 15, runway 3, umbral 0, fijos 0, variable 0).
- Ramas `-aaron`, desde `develop`, PR a `develop`; commits convencionales `feat(RF-BI-06): ...` (código RF a confirmar). Nunca commit en develop/main.
- Backend primero (rama `feature/RF-BI-06-config-backend-aaron`), luego front (`feature/RF-BI-06-config-front-aaron`).

## Review Focus
- PUT con valor no numérico, negativo o fuera de rango → 400 y no guarda nada (ni parcial).
- PUT con solo algunas claves → las demás se conservan.
- Fila inexistente / valor corrupto en BD → default, no NaN.
- `costo_variable_pct` ≥ 100 → rechazado (división por cero / equilibrio negativo).
- `costos_fijos = 0` → `punto_equilibrio` null (front no muestra KPI).
- Usuario no admin → 403 en GET y PUT.

---

## BACKEND

### Task 1: Servicio de configuración financiera

**Files:**
- Create: `limpi_back/services/analytics/financiero-config.js`
- Test: `limpi_back/tests/services/analytics/financiero-config.test.js`

**Interfaces:**
- Produces:
  - `DEFAULTS: { metaMargenPct:15, minRunwayMeses:3, umbralUtilidadBaja:0, costosFijosMensuales:0, costoVariablePct:0 }`
  - `obtener(): Promise<Config>` (mismas 5 claves camelCase, números)
  - `guardar(cambios: Partial<Config>): Promise<Config>` — valida todo antes de escribir; lanza `AppError('CONFIG_INVALIDA', ..., 400, { campo })`; ignora claves desconocidas con 400.
  - `puntoEquilibrio(cfg: Config): number | null` — `Math.round(fijos / (1 - variablePct/100))`, null si fijos = 0.
- Rangos: margen 0–100 (número); runway entero 1–60; umbral y fijos entero ≥ 0; variable número 0–<100.
- Mapeo clave BD: `bi.meta_margen_pct`, `bi.min_runway_meses`, `bi.umbral_utilidad_baja` (existente), `bi.costos_fijos_mensuales`, `bi.costo_variable_pct`.

- [ ] **Step 1: Tests (mockear `Configuracion` como en `financiero.test.js`):** `obtener` devuelve defaults con `findAll → []`; valor corrupto `'abc'` → default; `guardar({ costoVariablePct: 100 })`, `({ metaMargenPct: -1 })`, `({ minRunwayMeses: 2.5 })`, `({ foo: 1 })` lanzan `CONFIG_INVALIDA` y `upsert` no se llama; `guardar` válido parcial llama `upsert` solo con esas claves; `puntoEquilibrio({fijos:1000000, var:40})` = 1666667; fijos 0 → null.
- [ ] **Step 2:** `cd limpi_back && npx jest tests/services/analytics/financiero-config.test.js` → FALLA (módulo no existe).
- [ ] **Step 3: Implementar** el módulo según Interfaces. `Configuracion.findAll({ where: { clave: [...] } })`; `guardar` valida todas las claves, luego `Promise.all` de `Configuracion.upsert({ clave, valor: String(v), descripcion })`.
- [ ] **Step 4:** mismo comando → PASA.
- [ ] **Step 5: Commit** `feat(RF-BI-06): servicio de configuración financiera`.

### Task 2: Endpoints y resumen

**Files:**
- Modify: `limpi_back/api/v1/analytics/financiero.js` (agregar `configuracion` GET y `actualizarConfiguracion` PUT)
- Modify: `limpi_back/api/v1/analytics/routes.js` (debajo de `/financiero/proyeccion`: `router.get('/financiero/configuracion', ...)`, `router.put('/financiero/configuracion', ...)`; actualizar comentario "solo GET")
- Modify: `limpi_back/services/analytics/financiero.js` (`obtenerUmbral` y `resumen`)
- Test: `limpi_back/tests/services/analytics/financiero.test.js` (extender)

**Interfaces:**
- Consumes: Task 1 (`obtener`, `guardar`, `puntoEquilibrio`).
- Produces: `GET/PUT /api/v1/analytics/financiero/configuracion` → `{ ok:true, data: Config, meta:{} }` (PUT body = JSON parcial de Config). `resumen(periodo)` agrega `config: Config` y `punto_equilibrio: number | null`. `obtenerUmbral` lee de `financiero-config.obtener()` (mantener test existente en verde: ajustar el mock de `Configuracion` si hace falta).

- [ ] **Step 1: Tests:** `resumen` incluye `config` y `punto_equilibrio` (con fijos=1000000, variable=40 → 1666667; con defaults → null); alerta de utilidad sigue usando el umbral configurado.
- [ ] **Step 2:** `npx jest tests/services/analytics` → FALLA.
- [ ] **Step 3: Implementar** handlers (`res.json({ ok:true, data, meta:{} })`) y cableado de rutas; `resumen` hace `obtener()` una sola vez y reutiliza para umbral.
- [ ] **Step 4:** `npm test` completo en `limpi_back/` → PASA.
- [ ] **Step 5: Verificar manual** (backend local): `curl` GET con token admin → defaults; PUT `{"costosFijosMensuales":1000000,"costoVariablePct":40}` → 200; PUT `{"costoVariablePct":100}` → 400; token no admin → 403.
- [ ] **Step 6:** Documentar endpoints en `Docs/API_V1.md` (una entrada) y commit `feat(RF-BI-06): endpoints de configuración financiera`. Abrir PR a `develop`.

---

## FRONTEND (después de mergear o apilar sobre la rama backend)

### Task 3: Modelo, servicio y metas parametrizadas

**Files:**
- Modify: `Lim_front/src/app/model/analytics.ts` (interfaz `ConfigFinanciera` con las 5 claves camelCase; `ResumenFinanciero` + `config: ConfigFinanciera`, `punto_equilibrio: number | null`)
- Modify: `Lim_front/src/app/services/analytics/analytics.service.ts` (`configFinanciera(): Observable<RespuestaAnalytics<ConfigFinanciera>>` y `guardarConfigFinanciera(c: Partial<ConfigFinanciera>): Observable<RespuestaAnalytics<ConfigFinanciera>>` con `http.put` + `obtenerCabeceras()`)
- Modify: `Lim_front/src/app/component/analytics/financiero/salud-financiera.ts` (`diagnosticos(puntos, metaMargen = META_MARGEN_PCT, minRunway = MIN_RUNWAY_MESES): Diagnostico[]`)
- Test: `salud-financiera.spec.ts`

- [ ] **Step 1: Test:** `diagnosticos(puntos, 5, 1)` cambia el tipo (`warning` ↔ `success`) respecto a defaults para un caso con margen 10 % y runway 1,8; sin args se comporta como hoy (specs existentes siguen verdes).
- [ ] **Step 2:** `cd Lim_front && npx ng test --watch=false` → FALLA.
- [ ] **Step 3: Implementar** parámetros con default; quitar `// shortcut: metas fijas` del encabezado del archivo.
- [ ] **Step 4:** tests → PASAN. **Step 5:** commit `feat(RF-BI-06): metas del dashboard parametrizables`.

### Task 4: Engranaje, panel y punto de equilibrio

**Files:**
- Modify: `dashboard-financiero.component.ts`, `dashboard-financiero.component.html`, `dashboard-financiero.component.spec.ts`

**Interfaces:**
- Consumes: Task 3.
- Component: `config: ConfigFinanciera` (inicial = defaults, se reemplaza con `resumen.config`), `form: ConfigFinanciera` copia editable, `ajustesAbiertos: boolean`, `guardandoAjustes: boolean`, `puntoEquilibrio: number | null`, `abrirAjustes(): void` (copia `config` a `form` y alterna), `guardarAjustes(): void` (PUT; éxito → `config = r.data`, cierra panel, `cargar()`, `alertas.showNotification('Ajustes guardados','success')`; error → notificación `danger` con mensaje del backend, panel abierto).
- `metaMargen`/`minRunway` pasan de `readonly` a derivarse de `config`; `calcularSalud` usa `config` en series (`'Meta ' + metaMargen + ' %'`) y en `diagnosticos(puntos, metaMargen, minRunway)`.

- [ ] **Step 1: Spec:** (a) `guardarAjustes` llama al servicio con `form` y actualiza `config`; (b) `puntoEquilibrio` null cuando `resumen.punto_equilibrio` es null. Mock de `AnalyticsService`/`AlertasService` como el spec existente.
- [ ] **Step 2:** `npx ng test --watch=false` → FALLA.
- [ ] **Step 3: Implementar** TS. HTML: botón engranaje (`mat-icon-button`, `settings`, `matTooltip="Ajustes"`, `(click)="abrirAjustes()"`) junto al botón Volver; card colapsable `*ngIf="ajustesAbiertos"` con 5 `input` `type="number"` `[(ngModel)]="form.*"` (clases `form-control`, etiquetas según guía de estilo; ayuda breve por campo), botones Guardar (`btn btn-rose btn-sm`, `[disabled]="guardandoAjustes"`) y Cancelar; KPI `app-kpi-card` "Punto de equilibrio" (`*ngIf="puntoEquilibrio !== null"`, `icono="balance"`, detalle `Ingresos del mes vs equilibrio`, color `success` si `resumen.utilidad_real.ingresos >= puntoEquilibrio` si no `warning`); serie constante "Punto de equilibrio" en `series` del gráfico principal cuando no es null. Revisar contra `GUIA-ESTILO-UI.md` (sin hex ni inline).
- [ ] **Step 4:** `npx ng test --watch=false` y `npx ng lint` → PASAN. `NODE_OPTIONS=--openssl-legacy-provider npx ng build --prod` compila.
- [ ] **Step 5: Verificación en navegador** (back + front locales): abrir engranaje, cambiar meta de margen a 5 → el texto "meta 5 %" y la línea cambian tras guardar; fijos 1.000.000 + variable 40 → KPI y línea 1.666.667; valor 100 en variable → error visible, nada se guarda; recargar página conserva valores.
- [ ] **Step 6:** commit `feat(RF-BI-06): engranaje de ajustes y punto de equilibrio`; PR a `develop`. Actualizar los dos ítems en `Docs/02-operacion/pendientes.md` y el estado del requerimiento en la spec.

## Autorrevisión
- Cobertura: parámetros (T1), endpoints+resumen (T2), metas parametrizadas (T3), engranaje+KPI+línea (T4). Fuera de alcance respetado (sin clasificación por categoría).
- Riesgo declarado: el panel es inline (no diálogo) para no tocar módulos; si se prefiere modal, cambia solo T4.
- Mapeo camelCase (API) ↔ claves `bi.*` (BD) solo en T1.
