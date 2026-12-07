/**
 * BORRA todos los datos de la BD LOCAL y la vuelve a poblar con ~12 meses de operación ficticia y coherente
 * (caja encadenada, centros de costo, liquidaciones, bodega con kardex, PEV, reservas, documentos y web).
 * Conserva: roles, admin@limpiecito.com, saludes, seguros, instituto_previsiones, configuracion y SequelizeMeta.
 * Las cuentas de prueba (*@limpiecito.test, *@cliente.test, *@correo.test) reutilizan la clave que ya tenía
 * administrador@limpiecito.test; si no existe, hay que pasar CLAVE_PRUEBA.
 *
 * Uso (desde limpi_back/), con respaldo previo (mysqldump):
 *   PERMITIR_DATOS_PRUEBA=1 node scripts/reset-datos-anual.js
 * Todo corre en una sola transacción: si algo falla, la BD queda como estaba.
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');
const db = require('../database/database');
const { valorizar } = require('../services/bodega/kardex');
const { conciliarProducto } = require('../services/bodega/conciliacion');

const CONSERVAR = ['SequelizeMeta', 'roles', 'usuarios', 'saludes', 'seguros', 'instituto_previsiones', 'configuracion'];
const ADMIN = 'admin@limpiecito.com';

let t;
const q = (s, r) => db.sequelize.query(s, { replacements: r || {}, type: db.sequelize.QueryTypes.SELECT, transaction: t });
const x = async (s, r) => (await db.sequelize.query(s, { replacements: r || {}, transaction: t }))[0];
// Los nombres de tabla y columna salen solo de este archivo; los valores van parametrizados.
async function ins(tabla, datos) {
  const cols = Object.keys(datos);
  const r = {};
  cols.forEach((c, i) => { r['v' + i] = datos[c]; });
  const res = await db.sequelize.query('INSERT INTO `' + tabla + '` (' + cols.map((c) => '`' + c + '`').join(',') + ') VALUES (' +
    cols.map((c, i) => ':v' + i).join(',') + ')', { replacements: r, transaction: t, type: db.sequelize.QueryTypes.INSERT });
  return res[0];
}
async function upd(tabla, id, datos) {
  const cols = Object.keys(datos);
  const r = { id: id };
  cols.forEach((c, i) => { r['v' + i] = datos[c]; });
  await x('UPDATE `' + tabla + '` SET ' + cols.map((c, i) => '`' + c + '` = :v' + i).join(',') + ' WHERE id = :id', r);
}

// ---- azar determinístico ----
let semilla = 20261204;
const azar = () => { semilla = (semilla * 1103515245 + 12345) % 2147483648; return semilla / 2147483648; };
const entre = (a, b) => a + Math.floor(azar() * (b - a + 1));
const elegir = (xs) => xs[Math.floor(azar() * xs.length)];
const barajar = (xs) => xs.map((v) => [azar(), v]).sort((a, b) => a[0] - b[0]).map((p) => p[1]);
const miles = (a, b) => entre(a, b) * 1000;

// ---- fechas "ingenuas" en hora de Santiago (así guarda la BD); UTC se usa solo como calendario ----
const fecha = (a, m, d) => new Date(Date.UTC(a, m - 1, d));
const dia = (d) => d.toISOString().slice(0, 10);
const masDias = (d, n) => new Date(d.getTime() + n * 86400000);
const dos = (n) => String(n).padStart(2, '0');
const hora = (d, h, m) => dia(d) + ' ' + dos(h) + ':' + dos(m || 0) + ':00';
const HOY = new Date(new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Santiago' }) + 'T00:00:00Z');
const INICIO = fecha(HOY.getUTCFullYear() - 1, HOY.getUTCMonth() + 1, 1);
const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];

function rut(n) {
  let suma = 0;
  String(n).split('').reverse().forEach((c, i) => { suma += Number(c) * (2 + (i % 6)); });
  const r = 11 - (suma % 11);
  return n + '-' + (r === 11 ? '0' : r === 10 ? 'K' : r);
}
const sinTildes = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '.');

function pdf(ruta, titulo) {
  const abs = path.resolve(__dirname, '..', ruta);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  const texto = 'BT /F1 14 Tf 50 750 Td (' + sinTildes(titulo).replace(/\./g, ' ') + ' - documento ficticio) Tj ET';
  const objetos = ['<</Type/Catalog/Pages 2 0 R>>', '<</Type/Pages/Kids[3 0 R]/Count 1>>',
    '<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Resources<</Font<</F1 4 0 R>>>>/Contents 5 0 R>>',
    '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>', '<</Length ' + texto.length + '>>stream\n' + texto + '\nendstream'];
  let salida = '%PDF-1.4\n';
  const pos = objetos.map((o, i) => { const p = salida.length; salida += (i + 1) + ' 0 obj' + o + 'endobj\n'; return p; });
  const xref = salida.length;
  salida += 'xref\n0 6\n0000000000 65535 f \n' + pos.map((p) => String(p).padStart(10, '0') + ' 00000 n \n').join('') +
    'trailer<</Size 6/Root 1 0 R>>\nstartxref\n' + xref + '\n%%EOF';
  fs.writeFileSync(abs, salida);
}

function exigirLocal() {
  const host = db.sequelize.config.host || db.sequelize.options.host;
  if (process.env.NODE_ENV === 'production' || ['localhost', '127.0.0.1', '::1'].indexOf(host) === -1) {
    throw new Error('solo corre contra una BD local (host actual: ' + host + ')');
  }
  if (process.env.PERMITIR_DATOS_PRUEBA !== '1') throw new Error('defina PERMITIR_DATOS_PRUEBA=1: este script BORRA los datos de la BD local');
}

const ctx = {}; // ids y estado compartido
const auditar = (fechaHora, usuario, entidad, id, accion, despues, antes, motivo) => ins('auditoria', {
  usuario_id: usuario, contexto_usuario: 'usuarios', entidad: entidad, entidad_id: String(id), accion: accion,
  valores_antes: antes ? JSON.stringify(antes) : null, valores_despues: despues ? JSON.stringify(despues) : null,
  motivo: motivo || null, ip: '127.0.0.1', created_at: fechaHora
});

async function limpiarYCuentas() {
  const previa = (await q("SELECT password FROM usuarios WHERE correo = 'administrador@limpiecito.test' LIMIT 1"))[0];
  const clave = process.env.CLAVE_PRUEBA;
  assert((clave && clave.length >= 8) || previa, 'defina CLAVE_PRUEBA (mínimo 8 caracteres) para las cuentas de prueba');
  ctx.hash = clave ? bcrypt.hashSync(clave, 10) : previa.password;
  const admin = (await q('SELECT id FROM usuarios WHERE correo = :c', { c: ADMIN }))[0];
  assert(admin, 'no existe ' + ADMIN + '; no se borra nada');
  ctx.admin = admin.id;

  const tablas = await q("SELECT TABLE_NAME n FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_TYPE = 'BASE TABLE'");
  await x('SET FOREIGN_KEY_CHECKS = 0');
  for (const { n } of tablas) if (CONSERVAR.indexOf(n) === -1) await x('DELETE FROM `' + n + '`');
  await x('DELETE FROM usuarios WHERE id <> :id', { id: admin.id });
  await x('SET FOREIGN_KEY_CHECKS = 1');

  const roles = await q('SELECT id, nombre FROM roles WHERE estado = 1');
  ctx.usuarios = {};
  const nombres = { Administrador: ['Carolina', 'Soto'], Operaciones: ['Rodrigo', 'Pizarro'], RRHH: ['Yocelyn', 'Araya'], Supervisor: ['Marcela', 'Vidal'] };
  for (const r of roles) {
    const n = nombres[r.nombre] || ['Apoyo', 'Terreno'];
    ctx.usuarios[r.nombre] = await ins('usuarios', {
      nombre: n[0], apellido: n[1], password: ctx.hash, correo: sinTildes(r.nombre).split('.')[0] + '@limpiecito.test',
      rut: rut(15000000 + r.id * 13217), estado: 1, roleId: r.id
    });
  }
  ctx.operaciones = ctx.usuarios.Operaciones || admin.id;
}

// ---------------- Base: clientes, trabajadores, estructura PEV ----------------
const CLIENTES = [
  // nombre, encargado, tarifa mensual, inicio, fin
  ['Clínica Santa Elena', 'Francisca Morales', 4300000, 0, null],
  ['Colegio San Ignacio', 'Hernán Paredes', 3700000, 0, null],
  ['Edificio Plaza Norte', 'Valentina Rivas', 3150000, 0, null],
  ['Oficinas Torre Andes', 'Matías Cárdenas', 3550000, 0, null],
  ['Supermercado El Roble', 'Daniela Núñez', 3900000, 0, null],
  ['Centro Médico Los Aromos', 'Ignacio Bravo', 3450000, 0, null],
  ['Gimnasio Vital Center', 'Camila Orellana', 2950000, 0, '2026-08-31'],
  ['Constructora Cordillera', 'Sebastián Leiva', 3600000, '2026-09-01', null]
];
const ZONAS = [['Piso 1', ['Recepción', 'Baños públicos']], ['Piso 2', ['Oficinas', 'Casino']]];
const TAREAS = {
  'Recepción': ['Limpieza de pisos', 'Limpieza de vidrios'], 'Baños públicos': ['Sanitización de baños', 'Limpieza de pisos'],
  'Oficinas': ['Aseo de escritorios', 'Limpieza de vidrios'], 'Casino': ['Sanitización de mesones', 'Limpieza de pisos']
};
const NOMBRES = ['María', 'Juan', 'Rosa', 'Pedro', 'Ana', 'Luis', 'Carmen', 'Jorge', 'Patricia', 'Claudio', 'Sandra', 'Víctor', 'Elizabeth', 'Mauricio',
  'Verónica', 'Héctor', 'Johanna', 'Cristián', 'Margarita', 'Felipe', 'Yasna', 'Manuel', 'Nicole', 'Álvaro', 'Paola', 'Esteban', 'Gladys'];
const APELLIDOS = ['Díaz', 'Contreras', 'Muñoz', 'Rojas', 'Sepúlveda', 'Fuentes', 'Hernández', 'Torres', 'Araya', 'Flores', 'Espinoza', 'Valenzuela',
  'Castillo', 'Tapia', 'Reyes', 'Gutiérrez', 'Castro', 'Pizarro', 'Álvarez', 'Vásquez', 'Sánchez', 'Fernández', 'Ramírez', 'Carrasco', 'Gómez', 'Cortés', 'Herrera'];

let nTrab = 0;
async function nuevoTrabajador(ingreso, supervisor) {
  const i = nTrab++;
  const nombre = NOMBRES[i % NOMBRES.length];
  const apellido = APELLIDOS[(i * 7) % APELLIDOS.length];
  const correo = sinTildes(nombre + ' ' + apellido) + '@limpiecito.test';
  const sueldo = supervisor ? miles(660, 720) : miles(540, 590);
  const datos = { sueldo_base: sueldo, gratificacion: 25, responsabilidad: supervisor ? 60000 : 0, colacion: 45000, movilizacion: 40000, alimentacion: 0, cant_familia: entre(0, 2), valor_carga_familia: 15000 };
  const dato = await ins('dato_liquidaciones', datos);
  const acceso = await ins('acceso_trabajadores', { correo: correo, password: ctx.hash, estado: 1 });
  const afp = elegir(ctx.afps);
  const salud = azar() < 0.8 ? ctx.saludes[0] : elegir(ctx.saludes);
  const id = await ins('trabajadores', {
    nombre: nombre, apellido: apellido, rut: rut(11000000 + i * 391733), telefono: 911000000 + i * 73331, telefono_emergencia: 922000000 + i * 51977,
    correo: correo, direccion: elegir(['Av. Matta', 'Los Pinos', 'San Pablo', 'Gran Avenida', 'Av. La Florida']) + ' ' + entre(100, 4800) + ', Santiago',
    fecha_nacimiento: hora(fecha(entre(1970, 2002), entre(1, 12), entre(1, 28)), 0), sexo: i % 2 === 0 ? '2' : '1', estado: 1, n_empleado: 1001 + i,
    fecha_inicio_contrato: hora(ingreso, 9), fecha_termino_contrato: '2027-12-31 09:00:00', enfermedad_cronica: azar() < 0.1 ? 'Hipertensión' : 'Ninguna',
    saludeId: salud.id, seguroId: ctx.seguro.id, institutoPrevisioneId: afp.id, datoLiquidacioneId: dato, accesoTrabajadoreId: acceso
  });
  await ins('vestimentas', { polera_talla: elegir(['S', 'M', 'L', 'XL']), pantalon_talla: String(entre(38, 48)), zapato_talla: String(entre(36, 44)), chaqueta_talla: elegir(['M', 'L', 'XL']), otros: '', trabajadoreId: id });
  if (supervisor || i % 6 === 1) await ins('accesos_laborales', { correo: correo, password: ctx.hash, estado: 1, tipo: supervisor ? 1 : 0, trabajadoreId: id });
  return { id: id, nombre: nombre, apellido: apellido, n: 1001 + i, datos: datos, afp: afp, salud: salud, supervisor: !!supervisor, constancia: 0.82 + azar() * 0.17 };
}

async function asignar(c, area, trabajador, desde) {
  for (const tarea of area.tareas) {
    tarea.asignacion = await ins('actividad_asignaciones', {
      actividad_id: tarea.actividad, area_id: area.id, trabajador_id: trabajador.id, tarea_id: tarea.id, turno_id: c.turno,
      fecha_desde: dia(desde), estado: 'ACTIVA', activa_flag: 1, origen: 'APP', created_by: ctx.operaciones, created_at: hora(desde, 9), updated_at: hora(desde, 9)
    });
  }
}
async function cerrarAsignaciones(areas, hasta, motivo) {
  for (const area of areas) {
    for (const tarea of area.tareas) {
      await upd('actividad_asignaciones', tarea.asignacion, { estado: 'CERRADA', activa_flag: null, fecha_hasta: dia(hasta), motivo: motivo, cerrada_by: ctx.operaciones, cerrada_at: hora(hasta, 18), updated_at: hora(hasta, 18) });
    }
  }
}

async function base() {
  ctx.afps = await q('SELECT id, comision FROM instituto_previsiones WHERE estado = 1');
  ctx.saludes = await q('SELECT id, comision FROM saludes WHERE estado = 1 ORDER BY id');
  ctx.seguro = (await q('SELECT id, comision FROM seguros ORDER BY id LIMIT 1'))[0];
  ctx.clientes = [];
  ctx.trabajadores = [];

  for (const [i, c] of CLIENTES.entries()) {
    const inicio = c[3] ? new Date(c[3] + 'T00:00:00Z') : INICIO;
    const fin = c[4] ? new Date(c[4] + 'T00:00:00Z') : null;
    const dominio = sinTildes(c[0]).replace(/\./g, '');
    const cli = { nombre: c[0], tarifa: c[2], inicio: inicio, fin: fin };
    cli.id = await ins('clientes', {
      representante: c[0], encargado_contrato: c[1], fecha_facturacion: hora(masDias(inicio, 4), 9), fecha_inicio_contrato: hora(c[3] ? inicio : fecha(2024, 3 + i, 1), 9),
      fecha_termino_contrato: hora(fin || fecha(2027, 12, 31), 18), cant_trabajadores: 3, correo_encargado: sinTildes(c[1]) + '@cliente.test',
      numero_contacto: 933000000 + i * 111111, valor_factura: c[2], otra_informacion: fin ? 'Contrato finalizado por término de arriendo del local' : '', estado: fin ? 0 : 1
    });
    await ins('acceso_clientes', { nombre: c[1], correo: dominio + '@cliente.test', password: ctx.hash, clienteId: cli.id });
    cli.turno = await ins('turnos', { nombre: 'Turno ' + (i % 2 ? 'Tarde' : 'Mañana') + ' ' + c[0], estado: 1, clienteId: cli.id });

    const actividades = {};
    cli.sectores = [];
    for (const [zona, areas] of ZONAS) {
      const sector = { id: await ins('sectores', { nombre: zona, estado: 1, clienteId: cli.id }), areas: [] };
      for (const nombreArea of areas) {
        const area = { id: await ins('areas', { nombre: nombreArea, estado: 1, sectoreId: sector.id }), tareas: [] };
        for (const nombre of TAREAS[nombreArea]) {
          if (!actividades[nombre]) {
            actividades[nombre] = await ins('actividades', { cliente_id: cli.id, nombre: nombre, estado: 1, origen: 'APP', created_by: ctx.operaciones, created_at: hora(inicio, 8), updated_at: hora(inicio, 8) });
            for (const [orden, paso, columna] of [[1, 'Despolvado', 'despolvado'], [2, 'Aplicación de producto', 'aplicacion_producto'], [3, 'Abrillantado', 'abrillantado']]) {
              await ins('actividad_pasos', { actividad_id: actividades[nombre], orden: orden, nombre: paso, columna_legacy: columna, estado: 1 });
            }
          }
          const id = await ins('tareas', { nombre: nombre, estado: 1, areaId: area.id, actividadId: actividades[nombre] });
          await ins('turnos_tareas', { turnoId: cli.turno, tareaId: id, estado: 1 });
          area.tareas.push({ id: id, actividad: actividades[nombre] });
        }
        sector.areas.push(area);
      }
      cli.sectores.push(sector);
    }
    ctx.clientes.push(cli);
  }

  // Equipo por cliente: supervisor + un auxiliar por sector. El cliente nuevo hereda el equipo del que terminó.
  for (const c of ctx.clientes) {
    if (c.inicio > INICIO) c.equipo = ctx.clientes[6].equipo.slice();
    else c.equipo = [await nuevoTrabajador(fecha(2024, entre(1, 12), 1), true), await nuevoTrabajador(fecha(2024, entre(1, 12), 1)), await nuevoTrabajador(fecha(2025, entre(1, 9), 1))];
  }
}

async function iniciarCliente(c, d) {
  for (const [i, s] of c.sectores.entries()) for (const a of s.areas) await asignar(c, a, c.equipo[i + 1], d);
}

/** Rotación: un auxiliar deja la empresa y entra su reemplazo. */
async function reemplazar(c, puesto, d, motivo) {
  const sale = c.equipo[puesto];
  const areas = c.sectores[puesto - 1].areas;
  await cerrarAsignaciones(areas, masDias(d, -1), motivo);
  await upd('trabajadores', sale.id, { estado: 0, fecha_termino_contrato: hora(masDias(d, -1), 18) });
  await x('UPDATE accesos_laborales SET estado = 0 WHERE trabajadoreId = :id', { id: sale.id });
  await x('UPDATE acceso_trabajadores a JOIN trabajadores tr ON tr.accesoTrabajadoreId = a.id SET a.estado = 0 WHERE tr.id = :id', { id: sale.id });
  const entra = await nuevoTrabajador(d);
  await documentosTrabajador(entra, d);
  c.equipo[puesto] = entra;
  for (const a of areas) await asignar(c, a, entra, d);
}

