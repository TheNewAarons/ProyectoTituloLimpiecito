# Producto / EPP como entidad propia (ficha, proveedores, tallas, documentos, entregas)

## Contexto
Hoy `productos` es una fila de lista: un solo `proveedor_id`, EPP es solo `categoria`, no hay talla ni registro de quién recibió un EPP. El historial existe pero disperso (kardex, órdenes, recepciones, solicitudes, auditoría). Objetivo: más control, cada producto/EPP con su detalle propio.

**Decidido contigo:** proveedor preferido editable al generar órdenes · extras: comparar precios, datos del producto, documentos y vencimientos, EPP por trabajador · la entrega de EPP **solo registra** (no mueve stock) · **stock por talla**.

## Enfoques considerados
- **Proveedores:** (A, elegido) tabla nueva `producto_proveedores` y `productos.proveedor_id` se mantiene como "preferido": lista de compra, dashboard y reportes siguen igual. (B) quitar la columna y leer solo la tabla: más limpio, toca todo, más riesgo en producción.
- **Tallas:** (A, elegido) cada talla es una fila de `productos`; las tallas de un mismo artículo comparten `modelo` y la ficha las muestra juntas. Solicitudes, órdenes, recepción, kardex y conteos no cambian. (B) tabla de variantes: obliga a cambiar todo el circuito de bodega.
  - Corrección: al preguntarte dije que stock por talla era mucho más grande. Con (A) no lo es.

## Fases (una rama `feature/RF-BOD-XX-...-aaron` y un PR a `develop` por fase)

### 1. RF-BOD-08 · Varios proveedores por producto
- Migración reversible: `producto_proveedores` (producto_id, proveedor_id único por par, codigo_proveedor, precio `DECIMAL(14,0)`, activo). Backfill desde `productos.proveedor_id`.
- `services/bodega/proveedorProducto.js`: agregar, quitar (baja lógica) y marcar preferido, auditado; `asignarProveedor` sigue funcionando y mantiene ambas tablas coherentes; `listarProductosDeProveedor` usa la tabla.
- `services/bodega/ordenesCompra.js` `validarProductosConProveedor`: acepta cualquier proveedor activo del producto, no solo el preferido.
- `services/bodega/cruceStock.js` `generarDesdeLista`: acepta `{ asignaciones: { producto_id: proveedor_id } }`; sin cuerpo se comporta como hoy. Respetar orden de locks (D-062).
- Front: elegir proveedor en la lista de compra (`bodega-inicio/dashboard-bodega`), filtro en `orden-compra-nueva`, diálogo `productos-proveedor` (agregar ya no "cambia de proveedor").
- Costo de la línea de OC: precio del proveedor elegido; si no hay, `costo_unitario`.

### 2. RF-BOD-09 · Ficha del producto, datos y comparación de precios
- Migración: `productos.codigo` (único, nullable), `unidad_medida` (default `UNIDAD`), `unidades_por_formato` (default 1, informativo: el stock sigue en unidades), `marca`.
- `services/bodega/productos.js` `camposProducto`: validar los campos nuevos.
- `GET /api/v1/bodega/productos/:id/ficha` (Admin y Operaciones): datos, stock, proveedores, compras por proveedor (último, mínimo, máximo, fecha, desde `recepcion_items`), solicitudes recientes.
- Ruta `bodega/productos/:id`: pestañas Resumen · Proveedores y precios · Movimientos (reusar `kardex-producto`) · Solicitudes · Cambios (reusar `app-historial`, solo Admin). Botón "Ver ficha" en `bodega/producto`.

### 3. RF-BOD-10 · Tallas
- Migración: `productos.modelo`, `productos.talla` (nullable; lo existente no cambia).
- Ficha: tabla de tallas del modelo con stock de cada una y "Agregar talla" (crea producto copiando datos y proveedores, stock 0).
- El nombre incluye la talla ("Zapato seguridad 42") para que solicitudes y órdenes la muestren sin tocarlas.
- El stock actual de un producto sin talla no se reparte solo: se hace con conteo físico (RF-BOD-07).

### 4. RF-BOD-11 · Documentos y vencimientos
- Tabla `producto_documentos` (producto_id, tipo `FOTO|FICHA_TECNICA|HOJA_SEGURIDAD|CERTIFICADO`, nombre, url, vence_el, anulado_at/por).
- Multer según `libs/multer_publicaciones.js` (MIME, tamaño, magic bytes; PDF e imagen) en `uploads/productos/`. `middleware/documentos-protegidos.js` ya niega esa carpeta: descarga solo por endpoint con sesión.
- Pestaña Documentos en la ficha; tarjeta "vence en 30 días / vencido" en Inicio Bodega.

### 5. RF-BOD-12 · EPP por trabajador
- Migración: `epp_entregas` (trabajador_id, producto_id, cantidad, fecha, solicitud_id nullable, entregado_por, reponer_el, observacion, anulada_at/por/motivo); `productos.vida_util_dias` nullable.
- `/api/v1/bodega/epp-entregas`: crear, listar por trabajador o producto, anular (sin borrar). Solo productos `EPP`. **No toca stock ni centro de costo.**
- Pantalla `bodega/epp-entregas` + pestaña en la ficha; acta imprimible con firmas (patrón `formato-entrega`).
- `reponer_el = fecha + vida_util_dias`; tarjeta "EPP por reponer" en Inicio Bodega.

## Reglas para todas las fases
- Solo migraciones reversibles e idempotentes (patrón `20261128120000-...categoria-producto.js`); `down` aborta si perdería datos.
- `/api/v1/`, `asyncHandler`, `AppError`, `auditar` dentro de la transacción, formato `{ ok, data, meta }`.
- UI según `Docs/GUIA-ESTILO-UI.md`; el Supervisor no ve precios.
- Agregar RF-BOD-08..12 al spec y decisiones a `Docs/DECISIONES.md`.
- Aplicar migración antes de desplegar el código.

## Fuera de alcance
Lotes con vencimiento por unidad (el vencimiento es del documento/certificado) · firma digital o subir acta firmada · avisos por correo · compra automática al más barato · reescribir la pantalla legacy de productos (`/producto/*` sigue igual).

## Verificación (por fase)
- `cd limpi_back && npm test` (tests jest nuevos por servicio; `proveedorProducto`, `ordenesCompra`, `cruceStock` existentes deben seguir verdes).
- `npm run db:migrate` → `db:migrate:undo` → `db:migrate` en BD local.
- `cd Lim_front && npx ng build --prod` y prueba manual en navegador: dos proveedores en un producto → generar orden eligiendo el no preferido → recibir → ver precio en la ficha → entregar EPP a un trabajador → stock sin cambios.

## Siguiente paso
Aprobado esto: plan de implementación detallado de la fase 1 (writing-plans), partiendo desde `develop`. Ojo: hay un cambio sin commitear en `dashboard-bodega.component.html`, que la fase 1 también toca; hay que resolverlo antes de crear la rama.
