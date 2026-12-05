# RF-BOD-10 Stock por talla — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Productos y EPP con tallas: una fila por artículo en el listado, cada talla con su stock y precio.

**Architecture:** Tabla `producto_modelos` (artículo). Cada talla sigue siendo una fila de `productos` con `modelo_id` y `talla`, y nombre `<artículo> - <talla>`, así el circuito de bodega no cambia. El front agrupa la lista legacy que ya carga y usa endpoints v1 nuevos para escribir.

**Tech Stack:** Express 4, Sequelize v4, MySQL, Jest (mocks); Angular 8, Angular Material, Bootstrap 4.

**Spec:** `Docs/superpowers/specs/2026-12-04-RF-BOD-10-tallas-design.md`

## Global Constraints

- Rama `feature/RF-BOD-10-tallas-aaron` desde `origin/develop`, en worktree. Nunca commit en `develop`/`main`. Sin push ni PR hasta que el usuario lo pida.
- `git add` por ruta explícita. No tocar los cambios sin commit del checkout principal.
- Commits `tipo(RF-BOD-10): ...` (`db` para la migración), terminan en `Co-authored-by: Claude Code <noreply@anthropic.com>`.
- Esquema solo por migración reversible e idempotente. No editar migraciones ya integradas.
- `/api/v1/bodega`, `asyncHandler`, `AppError`, `auditar` dentro de la transacción, `{ ok, data, meta }`.
- Precio CLP entero >= 0; stock entero >= 0; talla 1–30 caracteres; máximo 50 tallas por solicitud; nombre compuesto <= 255.
- UI según `Docs/GUIA-ESTILO-UI.md`: sin hex, fuentes ni estilos inline nuevos; fila vacía `Sin registros`; paginación `slice` + `ngb-pagination`.
- TS: tipo de retorno explícito, sin `any` nuevo. `npm` solamente.
- Comandos: `npx` falla por el `:` de la ruta. Backend: `npm --prefix limpi_back test -- <ruta>`. Front (dentro de `Lim_front`): `node node_modules/typescript/bin/tsc -p src/tsconfig.app.json --noEmit`.
- La suite backend tiene 404 intermitentes preexistentes: repetir una vez antes de investigar.

## Review Focus

1. Talla repetida con otra mayúscula o espacios (`l` y `L `): 400, no se crea nada (Task 2).
2. El nombre compuesto choca con un producto existente: no se crea ninguna talla (Task 2).
3. Al agrupar, un nombre nuevo igual al actual de otro producto seleccionado no es conflicto (Task 3).
4. Renombrar el artículo renombra también las tallas inactivas; si una choca, no cambia ninguna (Task 3).
5. Si falla la carga de artículos, ningún producto desaparece del listado (Task 5).

---

### Task 1: Migración y modelos

**Files:**
- Create: `limpi_back/migrations/20261204140000-RF-BOD-10-producto-modelos.js`
- Create: `limpi_back/modelos/sistema_bodega/Producto_modelo.js`
- Modify: `limpi_back/modelos/sistema_base/Producto.js`, `limpi_back/services/auditoria/hooks.js` (agregar `'producto_modelos'` a `TABLAS_AUDITORIA_MANUAL`)
- Test: `limpi_back/tests/migraciones/producto-modelos.test.js`

**Interfaces:**
- Produces: modelo `Producto_modelo` (`id, nombre, descripcion, categoria`, `created_at`, `updated_at`); `Producto.modelo_id: number|null`, `Producto.talla: string|null`.

- [ ] **Step 1: Test que falla.** Mismo estilo que `tests/migraciones/producto-proveedores.test.js` (queryInterface simulado). Casos:
  - `up` crea `producto_modelos` con opciones `{ engine: 'InnoDB', charset: 'utf8mb4', collate: 'utf8mb4_unicode_ci' }` (la misma collation de `productos`) y agrega `productos.modelo_id` (INTEGER, null, referencia `producto_modelos.id`, `onDelete: 'SET NULL'`) y `productos.talla` (STRING(30), null).
  - `up` idempotente: con tabla y columnas existentes no llama `createTable` ni `addColumn`.
  - `down` con `COUNT(*) ... modelo_id IS NOT NULL` = 2 rechaza con `/reversión abortada: 2/` y no borra nada.
  - `down` con 0 quita `modelo_id`, `talla` y la tabla, en ese orden.
- [ ] **Step 2:** `npm --prefix limpi_back test -- tests/migraciones/producto-modelos.test.js` → FAIL `Cannot find module`.
- [ ] **Step 3:** Escribir migración (patrón `describeTable` de `20261128120000-RF-BOD-01-categoria-producto.js`) y modelos (patrón `Producto_proveedor.js`).
- [ ] **Step 4:** Repetir el comando → PASS.
- [ ] **Step 5:** En `limpi_back`: `node node_modules/sequelize-cli/lib/sequelize db:migrate`, `db:migrate:undo`, `db:migrate` → sin errores. `mysql -u root aseolimp_minda_oficial09 -e "SHOW CREATE TABLE producto_modelos"` → InnoDB, `utf8mb4_unicode_ci`.
- [ ] **Step 6:** Copiar al worktree este plan y el spec (están sin seguimiento en el checkout principal). Commit `db(RF-BOD-10): tabla producto_modelos y talla en productos`, incluyendo ambos.

### Task 2: Servicio — listar, ver, crear y agregar talla

**Files:**
- Create: `limpi_back/services/bodega/productoModelos.js`
- Modify: `limpi_back/services/bodega/productos.js` (exportar `entero`, `texto`, `categoria`; agregar largo `talla: 30`), `limpi_back/services/bodega/proveedorProducto.js` (exportar `obtenerProveedorActivoOFallar`)
- Test: `limpi_back/tests/services/bodega/productoModelos.test.js`

**Interfaces:**
- Produces:
  - `nombreTalla(nombreModelo: string, talla: string): string` → `nombreModelo + ' - ' + talla`; > 255 → `AppError CAMPO_INVALIDO`.
  - `listar(): Promise<{id,nombre,descripcion,categoria}[]>`
  - `obtener(id): Promise<{id,nombre,descripcion,categoria,tallas: object[]}>` — tallas con `estado != 2`, orden `id ASC`; 404 `MODELO_NO_EXISTE`.
  - `crear(body, ctx)` — body `{nombre, descripcion?, categoria, proveedor_id?, tallas:[{talla, stock?, precio}]}`; devuelve lo mismo que `obtener`.
  - `agregarTalla(id, body, ctx)` — body `{talla, stock?, precio, proveedor_id?}`; devuelve el producto plano.
  - `ctx` = `{ usuario: {id, contexto}, ip }`.

**Reglas:**
- `categoria` obligatoria en `crear`. Producto de cada talla: `descripcion`, `categoria`, `estado: 1`, `stock` (defecto 0), `precio`, `modelo_id`, `talla`, `proveedor_id`.
- Con `proveedor_id`: validar con `obtenerProveedorActivoOFallar` y crear la fila `producto_proveedores` por talla en la misma transacción.
- Nombres, **antes de crear nada**: (a) ningún producto con `estado != 2` y nombre en los compuestos → 409 `PRODUCTO_DUPLICADO`; (b) ningún producto no borrado llamado igual que el artículo, ni otro artículo con ese nombre que tenga tallas no borradas → 409 `MODELO_DUPLICADO`.
- `agregarTalla` bloquea el artículo (`lock: t.LOCK.UPDATE`).
- Auditoría: `producto_modelos` `CREAR` una vez; `productos` `CREAR` por cada talla.

- [ ] **Step 1: Tests que fallan.** Mockear db, `Producto`, `Producto_modelo`, `Producto_proveedor`, `Proveedor`, `auditar` como en `proveedorProducto.test.js`, con tablas en memoria. Casos y aserciones:
  - crear 2 tallas `42`/`43` stock 3/5 precio 100/120 → dos `Producto.create` con nombres `Zapato - 42`, `Zapato - 43`, mismo `modelo_id`, stock y precio propios; 3 llamadas a `auditar`, todas con `transaction`.
  - `tallas: []` y 51 tallas → 400 `CAMPO_INVALIDO`.
  - tallas `l` y `L ` → 400 `TALLA_DUPLICADA`; `Producto_modelo.create` no llamado.
  - ya existe `Zapato - 43` → 409 `PRODUCTO_DUPLICADO`; ningún `create`.
  - ya existe producto suelto `Zapato` → 409 `MODELO_DUPLICADO`.
  - precio `-1`, `1.5` o ausente, stock `-1`, talla vacía o de 31 caracteres → 400.
  - `proveedor_id: 7` → cada producto con `proveedor_id: 7` y 2 filas en `producto_proveedores`; proveedor inactivo → 409 sin crear.
  - `agregarTalla` con talla ya existente en el artículo → 409; artículo inexistente → 404 `MODELO_NO_EXISTE`.
  - `obtener` no incluye tallas con `estado` 2.
- [ ] **Step 2:** `npm --prefix limpi_back test -- tests/services/bodega/productoModelos.test.js` → FAIL `Cannot find module`.
- [ ] **Step 3:** Implementar.
- [ ] **Step 4:** Mismo comando → PASS; además `-- tests/services/bodega` → PASS.
- [ ] **Step 5:** Commit `feat(RF-BOD-10): artículos con tallas`.

### Task 3: Servicio — agrupar, quitar del grupo, editar artículo

**Files:**
- Modify: `limpi_back/services/bodega/productoModelos.js`, `limpi_back/services/bodega/productos.js` (`editar`)
- Test: `tests/services/bodega/productoModelos.test.js`, `tests/services/bodega/productos-talla.test.js` (nuevo)

**Interfaces:**
- Produces:
  - `agrupar(body, ctx)` — `{nombre, descripcion?, productos:[{producto_id, talla}]}` (1–50); devuelve como `obtener`.
  - `editar(id, body, ctx)` — `{nombre?, descripcion?, categoria?}`; propaga lo enviado a las tallas no borradas (nombre recompuesto).
  - `quitarTalla(id, productoId, ctx)` — `modelo_id = null`, `talla = null`; nombre, stock y precio intactos.

**Reglas:**
- `agrupar`: bloquear productos en orden `id ASC`. Errores: inexistente o borrado → 404 `PRODUCTO_NO_EXISTE`; con `modelo_id` → 409 `PRODUCTO_YA_AGRUPADO`; categorías distintas → 409 `CATEGORIA_DISTINTA`; id o talla repetidos → 400. El artículo toma la categoría de los productos. La verificación de nombres excluye los ids seleccionados.
- `editar` y `quitarTalla` bloquean primero el artículo y luego sus productos en `id ASC`. `quitarTalla` de un producto de otro artículo → 404.
- `productos.editar` (v1): si el producto tiene `modelo_id` y `nombre` o `categoria` cambian → 409 `NOMBRE_DE_TALLA`. Precio y descripción se pueden editar.
- Auditoría `EDITAR` con antes y después en cada producto tocado y en el artículo.

- [ ] **Step 1: Tests que fallan.**
  - agrupar dos productos con stock 3 y 5 → conservan id y stock; nombres `Zapato - 42`/`Zapato - 43`.
  - A se llama `Zapato - 43`, B `Zapato viejo`; A→talla 42, B→talla 43 → sin error.
  - mezcla INSUMO y EPP → 409 `CATEGORIA_DISTINTA`, ningún `update`.
  - `editar(1, {nombre: 'Bototo'})` con una talla activa y una inactiva → ambas renombradas.
  - el nombre nuevo de una choca con otro producto → 409, ningún `update`.
  - `quitarTalla` deja `modelo_id`/`talla` en null y el nombre igual.
  - `productos.editar` de una talla: `{nombre:'X'}` → 409 `NOMBRE_DE_TALLA`; `{precio: 200}` → actualiza.
- [ ] **Step 2:** `npm --prefix limpi_back test -- tests/services/bodega/productoModelos.test.js tests/services/bodega/productos-talla.test.js` → FAIL.
- [ ] **Step 3:** Implementar.
- [ ] **Step 4:** Mismo comando → PASS.
- [ ] **Step 5:** Commit `feat(RF-BOD-10): agrupar productos existentes como tallas`.

### Task 4: Rutas

**Files:**
- Create: `limpi_back/api/v1/bodega/producto-modelos-controlador.js`
- Modify: `limpi_back/api/v1/bodega/routes.js`, `Docs/API_V1.md`
- Test: `limpi_back/tests/api/producto-modelos.v1.test.js`

**Interfaces:**
- Produces (prefijo `/api/v1/bodega/producto-modelos`):

| Método y ruta | Acceso | Servicio |
|---|---|---|
| `GET /` | `[autenticar]` | `listar` |
| `GET /:id` | `[autenticar]` | `obtener` |
| `POST /` (201) | `ADMIN_Y_OPERACIONES` | `crear` |
| `POST /agrupar` (201) | `ADMIN_Y_OPERACIONES` | `agrupar` |
| `PATCH /:id` | `ADMIN_Y_OPERACIONES` | `editar` |
| `POST /:id/tallas` (201) | `ADMIN_Y_OPERACIONES` | `agregarTalla` |
| `DELETE /:id/tallas/:productoId` | `ADMIN_Y_OPERACIONES` | `quitarTalla` |

- Controlador: carga diferida del servicio y `parsearId`/`ctx` de `productos-crud-controlador.js`.