// ---------------- Documentos ----------------
let nCli = 0;
async function documentosCategorias() {
  ctx.categorias = {};
  for (const [nombre, tipo] of [['Contrato', 'trabajador'], ['Cedula de identidad', 'trabajador'], ['Certificado de antecedentes', 'trabajador'], ['Liquidaciones', 'general'], ['Reglamento interno', 'general']]) {
    ctx.categorias[nombre] = await ins('categoria_documentos', { nombre: nombre, descripcion: 'Documentos de tipo ' + nombre, tipo: tipo, estado: 1 });
  }
}
async function documento(nombre, url, categoria, d, publico) {
  pdf(url, nombre);
  return ins('documentos', { nombre: nombre, fecha_subida: hora(d, 11), url: url, estado: 1, categoriaDocumentoId: ctx.categorias[categoria], publico: publico ? 1 : 0, fecha_publicacion: publico ? hora(d, 11) : null });
}
async function documentosTrabajador(tr, d) {
  ctx.trabajadores.push(tr);
  for (const [k, cat] of ['Contrato', 'Cedula de identidad', 'Certificado de antecedentes'].entries()) {
    const id = await documento(cat + ' ' + tr.nombre + ' ' + tr.apellido, 'uploads/documentos/trab' + tr.n + '_cat' + (k + 1) + '.pdf', cat, d, false);
    await ins('trabajador_documentos', { fecha: hora(d, 11), estado: 1, trabajadoreId: tr.id, documentoId: id });
    if (azar() < 0.25) await ins('descarga_trabajador_documentos', { fecha: hora(masDias(d, entre(0, 3)), entre(9, 20), entre(0, 59)), estado: 1, trabajadoreId: tr.id, documentoId: id });
  }
}
async function carpetasCliente(c) {
  const padre = await ins('carpeta_padres', { cant_documento: 0, clienteId: c.id });
  c.carpetaPadre = padre;
  c.carpetas = {};
  for (const n of ['Contratos', 'Informes mensuales', 'Certificados']) c.carpetas[n] = await ins('carpetas', { nombre: n, padreId: padre });
}
async function docCliente(c, carpeta, nombre, d) {
  const url = 'uploads/clientes/c' + c.id + '_' + (++nCli) + '.pdf';
  pdf(url, nombre);
  await ins('doc_clientes', { nombre: nombre, url: url, fecha: dia(d), carpetaId: c.carpetas[carpeta] });
  await x('UPDATE carpeta_padres SET cant_documento = cant_documento + 1 WHERE id = :id', { id: c.carpetaPadre });
}

// ---------------- Bodega ----------------
const PRODUCTOS = [
  // nombre, categoría, costo, stock mínimo, proveedor
  ['Cloro gel 5L', 'INSUMO', 3400, 25, 1], ['Desinfectante amonio cuaternario 5L', 'INSUMO', 6900, 20, 1], ['Detergente industrial 5L', 'INSUMO', 4600, 20, 1],
  ['Cera autobrillo 5L', 'INSUMO', 8200, 12, 1], ['Limpiavidrios 5L', 'INSUMO', 3900, 15, 1], ['Desengrasante 5L', 'INSUMO', 5800, 12, 1],
  ['Papel higiénico jumbo (pack 4)', 'INSUMO', 5200, 30, 2], ['Toalla de papel interfoliada', 'INSUMO', 2600, 40, 2], ['Bolsa de basura 110x120 (50u)', 'INSUMO', 4300, 30, 2],
  ['Jabón líquido 5L', 'INSUMO', 4100, 15, 2], ['Mopa de microfibra', 'INSUMO', 3200, 15, 3], ['Paño de microfibra', 'INSUMO', 900, 50, 3],
  ['Escobillón', 'INSUMO', 2900, 10, 3], ['Esponja abrasiva (pack 10)', 'INSUMO', 1800, 20, 3], ['Guantes de nitrilo (caja 100)', 'EPP', 6500, 15, 4],
  ['Guantes de goma', 'EPP', 1300, 30, 4], ['Mascarilla desechable (caja 50)', 'EPP', 2400, 12, 4], ['Antiparras de seguridad', 'EPP', 2800, 8, 4],
  ['Zapato de seguridad', 'EPP', 18900, 6, 4], ['Pechera impermeable', 'EPP', 4700, 8, 4]
];
const PROVEEDORES = [['Distribuidora Aseo Sur', 'Paula Rojas'], ['Papeles Industriales Maipo', 'Carla Fuentes'], ['Suministros de Limpieza Andes', 'Luis Pérez'], ['Seguridad Industrial del Pacífico', 'Jorge Muñoz']];

async function mover(p, tipo, cantidad, costoEntrada, cuando, extra) {
  const v = valorizar(p.stock, p.valor, cantidad, costoEntrada);
  const id = await ins('movimientos_bodega', Object.assign({
    producto_id: p.id, tipo: tipo, cantidad: cantidad, usuario_id: ctx.operaciones, contexto_usuario: 'usuarios', created_at: cuando,
    stock_anterior: p.stock, stock_resultante: p.stock + cantidad, costo_unitario: v.costo_unitario, valor_movimiento: v.valor_movimiento,
    valor_saldo_anterior: p.valor, valor_saldo_resultante: v.valor_saldo_resultante, estado: 'CONFIRMADO'
  }, extra));
  p.stock += cantidad;
  p.valor = v.valor_saldo_resultante;
  await upd('productos', p.id, { stock: p.stock });
  return { id: id, valor: v.valor_movimiento, costo: v.costo_unitario };
}
const costoPromedio = (p) => (p.stock > 0 ? Math.round(p.valor / p.stock) : p.costo);

async function catalogoBodega() {
  ctx.proveedores = [];
  for (const [i, [nombre, contacto]] of PROVEEDORES.entries()) {
    const email = 'ventas@' + sinTildes(nombre).replace(/\./g, '') + '.test';
    ctx.proveedores.push({ email: email, id: await ins('proveedores', { nombre: nombre, rut: rut(76100200 + i * 41117), email: email, telefono: '+5622' + (2345000 + i * 111), contacto: contacto, activo: 1, created_at: hora(INICIO, 8), updated_at: hora(INICIO, 8) }) });
  }
  ctx.productos = [];
  for (const [nombre, categoria, costo, minimo, prov] of PRODUCTOS) {
    const p = { nombre: nombre, categoria: categoria, costo: costo, minimo: minimo, prov: ctx.proveedores[prov - 1], stock: 0, valor: 0, enCamino: 0 };
    p.id = await ins('productos', { nombre: nombre, descripcion: nombre, tipo: 1, estado: 1, stock: 0, precio: costo, proveedor_id: p.prov.id, costo_unitario: costo, stock_minimo: minimo, categoria: categoria });
    await mover(p, 'SALDO_INICIAL', minimo * 3 + entre(0, minimo), costo, hora(INICIO, 8), { motivo: 'Saldo inicial del producto', contexto_usuario: 'SISTEMA', usuario_id: null });
    ctx.productos.push(p);
  }
}

async function crearOrden(prov, lineas, d, estado) {
  const borrador = estado === 'BORRADOR';
  const orden = { prov: prov, items: [] };
  orden.id = await ins('ordenes_compra', { proveedor_id: prov.id, estado: estado, enviada_at: borrador ? null : hora(d, 11), enviada_a_email: borrador ? null : prov.email, created_by: ctx.operaciones, created_at: hora(d, 10), updated_at: hora(d, 11) });
  for (const [p, cantidad] of lineas) {
    const costo = Math.round(p.costo * (0.97 + azar() * 0.07));
    orden.items.push({ p: p, cantidad: cantidad, costo: costo, id: await ins('orden_compra_items', { orden_id: orden.id, producto_id: p.id, cantidad: cantidad, cantidad_recibida: 0, costo_unitario: costo, cantidad_rechazada: 0 }) });
    if (!borrador) p.enCamino += cantidad;
  }
  await auditar(hora(d, 10), ctx.operaciones, 'ordenes_compra', orden.id, 'CREAR', { proveedor_id: prov.id, estado: 'BORRADOR' });
  if (!borrador) await auditar(hora(d, 11), ctx.operaciones, 'ordenes_compra', orden.id, 'ENVIAR', { estado: 'ENVIADA', enviada_a_email: prov.email });
  return orden;
}

let nFactura = 40500;
async function recibir(orden, d, parcial) {
  const numero = String(++nFactura);
  const rec = await ins('recepciones_compra', { orden_id: orden.id, fecha_recepcion: hora(d, 12), documento_tipo: 'FACTURA', documento_numero: numero, observacion: parcial ? 'Entrega parcial: el proveedor despacha el saldo después' : null, estado: 'CONFIRMADA', historica: 0, created_by: ctx.operaciones, contexto_usuario: 'usuarios', created_at: hora(d, 12) });
  let total = 0;
  for (const [i, item] of orden.items.entries()) {
    const rechazada = i === 0 && azar() < 0.07 ? Math.min(2, item.cantidad) : 0;
    const cantidad = parcial ? Math.floor(item.cantidad / 2) : item.cantidad - rechazada;
    const linea = await ins('recepcion_items', { recepcion_id: rec, orden_item_id: item.id, producto_id: item.p.id, cantidad: cantidad, costo_unitario: item.costo, cantidad_rechazada: rechazada, motivo_rechazo: rechazada ? 'Envases dañados en el transporte' : null });
    if (cantidad > 0) {
      const m = await mover(item.p, 'ENTRADA_COMPRA', cantidad, item.costo, hora(d, 12), { referencia_tipo: 'recepciones_compra', referencia_id: rec, referencia_linea_id: linea });
      await upd('recepcion_items', linea, { movimiento_id: m.id });
    }
    await upd('orden_compra_items', item.id, { cantidad_recibida: cantidad, cantidad_rechazada: rechazada });
    await upd('productos', item.p.id, { costo_unitario: item.costo });
    item.p.costo = item.costo;
    item.p.enCamino = Math.max(0, item.p.enCamino - (parcial ? cantidad : item.cantidad));
    total += cantidad * item.costo;
  }
  await upd('ordenes_compra', orden.id, { estado: parcial ? 'RECIBIDA_PARCIAL' : 'RECIBIDA', updated_at: hora(d, 12) });
  await auditar(hora(d, 12), ctx.operaciones, 'recepciones_compra', rec, 'CREAR', { orden_id: orden.id, total: total });
  // Factura del proveedor: se paga a ~3 semanas; las que aún no vencen quedan PENDIENTES.
  const factura = { monto: Math.round(total * 1.19), comentario: 'Factura ' + numero + ' - orden de compra N° ' + orden.id, tipo_documento: 'FACTURA', numero_documento: numero, fecha_emision: dia(d), fecha_vencimiento: dia(masDias(d, 30)) };
  const pago = masDias(d, entre(15, 25));
  if (pago <= HOY) programar(pago, () => egreso(pago, factura));
  else {
    const registro = d < inicioMesActual() ? inicioMesActual() : d;
    if (registro > d) programar(registro, () => egreso(registro, factura, true));
    else await egreso(d, factura, true);
  }
}

async function solicitud(c, d, destino) {
  const supervisor = c.equipo[0];
  const items = barajar(ctx.productos.filter((p) => p.categoria === 'INSUMO')).slice(0, entre(3, 5)).map((p) => ({ p: p, pedida: entre(3, p.minimo > 20 ? 12 : 7) }));
  if (azar() < 0.3) items.push({ p: elegir(ctx.productos.filter((p) => p.categoria === 'EPP')), pedida: entre(1, 3) });
  const creada = hora(d, entre(8, 11), entre(0, 59));
  const id = await ins('solicitudes_bodega', { trabajador_id: supervisor.id, centro_costo_id: c.centro, estado: 'PENDIENTE', observacion: elegir(['Reposición quincenal', 'Insumos para turno', 'Se agotó el stock en terreno', null]), created_at: creada, updated_at: creada });
  for (const it of items) it.id = await ins('solicitud_items', { solicitud_id: id, producto_id: it.p.id, cantidad_pedida: it.pedida, cantidad_asignada: 0, cantidad_faltante: null, created_at: creada });
  if (destino === 'PENDIENTE') return;
  if (destino === 'ANULADA') {
    await upd('solicitudes_bodega', id, { estado: 'ANULADA', anulada_at: hora(d, 15), updated_at: hora(d, 15) });
    await auditar(hora(d, 15), ctx.operaciones, 'solicitudes_bodega', id, 'ANULAR', { estado: 'ANULADA' }, { estado: 'PENDIENTE' }, 'Solicitud duplicada');
    return;
  }
  if (destino === 'PARCIAL') items[0].pedida = items[0].p.stock + entre(5, 10); // pide más de lo que hay
  let faltante = 0;
  for (const it of items) {
    const asignada = Math.min(it.p.stock, it.pedida);
    await upd('solicitud_items', it.id, { cantidad_pedida: it.pedida, cantidad_asignada: asignada, cantidad_faltante: it.pedida - asignada });
    faltante += it.pedida - asignada;
    it.asignada = asignada;
    if (asignada > 0) it.mov = await mover(it.p, 'SALIDA_SOLICITUD', -asignada, undefined, hora(d, 12), { referencia_tipo: 'solicitudes_bodega', referencia_id: id, referencia_linea_id: it.id });
  }
  const estado = faltante ? 'PARCIAL' : 'LISTA_ENTREGA';
  await upd('solicitudes_bodega', id, { estado: estado, updated_at: hora(d, 12) });
  await auditar(hora(d, 12), ctx.operaciones, 'solicitudes_bodega', id, 'CRUCE_STOCK', { estado: estado }, { estado: 'PENDIENTE' });
  if (destino !== 'ENTREGADA' || faltante) return;
  const cuando = hora(d, 17);
  const lineas = items.filter((it) => it.mov);
  const total = lineas.reduce((a, it) => a - it.mov.valor, 0);
  const lista = await ins('lista_insumos', { estado: 1, fecha: cuando, total: total, centroCostoId: c.centro, usuarioCreaId: ctx.operaciones, usuarioApruebaId: ctx.operaciones });
  for (const it of lineas) await ins('linea_insumos', { cantidad: it.asignada, precio: Math.round(-it.mov.valor / it.asignada), total_linea: -it.mov.valor, productoId: it.p.id, listaInsumoId: lista });
  await upd('solicitudes_bodega', id, { estado: 'ENTREGADA', entregada_at: cuando, lista_insumo_id: lista, updated_at: cuando });
  await auditar(cuando, ctx.operaciones, 'solicitudes_bodega', id, 'ENTREGA', { estado: 'ENTREGADA', lista_insumo_id: lista, total: total });
}

