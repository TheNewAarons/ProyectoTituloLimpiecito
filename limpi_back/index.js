const express = require('express');
const cors = require('cors');
const bodyParser = require('body-parser');
require('dotenv').config()
require('./config/auth').exigirSecreto(); // RNF-SEC-01: sin SECRET_KEY en el entorno el servidor no arranca
// RNF-SEC-01 (AUT-005 parte 2): Webpay y correo solo desde el entorno. Sin TRANSBANK_ENV el servidor no arranca.
console.log('[pagos] Webpay en modo: ' + require('./config/transbank').configurarWebpay());
if (!require('./services/correo/transporte').smtpConfigurado()) console.warn('[correo] SMTP_HOST/SMTP_USER/SMTP_PASS no configurados: los correos fallarán');
console.log('[seguridad] roles que gestionan usuarios: ' + require('./config/roles').ROLES_GESTION_USUARIOS.join(', ')); // AUT-006
const path = require('path');

const app = express();
// RF-WEB-02: req.ip real detrás del proxy local (rate limit de /api/v1/public y auditoría). Nunca `true`: XFF falsificable.
app.set('trust proxy', 'loopback');
const cron = require('node-cron');
// RNF-SEC-02: las respuestas de error no muestran detalles internos (SQL, stack, registros); ERRORES_CON_DETALLE=si para depurar.
// Va antes de los lectores de JSON: un cuerpo mal formado también responde sin stack.
app.use(require('./middleware/errores-sin-detalle'));

//app.use(express.json());
app.use(express.json({limit: '50mb'}));
app.use(express.urlencoded({limit: '50mb'}));
// set the view engine to ejs para vistas en nodeJS
app.set('view engine', 'ejs');

app.use(cors());
app.use(bodyParser.json({ limit: '50mb' }));
app.use(bodyParser.urlencoded({ limit: '50mb', extended: true }));

// RNF-SEC-02 (cobertura completa): toda escritura ORM sin auditar() queda en `auditoria` con su usuario.
const auditoriaHooks = require('./services/auditoria/hooks');
auditoriaHooks.registrarHooksAuditoria(require('./database/database').sequelize);
app.use(auditoriaHooks.middlewareContexto);

// RNF-SEC-01 (AUT-015): los documentos internos de uploads/ ya no se sirven sin sesión (las imágenes de la app sí).
app.use('/web-limpiecito/uploads', require('./middleware/documentos-protegidos'));
// RNF-SEC-02: un documento público de una categoría no habilitada para la web tampoco se entrega por su ruta.
app.use('/web-limpiecito/uploads', require('./middleware/documentos-web-publicables').uploadsPublicables);
app.use('/web-limpiecito/uploads', express.static(path.resolve('uploads')));
// RF-WEB-03: nosniff para que una imagen con contenido HTML no se interprete como documento.
app.use('/web-limpiecito/uploads_limpiecitoweb', express.static(path.resolve('uploads_limpiecitoweb'), {
  setHeaders: function (res) { res.set('X-Content-Type-Options', 'nosniff'); }
}));

// app.use('/api-aseo/uploads', express.static(path.resolve('uploads')));
// app.use('/api-aseo/uploads_limpiecitoweb', express.static(path.resolve('uploads_limpiecitoweb')));

const api = express.Router();
// SOLO RUTAS

api.get('/prueba', async (req, res) => {
  return res.json({ mensaje: 'Funcionando back limpiecito' });
});

/*** --------------------- */
/*** --------------------- */
// RNF-SEC-02 (AUT-048): sesión del ERP en escrituras y lecturas sensibles del legacy; antes de todos los routers (SESION_LEGACY=off la apaga).
api.use(require('./middleware/sesion-legacy'));
// RNF-SEC-02: listado legacy de documentos "públicos" (lista cualquier categoría con su url): ahora con sesión del ERP.
api.use('/documento_web/obtener-asociacion-publico', require('./middleware/documentos-web-publicables').listadoLegacyConSesion);
// RNF-SEC-02: la descarga legacy de la web entregaba cualquier documento por id sin sesión: ahora solo los publicables.
api.get('/documento_web/descargar-pdf/:idDocumento', require('./middleware/acceso-documentos').soloDocumentoPublico);
// RNF-SEC-02: quién abre un documento interno queda en la auditoría (VER_DOCUMENTO).
api.get('/documento/descargar-pdf/:idDocumento', require('./middleware/acceso-documentos').registrarAcceso);
api.get('/archivo_cliente/descargar-pdf/:idDocumento', require('./middleware/acceso-documentos').registrarAcceso);
//Rutas para Usuario
// const Usuarios = require('./routes/sistema_base/Usuario'); // antiguo
const Usuarios = require('./api/apartado_base/usuario/routes');
api.use('/usuario', Usuarios);

