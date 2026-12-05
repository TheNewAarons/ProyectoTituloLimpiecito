# RF-BOD-13 · Merma en entregas a supervisores

Estado: implementado en rama, sin PR (2026-12-05). Pendiente: la pantalla de confirmación en la extranet de supervisores (externa a este repositorio).

## Intención
Hacer más robusto el control de merma, distinguiendo dos orígenes:

| Origen | Quién responde | En el sistema |
|---|---|---|
| Proveedor → Limpiecito | El proveedor, acordándolo con Limpiecito | Ya existe en la recepción de órdenes de compra; sin cambios |
| Limpiecito → Supervisor | Limpiecito | Nuevo |

Ambas quedan asociadas a cada producto y visibles en su historial.

## Objetivos
- La entrega queda "en tránsito" hasta que el supervisor la confirma, completa o con diferencias y motivo.
- El administrador resuelve cada diferencia.
- El historial del producto muestra las mermas de ambos orígenes.

## Fuera de alcance
- Seguimiento del acuerdo con el proveedor (reposición, nota de crédito). Se sigue registrando lo rechazado como hoy; lo rechazado deja de estar pendiente en la orden.
- Merma por daño o vencimiento dentro de bodega (sigue por conteo físico).
- Merma de entregas en el panel de analytics, fotos, plazos para confirmar, avisos por correo.
- Confirmación de la reposición (un solo nivel de reclamo).

## Restricciones
- Sistema en producción: solo migraciones reversibles; las solicitudes ya entregadas no cambian.
- Stock y registros financieros no se borran; todo cambio queda en kardex y auditoría.
- El supervisor no ve stock ni costos. La confirmación debe funcionar en celular.
- Endpoints bajo `/api/v1/bodega`, con `asyncHandler`, permisos por rol y formato `{ ok, data }`.

## Alternativas
| | Qué hace | Costo/beneficio |
|---|---|---|
| A. Solo registrar | Guarda el reclamo | Simple; nadie repone |
| **B. Admin resuelve (elegida)** | El admin decide cada diferencia | Controlado; agrega una pantalla de resolución |
| C. Automático | Repone al confirmar | Rápido; un error del supervisor mueve stock sin revisión |

## Flujo
1. El supervisor crea la solicitud y el admin la recibe y aprueba (como hoy).
2. El admin pulsa "Entregar": la solicitud pasa a `EN_TRANSITO` (estado nuevo) y se puede imprimir el formato de entrega. Todavía no se cobra al centro de costo.
3. El supervisor dueño de la solicitud (o un admin en su nombre) confirma, una sola vez:
   - "Recibí todo", o
   - por línea: `ok + dañado + no llegó = enviado`, con motivo obligatorio si hay diferencia.
4. Al confirmar, la solicitud pasa a `ENTREGADA`, se carga al centro de costo **solo lo recibido OK**, y cada diferencia crea una incidencia `PENDIENTE`.
5. El admin resuelve cada incidencia:

| Caso | Stock | Centro de costo | ¿Merma? |
|---|---|---|---|
| Dañado, reponer | sale la reposición | se carga la reposición | sí |
| Dañado, no reponer | sin cambio | sin cargo | sí |
| No llegó, seguía en bodega, se envía | sin cambio | se carga | no |
| No llegó, seguía en bodega, no se envía | vuelve a stock | sin cargo | no |
| No llegó, perdido, reponer | sale la reposición | se carga la reposición | sí |
| No llegó, perdido, no reponer | sin cambio | sin cargo | sí |
| Reclamo rechazado (con motivo) | sin cambio | se carga | no |

El centro de costo paga una sola vez y solo lo que recibe; Limpiecito asume lo dañado o perdido.

**Decisión aprobada:** el cargo al centro de costo se mueve de "Entregar" a la confirmación del supervisor. Así no se necesitan ajustes negativos.

## Datos
- `solicitudes_bodega`: estado `EN_TRANSITO`; fecha de despacho; quién confirmó (trabajador o usuario). `entregada_at` pasa a ser la fecha de confirmación. Las `ENTREGADA` existentes no se tocan.
- Tabla nueva `entrega_incidencias`: solicitud, ítem, producto, tipo (`DANADO`/`NO_LLEGO`), cantidad, motivo, estado (`PENDIENTE`/`RESUELTA`/`RECHAZADA`), seguía en bodega, repuesto, costo unitario, lista de consumo generada, quién y cuándo resolvió.
- La merma de proveedor se sigue leyendo de `recepcion_items`; no se migra nada.