async function reposicion(d) {
  for (const prov of ctx.proveedores) {
    const bajos = ctx.productos.filter((p) => p.prov === prov && p.stock + p.enCamino < p.minimo * 2);
    if (!bajos.length) continue;
    const orden = await crearOrden(prov, bajos.map((p) => [p, Math.ceil((p.minimo * 3 - p.stock) / 5) * 5]), d, 'ENVIADA');
    const llegada = masDias(d, entre(2, 4));
    if (llegada <= HOY) programar(llegada, () => recibir(orden, llegada));
  }
}

async function conteo(d) {
  const id = await ins('inventario_conteos', { fecha: hora(d, 16), responsable_id: ctx.operaciones, contexto_usuario: 'usuarios', estado: 'APROBADO', aprobado_por: ctx.admin, aprobado_at: hora(d, 18), observacion: 'Conteo trimestral', created_at: hora(d, 16), updated_at: hora(d, 18) });
  for (const [i, p] of ctx.productos.entries()) {
    const diferencia = i % 6 === 2 && p.stock > 3 ? -entre(1, 2) : i === 11 ? entre(1, 3) : 0;
    const item = await ins('inventario_conteo_items', { conteo_id: id, producto_id: p.id, cantidad_teorica: p.stock, cantidad_contada: p.stock + diferencia, diferencia: diferencia, motivo: diferencia ? (diferencia < 0 ? 'Merma detectada' : 'Sobrante no registrado') : null });
    if (!diferencia) continue;
    const m = await mover(p, 'AJUSTE', diferencia, diferencia > 0 ? costoPromedio(p) : undefined, hora(d, 18), { referencia_tipo: 'inventario_conteos', referencia_id: id, referencia_linea_id: item, motivo: diferencia < 0 ? 'Merma detectada' : 'Sobrante no registrado' });
    await upd('inventario_conteo_items', item, { movimiento_id: m.id });
  }
  await auditar(hora(d, 18), ctx.admin, 'inventario_conteos', id, 'APROBAR', { estado: 'APROBADO' }, { estado: 'BORRADOR' });
}

async function stockRapido(d) {
  const p = elegir(ctx.productos.filter((p) => p.categoria === 'INSUMO'));
  const cantidad = entre(3, 8);
  const comentario = 'Compra de urgencia en ferretería';
  const id = await ins('stock_rapidos', { cantidad: cantidad, comentario: comentario, fecha: hora(d, 12), productoId: p.id });
  await mover(p, 'ENTRADA_MANUAL', cantidad, costoPromedio(p), hora(d, 12), { referencia_tipo: 'stock_rapidos', referencia_id: id, motivo: comentario });
}

// ---------------- Finanzas ----------------
const agenda = {};
function programar(d, fn) { (agenda[dia(d)] = agenda[dia(d)] || []).push(fn); }
const inicioMesActual = () => fecha(HOY.getUTCFullYear(), HOY.getUTCMonth() + 1, 1);

async function egreso(d, datos, pendiente) {
  const id = await ins('egresos', Object.assign({
    fecha: hora(d, 13), estado: 1, tipo: 1, usuarioId: ctx.admin, cajaId: ctx.cajas[dia(d).slice(0, 7)],
    estado_pago: pendiente ? 'PENDIENTE' : 'PAGADA', fecha_pago: pendiente ? null : dia(d)
  }, datos));
  await auditar(hora(d, 13), ctx.admin, 'egresos', id, 'CREAR', { monto: datos.monto, comentario: datos.comentario });
  return id;
}

async function gastosGenerales(d) {
  const m = d.getUTCDate();
  const mes = MESES[d.getUTCMonth()] + ' ' + d.getUTCFullYear();
  const fijo = { 3: ['Arriendo bodega y oficina', 850000], 6: ['Contabilidad externa', 280000], 10: ['Servicios básicos (luz, agua, internet)', miles(190, 260)], 14: ['Combustible y peajes', miles(280, 390)], 28: ['Sueldos de administración', 1850000], 12: ['Imposiciones administración', 420000], 18: ['Software y telefonía', 145000] }[m];
  if (fijo) await egreso(d, { monto: fijo[1], comentario: fijo[0] + ' - ' + mes });
  if (dia(d) === '2026-03-17') await egreso(d, { monto: 1690000, comentario: 'Compra lavadora de pisos industrial' });
  if (dia(d) === '2026-07-21') await egreso(d, { monto: 780000, comentario: 'Reparación furgón de reparto' });
}

let numeroCc = 100;
async function abrirMes(d) {
  const periodo = dia(d).slice(0, 7);
  ctx.periodo = periodo;
  ctx.cajas[periodo] = await ins('cajas', { fecha_inicio: periodo + '-01 12:00:00', estado: 1, usuarioId: ctx.admin, periodo: periodo, saldo_inicial: ctx.saldo, saldo_provisional: 0 });
  await auditar(periodo + '-01 12:00:00', ctx.admin, 'cajas', ctx.cajas[periodo], 'CREAR', { periodo: periodo, saldo_inicial: ctx.saldo });
  if (dia(d) === '2026-06-01') for (const c of ctx.clientes) { c.tarifa = Math.round(c.tarifa * 1.04 / 1000) * 1000; await upd('clientes', c.id, { valor_factura: c.tarifa }); }

  for (const c of ctx.clientes) {
    c.activo = c.inicio <= d && (!c.fin || c.fin >= d);
    if (!c.activo) continue;
    c.centro = await ins('centro_costos', { fecha_inicio: periodo + '-01 08:00:00', precio_servicio: c.tarifa, numero_cc: ++numeroCc, estado: 1, cajaId: ctx.cajas[periodo], clienteId: c.id });
    c.numeroCc = numeroCc;
    c.cct = [];
    for (const tr of c.equipo) c.cct.push({ tr: tr, id: await ins('centro_costo_trabajadores', { trabajadoreId: tr.id, centroCostoId: c.centro }) });

    const fin = hora(masDias(fecha(d.getUTCFullYear(), d.getUTCMonth() + 2, 1), -1), 20);
    c.cronograma = await ins('cronogramas', { mes: d.getUTCMonth() + 1, anio: d.getUTCFullYear(), fecha: periodo + '-01 08:00:00', estado: d >= inicioMesActual() ? 1 : 2, fecha_inicio: periodo + '-01 08:00:00', fecha_termino: fin, clienteId: c.id, turnoId: c.turno });
    for (const tr of c.equipo) await ins('trabajadores_cronogramas', { cronogramaId: c.cronograma, trabajadoreId: tr.id });
    c.lineas = [];
    for (const s of c.sectores) for (const a of s.areas) for (const ta of a.tareas) c.lineas.push(await ins('linea_cronogramas', { cronogramaId: c.cronograma, tareaId: ta.id }));
  }
}

/** Gasto directo del centro y, a veces, un servicio adicional facturado aparte. */
async function movimientosCentro(c, d) {
  const gasto = elegir([['Traslado de personal', 25, 70], ['Arriendo de andamio', 60, 140], ['Reposición de señalética', 15, 40], ['Colaciones turno extraordinario', 20, 60], ['Mantención de equipos en terreno', 35, 110]]);
  await ins('cc_egresos', { fecha: hora(d, 15), monto: miles(gasto[1], gasto[2]), comentario: gasto[0], centroCostoId: c.centro, tipo_documento: elegir(['BOLETA', 'FACTURA']), numero_documento: String(entre(10000, 99999)), fecha_emision: dia(d), estado_pago: 'PAGADA', fecha_pago: dia(d) });
  if (azar() < 0.15) {
    const reciente = (HOY - d) / 86400000 < 40;
    const pago = masDias(d, entre(8, 25));
    const pagado = !reciente && pago <= HOY;
    await ins('cc_ingresos', { fecha: hora(d, 15), monto: miles(90, 320), comentario: elegir(['Limpieza de alfombras', 'Lavado de fachada', 'Sanitización extraordinaria', 'Pulido de pisos']), centroCostoId: c.centro, tipo_documento: 'FACTURA', numero_documento: 'F-' + entre(5000, 5999), fecha_emision: dia(d), fecha_vencimiento: dia(masDias(d, 30)), estado_pago: pagado ? 'PAGADA' : 'PENDIENTE', fecha_pago: pagado ? dia(pago) : null });
  }
}

