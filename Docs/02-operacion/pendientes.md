# Pendientes (2026-12-04)

> Estado: vigente · Responsable: equipo · Última revisión: 2026-12-04
> Origen: reunión de avances de diciembre 2026 (`reuniones/2026-12-avances.md`), spec, `TASK_PLAN.md` y PR integrados.

## Finanzas
- [x] Punto de equilibrio de toda la empresa, en BI (KPI y línea en el dashboard financiero; sale de los costos fijos y variables configurados)
- [x] Vista en BI para ajustar parámetros: punto de equilibrio y metas del dashboard (margen 15 %, caja para 3 meses)
- [ ] Costos fijos y variables con valores predeterminados, editables por gerencial (parcial: se ingresan a mano desde el engranaje del dashboard financiero y solo los edita admin; falta clasificar las categorías de egreso como fijas o variables y abrir la edición a gerencial)
- [x] Al crear un ingreso en el centro de costo, poder indicar documento y estado de pago (la factura parte como pendiente)
- [x] Revisar los ingresos ya sumados sin estar pagados (ajustar con rastro, sin borrar): `limpi_back/scripts/revisar-ingresos-pendientes.js` y `ajustar-ingresos-pendientes.js` (simula; `--aplicar` escribe). Falta correrlos en prod
- [x] Estado de pago en la orden de compra al proveedor (insumos y EPP): hoy no existe
- [x] La orden de compra cuenta como egreso solo cuando está pagada

## Bodega / centro de costo
- [ ] Permitir editar un insumo ya creado en el centro de costo (guardando historial)

## Órdenes de compra
- [x] Al crear una orden de compra, que quede listada
- [x] Dashboard de órdenes de compra: búsqueda, listado y visualización (solo lectura)

## Roles y permisos
Jerarquía: admin > gerencial > prevencionista > supervisor.

- [ ] Rol admin: acceso a todo, reservado a desarrolladores
- [ ] Rol gerencial: todas las funciones del sistema (para el jefe)
- [ ] Rol prevencionista: módulo de bodega completo (ver montos, aprobar solicitudes y órdenes de compra)
- [ ] Apartado de prevencionista dentro de Documentos, con las mismas funciones que Documentos/Clientes (carpetas y subida de archivos)
- [ ] El prevencionista accede a su apartado; gerencial (y admin) ve todo lo que sube
- [ ] Rol supervisor: solicitar insumos y EPP, ver el estado de sus solicitudes y seguir verificando el cronograma
- [ ] Crear y editar usuarios: solo admin y gerencial
- [ ] Pasar RRHH y Operaciones a gerencial
- [ ] No tocar los demás roles (`APOYO_LVL_1`, `LVL_ARCHIVO`, `LVL_APP`): quedan como están
- [ ] Limpieza de usuarios y crear uno por cada rol (desactivar los antiguos, sin borrar, para conservar el historial)

## Cronograma / tickets
Una tarea se completa con varios procesos (normalmente 3). Ejemplo, limpiar piso: barrer, trapear, secar.

- [ ] Cada tarea admite una cantidad variable de procesos (normalmente 3), cada uno con su propio ticket (quién define los pasos: en espera, ver pregunta 2)
- [ ] Estado de la tarea: Completada solo con todos los procesos hechos; si no, Incompleta
- [ ] El ticket muestra quién lo hizo y a qué hora
- [ ] Cada actividad se puede repetir varias veces al día
- [ ] Tickets sobrescribibles, guardando historial de cada cambio (en espera: ver pregunta 1)

## Seguridad
> Interno: fallas abiertas, no reenviar fuera de la empresa. Revisadas en código, no contra el servidor real.
> Sin prioridad por ahora (respuesta del dueño); resolver antes de pasar a producción es la recomendación del equipo.

- [ ] **Crítica (parcial: ERP hecho en #180; faltan app móvil, extranet y cronograma/PEV):** exigir sesión en pantallas antiguas (trabajadores, clientes, roles, accesos laborales, reservas, usuarios de la app, cronograma, documentos de clientes, caja y liquidaciones antiguas)
- [x] **Alta:** quitar un trabajador de un centro de costo puede borrar la liquidación de otro
- [ ] **Alta:** cambiar, antes de pasar a producción, las claves que siguen en el historial de Git
- [ ] **Media:** distinguir las sesiones de los distintos tipos de usuario
- [ ] **Media:** aplicar de inmediato los cambios de rol (hoy hasta 8 horas)
- [x] **Media:** impedir publicar en la web documentos sensibles
- [ ] **Media:** no mostrar detalles internos en errores fuera de producción
- [ ] **Baja:** contraseñas viajan en Base64; asegurar HTTPS

## Requerimientos sin empezar
- [ ] RF-BOD-09: ficha del producto y comparación de precios
- [ ] RF-BOD-10: stock por talla (depende de BOD-09)
- [ ] RF-BOD-11: documentos y vencimientos del producto (depende de BOD-09)
- [ ] RF-BOD-12: entregas de EPP por trabajador (depende de BOD-09)

## Transversales
- [ ] RNF-ARQ-01: unificar rutas legacy (solo parte 1 hecha)
- [ ] RNF-API-01 / API-02: `/api/v1` y manejo de errores en todo el legacy
- [ ] RNF-UX-01: cierre de usabilidad móvil
- [ ] RNF-BI-01: dashboards con carga inicial menor a 2 s
- [ ] Historial en todo lo que se haga en el sistema: revisar qué acciones aún no quedan registradas

## Despliegue y verificación
- [ ] Pasar a `main` las correcciones que están en `develop`
- [ ] Primera instalación en producción (hoy el sistema solo está en local; fecha por definir)
- [ ] Pruebas de cada módulo con el gerente
- [ ] Verificar RF-CAJA-01/02 en pruebas
- [ ] Probar migraciones y nueva asignación de tareas (RF-PEV-02) sobre copia de la base real y MySQL real
- [ ] Revisar si ingresos anulados antes de la corrección dejaron inflado el precio del centro de costo
- [ ] Configurar el correo para el envío de órdenes de compra
- [ ] QA-01: prueba T7 y corridas sobre copia de producción

## Documentación y gestión
- [ ] INF-01: validar infraestructura con TI (reunión y firma)
- [ ] DOC-01: traspasar correcciones al informe
- [ ] Actualizar estados en la tabla del spec y en `TASK_PLAN.md`
- [ ] Corregir `CLAUDE.md`: dice que el sistema está en producción y hoy solo está en local
- [x] Commit de la reorganización de `Docs/` y demás cambios locales

## Avisos
- Clientes antiguos sin los datos obligatorios deberán completarlos al editarse.
- El historial de auditoría anterior a la corrección no recupera el valor previo.

## Preguntas por responder
> Escribe tu respuesta debajo de cada una.

1. **Sobrescribir ticket:** ¿quién puede sobrescribirlo (trabajador, supervisor) y hasta cuándo (solo el mismo día)? (la dejaste pendiente)
   Respuesta:

2. **Procesos de una tarea:** ¿quién crea o edita los pasos de cada tarea (gerencial, supervisor)? (pendiente)
   Respuesta:
