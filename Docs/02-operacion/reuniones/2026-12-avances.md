# Limpiecito ERP: avances para la reunión (diciembre 2026)

> Documento interno. La sección 2 describe fallas aún abiertas: no reenviarla fuera de la empresa.

## 1. Cambios realizados

### Caja y sueldos
- El saldo pasa solo de un mes al siguiente, con cierre y reapertura de mes.
- Liquidaciones con estado de pago (en espera o pagada), pago individual o en lote.
- Revertir un pago pide un código enviado al correo.
- Reapertura de centros de costo y liquidaciones cerradas, con motivo y código.
- Anulación de ingresos y egresos con motivo, en vez de borrarlos.
- Reabrir la caja del mes ahora pide un código enviado al correo.
- En el centro de costo, los ingresos y egresos se anulan con código (solo Administrador y con el centro abierto) en vez de borrarse.
- Corregido: un ingreso anulado seguía sumando en la caja. Los anulados ya no cuentan en totales ni en el PDF del centro.
- Los egresos anulados se ven en Gestión como "Anulada".

### Facturación
- Ingresos y egresos con documento, vencimiento y estado de pago.

### Bodega
- El supervisor solicita insumos y EPP; el administrador aprueba.
- La solicitud se cruza con el stock y genera la lista de compra.
- Proveedores y órdenes de compra, con envío por correo.
- Recepción parcial, unidades rechazadas e historial de recepciones.
- Kardex valorizado (costo promedio) y conteo físico con aprobación.
- Pantalla de inicio de bodega con stock mínimo.

### Reportes (Analytics)
- Dashboard financiero y salud financiera.
- Rentabilidad por cliente y centro de costo.
- Consumo de bodega.
- Productividad de personal.
- Predicción de demanda de reservas (la web de reservas usada es simulada).

### Sitio web
- Catálogo de productos publicable.
- Portal de documentos PDF descargables.
- Anuncios con fecha de inicio y término.

### Cronograma / PEV
- Una tarea puede asignarse a varios trabajadores.
- Asignación masiva de actividades.
- Los trabajadores marcan cumplimiento y el supervisor verifica.

### Usabilidad y control
- El Supervisor ya no ve montos ni módulos que no le corresponden.
- Registro de auditoría: quién cambió qué y cuándo.
- Confirmación antes de borrar o desactivar, avisos cuando algo falla, validaciones y paginación.
- Crear o editar un cliente exige fecha de facturación, correo, teléfono y valor de factura.
- La gratificación del trabajador se muestra como porcentaje y acepta de 0 a 25.

## 2. Seguridad

### Corregido
- Recuperación de contraseña solo con enlace de un solo uso.
- Claves del sistema, correo y pagos fuera del código.
- Sesiones limitadas a 8 horas.
- Gestión de usuarios exige sesión y rol; ya no se devuelven contraseñas cifradas.
- Los registros del servidor ya no guardan la llave de sesión.
- Documentos internos solo visibles con sesión.
- Un login mal formado ya no bota el servidor.
- Restricciones del rol Supervisor.
- Ya no se pueden borrar físicamente ingresos ni egresos de un centro de costo (antes no exigía código ni sesión).
- Reabrir la caja del mes exige código por correo.
- El historial de auditoría guarda el valor anterior real (antes quedaba igual al nuevo).

### Pendiente
Revisado en el código; no se probó contra el servidor real.

| Gravedad | Falla | Qué podría pasar |
|---|---|---|
| Crítica | Muchas pantallas antiguas no exigen iniciar sesión en el servidor (trabajadores, clientes, roles, accesos laborales, reservas, usuarios de la app, cronograma, documentos de clientes, caja y liquidaciones antiguas) | Alguien que conozca la dirección podría ver o modificar datos sin contraseña |
| Alta | Al quitar un trabajador de un centro de costo se puede borrar la liquidación de otro | Pérdida de registros de sueldos |
| Alta | Las claves que antes estaban en el código siguen en el historial del proyecto | Si no se cambiaron en producción, alguien con acceso al repositorio podría usarlas |
| Media | Las llaves de sesión de distintos tipos de usuario no se distinguen bien | Acceso a funciones que no corresponden |
| Media | Un cambio de rol no se aplica de inmediato en gran parte del sistema | El usuario conserva permisos hasta 8 horas |
| Media | Se puede publicar en la web un documento sensible (por ejemplo, una cédula) | Exposición de datos personales |
| Media | Fuera de modo producción, los errores muestran detalles internos | Entrega pistas a un atacante |
| Baja | Las contraseñas viajan en Base64, que no es cifrado | La protección depende de usar HTTPS |

## 3. Estado y pendientes
- Los cambios hasta el 2 de diciembre están en la rama principal (`main`).
- Las 6 correcciones del 4 de diciembre están en la rama de pruebas (`develop`), aún no en `main`.
- Revisar si ingresos anulados antes de la corrección dejaron inflado el precio del centro.
- El historial de auditoría anterior a la corrección no recupera el valor previo.
- Los clientes antiguos sin los datos obligatorios deberán completarlos al editarse.
- Por confirmar: si ya están instalados en el servidor de producción.
- Falta probar migraciones y la nueva asignación de tareas sobre una copia de la base real.
- El envío de órdenes de compra necesita el correo configurado.
- Las metas del dashboard (margen 15 %, caja para 3 meses) son supuestos nuestros.
- Falta validar la infraestructura con TI.

## 4. Preguntas para el dueño
1. ¿Autoriza corregir primero el acceso sin sesión y el borrado de liquidaciones?
2. ¿Qué horario y fecha sirven para instalar en producción (después de las 18:30)?
3. ¿Son correctas las metas de margen y de caja?
4. ¿Qué roles pueden crear y editar usuarios?
5. ¿Quién de la empresa probará cada módulo?
