# RF-BOD-13 · Merma en entregas a supervisores — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** La entrega de insumos queda en tránsito hasta que el supervisor la confirma; las diferencias las resuelve el admin y quedan como merma en el historial del producto.

**Architecture:** "Entregar" pasa a ser el despacho (`LISTA_ENTREGA → EN_TRANSITO`, sin cargo). La confirmación (`EN_TRANSITO → ENTREGADA`) carga al centro de costo solo lo recibido OK y crea filas en `entrega_incidencias`; cada resolución mueve stock (vía `kardex.registrar`) y/o crea una lista de consumo nueva. La merma de proveedor se sigue leyendo de `recepcion_items`.

**Tech Stack:** Node + Express 4 + Sequelize v4 + MySQL, jest/supertest; Angular 8 + TypeScript 3.4.

**Spec:** `Docs/superpowers/specs/2026-12-05-RF-BOD-13-merma-entrega-design.md` (aprobado 2026-12-05, incluido el cargo al confirmar).

Rutas relativas a la raíz del repo. Comandos de backend desde `limpi_back/`, de frontend desde `Lim_front/`.

## Global Constraints

- Esquema solo por migración reversible; prohibido `sync({ force | alter })`.
- Las solicitudes `ENTREGADA` existentes (`despachada_at IS NULL`) se ven y se calculan igual que hoy.
- Nada se borra: stock solo cambia por `services/bodega/kardex.registrar`; todo cambio llama a `auditar()` dentro de la transacción.
- CLP enteros (`DECIMAL(14,0)`), nunca `FLOAT`. Zona `America/Santiago`.
- Endpoints bajo `/api/v1/bodega`, `asyncHandler`, `AppError`, respuesta `{ ok, data, meta }`.
- El supervisor no ve stock ni costos.
- UI según `Docs/GUIA-ESTILO-UI.md` (sin hex, fuentes ni estilos inline nuevos); la confirmación funciona en celular; TS con tipos de retorno explícitos y sin `any`.
- Rama `feature/RF-BOD-13-merma-entrega-aaron` desde `develop`. El árbol ya tiene cambios ajenos sin commit: `git add` solo de los archivos de cada tarea, nunca `-A`.
- Commits terminan con `Co-authored-by: Claude Code <noreply@anthropic.com>`. Sin push ni PR sin que el usuario lo pida.
- Anti-bucle: 2 intentos ante el mismo error; después detener y anotar en `TASK_PLAN.md`.

## Review Focus

1. Cierre de centro de costo bloqueado por pendientes: el controlador legacy responde 200 ante errores y la pantalla diría "cerrado". Debe responder 409 y la pantalla mostrar el motivo (Task 5).
2. El supervisor hoy no recibe `cantidad_asignada`: sin `cantidad_enviada` no puede confirmar (Task 3).
3. Dividir una línea en ok/dañado/no llegó no puede ganar ni perder pesos (Task 3).
4. Doble clic o dos usuarios a la vez al confirmar o resolver: se aplica una sola vez (Tasks 3 y 4).
5. El panel de consumo contaría como entregado lo dañado o no llegado (Task 5).

## Decisiones de este plan

- Un campo `resolucion` (`REPONER`, `SIN_REPOSICION`, `ENVIAR_DE_BODEGA`, `DEVOLVER_A_STOCK`, `RECHAZAR`) reemplaza los campos "seguía en bodega" y "repuesto" del spec: cada valor es una fila de su tabla.
- Una solicitud `EN_TRANSITO` no se anula; si no salió, se confirma como "no llegó" y se resuelve `DEVOLVER_A_STOCK`.
- Se usa el mismo `POST /solicitudes/:id/entregar` para despachar.

## Archivos

| Archivo | Responsabilidad |
|---|---|
| `limpi_back/migrations/20261205120000-RF-BOD-13-merma-entrega.js` | columnas y tabla nuevas |
| `limpi_back/modelos/sistema_bodega/Entrega_incidencia.js` | modelo |
| `limpi_back/services/bodega/consumo.js` | repartir valores y crear lista de consumo |
| `limpi_back/services/bodega/confirmacion.js` | confirmar recepción |
| `limpi_back/services/bodega/incidencias.js` | listar y resolver |
| `limpi_back/services/bodega/mermas.js` | historial de merma por producto |
| `limpi_back/api/v1/bodega/entrega-controlador.js` | HTTP de lo anterior |
| `Lim_front/src/app/component/entrega-solicitud/` | despacho, confirmación e incidencias |

