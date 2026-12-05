# RF-BOD-10 — Stock por talla o tamaño (diseño aprobado 2026-12-04)

## Intención
Hay productos y EPP que son el mismo artículo en distintas tallas o tamaños (zapato 42, zapato 43). Cada talla lleva su propio stock y precio; en el listado se ve una sola fila ("Zapato") y en su detalle las tallas con el conteo de cada una. Se adelanta a RF-BOD-09.

## Enfoques considerados
- **A (elegido):** tabla de artículos `producto_modelos`; cada talla sigue siendo una fila de `productos` (`modelo_id`, `talla`). El nombre del artículo se cambia en un solo lugar. Cuesta una tabla más.
- **B:** solo columnas `modelo` y `talla` en `productos`. Más simple, pero agrupa por texto: un error de tipeo separa las tallas.
- **C:** variantes en tabla aparte del producto. Obliga a cambiar solicitudes, órdenes, recepción, kardex y conteos.

## Comportamiento
- **Crear:** casilla "Tiene tallas o tamaños". Filas talla, stock, precio (el precio se copia y se puede cambiar). Todo o nada.
- **Nombre de cada talla:** `<artículo> - <talla>` (ej. "Zapato de seguridad - 42"). Así aparece en el resto del sistema sin cambiarlo.
- **Listado:** una fila por artículo con cantidad de tallas, stock total y rango de precio. El buscador encuentra por artículo o talla.
- **Detalle:** tallas con stock, precio, editar precio, desactivar, historial; "Agregar talla"; editar el artículo (renombra todas sus tallas).
- **Productos existentes:** "Agrupar como tallas": elegir varios e indicar la talla de cada uno. Conservan id, stock e historial; cambian de nombre, también donde documentos antiguos muestran el nombre actual. Se pueden quitar del grupo (conservan el nombre).
- **Proveedor:** el elegido al crear se asigna a todas las tallas; después se ajusta por talla.
- **Stock:** se ingresa al crear la talla; después solo por recepción, stock rápido o conteo.
- **Datos existentes:** nada cambia mientras no se agrupe.

## Permisos
Ver artículos y tallas: cualquier usuario autenticado. Crear, agrupar, editar y quitar: **Administrador y Operaciones**, igual que el resto de `/api/v1/bodega/productos`.
Ojo: es más estricto que el botón "Crear" actual, que ven todos los roles menos APOYO_LVL_1 (ruta legacy sin control). Crear un producto **sin** tallas no cambia.

## Fuera de alcance
Ficha completa (RF-BOD-09) · código por talla · comparación de precios · repartir el stock de un producto actual entre tallas (se hace con conteo físico) · agregar un producto existente a un artículo ya creado · bloquear el renombrado desde la API legacy `/producto/editar` (la pantalla no lo ofrece para tallas).

## Decisiones del constructor
- Talla: texto de 1 a 30 caracteres, única dentro del artículo sin distinguir mayúsculas; máximo 50 por solicitud.
- Un artículo sin tallas vigentes no se borra; deja de mostrarse.
- Agrupar exige productos de la misma categoría.
- El `precio` por talla es el de la pantalla de productos. Las órdenes de compra siguen usando el precio del proveedor o `costo_unitario` (D-194).