//Rutas para Caja
// const Cajas = require('./routes/sistema_base/Caja'); //antiguo
const Cajas = require('./api/apartado_base/caja/routes');
// Restricción de vistas: el Supervisor no recibe montos (caja activa, centros de costo, egresos, listas) ni liquidaciones.
const { identificarOpcional } = require('./middleware/auth');
const { ocultarMontosSupervisor, denegarSupervisor, denegarSupervisorSalvoGet } = require('./middleware/ocultar-montos');
const sinMontosSupervisor = [identificarOpcional, ocultarMontosSupervisor];
// Módulos ocultos del Supervisor en el menú (Colaborador, Descuento, Gestión, Archivo, Adm Servicios, Página Web, Documentos):
// 403 también en el backend. Trabajador/cliente/egreso se comparten con CC, cronograma y dashboard: solo esas lecturas siguen.
api.use(['/salud', '/seguro', '/instituto_prevision', '/vestimenta', '/categoria', '/documento', '/asociacion', '/descarga',
  '/acceso', '/archivo_cliente', '/md_app', '/documento_web', '/anuncios_web', '/carpeta_padre', '/carpeta', '/carpeta_documento'],
  identificarOpcional, denegarSupervisor);
api.use('/trabajador', identificarOpcional, denegarSupervisorSalvoGet('/activos'));
api.use('/cliente', identificarOpcional, denegarSupervisorSalvoGet('/ver-activo', '/ver-inactivo', '/busca-activo', '/busca-inactivo'), ocultarMontosSupervisor);
api.use('/egreso', identificarOpcional, denegarSupervisorSalvoGet('/obtener-caja'));
api.use('/caja', sinMontosSupervisor, Cajas);

//Rutas para Venta
// const Roles = require('./routes/sistema_base/Role'); //antiguo
const Roles = require('./api/apartado_base/rol/routes');
api.use('/rol', Roles);

//Rutas para Cliente
// const Clientes = require('./routes/sistema_base/Cliente'); //antiguo
const Clientes = require('./api/apartado_base/cliente/routes');
api.use('/cliente', require('./middleware/alcance-supervisor-cronograma').clientes); // RF-PEV-03: supervisor ve solo sus clientes
api.use('/cliente', Clientes);

//Rutas para Producto
// const Productos = require('./routes/sistema_base/Producto'); //antiguo
const Productos = require('./api/apartado_base/producto/routes');
api.use('/producto', require('./middleware/limite-producto')); // precio/stock fuera de INT: mensaje en vez de error de BD
api.use('/producto', require('./middleware/tope-stock-manual').legacyProducto); // tope de stock manual (STOCK_MAXIMO_PRODUCTO)
api.use('/producto', Productos);

//Rutas para Salude
// const Saludes = require('./routes/sistema_base/Salude'); //antiguo
const Saludes = require('./api/apartado_base/salud/routes');
api.use('/salud', Saludes);

//Rutas para Seguro
// const Seguros = require('./routes/sistema_base/Seguro'); //antiguo
const Seguros = require('./api/apartado_base/seguro/routes');
api.use('/seguro', Seguros);

//Rutas para Instituto_prevision
// const Instituto_previsione = require('./routes/sistema_base/Instituto_previsione'); //antiguo
const Instituto_previsione = require('./api/apartado_base/instituto_prevision/routes');
api.use('/instituto_prevision', Instituto_previsione);

//Rutas para Vestimenta
// const Vestimentas = require('./routes/sistema_base/Vestimenta'); //antiguo
const Vestimentas = require('./api/apartado_base/vestimenta/routes');
api.use('/vestimenta', Vestimentas);

//Rutas para Trabajador
// const Trabajadore = require('./routes/sistema_base/Trabajadore'); //antiguo
const Trabajadore = require('./api/apartado_base/trabajador/routes');
api.use('/trabajador', Trabajadore);

//Ruta para Stock Rapido
// const Stock = require('./routes/sistema_base/Stock_rapido'); //antiguo
const Stock = require('./api/apartado_base/stock_rapido/routes');
api.use('/stock', require('./middleware/tope-stock-manual').legacyStock); // tope de stock manual (STOCK_MAXIMO_PRODUCTO)
api.use('/stock', Stock);