---

### Task 1: Esquema y modelos

**Files:**
- Create: `limpi_back/migrations/20261205120000-RF-BOD-13-merma-entrega.js`, `limpi_back/modelos/sistema_bodega/Entrega_incidencia.js`
- Modify: `limpi_back/modelos/sistema_bodega/Solicitud_bodega.js`, `limpi_back/services/bodega/constantes.js`, `limpi_back/services/auditoria/hooks.js` (`TABLAS_AUDITORIA_MANUAL`)

**Interfaces — Produces:**
- `solicitudes_bodega`: `despachada_at DATETIME NULL`, `despachada_por INT NULL` (id de `usuarios`), `confirmada_por INT NULL`, `confirmada_contexto STRING(30) NULL`.
- Tabla `entrega_incidencias`: `id, solicitud_id, solicitud_item_id, producto_id` (FK, `RESTRICT`), `tipo STRING(10)`, `cantidad INT`, `motivo STRING(255)`, `estado STRING(10) DEFAULT 'PENDIENTE'`, `resolucion STRING(20) NULL`, `resolucion_motivo STRING(255) NULL`, `costo_unitario DECIMAL(14,0)`, `valor DECIMAL(14,0)`, `lista_insumo_id INT NULL`, `resuelta_por INT NULL`, `resuelta_at DATETIME NULL`, `created_at`, `updated_at`; índices por `solicitud_id`, `producto_id`, `estado`.
- Constantes: `ESTADOS_SOLICITUD.EN_TRANSITO = 'EN_TRANSITO'` (etiqueta `'En tránsito'`), `TIPOS_INCIDENCIA = { DANADO, NO_LLEGO }`, `ESTADOS_INCIDENCIA = { PENDIENTE, RESUELTA, RECHAZADA }`, `RESOLUCIONES = { REPONER, SIN_REPOSICION, ENVIAR_DE_BODEGA, DEVOLVER_A_STOCK, RECHAZAR }`.

- [ ] **Step 1:** Crear la rama: `git switch -c feature/RF-BOD-13-merma-entrega-aaron`.
- [ ] **Step 2:** Escribir la migración con el patrón de `20261125180000-RF-BOD-04-merma-recepcion.js` (idempotente con `describeTable`). `down` lanza error si hay filas en `entrega_incidencias` o solicitudes `EN_TRANSITO`.
- [ ] **Step 3:** Modelo (`tableName: 'entrega_incidencias'`, `underscored` como `Solicitud_bodega`), columnas nuevas en `Solicitud_bodega`, constantes y `'entrega_incidencias'` en la lista de auditoría manual.
- [ ] **Step 4:** Verificar en BD local: `npx sequelize-cli db:migrate && npx sequelize-cli db:migrate:undo && npx sequelize-cli db:migrate`. Esperado: tres ejecuciones sin error. Luego `npm test` en verde.
- [ ] **Step 5:** Commit `db(RF-BOD-13): incidencias de entrega y datos de despacho`.

### Task 2: "Entregar" despacha (sin cargo)

**Files:**
- Modify: `limpi_back/services/bodega/entrega.js`, `services/bodega/solicitudes.js`, `api/v1/bodega/controlador.js`
- Test: `limpi_back/tests/services/bodega/entrega.test.js` (y actualizar `tests/api/bodega.recepcion.v1.test.js` u otros que esperen `ENTREGADA` al entregar)

**Interfaces — Produces:**
- `entregar(id, usuario, ip)`: misma firma y validaciones; deja `{ estado: 'EN_TRANSITO', despachada_at, despachada_por: usuario.id }`, auditoría `DESPACHO`, sin lista ni líneas.
- Exportar además `lineasConPrecio(items, transaction)` → `[{ producto_id, producto, cantidad, precio, total, origen }]`.
- `serializar` agrega `despachada_at`.
- `formatoEntrega`: acepta `LISTA_ENTREGA`, `EN_TRANSITO`, `ENTREGADA`; `vista_previa = estado === 'LISTA_ENTREGA'`; agrega `despacho: boolean`. Si `ENTREGADA` y sin `despachada_at`, camino actual intacto; si tiene `despachada_at`, líneas despachadas (`lineasConPrecio`), `fecha_entrega = despachada_at`, `entregado_por` = nombre de `despachada_por`.