- [ ] **Step 1: Test que falla.** Copiar el arnés de permisos de `tests/api/arq01-regresion-bodega-web.test.js` (bloque `RUTAS`): sin token → 401 en las 7; con rol Supervisor → 403 en las 5 de escritura; con Administrador, `GET /abc` → 400 `CAMPO_INVALIDO`.
- [ ] **Step 2:** `npm --prefix limpi_back test -- tests/api/producto-modelos.v1.test.js` → FAIL (404).
- [ ] **Step 3:** Implementar y documentar en `Docs/API_V1.md` (cuerpos y códigos de error de Tasks 2–3).
- [ ] **Step 4:** Mismo comando → PASS; `npm --prefix limpi_back test` completo → PASS.
- [ ] **Step 5:** Commit `feat(RF-BOD-10): endpoints de artículos con tallas`.

### Task 5: Front — modelo, servicio y agrupación

**Files:**
- Create: `Lim_front/src/app/model/producto-modelo.ts`, `Lim_front/src/app/services/producto/producto-modelo.service.ts`, `Lim_front/src/app/component/bodega/producto/agrupar-productos.ts`, `agrupar-productos.spec.ts`

**Interfaces:**
- Produces:
  - `ProductoModelo {id: number; nombre: string; descripcion: string; categoria: string; tallas?: ProductoTalla[]}`
  - `ProductoTalla {id: number; nombre: string; descripcion: string; categoria: string; stock: number; precio: number; estado: number; modelo_id: number | null; talla: string | null; proveedor_id: number | null}`
  - `FilaProducto {modelo: ProductoModelo | null; producto: ProductoTalla; tallas: ProductoTalla[]; nombre: string; descripcion: string; categoria: string; stock: number; precioMin: number; precioMax: number}`
  - `agruparProductos(lista: ProductoTalla[], modelos: ProductoModelo[]): FilaProducto[]` — respeta el orden de llegada (el artículo va donde aparece su primera talla); producto sin `modelo_id` o con un artículo desconocido queda como fila suelta (`modelo: null`); `producto` es la primera fila.
  - `filtrarFilas(filas: FilaProducto[], texto: string, categoria: string): FilaProducto[]` — una fila pasa si alguna de sus tallas pasa `filtrarProductos`; los totales no cambian con la búsqueda.
  - `ProductoModeloService`: `listar()`, `obtener(id)`, `crear(datos)`, `agrupar(datos)`, `editar(id, datos)`, `agregarTalla(id, datos)`, `quitarTalla(id, productoId)`, `editarPrecio(productoId, precio)` (`PUT /bodega/productos/:id`), todos `Observable<RespuestaBodega<...>>` con cabecera `x-access-token` como en `recepcion-bodega.service.ts`.

- [ ] **Step 1: Spec** `agrupar-productos.spec.ts`: dos tallas (stock 3 y 5, precio 100 y 120) + un suelto → 2 filas, `stock 8`, `precioMin 100`, `precioMax 120`; `modelos = []` → 3 filas, ninguna perdida; buscar `43` devuelve el artículo con `stock 8`; filtro `EPP` excluye un artículo INSUMO.
- [ ] **Step 2:** Implementar.
- [ ] **Step 3:** Verificar sin Karma: compilar `agrupar-productos.ts` y `filtrar-productos.ts` con `node node_modules/typescript/bin/tsc --outDir <scratchpad>/agrupar --module commonjs --target es2017 <ambos>` y correr un script `assert` con los 4 casos → sin errores. Luego `tsc -p src/tsconfig.app.json --noEmit` → sin salida.
- [ ] **Step 4:** Commit `feat(RF-BOD-10): agrupación de tallas en el front`.

### Task 6: Front — listado agrupado y crear con tallas

**Files:**
- Modify: `Lim_front/src/app/component/bodega/producto/producto.component.{ts,html}`

**Interfaces:**
- Consumes: Task 5.
- Produces: getters `activosFiltrados`/`inactivosFiltrados: FilaProducto[]`; `puedeGestionarTallas: boolean` (`usuario.role.nombre` es `Administrador` u `Operaciones`).