//Ruta para Centro de costo
// const Centro = require('./routes/sistema_base/Centro_costo'); //antiguo
const Centro = require('./api/apartado_base/centro_costo/routes');
api.use('/centro/crear', identificarOpcional, denegarSupervisor); // el alta pide precio del servicio
api.use('/centro', sinMontosSupervisor, Centro);

//Ruta para Centro de costo
// const Egreso = require('./routes/sistema_base/Egreso'); //antiguo
const Egreso = require('./api/apartado_base/egreso/routes');
api.use('/egreso', sinMontosSupervisor, Egreso);

//Ruta para Centro de costo
// const DetalleCentro = require('./routes/sistema_base/DetalleCentro'); //antiguo
const DetalleCentro = require('./api/apartado_base/detalle_centro/routes');
// Supervisor: sin egresos/ingresos del CC (solo dinero); listas y asociaciones siguen igual.
api.use(['/detalle/crear-egreso', '/detalle/eliminar-egreso', '/detalle/crear-ingreso', '/detalle/eliminar-ingreso'], identificarOpcional, denegarSupervisor);
api.use('/detalle', sinMontosSupervisor, DetalleCentro);

//Ruta para Liquidacion
// const Liquidacion = require('./routes/sistema_base/Liquidacion'); //antiguo
const Liquidacion = require('./api/apartado_base/liquidacion/routes');
api.use('/liquidacion', identificarOpcional, denegarSupervisor, Liquidacion);

//Ruta nueva recuperar password
// const Recuperar = require('./routes/sistema_base/Recuperar_pass'); //antiguo
const Recuperar = require('./api/apartado_base/recuperar_pass/routes');
api.use('/recuperar', Recuperar);

/*** --------------------- */

/**** RUTAS DE MODULO DOCUMENTOS!! ******/

//Ruta para categorias de documentos
const Categoria = require('./routes/documentos/Categoria');
api.use('/categoria', Categoria);

//Ruta para documentos
const Documento = require('./routes/documentos/Documento');
api.use('/documento', Documento);

//Ruta para asociacion de documentos
const Asociacion = require('./routes/documentos/Asociacion');
api.use('/asociacion', Asociacion);

//Ruta para descargas de documentos
const Descarga = require('./routes/documentos/Descarga');
api.use('/descarga', Descarga);

//Ruta para crear accesos
const Acceso = require('./routes/documentos/Acceso');
api.use('/acceso', Acceso);

/*** --------------------- */

//RUTAS SISTEMA CLIENTE
//login
const Login = require('./routes/sist_cliente/Login');
api.use('/login_cliente', Login);
//archivos
const Archivos = require('./routes/sist_cliente/Documentos');
api.use('/archivo_cliente', Archivos);

/*** --------------------- */

/** RUTAS MODULO APP  */

const Cate_servicio = require('./routes/sist_app/Categoria_servicio');
api.use('/md_app/cate_servicio', Cate_servicio);

const Servicio = require('./routes/sist_app/Servicio');
api.use('/md_app/servicio', Servicio);

const Horario = require('./routes/sist_app/Horarios');
api.use('/md_app/horario', Horario);

const Reserva = require('./routes/sist_app/Reserva');
api.use('/md_app/reserva', Reserva);

const App_usuario = require('./routes/sist_app/Usuario_app');
api.use('/md_app/usuario', App_usuario);

const Observacion = require('./routes/sist_app/Observacion');
api.use('/md_app/observacion', Observacion);

const Bloque = require('./routes/sist_app/Bloque');
api.use('/md_app/bloque', Bloque);

const Instructivo = require('./routes/sist_app/Instructivo');
api.use('/md_app/instructivo', Instructivo);

const Dia = require('./routes/sist_app/dia/controlador');
api.use('/md_app/dia', Dia);

/*** --------------------- */

/** RUTAS PARA LA APP  */

const Cate_serv_app = require('./routes/rutas_app/Cate_servicio');
api.use('/app_lim/cate_servicio', Cate_serv_app);

const Servicio_app = require('./routes/rutas_app/Servicio');
api.use('/app_lim/servicio', Servicio_app);

const Reserva_app = require('./routes/rutas_app/Reserva');
api.use('/app_lim/reserva', Reserva_app);

const Usuario_app = require('./routes/rutas_app/Usuario');
api.use('/app_lim/usuario', Usuario_app);