- [ ] **Step 1:** Reemplazar los tests que esperan cargo al entregar:

```js
it('RF-BOD-13: entregar despacha sin cargar al centro de costo', async () => {
  const s = await entrega.entregar(1, ADMIN, '::1');
  expect(s.estado).toBe('EN_TRANSITO');
  expect(fila('solicitudes', 1)).toMatchObject({ despachada_por: 1, lista_insumo_id: null });
  expect(fila('solicitudes', 1).despachada_at).toBeInstanceOf(Date);
  expect(tabla('listas')).toHaveLength(0);
  expect(tabla('auditoria').map((a) => a.accion)).toEqual(['DESPACHO']);
});
it('RF-BOD-13: una solicitud en tránsito no se anula', async () => {
  await entrega.entregar(1, ADMIN);
  await expect(solicitudes.anular(1, null, ADMIN)).rejects.toMatchObject({ code: 'ESTADO_NO_PERMITE_ANULAR' });
});
it('formato en tránsito: lo despachado, sin vista previa', async () => {
  await entrega.entregar(1, ADMIN);
  const f = await entrega.formatoEntrega(1, ADMIN);
  expect(f).toMatchObject({ vista_previa: false, despacho: true, total: 5 * 900 + 3 * 800 });
});
```

Conservar el test de segunda entrega (409) y el de "no mueve stock". El test de una `ENTREGADA` antigua (sin `despachada_at`) debe seguir leyendo `linea_insumos`.

- [ ] **Step 2:** `npx jest tests/services/bodega/entrega.test.js` → FAIL.
- [ ] **Step 3:** Implementar. En `anular`, el admin tampoco anula `EN_TRANSITO`; en `acciones()` del controlador, `finalizada` incluye `EN_TRANSITO`.
- [ ] **Step 4:** `npm test` → PASS.
- [ ] **Step 5:** Commit `feat(RF-BOD-13): entregar deja la solicitud en tránsito`.

### Task 3: Confirmar recepción

**Files:**
- Create: `services/bodega/consumo.js`, `services/bodega/confirmacion.js`, `api/v1/bodega/entrega-controlador.js`
- Modify: `api/v1/bodega/routes.js`, `api/v1/bodega/controlador.js` (`acciones`), `services/bodega/solicitudes.js` (`serializar`)
- Test: `tests/services/bodega/confirmacion.test.js` (mocks como `entrega.test.js` más `Entrega_incidencia` → tabla `incidencias`)

**Interfaces — Consumes:** `lineasConPrecio`, constantes y modelo.

**Produces:**
- `consumo.repartir(total: number, cantidades: number[]): number[]`
- `consumo.cargarCentro({ solicitud, lineas: [{producto_id, cantidad, precio, total}], usuarioId, transaction }): Promise<Lista_insumo|null>` — `null` si no hay líneas con cantidad > 0; exige centro abierto (lock `SHARE`, error `CENTRO_CERRADO`).
- `confirmacion.confirmar(id, items | null, usuario, ip): Promise<solicitud>`; `items = [{ item_id, ok, danado, no_llego, motivo }]`; `null` o líneas omitidas = todo OK.
- `POST /solicitudes/:id/confirmar-recepcion` (`supervisorOAdmin`), body `{ items? }`; enteros ≥ 0, sin `item_id` repetido, `motivo` ≤ 255.
- `serializar(conItems)`: para solicitudes con `despachada_at`, cada ítem trae `cantidad_enviada` (también al supervisor) y la solicitud trae `incidencias: [{ id, item_id, producto_id, producto, tipo, cantidad, motivo, estado, resolucion, resolucion_motivo }]` sin costos.
- `meta.acciones.puede_confirmar`: `EN_TRANSITO` y (gestor o supervisor dueño).

Algoritmo de reparto:

```js
function repartir(total, cantidades) {
  const n = cantidades.reduce((a, c) => a + c, 0);
  let acumulado = 0;
  let previo = 0;
  return cantidades.map((c) => {
    acumulado += c;
    const hasta = n ? Math.round((total * acumulado) / n) : 0;
    const parte = hasta - previo;
    previo = hasta;
    return parte;
  });
}
```

- [ ] **Step 1:** Tests (escenario de `entrega.test.js`: ítem 1 = 5 × 900, ítem 2 = 3 × 800; despachar antes):