async function liquidaciones(d) {
  const noviembre = dia(d).slice(0, 7) === dia(masDias(inicioMesActual(), -1)).slice(0, 7);
  for (const c of ctx.clientes.filter((c) => c.activo)) {
    for (const [i, { tr, id: cct }] of c.cct.entries()) {
      const base = tr.datos;
      const dias = azar() < 0.06 ? entre(24, 29) : 30;
      const montoMes = Math.round(base.sueldo_base * dias / 30);
      const gratificacion = Math.round(montoMes * base.gratificacion / 100);
      const extras = azar() < 0.35 ? entre(2, 12) : 0;
      const valorExtras = Math.round(base.sueldo_base * 0.0077777 * extras);
      const produccion = d.getUTCMonth() === 11 ? 40000 : 0;
      const bonoProduccion = Math.round(produccion / 30 * dias);
      const responsabilidad = Math.round(base.responsabilidad / 30 * dias);
      const movilizacion = Math.round(base.movilizacion / 30 * dias);
      const carga = base.cant_familia * base.valor_carga_familia;
      const imponible = montoMes + valorExtras + gratificacion + bonoProduccion + responsabilidad;
      const haber = imponible + base.colacion + movilizacion + carga;
      const afp = Math.round(imponible * tr.afp.comision / 100);
      const salud = Math.round(imponible * tr.salud.comision / 100);
      const seguro = Math.round(imponible * ctx.seguro.comision / 100);
      const descuento = afp + salud + seguro;
      const anticipo = azar() < 0.08 ? 50000 : 0;
      const totalPago = haber - descuento;
      const liquido = totalPago - anticipo;
      const datos = {
        sueldo_base: base.sueldo_base, monto_mes: montoMes, cant_horas_extras: extras, valor_horas_extras: valorExtras, porcentaje_gratificacion: base.gratificacion,
        gratificacion: gratificacion, reajuste_retroactivo: 0, monto_indemnizacion: 0, bono_indemnizacion: 0, valor_movilizacion: movilizacion, movilizacion: base.movilizacion,
        colacion: base.colacion, monto_produccion: produccion, bono_produccion: bonoProduccion, dias_trabajados: dias, monto_responsabilidad: base.responsabilidad,
        bono_responsabilidad: responsabilidad, total_haber: haber, total_imponible: imponible, cotizacion_obligatoria: afp, salud: salud, seguro_cesantia: seguro,
        total_descuento: descuento, anticipo: anticipo, liquido_pagar: liquido, hora_faltante: 0, valor_hora_faltante: 0, cant_familiar: base.cant_familia,
        valor_carga_familiar: base.valor_carga_familia, fecha_creacion: hora(d, 10), horas_feriado: 0, valor_hora_feriado: 0, total_pago: totalPago, alimentacion: 0, tipo_trabajador: 1
      };
      // El mes recién cerrado deja algunas por pagar, para probar el pago.
      const pendiente = noviembre && i === 2 && c.numeroCc % 2 === 0;
      const id = await ins('liquidaciones', Object.assign(datos, { estado: pendiente ? 1 : 0, estado_pago: pendiente ? 'EN_ESPERA' : 'PAGADA' }));
      await upd('centro_costo_trabajadores', cct, { liquidacioneId: id });
      if (pendiente) continue;
      const idEgreso = await egreso(d, { monto: liquido, comentario: 'Pago liquidacion #' + id + ' - ' + tr.nombre + ' ' + tr.apellido + ' - CC ' + c.numeroCc, tipo: 2 });
      await upd('liquidaciones', id, { fecha_pago: dia(d), egreso_id: idEgreso, pagada_por: ctx.admin });
      await auditar(hora(d, 13), ctx.admin, 'liquidaciones', id, 'PAGO', { estado_pago: 'PAGADA', egreso_id: idEgreso }, { estado_pago: 'EN_ESPERA' });
      if (azar() < 0.2) {
        const doc = await documento('Liquidación ' + MESES[d.getUTCMonth()] + ' ' + d.getUTCFullYear() + ' - ' + tr.nombre + ' ' + tr.apellido, 'uploads/documentos/liq' + id + '.pdf', 'Liquidaciones', d, false);
        await ins('trabajador_documentos', { fecha: hora(d, 17), estado: 1, trabajadoreId: tr.id, documentoId: doc });
      }
    }
  }
}

async function cerrarCentros(d) {
  for (const c of ctx.clientes.filter((c) => c.activo)) {
    const total = (await q("SELECT (SELECT COALESCE(SUM(monto),0) FROM cc_egresos WHERE centroCostoId = :id AND estado_pago = 'PAGADA') + " +
      '(SELECT COALESCE(SUM(l.liquido_pagar),0) FROM centro_costo_trabajadores t JOIN liquidaciones l ON l.id = t.liquidacioneId WHERE t.centroCostoId = :id) + ' +
      '(SELECT COALESCE(SUM(total),0) FROM lista_insumos WHERE centroCostoId = :id AND estado = 1) total', { id: c.centro }))[0].total;
    const datos = { estado: 0, fecha_cierre: hora(d, 19), precio_servicio: c.tarifa, total_costos: Number(total), utilidad: c.tarifa - Number(total) };
    await upd('centro_costos', c.centro, datos);
    await auditar(hora(d, 19), ctx.admin, 'centro_costos', c.centro, 'CIERRE', Object.assign({ cajaId: ctx.cajas[ctx.periodo], numero_cc: c.numeroCc }, datos), { estado: 1 });
    await docCliente(c, 'Informes mensuales', 'Informe mensual ' + MESES[d.getUTCMonth()] + ' ' + d.getUTCFullYear(), d);
  }
}

async function cerrarCaja(periodo, d) {
  const id = ctx.cajas[periodo];
  const s = (await q("SELECT (SELECT COALESCE(SUM(precio_servicio),0) FROM centro_costos WHERE cajaId = :id AND estado = 0) ingresos, " +
    "(SELECT COALESCE(SUM(monto),0) FROM egresos WHERE cajaId = :id AND estado_pago = 'PAGADA' AND (estado IS NULL OR estado <> -1)) + " +
    "(SELECT COALESCE(SUM(e.monto),0) FROM cc_egresos e JOIN centro_costos c ON c.id = e.centroCostoId WHERE c.cajaId = :id AND c.estado = 0 AND e.estado_pago = 'PAGADA') egresos", { id: id }))[0];
  const ingresos = Number(s.ingresos);
  const egresos = Number(s.egresos);
  const inicial = ctx.saldo;
  const final = inicial + ingresos - egresos;
  const datos = { estado: 0, fecha_cierre: hora(d, 12), total_ingreso: ingresos, total_egreso: egresos, utilidad: ingresos - egresos, total_perdida: 0, saldo_final: final, saldo_provisional: 0, cerrada_por: ctx.admin };
  await upd('cajas', id, datos);
  await auditar(hora(d, 12), ctx.admin, 'cajas', id, 'CIERRE', datos, { estado: 1 });
  const [anio, mes] = periodo.split('-').map(Number);
  await ins('saldo_mensuales', { mes: mes, 'año': anio, saldo_inicial: inicial, ingresos: ingresos, egresos: egresos, saldo_final: final, estado: 0, fecha_creacion: periodo + '-01 08:00:00', fecha_cierre: hora(d, 12) });
  ctx.saldo = final;
  // El saldo inicial del mes en curso ya se había creado: se encadena con el cierre.
  await x('UPDATE cajas SET saldo_inicial = :s WHERE periodo > :p', { s: final, p: periodo });
}

