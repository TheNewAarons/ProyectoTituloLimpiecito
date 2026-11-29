const logicaDB = require('./logica');
const { registrarLogin } = require('../../../services/auditoria/login');

const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const atob = require('atob');
const { expiraEn } = require('../../../config/auth');
const { gestionaUsuarios } = require('../../../config/roles');

// AUT-006: quien no gestiona usuarios (Editar perfil) no puede cambiarse el rol ni el estado.
const limitarAlPerfilPropio = (req, usuarioData) => {
  if (!gestionaUsuarios(req.usuario && req.usuario.rol_nombre)) {
    delete usuarioData.roleId;
    delete usuarioData.estado;
  }
};

const crearUsuario = async (req, res) => {
  const usuario = JSON.parse(req.body.usuario);
  const usuarioData = {
    nombre: usuario.nombre,
    apellido: usuario.apellido,
    password: atob(usuario.password),
    correo: usuario.correo,
    rut: usuario.rut,
    estado: usuario.estado,
    roleId: usuario.roleId
  };
  try {
    let usuario_buscado = await logicaDB.buscarUsuarioCorreoDB(usuario.correo);
    if (!usuario_buscado) {
      console.log('entra')
      const hash = bcrypt.hashSync(usuarioData.password, 10);
      usuarioData.password = hash;
      let usuario_creado = await logicaDB.crearUsuarioDB(usuarioData);
      const respuesta = Object.assign({}, usuario_creado.dataValues);
      delete respuesta.password;
      return res.json({ usuario: respuesta });
    } else {
      console.log('entra else')
      return res.json({ error: 'Usuario ya registrado' });
    }
  } catch (error) {
    return res.send('error' + error);
  }
};

const editarUsuario = async (req, res) => {
  const usuario = JSON.parse(req.body.usuario);
  const usuarioData = {
    nombre: usuario.nombre,
    apellido: usuario.apellido,
    //password : atob(usuario.password),
    correo: usuario.correo,
    rut: usuario.rut,
    estado: usuario.estado,
    roleId: usuario.roleId
  };
  limitarAlPerfilPropio(req, usuarioData);
  try {
    let filas = await logicaDB.editarUsuarioDB(req.params.id, usuarioData);
    return res.json({ filas });
  } catch (error) {
    return res.send('error' + error);
  }
};

const cambiarContrasenaUsuario = async (req, res) => {
  const usuario = JSON.parse(req.body.usuario);
  const usuarioData = {
    nombre: usuario.nombre,
    apellido: usuario.apellido,
    password: atob(usuario.password),
    correo: usuario.correo,
    rut: usuario.rut,
    //estado: usuario.estado,
    roleId: usuario.roleId
  };
  limitarAlPerfilPropio(req, usuarioData);
  try {
    const hash = bcrypt.hashSync(usuarioData.password, 10);
    usuarioData.password = hash;
    let filas = await logicaDB.editarUsuarioDB(req.params.id, usuarioData);
    return res.json({ filas });
  } catch (error) {
    return res.send('error' + error);
  }
};

const obtenerUsuarioId = async (req, res) => {
  try {
    let usuario = await logicaDB.buscarUsuarioIdDB(req.params.id);
    return res.json({ usuario });
  } catch (error) {
    return res.send('error' + error);
  }
};

const login = async (req, res) => {
  let usuario1;
  try {
    usuario1 = JSON.parse(req.body.usuario);
    usuario1.password = atob(usuario1.password);
  } catch (error) {
    // Cuerpo mal formado -> 400. Fuera de un try, el error en este handler async no se maneja y Node termina el proceso.
    return res.status(400).send('Datos de inicio de sesión inválidos');
  }
  try {
    let usuario = await logicaDB.buscarUsuarioCorreoTrueDB(usuario1.correo)
    if(usuario){
        if (bcrypt.compareSync(usuario1.password, usuario.password)) {
            await registrarLogin({ contexto: 'usuarios', entidad: 'usuarios', usuarioId: usuario.id, correo: usuario1.correo, ok: true, ip: req.ip });
            // El token se puede leer sin la clave: lleva todo lo que usa el front (id, role, ...) menos el hash.
            const datosToken = Object.assign({}, usuario.dataValues);
            delete datosToken.password;
            let token = jwt.sign(datosToken, process.env.SECRET_KEY, {
              expiresIn: expiraEn
            });
            return res.json({ token });
          } else {
            await registrarLogin({ contexto: 'usuarios', entidad: 'usuarios', usuarioId: usuario.id, correo: usuario1.correo, ok: false, motivo: 'PASSWORD_INCORRECTA', ip: req.ip });
            return res.send('Contraseña Incorrecta!');
          }
    }else{
        // estado != true también cae aquí (buscarUsuarioCorreoTrueDB filtra estado:true), no distinguible de inexistente
        await registrarLogin({ contexto: 'usuarios', entidad: 'usuarios', usuarioId: null, correo: usuario1.correo, ok: false, motivo: 'USUARIO_NO_EXISTE', ip: req.ip });
        return res.send('Usuario no existe!');
    }
  } catch (error) {
    return res.send('error' + error);
  }
};

const activarUsuario = async (req, res) => {
  try {
    let filas = await logicaDB.activarUsuarioDB(req.params.id)
    return res.json({filas})
  } catch (error) {
    return res.send('error' + error);
  }
};

const obtenerUsuariosActivos = async (req, res) => {
  try {
    let usuarios = await logicaDB.obtenerUsuariosActivosDB()
    return res.json({usuarios})
  } catch (error) {
    return res.send('error' + error);
  }
};

const obtenerUsuariosInactivos = async (req, res) => {
  try {
    let usuariosInactivos = await logicaDB.obtenerUsuariosInactivosDB()
    return res.json({usuariosInactivos})
  } catch (error) {
    return res.send('error' + error);
  }
};

const desactivarUsuario = async (req, res) => {
  try {
    let filas = await logicaDB.desactivarUsuarioDB(req.params.id)
    return res.json({filas})
  } catch (error) {
    return res.send('error' + error);
  }
};

const buscarUsuariosActivos = async (req, res) => {
  try {
    if (req.params.busca != null) {
        let usuarios = await logicaDB.buscarUsuariosActivosDB(req.params.busca)
        return res.json({usuarios})
    }else{
        let usuarios = await logicaDB.obtenerUsuariosActivosDB()
        return res.json({usuarios})
    }
  } catch (error) {
    return res.send('error' + error);
  }
};

const buscarUsuariosInactivos = async (req, res) => {
  try {
    if (req.params.busca != null) {
        let usuariosInactivos = await logicaDB.buscarUsuariosInactivosDB(req.params.busca)
        return res.json({usuariosInactivos})
    }else{
        let usuariosInactivos = await logicaDB.obtenerUsuariosInactivosDB()
        return res.json({usuariosInactivos})
    }
  } catch (error) {
    return res.send('error' + error);
  }
};

module.exports = {
  crearUsuario,
  editarUsuario,
  cambiarContrasenaUsuario,
  obtenerUsuarioId,
  login,
  activarUsuario,
  obtenerUsuariosActivos,
  obtenerUsuariosInactivos,
  desactivarUsuario,
  activarUsuario,
  buscarUsuariosActivos,
  buscarUsuariosInactivos
};