```js
const DIFERENCIAS = [{ item_id: 1, ok: 3, danado: 1, no_llego: 1, motivo: 'caja rota' }];

it('repartir no pierde pesos', () => expect(repartir(1000, [1, 1, 1])).toEqual([333, 334, 333]));

it('todo OK: carga todo al centro y queda ENTREGADA sin incidencias', async () => {
  const s = await confirmar(1, null, SUPERVISOR);
  expect(s.estado).toBe('ENTREGADA');
  expect(tabla('listas')[0]).toMatchObject({ total: 6900, usuarioCreaId: 1, usuarioApruebaId: 1, estado: 1 });
  expect(fila('solicitudes', 1)).toMatchObject({ confirmada_por: 4, confirmada_contexto: 'acceso_trabajadores' });
  expect(tabla('incidencias')).toHaveLength(0);
});
it('con diferencias: carga solo lo OK y crea una incidencia por tipo', async () => {
  await confirmar(1, DIFERENCIAS, SUPERVISOR);
  expect(tabla('listas')[0].total).toBe(2700 + 2400);
  expect(tabla('incidencias').map((i) => [i.tipo, i.cantidad, i.valor, i.estado]))
    .toEqual([['DANADO', 1, 900, 'PENDIENTE'], ['NO_LLEGO', 1, 900, 'PENDIENTE']]);
  expect(fila('productos', 1).stock).toBe(20);
});
it('nada llegó bien: ENTREGADA sin lista de consumo', async () => {
  await confirmar(1, [{ item_id: 1, ok: 0, danado: 5, no_llego: 0, motivo: 'm' }, { item_id: 2, ok: 0, danado: 0, no_llego: 3, motivo: 'm' }], SUPERVISOR);
  expect(tabla('listas')).toHaveLength(0);
  expect(fila('solicitudes', 1).estado).toBe('ENTREGADA');
});
it.each([
  [[{ item_id: 1, ok: 3, danado: 1, no_llego: 0, motivo: 'x' }], 'CANTIDADES_NO_CUADRAN'],
  [[{ item_id: 1, ok: 4, danado: 1, no_llego: 0, motivo: '  ' }], 'MOTIVO_REQUERIDO'],
  [[{ item_id: 99, ok: 1, danado: 0, no_llego: 0 }], 'ITEM_NO_EXISTE']
])('rechaza %j', async (items, code) => {
  await expect(confirmar(1, items, SUPERVISOR)).rejects.toMatchObject({ code, status: 400 });
  expect(fila('solicitudes', 1).estado).toBe('EN_TRANSITO');
});
it('otro supervisor recibe 404', async () =>
  expect(confirmar(1, null, { id: 9, contexto: 'acceso_trabajadores' })).rejects.toMatchObject({ status: 404 }));
it('el admin confirma en nombre del supervisor', async () =>
  expect((await confirmar(1, null, ADMIN)).estado).toBe('ENTREGADA'));
it('dos confirmaciones simultáneas: una aplica, la otra 409', async () => {
  const r = await Promise.allSettled([confirmar(1, null, SUPERVISOR), confirmar(1, null, ADMIN)]);
  expect(r.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
  expect(tabla('listas')).toHaveLength(1);
});
it('el supervisor ve cantidad enviada, no asignada ni costos', async () => {
  const s = await solicitudes.obtener(1, SUPERVISOR);
  expect(s.items[0].cantidad_enviada).toBe(5);
  expect(s.items[0].cantidad_asignada).toBeUndefined();
  expect(JSON.stringify(s)).not.toMatch(/costo_unitario|valor|precio/);
});
```

Si la versión de Node no tiene `Promise.allSettled`, usar `Promise.all` con `.then(ok, error)`.

- [ ] **Step 2:** `npx jest tests/services/bodega/confirmacion.test.js` → FAIL.
- [ ] **Step 3:** Implementar. Una transacción: bloquear solicitud `FOR UPDATE`, ownership con `esDueno` (404), estado `EN_TRANSITO` (409 `ESTADO_NO_PERMITE_CONFIRMAR`), validar todo antes de escribir, repartir `total` de cada línea, crear incidencias, `cargarCentro` con `usuarioId = despachada_por`, actualizar `estado, entregada_at, lista_insumo_id, confirmada_*`, auditar `ENTREGA` con las líneas OK en `despues.lineas`.
- [ ] **Step 4:** `npm test` → PASS.
- [ ] **Step 5:** Commit `feat(RF-BOD-13): confirmación de recepción por el supervisor`.