- [ ] **Step 1:** Cargar `listar()` en `ngOnInit` (si falla, `[]`). Ambas pestañas pintan filas. Fila suelta: igual que hoy. Fila de artículo: nombre + `N tallas`, precio `min – max` (uno solo si son iguales), stock total, y como única acción "Ver tallas" (`routerLink="/bodega/producto/modelo/{{id}}"`, requiere `RouterModule`, ya importado).
- [ ] **Step 2:** En "Crear", `mat-checkbox` "Tiene tallas o tamaños" (solo si `puedeGestionarTallas`; `MaterialModule` ya exporta `MatCheckboxModule`). Marcado: se ocultan Stock y Precio y aparece una tabla de filas (talla, stock, precio, quitar) con "Agregar talla"; la fila nueva copia el precio de la anterior. Parte con una fila.
- [ ] **Step 3:** Con tallas, enviar `ProductoModeloService.crear` (quitando comas de cleave, números enteros); en error mostrar `error.error.error.message` con `alertaService.alertaErrorMsj` y dejar el modal abierto con lo escrito. Botón deshabilitado mientras envía (evita doble alta). Sin tallas: camino actual sin cambios.
- [ ] **Step 4:** `tsc` sin salida y `NODE_OPTIONS="--openssl-legacy-provider --max-old-space-size=8192" node node_modules/@angular/cli/bin/ng build --prod` → OK.
- [ ] **Step 5:** Commit `feat(RF-BOD-10): listado por artículo y alta con tallas`.

### Task 7: Front — detalle de tallas

**Files:**
- Create: `Lim_front/src/app/component/bodega/modelo-detalle/modelo-detalle.component.{ts,html}`
- Modify: `bodega.routing.ts` (`bodega/producto/modelo/:id`; hereda el control de menú de `bodega/producto`), `bodega.module.ts`

**Interfaces:**
- Consumes: Task 5; `ProductoService.eliminarProducto/activarProducto/borrarProducto`; `app-historial`.

- [ ] **Step 1:** Card con nombre, descripción, categoría y botón "Volver". Tabla: Talla, Stock, Precio, Estado, Acciones (historial, editar precio, desactivar/activar, borrar solo inactivas, quitar del grupo, kardex solo para `puedeGestionarTallas`). Paginación y fila `Sin registros`.
- [ ] **Step 2:** Acciones de gestión solo si `puedeGestionarTallas`: "Agregar talla" (talla, stock, precio, proveedor opcional), "Editar artículo" (nombre, descripción, categoría; avisa que renombra todas las tallas), editar precio, quitar del grupo con confirmación swal. Desactivar/activar/borrar: misma regla de hoy (oculto a `APOYO_LVL_1`). Errores del backend visibles; recargar tras cada acción.
- [ ] **Step 3:** `tsc` y `ng build --prod` → OK.
- [ ] **Step 4:** Commit `feat(RF-BOD-10): detalle de tallas`.

### Task 8: Front — agrupar productos existentes

**Files:**
- Create: `Lim_front/src/app/component/bodega/agrupar-tallas/agrupar-tallas.component.{ts,html}`
- Modify: `producto.component.html` (botón "Agrupar como tallas", solo `puedeGestionarTallas`), `bodega.module.ts`

**Interfaces:**
- Produces: `<app-agrupar-tallas [productos]="productos" (agrupado)="...">`; `productos` = activos sin `modelo_id`.

- [ ] **Step 1:** Modal: nombre del artículo, buscador (`filtrarProductos`), lista con `mat-checkbox`; cada seleccionado pide su talla. Al confirmar, swal que muestra `nombre actual → nombre nuevo` de cada uno antes de enviar.
- [ ] **Step 2:** Al agrupar: cerrar, limpiar y recargar productos y artículos. Error: mostrar mensaje y conservar la selección.
- [ ] **Step 3:** `tsc` y `ng build --prod` → OK.
- [ ] **Step 4:** Commit `feat(RF-BOD-10): agrupar productos existentes`.

### Task 9: Documentación y verificación final

**Files:**
- Modify: `Docs/requerimientos-limpiecito.md` (RF-BOD-10: dependencia `BOD-08`, estado y criterios de aceptación tomados del spec), `Docs/DECISIONES.md` (D-195 en adelante), `CHANGELOG.md`

`Docs/DECISIONES.md` y `Docs/API_V1.md` (Task 4) están ignorados por git: se editan en el checkout principal y no van en commits.

- [ ] **Step 1:** Actualizar `requerimientos-limpiecito.md` y `CHANGELOG.md` en el worktree. El checkout principal tiene cambios sin commit en ambos: no copiarlos ni tocarlos.
- [ ] **Step 2:** `npm --prefix limpi_back test` → PASS; `tsc`; `ng build --prod`.
- [ ] **Step 3:** Navegador (backend y front del worktree, BD local, datos de prueba): crear "Zapato prueba" 42/43; verlo como una fila; abrir detalle; agregar 44; renombrar artículo; agrupar dos productos de prueba; comprobar que una solicitud muestra el nombre con talla. Borrar lógicamente lo creado.
- [ ] **Step 4:** Commit `docs(RF-BOD-10): estado y criterios`.

**Antes de desplegar:** ejecutar `db:migrate` (el modelo `Producto` selecciona las columnas nuevas; sin migración fallan los listados).