// ---------------- PEV ----------------
const reloj = (min) => dos(Math.floor(min / 60)) + ':' + dos(min % 60) + ':00';
async function pevDelDia(c, d) {
  const abierta = (HOY - d) / 86400000 < 1;
  const entrada = c.turno % 2 ? 8 * 60 : 14 * 60;
  for (const [i, s] of c.sectores.entries()) {
    const tr = c.equipo[i + 1];
    const lista = await ins('listas_pev_trabajadores', { estado: abierta ? 1 : 2, fecha_creacion: hora(d, 7, 30), fecha_firma: abierta ? null : hora(d, 17, entre(0, 59)), fecha_chequeo: hora(d, 0), n_empleado: tr.n, sectoreId: s.id, cronogramaId: c.cronograma });
    const sup = await ins('listas_super_trabajadores', { estado: abierta ? 1 : 2, fecha_creacion: hora(d, 7, 35), fecha_firma: abierta ? null : hora(d, 18, entre(0, 59)), n_empleado: c.equipo[0].n, listaPevTrabId: lista, listasPevTrabajadoreId: lista });
    let k = 0;
    for (const area of s.areas) {
      for (const ta of area.tareas) {
        const linea = { listaPevTrabId: lista, listasPevTrabajadoreId: lista, tareaId: ta.id, asignacionId: ta.asignacion, observaciones: azar() < 0.02 ? 'Área ocupada, se realizó más tarde' : null };
        const revision = { listaSuperTrabId: sup, listasSuperTrabajadoreId: sup, tareaId: ta.id, asignacionId: ta.asignacion };
        for (let n = 1; n <= 3; n++) {
          const hecho = !(abierta && n > 1) && azar() < tr.constancia * [1, 0.85, 0.55][n - 1];
          const min = entrada + (n - 1) * 150 + k * 20 + entre(0, 15);
          linea['check_trabajador_' + n] = hecho ? 1 : 0;
          linea['hora_check_trabajador_' + n] = hecho ? reloj(min) : null;
          const revisado = hecho && !abierta && azar() < 0.9;
          revision['hora_' + n] = revisado ? reloj(min + entre(10, 40)) : null;
          revision['despolvado_' + n] = revisado ? 1 : 0;
          revision['aplicacion_producto_' + n] = revisado && azar() < 0.95 ? 1 : 0;
          revision['abrillantado_' + n] = revisado && azar() < 0.88 ? 1 : 0;
        }
        await ins('linea_lista_pev_trabajadores', linea);
        await ins('linea_lista_super_trabajadores', revision);
        k++;
      }
    }
  }
}
async function chequeos(c, d) {
  for (const l of c.lineas) {
    const ok = azar() < 0.93;
    await ins('checkeos', { check: ok ? 1 : 0, fecha: hora(d, 17), comentario: ok ? '' : elegir(['Pendiente por falta de insumos', 'Área cerrada por mantención', 'Reprogramado']), lineaCronogramaId: l });
  }
}

// ---------------- Reservas (app) y web ----------------
async function catalogoReservas() {
  const categorias = [
    ['Aseo de hogar', 1, ['Aseo básico 3h', 28000, 'Aseo profundo', 55000]],
    ['Lavado de vehículos', 0, ['Lavado exterior', 9000, 'Lavado completo', 22000]],
    ['Aseo de oficinas', 0, ['Oficina pequeña', 45000, 'Oficina mediana', 78000]]
  ];
  ctx.servicios = [];
  let nServicio = 0;
  for (const [i, [nombre, cantidad, servicios]] of categorias.entries()) {
    const cat = await ins('categoria_servicios', { nombre: nombre, activar_cantidad: cantidad, imagen: 'categoria' + (i + 1) + '.jpg', estado: 1 });
    for (let s = 0; s < servicios.length; s += 2) {
      const servicio = { categoria: cat, lavado: i === 1, cantidad: cantidad, nombre: servicios[s], precio: servicios[s + 1] };
      servicio.id = await ins('servicios', { nombre: servicio.nombre, descripcion: 'Servicio ' + servicio.nombre.toLowerCase(), imagen: 'servicio' + (++nServicio) + '.jpg', precio: servicio.precio, estado: 1, categoriaServicioId: cat });
      ctx.servicios.push(servicio);
    }
    const horario = await ins('horarios', { cant_servicios: 4, estado: 1, categoriaServicioId: cat });
    for (const [k, nombreDia] of ['Lunes', 'Martes', 'Miercoles', 'Jueves', 'Viernes', 'Sabado'].entries()) {
      const idDia = await ins('dias', { nombre: nombreDia, estado: 1, horarioId: horario });
      for (const [h0, h1] of k === 5 ? [['09:00:00', '11:00:00'], ['11:00:00', '13:00:00']] : [['09:00:00', '11:00:00'], ['11:00:00', '13:00:00'], ['15:00:00', '17:00:00'], ['17:00:00', '19:00:00']]) {
        await ins('bloques', { hora_inicio: h0, hora_fin: h1, activo: 1, diaId: idDia });
      }
    }
    await ins('descripciones', { texto: 'Personal capacitado e insumos incluidos', categoriaServicioId: cat });
    await ins('articulos', { texto: 'Se recomienda despejar el área antes de la visita', categoriaServicioId: cat });
    await ins('herramientas', { texto: 'Aspiradora, mopas, paños y productos certificados', categoriaServicioId: cat });
  }
  ctx.clientesApp = [];
  for (let i = 0; i < 40; i++) {
    const nombre = NOMBRES[(i * 5 + 3) % NOMBRES.length] + ' ' + APELLIDOS[(i * 11 + 5) % APELLIDOS.length];
    const u = { nombre: nombre, direccion: elegir(['Av. Providencia', 'Irarrázaval', 'Los Leones', 'Av. Grecia', 'Santa Rosa']) + ' ' + entre(100, 4000), celular: '+569' + (50000000 + i * 123457) };
    u.id = await ins('usuario_apps', { nombre: nombre, correo: sinTildes(nombre) + (i + 1) + '@correo.test', password: ctx.hash, direccion: u.direccion, direccion_op: '', celular: u.celular, estado: 1 });
    ctx.clientesApp.push(u);
  }
}

let orden = 1000;
const cupos = {};
async function reservar(creada, d) {
  if (d.getUTCDay() === 0) d = masDias(d, 1);
  const s = elegir(ctx.servicios);
  const bloque = elegir(d.getUTCDay() === 6 ? [9, 11] : [9, 11, 15, 17]);
  const clave = dia(d) + s.categoria + bloque;
  cupos[clave] = (cupos[clave] || 0) + 1;
  if (cupos[clave] > 4) return;
  const u = elegir(ctx.clientesApp);
  const cantidad = s.cantidad ? entre(1, 2) : 1;
  const estado = d < HOY ? (azar() < 0.9 ? 1 : 4) : (azar() < 0.6 ? 2 : 3);
  const id = await ins('reservas', {
    orden: ++orden, fecha_creacion: hora(creada, entre(8, 22), entre(0, 59)), hora_inicio: dos(bloque) + ':00:00', hora_fin: dos(bloque + 2) + ':00:00', fecha_reserva: hora(d, bloque),
    precio: s.precio, estado: estado, tipo: s.lavado ? 2 : 1, metodo_pago: elegir(['Transbank', 'Transferencia', 'Efectivo']), pagado: estado === 1 ? 1 : 0,
    cantidad: cantidad, precio_total: s.precio * cantidad, usuarioAppId: u.id, servicioId: s.id
  });
  const entrega = { direccion: u.direccion, celular: u.celular, recibe: u.nombre, reservaId: id };
  if (s.lavado) await ins('extra_lavados', Object.assign(entrega, { tipo: elegir(['Sedán', 'SUV', 'Camioneta']), marca: elegir(['Toyota', 'Hyundai', 'Kia', 'Chevrolet']), modelo: elegir(['Yaris', 'Accent', 'Rio', 'Sail']), patente: elegir(['BCDF', 'GHJK', 'LPRS']) + entre(10, 99) }));
  else await ins('extras', entrega);
  if (azar() < 0.12) await ins('observaciones', { observacion: elegir(['Tiene mascota', 'Llegar antes de la hora', 'Tocar el citófono', 'Dejar llaves en conserjería']), fecha: hora(creada, 12), reservaId: id });
  if (estado !== 3 && (HOY - d) / 86400000 < 30) {
    await auditar(hora(creada, 23), ctx.admin, 'reservas', id, 'APROBAR', { estado: 2 }, { estado: 3 });
    if (estado === 1) await auditar(hora(d, 20), ctx.admin, 'reservas', id, 'FINALIZAR', { estado: 1, pagado: true }, { estado: 2 });
  }
}

async function web() {
  const pubs = [
    ['Campaña de verano', 'Descuentos en aseo profundo durante enero y febrero.', '2026-01-05', '2026-02-28', 1],
    ['Nuevo servicio de sanitización', 'Sanitización certificada para oficinas y clínicas.', '2026-04-14', null, 1],
    ['Horario de Fiestas Patrias', 'Del 17 al 19 de septiembre atendemos solo urgencias.', '2026-09-07', '2026-09-20', 1],
    ['Reserva tu aseo de fin de año', 'Agenda con anticipación: los cupos de diciembre son limitados.', dia(masDias(HOY, -6)), '2026-12-31', 1],
    ['Borrador: certificación ISO', 'Texto en revisión.', dia(HOY), null, 0]
  ];
  for (const [titulo, cuerpo, desde, hasta, publicado] of pubs) {
    await ins('publicaciones', { titulo: titulo, cuerpo: '<p>' + cuerpo + '</p>', fecha_publicacion: desde + ' 09:00:00', fecha_expiracion: hasta ? hasta + ' 23:59:00' : null, publicado: publicado, created_at: desde + ' 09:00:00', updated_at: desde + ' 09:00:00' });
  }
  for (const [i, s] of ctx.servicios.entries()) {
    await ins('catalogo_items', { nombre: s.nombre, descripcion: 'Servicio ' + s.nombre.toLowerCase() + ' realizado por personal capacitado.', categoria: i < 2 ? 'Hogar' : i < 4 ? 'Vehículos' : 'Empresas', precio: s.precio, publicado: 1, orden: i + 1, servicio_id: s.id, created_at: hora(INICIO, 9), updated_at: hora(INICIO, 9) });
  }
}