### Task 4: Resolver incidencias

**Files:**
- Create: `services/bodega/incidencias.js`
- Modify: `api/v1/bodega/entrega-controlador.js`, `routes.js`
- Test: `tests/services/bodega/incidencias.test.js`

**Interfaces — Consumes:** `consumo.cargarCentro`, `kardex.registrar`.

**Produces:**
- `incidencias.listar({ estado, page, limit }): Promise<{ data, meta }>` (con `solicitud_id, numero_cc, producto`) → `GET /incidencias` (`admin`).
- `incidencias.resolver(id, { resolucion, motivo }, usuario, ip): Promise<incidencia>` → `POST /incidencias/:id/resolver` (`admin`).

| `resolucion` | tipo válido | Kardex | Cargo | estado |
|---|---|---|---|---|
| `REPONER` | ambos | `SALIDA_SOLICITUD` −cantidad | valor de esa salida | `RESUELTA` |
| `SIN_REPOSICION` | ambos | — | — | `RESUELTA` |
| `ENVIAR_DE_BODEGA` | `NO_LLEGO` | — | `valor` | `RESUELTA` |
| `DEVOLVER_A_STOCK` | `NO_LLEGO` | `REVERSA` +cantidad a `costo_unitario` | — | `RESUELTA` |
| `RECHAZAR` (motivo obligatorio) | ambos | — | `valor` | `RECHAZADA` |

Los movimientos usan `referenciaTipo: 'entrega_incidencias'` (nunca `solicitudes_bodega`: rompería `valorKardex`). `DEVOLVER_A_STOCK` va sin `revierte` porque puede ser parcial; comentar `shortcut:` que el valor devuelto puede diferir en pesos del `valor` por el redondeo del unitario. Auditoría: entidad `entrega_incidencias`, acción `RESOLVER`.

- [ ] **Step 1:** Tests (partiendo de la confirmación con `DIFERENCIAS`; agregar `incidenciaDe(tipo)`):

```js
it.each([
  ['DANADO', 'REPONER', 19, 900, 'RESUELTA'],
  ['DANADO', 'SIN_REPOSICION', 20, 0, 'RESUELTA'],
  ['DANADO', 'RECHAZAR', 20, 900, 'RECHAZADA'],
  ['NO_LLEGO', 'REPONER', 19, 900, 'RESUELTA'],
  ['NO_LLEGO', 'SIN_REPOSICION', 20, 0, 'RESUELTA'],
  ['NO_LLEGO', 'ENVIAR_DE_BODEGA', 20, 900, 'RESUELTA'],
  ['NO_LLEGO', 'DEVOLVER_A_STOCK', 21, 0, 'RESUELTA'],
  ['NO_LLEGO', 'RECHAZAR', 20, 900, 'RECHAZADA']
])('%s + %s: stock %i, cargo %i', async (tipo, resolucion, stock, cargo, estado) => {
  const antes = tabla('listas').length;
  const r = await resolver(incidenciaDe(tipo).id, { resolucion, motivo: 'm' }, ADMIN);
  expect(r.estado).toBe(estado);
  expect(fila('productos', 1).stock).toBe(stock);
  expect(tabla('listas').slice(antes).reduce((a, l) => a + l.total, 0)).toBe(cargo);
});
it('DANADO no admite DEVOLVER_A_STOCK', () => /* rejects { code: 'RESOLUCION_NO_VALIDA', status: 400 } */);
it('RECHAZAR sin motivo', () => /* rejects { code: 'MOTIVO_REQUERIDO' } */);
it('sin stock para reponer: 409 STOCK_INSUFICIENTE y sigue PENDIENTE', () => /* stock = 0 */);
it('dos resoluciones simultáneas: una sola se aplica', () => /* la otra: INCIDENCIA_YA_RESUELTA 409; un solo movimiento */);
it('no crea la lista en un centro cerrado', () => /* CENTRO_CERRADO, sin movimientos */);
```

Escribir el cuerpo de los cinco casos comentados con las aserciones indicadas. El costo de la reposición es el promedio del kardex en el escenario (900).

- [ ] **Step 2:** `npx jest tests/services/bodega/incidencias.test.js` → FAIL.
- [ ] **Step 3:** Implementar. Orden de locks: solicitud → incidencia → producto. Validar estado, tipo, stock y centro antes de escribir.
- [ ] **Step 4:** `npm test` → PASS.
- [ ] **Step 5:** Commit `feat(RF-BOD-13): resolución de incidencias de entrega`.

