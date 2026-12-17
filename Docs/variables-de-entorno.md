# Variables de entorno (RNF-SEC-01, etapa C1)

La plantilla es `limpi_back/.env.example` (sin valores reales). El archivo real, `limpi_back/.env`, **no se versiona**
y cada ambiente tiene el suyo. Esta etapa solo **declara** las variables; mover las claves que hoy están escritas
en el código (etapa C2) requiere autorización por modificar código existente.

## Estado de cada variable

| Variable | Qué es | ¿La lee el código hoy? |
|---|---|---|
| `DATABASE_NAME`, `DATABASE_SERVER`, `DATABASE_USER`, `DATABASE_USER_PASSWORD` | Conexión a la BD | Sí |
| `PORT`, `PREFIJO` | Puerto y prefijo de las rutas (`/web-limpiecito`) | Sí |
| `NODE_ENV` | `development` o `production` | **Sí**: el middleware de errores (RNF-API-02) oculta stack y detalles internos si vale `production` |
| `SECRET_KEY` | Clave de firma de los JWT (sesiones de los 4 contextos y enlaces de recuperación) | **Sí**, y es **obligatoria**: sin ella el servidor no arranca (`config/auth.js`, AUT-005) |
| `JWT_EXPIRES_IN` | Duración de las sesiones JWT | **Sí** (`config/auth.js`); por defecto `8h` |
| `ROLES_GESTION_USUARIOS` | Roles que gestionan usuarios del sistema (crear, listar, editar a otros, cambiar rol o estado), separados por coma, sin distinguir mayúsculas. Ej.: `Administrador,RRHH` | **Sí** (`config/roles.js`, AUT-006); vacía = solo `Administrador`. Se aplica al reiniciar; el servidor escribe en el log qué roles quedaron |
| `CATEGORIAS_DOC_PUBLICABLES` | Categorías de documentos que se pueden publicar en la web, separadas por coma (sin distinguir mayúsculas ni tildes). Lista de **permitidas**: una categoría nueva queda bloqueada hasta agregarla | **Sí** (`services/archivo/documentos-publicables.js`, RNF-SEC-02); vacía = `Reglamento interno`. Nunca agregar contratos, cédulas, antecedentes ni liquidaciones |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS` | Correo saliente (Nodemailer) | **Sí**: los correos legacy (recuperación, reservas, cron de las 18:00, contacto, cronograma) usan `services/correo/transporte.js` (AUT-005 parte 2) y RF-BOD-03 su propio transporte. Sin `SMTP_HOST`/`SMTP_USER`/`SMTP_PASS` el backend arranca con un aviso en el log y los envíos fallan. `SMTP_PORT` por defecto 465; `SMTP_SECURE` vacío = TLS directo en 465 |
| `EMPRESA_NOMBRE`, `EMPRESA_RUT` | Datos de la empresa en la plantilla de orden de compra (RF-BOD-03) | **Sí** (`renderizarOrden`); tienen default en el código si faltan |
| `TRANSBANK_ENV`, `TRANSBANK_COMMERCE_CODE`, `TRANSBANK_API_KEY` | Pagos Webpay Plus | **Sí** (`config/transbank.js`, AUT-005 parte 2). `TRANSBANK_ENV` es **obligatoria** (`integration` o `production`): sin ella el servidor no arranca, para que producción nunca quede en modo prueba sin aviso. `production` exige código y llave; `integration` usa las credenciales públicas de prueba del SDK. Al arrancar se escribe `[pagos] Webpay en modo: ...` |
| `APP_RESERVAS_URL` | Enlace para reservar en la app (p. ej. su página en Google Play) | **Sí** (`services/web/catalogo-app.js`, RF-WEB-01b). Opcional: si está vacía, ningún ítem se ofrece como reservable (`reservable_en_app: false`); la app móvil aún no está operativa |
| `SESION_LEGACY` | Sesión del ERP en las rutas antiguas: `completo` (escrituras y lecturas sensibles), `escrituras` (solo escrituras) u `off` (como antes) | **Sí** (`middleware/sesion-legacy.js`, AUT-048); vacía = `completo`. Es el interruptor de emergencia si un consumidor externo (app, extranet) queda bloqueado: cambiarla y reiniciar, sin desplegar |
| `PRECIO_TOPE_DOBLE_FIRMA` | Monto (CLP) sobre el cual crear centro, crear/editar cliente o editar el precio pide el código de **otro** administrador | **Sí** (`services/caja/doble-firma-precio.js`, RF-CAJA-01); vacía = `50000000` |
| `ERRORES_CON_DETALLE` | `si` muestra en las respuestas de error el detalle interno (SQL, `stack`, registros) como antes | **Sí** (`middleware/errores-sin-detalle.js`, RNF-SEC-02); vacía = ocultarlo en **cualquier** entorno. El detalle siempre queda en el log del servidor |
| `STOCK_MAXIMO_PRODUCTO` | Tope de stock por producto en el **ingreso manual** (crear/editar producto, stock rápido, tallas). Recepción de OC y conteos no se limitan | **Sí** (`middleware/tope-stock-manual.js`); vacía o inválida = `50000`. Valor provisorio hasta que el negocio defina uno por producto |

## Desarrollo vs producción

| Variable | Desarrollo (cada integrante, `.env` local) | Producción (servidor EC2) |
|---|---|---|
| `NODE_ENV` | `development` (o vacío): los errores incluyen `stack` | `production`: sin `stack` ni mensajes internos en los 500 |
| `DATABASE_*` | BD local (`localhost`) | RDS; credenciales solo en el servidor |
| `SECRET_KEY` | Valor propio, aleatorio y distinto al de producción | Valor aleatorio largo, **rotado** y solo en el servidor |
| `JWT_EXPIRES_IN` | `8h` | `8h` |
| `ROLES_GESTION_USUARIOS` | Vacía (solo Administrador) | Vacía, salvo que se confirme otro rol que gestione usuarios |
| `APP_RESERVAS_URL` | Vacía o un enlace cualquiera para probar | **Vacía** mientras la app móvil no esté operativa; luego, su enlace real |
| `SESION_LEGACY` | Vacía (`completo`) | Vacía (`completo`); `off` solo como emergencia y avisando al equipo |
| `PRECIO_TOPE_DOBLE_FIRMA` | Vacía (50.000.000) | La que defina el dueño (vacía = 50.000.000) |
| `ERRORES_CON_DETALLE` | Vacía; `si` solo mientras se depura | **Vacía** (nunca `si`) |
| `STOCK_MAXIMO_PRODUCTO` | Vacía (50.000) | Vacía (50.000) hasta que el negocio defina otro |
| `SMTP_*` | Cuenta de pruebas o vacío (RF-BOD-03 responde `SMTP_NO_CONFIGURADO` 503 si faltan; el envío de orden de compra falla sin tocar la BD). **No usar el SMTP real** con una BD que tenga correos de clientes: el cron de las 18:00 envía correos de verdad | Cuenta real, **rotada** |
| `EMPRESA_NOMBRE`, `EMPRESA_RUT` | Opcionales: el código usa defaults si faltan | Datos reales de la empresa |
| `TRANSBANK_ENV` | `integration` (credenciales públicas de pruebas de Transbank) | `production` |
| `TRANSBANK_COMMERCE_CODE`, `TRANSBANK_API_KEY` | Vacías (con `integration` se usan las de prueba del SDK) | Los reales, **rotados**, solo en el servidor |

## Generar `SECRET_KEY` (obligatoria desde AUT-005)

Sin `SECRET_KEY` el backend **no arranca** (`Falta la variable de entorno SECRET_KEY`). Cada ambiente (cada integrante y
producción) genera **su propia** clave en su terminal, fuera de cualquier chat:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Pegar el resultado en `limpi_back/.env` junto con la duración de las sesiones:

```
SECRET_KEY=<los 64 caracteres generados>
JWT_EXPIRES_IN=8h
```

- **Si ya tienes un `.env`:** `cp .env.example .env` no se vuelve a ejecutar, así que agrega estas dos líneas a mano.
- **Cambiar la clave** cierra todas las sesiones (los tokens firmados con la anterior dejan de valer): en local no importa;
  en producción hacerlo en una ventana de mantenimiento.

## Variables obligatorias para arrancar

| Variable | Si falta |
|---|---|
| `SECRET_KEY` | El backend no arranca |
| `TRANSBANK_ENV` | El backend no arranca (en local: `TRANSBANK_ENV=integration`) |
| `SMTP_HOST`, `SMTP_USER`, `SMTP_PASS` | Arranca, avisa en el log y los correos fallan |

**Si ya tienes un `.env`**, agrega a mano las que falten (`TRANSBANK_ENV=integration` en local).

## Reglas

- Nunca poner valores reales en `.env.example`, en commits, PR, logs ni chat.
- El servidor no debería arrancar si falta una variable obligatoria (se agrega cuando el código empiece a leerlas, en C2).
- Una variable nueva se documenta aquí y en `.env.example` en el mismo cambio.

## Pendiente antes del despliegue (manual, no lo hace Claude)

1. Cargar las variables en el servidor de producción.
2. Rotar las credenciales que estuvieron en el código y en el historial de git: JWT (`SECRET_KEY`), SMTP, BD y Transbank.
3. Efecto de rotar `SECRET_KEY`: los middlewares `auth.js` y `auth-bodega.js` verifican los tokens, así que al rotarla **todas las sesiones se cierran** y los enlaces de recuperación pendientes dejan de valer (deseable: los tokens antiguos contienen el hash de la contraseña).
