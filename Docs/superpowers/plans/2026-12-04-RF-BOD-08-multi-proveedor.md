# RF-BOD-08 · Varios proveedores por producto — Plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Un producto puede tener varios proveedores (cada uno con su precio), uno preferido, y al generar órdenes se puede cambiar el proveedor propuesto.

**Architecture:** Tabla nueva `producto_proveedores`; `productos.proveedor_id` se mantiene como "preferido". Proveedores de un producto = filas activas de la tabla ∪ el preferido, así los datos escritos solo en la columna siguen funcionando.

**Tech Stack:** Express 4, Sequelize v4, MySQL, jest + supertest, Angular 8 / TS 3.4.

**Spec:** `Docs/superpowers/specs/2026-12-04-producto-entidad-design.md` (fase 1)

## Global Constraints

- Rama `feature/RF-BOD-08-multi-proveedor-aaron` desde `develop`; PR hacia `develop`. Commits `feat(RF-BOD-08): ...` / `db(RF-BOD-08): ...` terminados en `Co-authored-by: Claude Code <noreply@anthropic.com>`.
- Hay cambios sin commitear ajenos (`dashboard-bodega.component.html`, `Docs/02-operacion/reuniones/2026-12-avances.md`, `Lim_front/=`, `scripts/reset-datos-anual.js`): `git add` solo por ruta, nunca `-A`.
- Migración reversible e idempotente; sin `sync`.
- Endpoints bajo `/api/v1/bodega`, `ADMIN_Y_OPERACIONES`, `asyncHandler`, `AppError`, `{ ok, data, meta }`.
- `auditar` dentro de la transacción (entidad `productos`, acción `EDITAR`).
- Precio CLP entero `DECIMAL(14,0)`, ≥ 0 o NULL.
- Orden de locks (D-062): `productos` (id ASC) antes de `proveedores` (id ASC).
- UI según `Docs/GUIA-ESTILO-UI.md`; sin dependencias nuevas; sin `any` nuevo.
- Todos los comandos de backend desde `limpi_back/`.

## Review Focus

1. Se quita un proveedor mientras el diálogo de generar está abierto → 409 con el producto, no se crea ninguna orden (Task 3).
2. Producto con `proveedor_id` pero sin fila en la tabla → ese proveedor vale igual (Task 2).
3. Quitar el preferido habiendo otros → no se promueve ninguno solo; queda sin preferido (Task 2).
4. Precio `0` es un precio válido (no cae a `costo_unitario`); `null` lo borra; negativo o decimal → 400 (Tasks 2 y 3).
5. Volver a agregar un proveedor quitado → reactiva la misma fila, sin error de duplicado (Task 2).

---

### Task 1: Migración y modelo

**Files:**
- Create: `limpi_back/migrations/20261204120000-RF-BOD-08-producto-proveedores.js`
- Create: `limpi_back/modelos/sistema_bodega/Producto_proveedor.js`
- Test: `limpi_back/tests/migraciones/producto-proveedores.test.js`

**Interfaces:**
- Produces: tabla/modelo `producto_proveedores` { id, producto_id, proveedor_id, codigo_proveedor STRING(60) NULL, precio DECIMAL(14,0) NULL, activo TINYINT(1) NOT NULL DEFAULT 1, created_at, updated_at } (timestamps como `Proveedor.js`).

- [ ] **Step 1:** `git checkout -b feature/RF-BOD-08-multi-proveedor-aaron`
- [ ] **Step 2: Test que falla** (mock de `queryInterface` como `tests/migraciones/stock-minimo.test.js`, con `showAllTables`, `createTable`, `addIndex`, `dropTable`, `sequelize.query`):
  - `up crea la tabla con índice único (producto_id, proveedor_id)`: `createTable` llamado con `'producto_proveedores'`; `addIndex` con `['producto_id','proveedor_id']` y `{ unique: true, name: 'uq_producto_proveedores' }`.
  - `up rellena desde productos.proveedor_id sin duplicar`: alguna query matchea `/INSERT INTO producto_proveedores[\s\S]*proveedor_id IS NOT NULL[\s\S]*pp\.id IS NULL/`.
  - `up es idempotente`: con la tabla en `showAllTables`, `createTable` no se llama y el backfill sí.
  - `down aborta si hay datos que no se pueden reconstruir`: query de conteo devuelve 2 → rechaza `/reversión abortada: 2/`, `dropTable` no llamado.
  - `down borra la tabla si el conteo es 0`.
