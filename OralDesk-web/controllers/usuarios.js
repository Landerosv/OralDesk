const { bloquearSiHayCitas } = require('../utils/citasPendientes');
const bcrypt = require('bcryptjs');
const Usuario = require('../models/usuario');
const { HttpError } = require('../middlewares/errorHandler');
const { deMiOrganizacion } = require('../utils/organizacion');

const MAX_USUARIOS_ACTIVOS = 20;
const REGEX_CORREO = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

const limpiar = (v) => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ') : v);

function validarPassword(password) {
  if (typeof password !== 'string' || password.length < 8) {
    throw new HttpError(400, 'La contraseña debe tener al menos 8 caracteres');
  }
  // bcrypt solo usa los primeros 72 BYTES; con ñ o acentos 72 caracteres pueden pasarse
  if (Buffer.byteLength(password, 'utf8') > 72) {
    throw new HttpError(400, 'La contraseña es demasiado larga (máximo 72 bytes)');
  }
}

function leerCorreo(valor) {
  const correo = typeof valor === 'string' ? valor.trim().toLowerCase() : '';
  if (!correo) throw new HttpError(400, 'El correo es obligatorio');
  if (correo.length > 254) throw new HttpError(400, 'El correo excede la longitud permitida');
  if (!REGEX_CORREO.test(correo)) throw new HttpError(400, 'El correo no tiene un formato válido');
  return correo;
}

function exigirBooleano(valor, campo) {
  if (typeof valor !== 'boolean') {
    throw new HttpError(400, `${campo} debe ser verdadero o falso`);
  }
}

// El propietario (y por tanto uno mismo) no se modifica desde este CRUD
function protegerPropietario(req, usuario) {
  if (usuario.rol === 'propietario' || String(usuario._id) === req.usuario.id) {
    throw new HttpError(403, 'No puedes modificar al propietario desde aquí');
  }
}

async function validarLimite(req, excluirId) {
  const filtro = deMiOrganizacion(req, { activo: true });
  if (excluirId) filtro._id = { $ne: excluirId };
  const activos = await Usuario.countDocuments(filtro);
  if (activos >= MAX_USUARIOS_ACTIVOS) {
    throw new HttpError(409, `Se alcanzó el máximo de ${MAX_USUARIOS_ACTIVOS} usuarios activos`);
  }
}

// CREATE: POST /api/usuarios
async function crear(req, res, next) {
  try {
    const body = req.body || {};
    const nombre = limpiar(body.nombre);
    if (typeof nombre !== 'string' || !nombre) throw new HttpError(400, 'El nombre es obligatorio');
    const correo = leerCorreo(body.correo);
    validarPassword(body.password);
    if (body.esDentista !== undefined) exigirBooleano(body.esDentista, 'esDentista');

    if (await Usuario.exists({ correo })) throw new HttpError(409, 'Ese correo ya está registrado');
    await validarLimite(req);

    const usuario = new Usuario({
      nombre,
      correo,
      password: await bcrypt.hash(body.password, 10),
      rol: 'personal', // fijo: nunca viene del cliente
      esDentista: body.esDentista === true,
      organizacionId: req.usuario.organizacionId
    });
    await usuario.save();
    res.status(201).json(usuario); // el modelo ya oculta la contraseña
  } catch (error) {
    next(error);
  }
}

// READ (lista): GET /api/usuarios?activo=true&buscar=ana
async function listar(req, res, next) {
  try {
    const filtro = deMiOrganizacion(req);
    if (req.query.activo === 'true') filtro.activo = true;
    if (req.query.activo === 'false') filtro.activo = false;
    if (req.query.buscar) {
      const texto = String(req.query.buscar).trim().slice(0, 50).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const patron = { $regex: texto, $options: 'i' };
      filtro.$or = [{ nombre: patron }, { correo: patron }];
    }
    const usuarios = await Usuario.find(filtro).select('-__v').sort({ nombre: 1 });
    res.status(200).json(usuarios);
  } catch (error) {
    next(error);
  }
}

// READ (uno): GET /api/usuarios/:id
async function obtener(req, res, next) {
  try {
    const usuario = await Usuario.findOne(deMiOrganizacion(req, { _id: req.params.id })).select('-__v');
    if (!usuario) throw new HttpError(404, 'Usuario no encontrado');
    res.status(200).json(usuario);
  } catch (error) {
    next(error);
  }
}

// UPDATE: PUT /api/usuarios/:id  (nombre, correo, esDentista, activo y/o password)
async function actualizar(req, res, next) {
  try {
    const usuario = await Usuario.findOne(deMiOrganizacion(req, { _id: req.params.id }));
    if (!usuario) throw new HttpError(404, 'Usuario no encontrado');
    protegerPropietario(req, usuario);

    const body = req.body || {};
    const cambios = {};

    if (body.nombre !== undefined) {
      const nombre = limpiar(body.nombre);
      if (typeof nombre !== 'string' || !nombre) throw new HttpError(400, 'El nombre es obligatorio');
      cambios.nombre = nombre;
    }
    if (body.correo !== undefined) {
      const correo = leerCorreo(body.correo);
      if (correo !== usuario.correo && await Usuario.exists({ correo, _id: { $ne: usuario._id } })) {
        throw new HttpError(409, 'Ese correo ya está registrado');
      }
      cambios.correo = correo;
    }
    if (body.esDentista !== undefined) {
      exigirBooleano(body.esDentista, 'esDentista');
      cambios.esDentista = body.esDentista;
    }
    if (body.activo !== undefined) {
      exigirBooleano(body.activo, 'activo');
      cambios.activo = body.activo;
    }
    if (body.password !== undefined) {
      cambios.passwordCambiadoEn = new Date();
      validarPassword(body.password);
      cambios.password = await bcrypt.hash(body.password, 10);
      cambios.intentosFallidos = 0; // al restablecer la contraseña también se quita el bloqueo
      cambios.bloqueadoHasta = undefined;
    }

    if (Object.keys(cambios).length === 0) {
      throw new HttpError(400, 'No se envió ningún campo para actualizar');
    }
    if (usuario.activo && cambios.activo === false) {
      await bloquearSiHayCitas(req, { dentistaId: usuario._id }, 'No se puede desactivar a este usuario');
    }
    if (usuario.esDentista && cambios.esDentista === false) {
      await bloquearSiHayCitas(req, { dentistaId: usuario._id }, 'No se puede quitar la marca de dentista a este usuario');
    }
    if (!usuario.activo && cambios.activo === true) await validarLimite(req, usuario._id);

    Object.assign(usuario, cambios);
    await usuario.save();
    res.status(200).json(usuario);
  } catch (error) {
    next(error);
  }
}

// DELETE: DELETE /api/usuarios/:id  (no borra: desactiva)
async function desactivar(req, res, next) {
  try {
    const usuario = await Usuario.findOne(deMiOrganizacion(req, { _id: req.params.id }));
    if (!usuario) throw new HttpError(404, 'Usuario no encontrado');
    protegerPropietario(req, usuario);
    if (usuario.activo) {
      await bloquearSiHayCitas(req, { dentistaId: usuario._id }, 'No se puede desactivar a este usuario');
    }
    usuario.activo = false;
    await usuario.save();
    res.status(200).json({ msg: 'Usuario desactivado' });
  } catch (error) {
    next(error);
  }
}

module.exports = { crear, listar, obtener, actualizar, desactivar };