// ---------------- Línea de tiempo ----------------
async function simular() {
  ctx.cajas = {};
  ctx.saldo = 8000000;
  const actual = inicioMesActual();
  for (let d = INICIO; d <= HOY; d = masDias(d, 1)) {
    const dm = d.getUTCDate();
    const semana = d.getUTCDay();
    const finDeMes = masDias(d, 1).getUTCDate() === 1;
    const habil = semana >= 1 && semana <= 5;
    const periodo = dia(d).slice(0, 7);

    if (dm === 1) await abrirMes(d);
    // La caja del mes anterior se cierra el día 2.
    const anterior = dia(masDias(fecha(d.getUTCFullYear(), d.getUTCMonth() + 1, 1), -1)).slice(0, 7);
    if (dm === 2 && ctx.cajas[anterior]) await cerrarCaja(anterior, d);

    if (dm === 1) {
      for (const c of ctx.clientes) {
        if (c.activo && !c.carpetaPadre) {
          await carpetasCliente(c);
          await docCliente(c, 'Contratos', 'Contrato de servicio ' + c.nombre, d);
          await docCliente(c, 'Certificados', 'Certificado de cumplimiento laboral', d);
          await iniciarCliente(c, d);
        }
      }
    }
    if (dia(d) === '2026-06-01') await reemplazar(ctx.clientes[1], 1, d, 'Renuncia voluntaria');
    if (dia(d) === '2026-10-05') await reemplazar(ctx.clientes[4], 2, d, 'Término de contrato');

    for (const fn of agenda[dia(d)] || []) await fn();
    await gastosGenerales(d);
    if (semana === 1 && d < masDias(HOY, -7)) await reposicion(d);
    if (dia(d) === '2026-06-30' || dia(d) === '2026-10-30') await conteo(d);
    if (dm === 20 && d.getUTCMonth() % 3 === 0) await stockRapido(d);

    for (const [i, c] of ctx.clientes.entries()) {
      if (!c.activo) continue;
      if (dm === 4 + (i % 3) || dm === 17 + (i % 3)) await solicitud(c, d, azar() < 0.04 ? 'ANULADA' : 'ENTREGADA');
      if (dm === 11 + (i % 5) || (dm === 22 + (i % 4) && azar() < 0.5)) await movimientosCentro(c, d);
      if (habil && (semana === 2 || semana === 4)) await pevDelDia(c, d);
      if (semana === 5) await chequeos(c, d);
    }

    // Reservas: demanda creciente y con alza en verano. Se crean varios días antes de la visita.
    const verano = [11, 0, 1].indexOf(d.getUTCMonth()) !== -1 ? 1 : 0;
    const base = 0.8 + (d - INICIO) / (HOY - INICIO) * 0.9 + verano * 0.5;
    for (let n = Math.floor(base + azar() * 1.5); n > 0; n--) await reservar(masDias(d, -entre(1, 10)), d);

    if (dm === 28 && d < actual) await liquidaciones(d);
    if (finDeMes && d < actual) {
      await cerrarCentros(d);
      for (const c of ctx.clientes.filter((c) => c.activo && c.fin && dia(c.fin) === dia(d))) {
        await cerrarAsignaciones([].concat(...c.sectores.map((s) => s.areas)), d, 'Término del contrato con el cliente');
        await x('UPDATE turnos SET estado = 0 WHERE id = :id', { id: c.turno });
      }
    }
    if (dm === 15 && azar() < 0.9) {
      const doc = await documento('Reglamento y comunicado ' + periodo, 'uploads/documentos/general_' + periodo + '.pdf', 'Reglamento interno', d, true);
      await ins('descarga_trabajador_documentos', { fecha: hora(d, 18), estado: 1, trabajadoreId: elegir(ctx.trabajadores).id, documentoId: doc });
      const c = elegir(ctx.clientes.filter((c) => c.activo));
      await ins('descarga_cliente_documentos', { fecha: hora(d, 19), clienteId: c.id, documentoId: doc });
    }
  }
}

/** Situaciones abiertas a la fecha de hoy, para probar los flujos en vivo, y reservas futuras. */
async function pendientesDeHoy() {
  const ayer = masDias(HOY, -1);
  const activos = ctx.clientes.filter((c) => c.activo);
  for (const [i, destino] of ['ENTREGADA', 'LISTA_ENTREGA', 'PARCIAL', 'PENDIENTE', 'PENDIENTE'].entries()) await solicitud(activos[i], i < 3 ? ayer : HOY, destino);
  const [p1, p2, p3] = ctx.proveedores;
  const lineas = (prov) => ctx.productos.filter((p) => p.prov === prov).slice(0, 3).map((p) => [p, p.minimo]);
  await crearOrden(p1, lineas(p1), ayer, 'ENVIADA');
  const parcial = await crearOrden(p2, lineas(p2), masDias(HOY, -3), 'ENVIADA');
  await recibir(parcial, ayer, true);
  await crearOrden(p3, lineas(p3), HOY, 'BORRADOR');
  for (let n = 1; n <= 14; n++) for (let k = entre(0, 3); k > 0; k--) await reservar(masDias(HOY, -entre(0, 3)), masDias(HOY, n));
  await ins('saldo_mensuales', { mes: HOY.getUTCMonth() + 1, 'año': HOY.getUTCFullYear(), saldo_inicial: ctx.saldo, ingresos: 0, egresos: 0, saldo_final: ctx.saldo, estado: 1, fecha_creacion: dia(inicioMesActual()) + ' 08:00:00' });
}

async function verificar() {
  const cajas = await q('SELECT * FROM cajas ORDER BY periodo');
  assert.strictEqual(cajas.length, 13, 'se esperaban 13 cajas');
  cajas.forEach((c, i) => {
    if (i) assert.strictEqual(Number(c.saldo_inicial), Number(cajas[i - 1].saldo_final), 'cadena de caja rota en ' + c.periodo);
    if (c.estado === 0) assert.strictEqual(Number(c.saldo_final), Number(c.saldo_inicial) + c.total_ingreso - c.total_egreso, 'caja descuadrada ' + c.periodo);
    assert(Number(c.saldo_inicial) > 0, 'saldo negativo en ' + c.periodo);
  });
  for (const p of await q('SELECT id, nombre, stock FROM productos')) {
    const movs = await q('SELECT * FROM movimientos_bodega WHERE producto_id = :id ORDER BY id', { id: p.id });
    assert.deepStrictEqual(conciliarProducto(movs, p.stock), [], 'kardex descuadrado: ' + p.nombre);
    assert(p.stock >= 0, 'stock negativo: ' + p.nombre);
  }
  const mal = (await q('SELECT COUNT(*) n FROM liquidaciones l LEFT JOIN egresos e ON e.id = l.egreso_id ' +
    "WHERE l.estado_pago = 'PAGADA' AND (e.id IS NULL OR e.monto <> l.liquido_pagar)"))[0].n;
  assert.strictEqual(Number(mal), 0, 'liquidaciones pagadas sin egreso equivalente');
}

async function main() {
  exigirLocal();
  db.sequelize.options.logging = false;
  t = await db.sequelize.transaction();
  try {
    await limpiarYCuentas();
    await documentosCategorias();
    await catalogoReservas();
    await catalogoBodega();
    await base();
    for (const c of ctx.clientes) if (c.inicio <= INICIO) for (const tr of c.equipo) await documentosTrabajador(tr, INICIO);
    await simular();
    await pendientesDeHoy();
    await web();
    await verificar();
    await t.commit();
    console.log('datos cargados desde ' + dia(INICIO) + ' hasta ' + dia(HOY) + '; saldo de caja: ' + ctx.saldo);
  } catch (err) {
    await t.rollback();
    throw err;
  }
}

main().then(() => process.exit(0)).catch((err) => {
  console.error('ERROR', err.message, err.sql ? '\nSQL: ' + err.sql.slice(0, 300) : '');
  process.exit(1);
});