### Task 5: Cierre de centro, consumo y dashboard

**Files:**
- Modify: `services/centro-costo/cierre.js`, `api/apartado_base/centro_costo/controlador.js` (`cerrar`, hacia la línea 76), `services/analytics/bodega.js`, `services/bodega/dashboard.js`, `Lim_front/src/app/component/centro-costo/ver-centro/ver-centro.component.ts` (hacia la línea 590)
- Test: tests existentes de analytics y dashboard; `tests/services/bodega/cierre-pendientes.test.js`

**Produces:**
- `cerrarCentroCostoAuditado` lanza `AppError('CENTRO_CON_ENTREGAS_PENDIENTES', ..., 409, { en_transito, incidencias })` cuando `datos.estado` es 0.
- `lineasSolicitudes` agrega `cantidad_no_entregada` = suma de incidencias del ítem con `resolucion IS NULL` o en (`SIN_REPOSICION`, `DEVOLVER_A_STOCK`). `armarTop` y `armarConsumo` suman `cantidad_asignada - cantidad_no_entregada`.
- Dashboard: `solicitudes.por_estado.EN_TRANSITO` y `solicitudes.incidencias_pendientes: number`.

- [ ] **Step 1:** Tests: cierre con una solicitud `EN_TRANSITO` → 409 y centro abierto; con incidencia `PENDIENTE` → 409; sin pendientes → cierra; el controlador responde status 409 con `{ ok: false, error }`. Analytics: línea con `cantidad_asignada: 5, cantidad_no_entregada: 2` → `cantidad_entregada` y consumo `3`; sin el campo → `5`. Dashboard: cuenta en tránsito e incidencias.
- [ ] **Step 2:** `npm test` → FAIL en los nuevos.
- [ ] **Step 3:** Implementar. En el controlador legacy, solo para `AppError`: `return res.status(error.status).json(...)`; el resto igual. En `ver-centro`, manejar el error de `cerrarCentro`: mostrar `error.error.error.message` con `alertaErrorMsj` y recargar el centro (el componente ya puso `estado = 0` localmente).
- [ ] **Step 4:** `grep -rn "estado" route routes api --include='*.js' | grep -i centro` para confirmar que no hay otra vía de cierre; si la hay, aplicar la misma guarda. `npm test` → PASS.
- [ ] **Step 5:** Commit `feat(RF-BOD-13): pendientes de entrega en cierre, consumo y dashboard`.

### Task 6: Historial de merma por producto (backend)

**Files:**
- Create: `services/bodega/mermas.js`
- Modify: `api/v1/bodega/entrega-controlador.js`, `routes.js`
- Test: `tests/services/bodega/mermas.test.js`

**Produces:** `mermas.porProducto(productoId): Promise<Array<{ fecha, origen: 'PROVEEDOR'|'ENTREGA', cantidad, motivo, registrado_por, costo, referencia_id, por_resolver }>>`, más reciente primero → `GET /productos/:id/mermas` (`admin`).
- Proveedor: `recepcion_items.cantidad_rechazada > 0`; fecha y autor de `recepciones_compra` (`fecha_recepcion`, `created_by`); `costo = costo_unitario × cantidad_rechazada` (null si no hay); `referencia_id` = orden.
- Entrega: `DANADO` no `RECHAZADA`, y `NO_LLEGO` con `REPONER` o `SIN_REPOSICION`; `por_resolver = estado === 'PENDIENTE'`; `costo = valor`; autor = quien confirmó; `referencia_id` = solicitud.

- [ ] **Step 1:** Test con una fila de cada origen más una `DANADO` rechazada, una `NO_LLEGO` pendiente y una `NO_LLEGO` devuelta a stock: devuelve exactamente las dos primeras y la `DANADO` pendiente con `por_resolver: true`; producto sin merma → `[]`. Reutilizar `services/auditoria/quien` para los nombres.
- [ ] **Step 2:** Correr → FAIL. **Step 3:** implementar. **Step 4:** `npm test` → PASS.
- [ ] **Step 5:** Commit `feat(RF-BOD-13): historial de merma por producto`.

### Task 7: Frontend — estado en tránsito y confirmación