const Login_app = require('./routes/rutas_app/Login');
api.use('/app_lim/login', Login_app);

const Instructivo_app = require('./routes/rutas_app/Instructivo');
api.use('/app_lim/instructivo', Instructivo_app);

const Recuperar_pass_app = require('./routes/rutas_app/Recuperar_password');
api.use('/app_lim/recuperar', Recuperar_pass_app);

/*** --------------------- */

/** RUTAS SISTEMA_WEB PAGINA DE LIMPIECITO */

// para documentos
const Documento_web = require('./routes/sistema_web/Documentos');
api.use('/documento_web', Documento_web);
// para formulario contactanos
const Contactanos_web = require('./routes/sistema_web/Contactanos');
api.use('/contactanos_web', Contactanos_web);
// para anuncios
const Anuncio_web = require('./routes/sistema_web/Anuncios');
// Obs. 24 (AUT-019): crear/editar/eliminar anuncios exigen sesión de Administrador; la lectura sigue libre para la web.
api.use('/anuncios_web', require('./middleware/anuncios-protegidos'));
api.use('/anuncios_web', Anuncio_web);

/*** ---------------------- */


/** RUTAS SISTEMA DOCUMENTOS CLIENTES */
const Carpeta_padre = require('./routes/doc_cliente/Carpeta_padre');
api.use('/carpeta_padre', Carpeta_padre);
const Carpeta = require('./routes/doc_cliente/Carpeta');
api.use('/carpeta', Carpeta);
const Carp_documento = require('./routes/doc_cliente/Doc_cliente');
api.use('/carpeta_documento', Carp_documento);

//RUTAS PARA EL SISTEMA EXTERNO PARA CLIENTE
//login
const Doc_login = require('./routes/sist_ext_doc_cliente/Login');
api.use('/sistema_ext_doc_login', Doc_login);
//archivos
const Doc_archivos = require('./routes/sist_ext_doc_cliente/Documentos');
api.use('/sistema_ext_doc_documentos', Doc_archivos);

const Sistema_Extranet = require('./api/sistema_extranet_cliente/routes')
api.use('/sistema_extranet',Sistema_Extranet)

/*** --------------------- */

/*** PARA RUTAS SISTEMA PEV */
//api.use(process.env.PREFIJO,indexRouter)
const Sector = require('./api/apartado_listas_pev/sectores/routes');
api.use('/sector', Sector);
const Area = require('./api/apartado_listas_pev/areas/routes');
api.use('/area', Area);
const Tarea = require('./api/apartado_listas_pev/tareas/routes');
api.use('/tarea', Tarea);
const Turno = require('./api/apartado_listas_pev/turnos/routes');
api.use('/turno', Turno);
const Turnotarea = require('./api/apartado_listas_pev/turnos_tareas/routes');
api.use('/turno_tarea', Turnotarea);

/*** ---------------------- */


/*** RUTAS PARA CRONOGRAMA */
const Cronograma = require('./api/apartado_cronograma/cronograma/routes')
api.use('/cronograma', require('./middleware/alcance-supervisor-cronograma').cronograma); // RF-PEV-03: supervisor solo sus cronogramas
api.use('/cronograma', require('./middleware/tickets-cronograma-borrado')); // RF-PEV-03: no borrar líneas con tickets
api.use('/cronograma',Cronograma)

const Checkeo = require('./api/apartado_cronograma/chekeo/routes')
api.use('/checkeo',Checkeo)

/*** --------------------- */

/*** RUTAS PARA Listas PEV Trabajador */
const ListaPevTrabajador = require('./api/apartado_listas_pev/lista_pev_trabajador/router')
api.use('/lista_pev_trabajador',ListaPevTrabajador)


/*** RUTAS PARA LISTAS SUPERVISOR */
const ListaSuperTrabajador = require('./api/apartado_listas_pev/lista_super_trabajador/routes')
api.use('/lista_supervisor',ListaSuperTrabajador)


/*** --------------------- */


/** RUTAS PARA SISTEMA INTRANET */
const AccesoLaboral = require('./api/sistema_intranet/accesos_laborales/routes');
api.use('/acces_laboral', AccesoLaboral);

const ClienteTrabajador = require('./api/sistema_intranet/clientes-trabajador/routes')
api.use('/cliente-trabajador',ClienteTrabajador)

/**+ ----------- */