- [ ] **Step 3:** `npm test -- tests/migraciones/producto-proveedores.test.js` → FAIL (módulo no existe).
- [ ] **Step 4: Implementar.** FKs a `productos.id` y `proveedores.id` con `ON DELETE CASCADE` (es una relación; el historial vive en órdenes y recepciones, y así los scripts que borran datos de prueba no fallan). Índice extra en `proveedor_id`. Backfill con `precio` NULL. `down` cuenta como irrecuperable: `precio IS NOT NULL OR codigo_proveedor IS NOT NULL OR (activo = 1 AND NOT (p.proveedor_id <=> pp.proveedor_id))`. Si `productos.id` no es `int`, abortar en `up` (ver `tipoColumna` en la migración `20261102151757`).
- [ ] **Step 5:** test → PASS. Luego en BD local: `npm run db:migrate && npm run db:migrate:undo && npm run db:migrate` sin errores, y `mysql -u root aseolimp_minda_oficial09 -e "SELECT (SELECT COUNT(*) FROM producto_proveedores) a, (SELECT COUNT(*) FROM productos WHERE proveedor_id IS NOT NULL) b"` → `a = b`.
- [ ] **Step 6:** Commit `db(RF-BOD-08): tabla producto_proveedores con relleno desde el proveedor actual`.

### Task 2: Servicio y endpoints de proveedores del producto

**Files:**
- Modify: `limpi_back/services/bodega/proveedorProducto.js`, `services/bodega/productos.js` (`listar`), `services/bodega/ordenesCompra.js` (`validarProductosConProveedor`)
- Modify: `limpi_back/api/v1/bodega/productos-controlador.js`, `api/v1/bodega/routes.js`
- Test: `tests/services/bodega/proveedorProducto.test.js`, `tests/services/bodega/ordenesCompra.test.js`, `tests/api/bodega.v1.test.js`

**Interfaces:**
- Consumes: modelo `Producto_proveedor` (Task 1).
- Produces:
  - `proveedoresDeProductos(productos: {id, proveedor_id}[], opciones?: {transaction, lock}): Promise<{[productoId]: {proveedor_id: number, precio: number|null}[]}>` — activas ∪ preferido, sin repetir.
  - `guardarProveedorDeProducto(productoId, proveedorId, datos: {precio?, codigo_proveedor?, preferido?}, contexto): Promise<producto>`
  - `quitarProveedorDeProducto(productoId, proveedorId, contexto): Promise<producto>`
  - HTTP: `GET /productos/:id/proveedores` → `[{proveedor_id, nombre, activo, precio, codigo_proveedor, preferido}]`; `PUT /productos/:id/proveedores/:proveedorId` (body = `datos`); `DELETE /productos/:id/proveedores/:proveedorId`.
  - `GET /productos` agrega a cada producto `proveedores: {proveedor_id, precio}[]`.

- [ ] **Step 1: Tests que fallan** en `proveedorProducto.test.js` (mockear `Producto_proveedor` con `findOne`, `findAll`, `create`):
  - `incluye el preferido aunque no tenga fila`: producto `{id:10, proveedor_id:5}`, `findAll` → `[]` ⇒ `{10: [{proveedor_id:5, precio:null}]}`.
  - `el primer proveedor queda como preferido`: preferido `null`, guardar 5 sin `preferido` ⇒ `producto.update({proveedor_id:5})`.
  - `agregar un segundo no cambia el preferido`: preferido 5, guardar 6 ⇒ `create` con `{producto_id:10, proveedor_id:6}`, `update` del producto no llamado.
  - `preferido: true cambia el preferido y conserva el anterior`: preferido 5 sin fila, guardar 6 ⇒ queda fila para 5 y 6, preferido 6.
  - `re-agregar reactiva la fila`: `findOne` → `{activo:0}` ⇒ `update({activo:1, ...})`, `create` no llamado.
  - `precio 0 se guarda; null borra; -1 y 10.5 → CAMPO_INVALIDO 400`.
  - `proveedor inactivo → PROVEEDOR_INACTIVO 409` al agregar; quitar un inactivo sí se permite.
  - `quitar el preferido deja proveedor_id null sin promover otro`; fila queda `activo: 0` (se crea con `activo: 0` si no existía).
  - `asignarProveedor(10, 6)` con preferido 5 ⇒ preferido 6 y 5 sigue activo; `asignarProveedor(10, null)` ⇒ equivale a quitar el preferido.
  - Actualizar el test de `listarProductosDeProveedor`: `where` es `{ [Op.or]: [{ proveedor_id: 5 }, { id: [ids de filas activas] }] }`, igual en `count`.
- [ ] **Step 2:** En `ordenesCompra.test.js` (mockear el modelo, `findAll` → `[]` por defecto): `acepta un proveedor alternativo activo`: producto con preferido 7, fila activa `{proveedor_id: 8}`, orden de proveedor 8 ⇒ `crear` no lanza.
- [ ] **Step 3:** `npm test -- proveedorProducto ordenesCompra` → FAIL en los nuevos.
- [ ] **Step 4: Implementar.** Toda escritura: transacción, `Producto.findById` con `LOCK.UPDATE` primero. `asignarProveedor` conserva firma, validaciones y "sin cambios = sin auditoría". Auditoría: `antes`/`despues` con `{ proveedor_id, proveedor: { proveedor_id, precio, codigo_proveedor, activo } }` (en `asignarProveedor` mantener `{ proveedor_id }` que ya esperan los tests). `codigo_proveedor` máx. 60. `validarProductosConProveedor` usa `proveedoresDeProductos`. `listar` adjunta `proveedores`. Rutas junto a la `PATCH` existente.
- [ ] **Step 5:** En `tests/api/bodega.v1.test.js`: mock del modelo nuevo; casos `PUT` 200 con `{ok:true}`, `PUT` precio -1 → 400, `DELETE` 200, rol Supervisor → 403.
- [ ] **Step 6:** `npm test` completo → todo PASS (si otra suite falla por el modelo sin mock, agregar el mock; no cambiar aserciones).
- [ ] **Step 7:** Commit `feat(RF-BOD-08): varios proveedores por producto con preferido`.

### Task 3: Lista de compra y generación con proveedor elegido

**Files:**
- Modify: `limpi_back/services/bodega/cruceStock.js` (`listaCompra`, `generarDesdeLista`), `api/v1/bodega/cruce-controlador.js`
- Test: `tests/services/bodega/cruceStock.test.js`, `tests/api/bodega-cruce.v1.test.js`

**Interfaces:**
- Consumes: `proveedoresDeProductos` (Task 2).
- Produces:
  - Cada fila de `GET /lista-compra` agrega `proveedores: {proveedor_id, nombre, activo: boolean, precio}[]`; `costo_unitario` = precio del proveedor de la fila, o `productos.costo_unitario` si ese precio es null.
  - `listaCompra({ agrupar, asignaciones?: {[productoId]: proveedorId} }, transaction)`.
  - `generarDesdeLista({ usuario, ip, asignaciones? })`; `POST /ordenes-compra/desde-lista` body `{ asignaciones? }`.

- [ ] **Step 1: Tests que fallan** (mock del modelo; `Proveedor.findAll.mockResolvedValue([])` en `beforeEach`):
  - `asignaciones mueve el producto al proveedor elegido y usa su precio`: preferido 7, fila `{proveedor_id:8, precio:1500}`, `asignaciones {1: 8}` ⇒ `creadas[0].proveedor_id === 8`, item `costo_unitario: 1500`.
  - `precio 0 no cae a costo_unitario` ⇒ item `costo_unitario: 0`. Cambiar en `generarDesdeLista` el `p.costo_unitario || null` actual, que convierte 0 en null.
  - `asignar un proveedor que el producto ya no tiene → PRODUCTO_SIN_PROVEEDOR 409` y `Orden_compra.create` no llamado.
  - `asignación de un producto que no está en la lista se ignora`.
  - `sin asignaciones se comporta como hoy` ya lo cubren los tests existentes: no tocar sus aserciones.
  - API: `asignaciones: [1]`, `{a: 2}` o `{1: "x"}` → 400 `CAMPO_INVALIDO`.
- [ ] **Step 2:** `npm test -- cruceStock bodega-cruce` → FAIL en los nuevos.
- [ ] **Step 3: Implementar.** La validación y el reemplazo de `proveedor_id` van dentro de `listaCompra`, antes de agrupar; así las dos llamadas de `generarDesdeLista` (previa y posterior a los locks) bloquean también los proveedores elegidos y revalidan. La validación de forma del body va en el controlador.
- [ ] **Step 4:** `npm test` completo → PASS (incluye `cruceStock.concurrencia` y `dashboard`).
- [ ] **Step 5:** Commit `feat(RF-BOD-08): elegir proveedor al generar órdenes desde la lista de compra`.

### Task 4: Pantallas

**Files** (bajo `Lim_front/src/app/`):
- Modify: `model/recepcion-bodega.ts`, `services/recepcion-bodega/recepcion-bodega.service.ts`
- Modify: `component/recepcion-bodega/productos-proveedor/productos-proveedor.ts`, `orden-compra-nueva/orden-compra-nueva.component.ts`, `ordenes-compra-lista/ordenes-compra-lista.component.ts`, `recepcion-bodega.module.ts`
- Create: `component/recepcion-bodega/generar-ordenes/generar-ordenes-dialogo.component.ts`

**Interfaces:**
- Consumes: endpoints de Tasks 2 y 3.
- Produces: `ProductoOc.proveedores: ProveedorDeProducto[]` (`{ proveedor_id: number, precio: number | null }`); `FilaListaCompra`; servicio `listaCompra()`, `generarOrdenes(asignaciones: { [productoId: number]: number })`, `guardarProveedorProducto(productoId, proveedorId, datos: { precio?: number | null, preferido?: boolean })`, `quitarProveedorProducto(productoId, proveedorId)`.

- [ ] **Step 1:** Modelo y servicio. Borrar `asignarProveedorProducto` si `grep -rn asignarProveedorProducto src` no muestra usos.
- [ ] **Step 2: Diálogo de proveedor** (usar el servicio): asignados = `proveedores` contiene `data.id`; candidatos = el resto, sin el texto "(cambia de proveedor)" ni confirmación al agregar. Columnas: Producto, Stock, Precio (input numérico, guarda al cambiar; vacío = null), Preferido (badge, o botón "Marcar preferido"), Acción (quitar). Texto de ayuda: "Un producto puede tener varios proveedores. «Generar Órdenes» propone el preferido y permite cambiarlo." Aviso al quitar un preferido: "Quedará sin proveedor preferido". Tras cada cambio, recargar la lista. Inputs con `aria-label`.
- [ ] **Step 3: OC manual:** `productosProveedor` filtra por `p.proveedores.some(...)`; `elegirProducto` precarga el precio de ese proveedor y, si es null, `costo_unitario` (0 es válido).
- [ ] **Step 4: Generar órdenes:** `generar()` pide `listaCompra()`. Si ninguna fila tiene un proveedor activo distinto del preferido → generar directo como hoy. Si hay → abrir `GenerarOrdenesDialogoComponent` (tabla Producto, Cantidad, Proveedor `select` con preferido preseleccionado, "Sin proveedor" si no tiene, y precio junto al nombre); cierra con `asignaciones` solo de las filas cambiadas, o `undefined` al cancelar. El botón "Generar Órdenes" queda deshabilitado mientras carga. Registrar en `declarations` y `entryComponents`.
- [ ] **Step 5:** `npx tsc -p src/tsconfig.app.json --noEmit` sin errores; `NODE_OPTIONS=--openssl-legacy-provider npx ng build --prod` termina bien; `npx ng lint` sin errores nuevos.
- [ ] **Step 6: Prueba en navegador** (`npm run dev` + `ng serve`): agregar 2.º proveedor con precio → preferido no cambia · generar órdenes eligiendo el no preferido → OC con su precio · OC manual con el proveedor alternativo · quitar proveedor · como Supervisor no aparece nada de esto.
- [ ] **Step 7:** Commit `feat(RF-BOD-08): pantallas para varios proveedores por producto`.

### Task 5: Documentación y PR

**Files:** `Docs/requerimientos-limpiecito.md`, `Docs/DECISIONES.md`, `Docs/bodega-solicitudes.md` (contrato API), el spec y este plan.

- [ ] **Step 1:** Spec: sección y fila RF-BOD-08 (y RF-BOD-09..12 como pendientes). DECISIONES (siguiente número libre): columna como preferido; unión tabla ∪ preferido; sin promoción automática; `ON DELETE CASCADE`; precio por proveedor manda sobre `costo_unitario` en la lista de compra. Contrato: los 3 endpoints y `asignaciones`.
- [ ] **Step 2:** `npm test` (backend) y `ng build --prod` una última vez; registrar salida.
- [ ] **Step 3:** Commit `docs(RF-BOD-08): requerimiento, decisiones y contrato`.
- [ ] **Step 4:** Preguntar antes de `git push` y de `gh pr create --base develop` (termina en `Generado mediante Claude Code`). Nota en el PR: correr la migración antes de desplegar.