**Files:**
- Create: `Lim_front/src/app/component/entrega-solicitud/confirmar-recepcion.component.{ts,html}`
- Modify: `component/entrega-solicitud/entrega-solicitud.component.{ts,html}` y `.module.ts`, `model/solicitud-bodega.ts`, `model/recepcion-bodega.ts` (`FormatoEntrega.despacho`), `services/recepcion-bodega/recepcion-bodega.service.ts`, `component/solicitudes-bodega/solicitud-detalle/solicitud-detalle.component.{ts,html}`, `component/recepcion-bodega/formato-entrega/formato-entrega.component.html`, `component/historial/historial-formato.ts`

**Produces:**
- `EstadoSolicitud` incluye `'EN_TRANSITO'` (etiqueta `En tránsito`, badge `badge badge-warning`, filtro propio).
- `confirmarRecepcion(id: number, items: LineaConfirmacion[] | null): Observable<RespuestaBodega<SolicitudBodega>>`
- `<app-confirmar-recepcion [solicitud] (confirmada)>`, visible con `acciones.puede_confirmar`.

- [ ] **Step 1:** Modelo, servicio y etiquetas (`EN_TRANSITO` también en el historial; `'ENTREGADA'` sin cambios).
- [ ] **Step 2:** Botón "Entregar": texto del diálogo `La solicitud quedará En tránsito hasta que el supervisor confirme la recepción.`; aviso `Solicitud despachada`; formato disponible en `EN_TRANSITO`.
- [ ] **Step 3:** Componente: botón "Recibí todo" y botón "Hay diferencias" que abre una fila por ítem (Enviado, OK, Dañado, No llegó, Motivo). Enviar deshabilitado si `ok + danado + no_llego !== cantidad_enviada` o falta motivo; confirmación con swal; en celular las filas se apilan con clases de grilla Bootstrap.
- [ ] **Step 4:** Detalle: mostrar fecha de despacho; "Entregada" sigue igual. Formato: etiqueta `Total despachado` cuando `formato.despacho`.
- [ ] **Step 5:** `npx ng build --prod` → sin errores. Commit `feat(RF-BOD-13): confirmar recepción desde el detalle de la solicitud`.

### Task 8: Frontend — resolución, dashboard, historial; verificación y docs

**Files:**
- Modify: componentes de `entrega-solicitud` / `solicitud-detalle`, `model/dashboard-bodega.ts`, `component/bodega-inicio/dashboard-bodega/dashboard-bodega.component.{ts,html}` (**tiene cambios ajenos sin commit: avisar al usuario antes de incluirlo en el commit**), `component/recepcion-bodega/kardex-producto/kardex-producto.component.{ts,html}`, `model/recepcion-bodega.ts`, el servicio
- Docs: `Docs/DECISIONES.md`, tabla de `Docs/requerimientos-limpiecito.md` (también tiene cambios ajenos: avisar), estado del spec

**Produces:** `incidencias(estado)`, `resolverIncidencia(id: number, resolucion: Resolucion, motivo: string)`, `mermas(productoId: number)` en `RecepcionBodegaService`.

- [ ] **Step 1:** En el detalle, tabla de incidencias (producto, tipo, cantidad, motivo, estado); para admin, botón "Resolver" con swal `select` que ofrece solo las resoluciones válidas del tipo, con textos: Reponer · No reponer · Seguía en bodega, enviarlo · Seguía en bodega, devolver a stock · Rechazar reclamo.
- [ ] **Step 2:** Dashboard: contador "En tránsito" y lista de incidencias pendientes con enlace al detalle.
- [ ] **Step 3:** Kardex: sección "Mermas" (Fecha, Origen, Cantidad, Motivo, Registró, Costo; "por resolver"); `referencia()` reconoce `entrega_incidencias` como `Incidencia de entrega N° X`.
- [ ] **Step 4:** `npx ng build --prod` y `npm test` (backend) en verde.
- [ ] **Step 5:** Prueba en navegador (backend y front locales), una por criterio de aceptación del spec, incluida la confirmación a 390 px de ancho como supervisor y una solicitud `ENTREGADA` antigua.
- [ ] **Step 6:** Documentar decisiones y despliegue: **migrar antes de desplegar código**; las solicitudes en `LISTA_ENTREGA` pasan al flujo nuevo; avisar a supervisores que ahora deben confirmar. Anotar que `limpi_back/scripts/reset-datos-anual.js` (sin versionar) debe vaciar `entrega_incidencias` antes que las solicitudes. Commit `docs(RF-BOD-13): merma en entregas`.