## Reglas
- El costo cargado es el de la salida de stock original (o el de la salida de reposición).
- Cada cargo posterior a la confirmación genera una lista de consumo nueva; la original no se edita.
- Un centro de costo no se puede cerrar con solicitudes `EN_TRANSITO` o incidencias `PENDIENTE`.
- Una transacción por confirmación y por resolución, con bloqueo de filas; ninguna se aplica dos veces.
- Reponer sin stock suficiente da error y la incidencia queda `PENDIENTE`.
- Resuelven Admin y Operaciones.

## Pantallas
- Detalle de solicitud: estado "En tránsito", botón "Confirmar recepción" (Enviado / OK / Dañado / No llegó / Motivo) y estado de las incidencias.
- Admin: solicitudes en tránsito e incidencias pendientes en el dashboard de bodega.
- Historial del producto (kardex): sección "Mermas" con fecha, origen (Proveedor / Entrega), cantidad, motivo, quién registró y costo. Las dañadas sin resolver aparecen como "por resolver".

## Queda a criterio de quien implemente
- Nombres de endpoints y componentes, siguiendo las convenciones existentes.
- Revisar todo lo que hoy depende de `ENTREGADA` o de `lista_insumo_id` (formato de entrega, analytics, historial, dashboard, anulación).
- Cómo registrar la devolución parcial a stock en el kardex.

## Criterios de aceptación
- [x] "Entregar" deja la solicitud en tránsito, sin cargo al centro de costo.
- [ ] El supervisor confirma desde celular, completo o con dañado y no llegó. (API lista y probada; pantalla del ERP probada a 390 px como administrador; falta la extranet externa.)
- [x] No se acepta una suma distinta a lo enviado ni una diferencia sin motivo.
- [x] Cada fila de la tabla de resolución produce el stock y el cargo indicados.
- [x] Un supervisor no puede confirmar solicitudes de otro.
- [x] El historial del producto muestra mermas de proveedor y de entrega.
- [x] Las solicitudes entregadas antes del cambio se ven igual que hoy.

## Decisiones
Copia de D-200..D-203 (`Docs/DECISIONES.md` no se versiona).

| Id | Fecha | Requerimiento | Decisión | Motivo | Reversión |
|---|---|---|---|---|---|
| D-200 | 2026-12-05 | RF-BOD-13 | "Entregar" deja la solicitud `EN_TRANSITO`; el cargo al centro de costo ocurre al confirmar la recepción y solo por lo recibido OK. Las `ENTREGADA` anteriores no cambian. | El centro paga una vez y solo lo que recibe, sin ajustes negativos. | Volver a cargar al entregar. |
| D-201 | 2026-12-05 | RF-BOD-13 | Cada diferencia es una fila de `entrega_incidencias` que resuelve Admin u Operaciones; cada cargo posterior genera una lista de consumo nueva. | No se editan registros financieros. | La reversión de la migración requiere que no haya datos nuevos que conservar. |
| D-202 | 2026-12-05 | RF-BOD-13 | Un centro no se cierra (tampoco por `PUT /centro_costo/editar`) con solicitudes en tránsito o incidencias pendientes; `EN_TRANSITO` cuenta como solicitud activa en el dashboard. | Evita cargos a un centro cerrado. | Quitar la validación. |
| D-203 | 2026-12-05 | RF-BOD-13 | La merma de proveedor cuenta solo recepciones `CONFIRMADA`. | Mismo filtro que analytics. | Una recepción anulada con rechazo no se muestra. |

Editar un centro de costo (`PUT /centro_costo/editar/:id`) exige sesión y los mismos roles que cerrarlo; si deja el centro cerrado, aplica el cierre auditado.

## Despliegue
1. Respaldar y **migrar antes de desplegar el código**.
2. Las solicitudes en `LISTA_ENTREGA` pasan al flujo nuevo.
3. La app/extranet de supervisores no está en este repositorio: debe llamar a `POST /web-limpiecito/api/v1/bodega/solicitudes/:id/confirmar-recepcion` (cuerpo `{}` si llegó todo, o `{ "items": [{ "item_id", "ok", "danado", "no_llego", "motivo" }] }`). Mientras no lo haga, un administrador confirma en nombre del supervisor desde el ERP; si no, las solicitudes quedan en tránsito y los centros no se pueden cerrar.
4. Avisar a los supervisores y a bodega del paso de confirmación.
5. `limpi_back/scripts/reset-datos-anual.js` (sin versionar) debe vaciar `entrega_incidencias` antes que las solicitudes.