// app.use('/api-aseo', api);
app.use(process.env.PREFIJO, api);
// RF-CAJA-01 (N2): el alias versionado del router legacy de caja exige token y rol Admin (el prefijo legacy no cambia).
const { autenticar, requerirRol } = require('./middleware/auth');
const { ROL_ADMIN_NOMBRES } = require('./services/constantes');
app.use(process.env.PREFIJO + '/api/v1/caja', autenticar, requerirRol.apply(null, ROL_ADMIN_NOMBRES));
app.use(process.env.PREFIJO + '/api/v1', api); // RNF-API-01: alias versionado del mismo router

// RF-CAJA-02: router nuevo, SOLO bajo /api/v1 (no en el prefijo legacy ni en `api`/routes.js legacy).
const LiquidacionesV1 = require('./api/apartado_base/liquidacion/routes-v1');
app.use(process.env.PREFIJO + '/api/v1/liquidaciones', LiquidacionesV1);

// RF-CAJA-01: resumen/cierre/reapertura/historial de caja por periodo (solo Admin).
const CajasV1 = require('./api/apartado_base/caja/routes-v1');
app.use(process.env.PREFIJO + '/api/v1/cajas', CajasV1);

// RF-BOD-01 (solicitudes de insumos/EPP) y RF-BOD-03 (proveedores, órdenes de compra), SOLO bajo /api/v1.
const BodegaV1 = require('./api/v1/bodega/routes');
app.use(['/stock-rapido', '/producto-modelos'].map((r) => process.env.PREFIJO + '/api/v1/bodega' + r), require('./middleware/auth').autenticar, require('./middleware/tope-stock-manual').v1Bodega); // tope de stock manual, tras la sesión
app.use(process.env.PREFIJO + '/api/v1/bodega', BodegaV1);

// RF-FAC-01: estado de pago de ingresos/egresos (facturas), SOLO bajo /api/v1 (solo Admin).
const FacturasV1 = require('./api/v1/facturas/routes');
app.use(process.env.PREFIJO + '/api/v1', FacturasV1);
// RF-BI-05: aprobar/rechazar/finalizar reservas con validación de estado, auditoría y correo (solo Admin).
app.use(process.env.PREFIJO + '/api/v1/reservas', autenticar, requerirRol.apply(null, ROL_ADMIN_NOMBRES), require('./api/v1/reservas/routes'));
// Reabrir centro de costo cerrado por error (motivo + auditoría REAPERTURA), SOLO bajo /api/v1.
app.use(process.env.PREFIJO + '/api/v1/centros-costo', require('./api/v1/centros-costo/routes'));

// RF-BOD-01: centros de costo de los usuarios Supervisor (solo Admin, dentro del router).
app.use(process.env.PREFIJO + '/api/v1/usuarios', require('./api/v1/usuarios/routes'));

// RNF-SEC-02: consulta de auditoría (solo lectura, solo Admin).
const AuditoriaV1 = require('./api/v1/auditoria/routes');
app.use(process.env.PREFIJO + '/api/v1/auditoria', autenticar, requerirRol.apply(null, ROL_ADMIN_NOMBRES), AuditoriaV1);

// RF-WEB-02: publicar/despublicar documentos como PDF descargables (solo Admin).
const ArchivosV1 = require('./api/v1/archivos/routes');
app.use(process.env.PREFIJO + '/api/v1/archivos', autenticar, requerirRol.apply(null, ROL_ADMIN_NOMBRES), ArchivosV1);
// RNF-SEC-01 (AUT-015): contenido de documentos internos con sesión (Administrador; LVL_ARCHIVO es el rol de consulta de Archivo).
app.get(process.env.PREFIJO + '/api/v1/documentos/:id/contenido', require('./middleware/acceso-documentos').registrarAcceso); // RNF-SEC-02: VER_DOCUMENTO
app.use(process.env.PREFIJO + '/api/v1/documentos', autenticar, requerirRol.apply(null, ROL_ADMIN_NOMBRES.concat(['LVL_ARCHIVO'])), require('./api/v1/documentos/routes'));

// RF-WEB-02: portal público de PDFs (sin auth, con rate limit por IP dentro del router).
const PublicV1 = require('./api/v1/public/routes');
app.use(process.env.PREFIJO + '/api/v1/public', PublicV1);

// RF-WEB-03: publicaciones del sitio (solo Admin).
const PublicacionesV1 = require('./api/v1/web/publicaciones/routes');
app.use(process.env.PREFIJO + '/api/v1/web/publicaciones', autenticar, requerirRol.apply(null, ROL_ADMIN_NOMBRES), PublicacionesV1);
// Obs. 23 (AUT-019): reemplazar la imagen del anuncio legacy (solo Admin).
app.use(process.env.PREFIJO + '/api/v1/web/anuncios', autenticar, requerirRol.apply(null, ROL_ADMIN_NOMBRES), require('./api/v1/web/anuncios/routes'));

// RF-WEB-01: catálogo del sitio (solo Admin); el listado público está en /api/v1/public/catalogo.
const CatalogoV1 = require('./api/v1/web/catalogo/routes');
app.use(process.env.PREFIJO + '/api/v1/web/catalogo', autenticar, requerirRol.apply(null, ROL_ADMIN_NOMBRES), CatalogoV1);

// RF-PEV-01: asignación masiva (solo Admin). Va antes de /api/v1/pev para que ese router no la capture.
const PevMasivaV1 = require('./api/v1/pev/masiva/routes');
app.use(process.env.PREFIJO + '/api/v1/pev/asignaciones-masivas', autenticar, requerirRol.apply(null, ROL_ADMIN_NOMBRES), PevMasivaV1);

// RF-PEV-02a: actividades y asignaciones PEV (solo Admin).
const PevV1 = require('./api/v1/pev/routes');
// RF-PEV-02c: app laboral y extranet supervisor (token laboral). Se montan ANTES del gate Admin de
// /api/v1/pev para que /pev/trabajador y /pev/supervisor no caigan en autenticar + requerirRol(Admin).
const { autenticarLaboral, exigirSupervisor } = require('./middleware/auth-laboral');
const PevLaboralV1 = require('./api/v1/pev/laboral/routes');
app.use(process.env.PREFIJO + '/api/v1/pev/trabajador', autenticarLaboral, PevLaboralV1.trabajador);
app.use(process.env.PREFIJO + '/api/v1/pev/supervisor', autenticarLaboral, exigirSupervisor, PevLaboralV1.supervisor);
app.use(process.env.PREFIJO + '/api/v1/pev', autenticar, requerirRol.apply(null, ROL_ADMIN_NOMBRES), PevV1);

// RF-BI-01a: analytics (solo GET); roles por sub-recurso dentro del router (D-145).
const AnalyticsV1 = require('./api/v1/analytics/routes');
app.use(process.env.PREFIJO + '/api/v1/analytics', autenticar, AnalyticsV1);
// RF-PEV-03 (AUT-055): tickets por proceso del cronograma. Prefijo propio para no pasar por el router legacy /cronograma.
app.use(process.env.PREFIJO + '/api/v1/cronograma-tickets', autenticar, require('./middleware/auth').revalidarUsuario, requerirRol.apply(null, require('./services/pev/tickets-cronograma').ROLES_TICKETS), require('./api/v1/cronograma/routes'));

app.use(process.env.PREFIJO + '/api/v1', require('./middleware/errores').noEncontrado); // RNF-API-02: 404 JSON solo en /api/v1
app.use(require('./middleware/errores').manejadorErrores); // RNF-API-02: debe ir después de las rutas

// const port = process.env.PORT || 3000;
const port = process.env.PORT || 3000;

app.listen(port, function () {
  console.log(`servidor corriendo en el puerto:  ${port}`);
});

/*** RUTAS PARA SOLICITUDES CORREOS CRONOGRAMA */
const Solicitud = require('./api/apartado_doc_cliente/solicitud/routes')
api.use('/solicitud',Solicitud)
/**+ ----------- */


/** FUNCIONES PROGRAMADAS */
const FuncionProgramada = require('./routes/doc_cliente/Funcion_programada');

// Tiene que realizarse 1 vez cada día
cron.schedule('0 18 * * *', async () => {
  await FuncionProgramada.mandarCorreo();
});

// cron.schedule('* * * * *', async () => {
//   await FuncionProgramada.mandarCorreo()
// })

//Se realiza cada lunes a las 7 am
cron.schedule('0 7 * * 1', async () => {
  await FuncionProgramada.vaciar_tabla();
});

// RF-CAJA-01: apertura automatica de la caja del mes, dia 1 a las 00:05 (America/Santiago).
// Apagada por defecto; se enciende con CAJA_APERTURA_AUTOMATICA=true (ver .env.example).
if (process.env.CAJA_APERTURA_AUTOMATICA === 'true') {
  const { jobAperturaMensual } = require('./services/caja/apertura');
  cron.schedule('5 0 1 * *', jobAperturaMensual, { timezone: 'America/Santiago' });
}
