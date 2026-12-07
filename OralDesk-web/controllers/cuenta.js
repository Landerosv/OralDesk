const { bloquearSiHayCitas } = require('../utils/citasPendientes');
const bcrypt = require('bcryptjs');
const Usuario = require('../models/usuario');
const { HttpError } = require('../middlewares/errorHandler');
const { registrarFallo } = require('./auth');
const Organizacion = require('../models/organizacion');
// PUT /api/auth/password  (cualquier usuario con sesión, cambia SU contraseña)
async function cambiarPassword(req, res, next) {
  try {
    const { passwordActual, passwordNueva } = req.body || {};

    if (typeof passwordActual !== 'string' || !passwordActual ||
        typeof passwordNueva !== 'string' || !passwordNueva) {
      throw new HttpError(400, 'La contraseña actual y la nueva son obligatorias');
    }
    if (passwordNueva.length < 8) {
      throw new HttpError(400, 'La contraseña nueva debe tener al menos 8 caracteres');
    }
    // bcrypt solo usa los primeros 72 BYTES; con ñ o acentos 72 caracteres pueden pasarse
    if (Buffer.byteLength(passwordNueva, 'utf8') > 72 || Buffer.byteLength(passwordActual, 'utf8') > 72) {
      throw new HttpError(400, 'La contraseña excede la longitud permitida (72 bytes)');
    }
    if (passwordActual === passwordNueva) {
      throw new HttpError(400, 'La contraseña nueva debe ser distinta a la actual');
    }

    const usuario = await Usuario.findById(req.usuario.id).select('+password');
    if (!usuario) throw new HttpError(404, 'Usuario no encontrado');

    if (usuario.bloqueadoHasta && usuario.bloqueadoHasta > new Date()) {
      const minutos = Math.ceil((usuario.bloqueadoHasta - new Date()) / 60000);
      throw new HttpError(429, `Demasiados intentos fallidos. Intenta de nuevo en ${minutos} minuto(s).`);
    }

    if (!(await bcrypt.compare(passwordActual, usuario.password))) {
      await registrarFallo(usuario);
      // 400 y no 401: un 401 haría que la pantalla cerrara la sesión por "token vencido"
      throw new HttpError(400, 'La contraseña actual no es correcta');
    }

    usuario.password = await bcrypt.hash(passwordNueva, 10);
    usuario.passwordCambiadoEn = new Date();
    usuario.intentosFallidos = 0;
    usuario.bloqueadoHasta = undefined;
    await usuario.save();

    res.status(200).json({ msg: 'Contraseña actualizada ➜ Inicia sesión de nuevo' });
  } catch (error) {
    next(error);
  }
}

  // GET /api/cuenta
  async function obtenerCuenta(req, res, next) {
    try {
      const usuario = await Usuario.findById(req.usuario.id).select('nombre correo rol esDentista createdAt');
      const organizacion = await Organizacion.findById(req.usuario.organizacionId).select('nombre');
      if (!usuario || !organizacion) throw new HttpError(404, 'Cuenta no encontrada');
      res.status(200).json({ usuario, organizacion });
    } catch (error) {
      next(error);
    }
  }

  // PUT /api/cuenta  (nombre; el correo es el identificador de acceso y no se cambia aquí)
  async function actualizarPerfil(req, res, next) {
    try {
      const { nombre, esDentista } = req.body || {};
      if (typeof nombre !== 'string' || !nombre.trim()) throw new HttpError(400, 'El nombre es obligatorio');

      const usuario = await Usuario.findById(req.usuario.id);
      if (!usuario) throw new HttpError(404, 'Usuario no encontrado');

      if (esDentista !== undefined) {
        // Solo el propietario decide esto sobre sí mismo; el del personal lo define el propietario desde Usuarios
        if (esDentista === false && usuario.esDentista) {
          await bloquearSiHayCitas(req, { dentistaId: usuario._id }, 'No puedes dejar de atender como dentista');
        }
        if (req.usuario.rol !== 'propietario') {
          throw new HttpError(403, 'Solo el propietario puede cambiar esta opción desde su cuenta');
        }
        if (typeof esDentista !== 'boolean') {
          throw new HttpError(400, 'esDentista debe ser verdadero o falso');
        }
        usuario.esDentista = esDentista;
      }

      usuario.nombre = nombre;
      await usuario.save();
      res.status(200).json(usuario);
      } catch (error) {
        next(error);
      }
  }

  // POST /api/cuenta/cerrar-sesiones
  // Reutiliza passwordCambiadoEn: todo token emitido antes de esta fecha deja de valer
  async function cerrarSesiones(req, res, next) {
    try {
      await Usuario.updateOne({ _id: req.usuario.id }, { passwordCambiadoEn: new Date() });
      res.status(200).json({ msg: 'Se cerraron todas tus sesiones ➜ Inicia sesión de nuevo' });
    } catch (error) {
      next(error);
    }
  }

  // PUT /api/cuenta/organizacion  (solo el propietario)
  async function actualizarOrganizacion(req, res, next) {
    try {
      const { nombre } = req.body || {};
      if (typeof nombre !== 'string' || !nombre.trim()) {
        throw new HttpError(400, 'El nombre de la clínica es obligatorio');
      }
      const organizacion = await Organizacion.findById(req.usuario.organizacionId);
      if (!organizacion) throw new HttpError(404, 'Organización no encontrada');
      organizacion.nombre = nombre;
      await organizacion.save();
      res.status(200).json(organizacion);
    } catch (error) {
      next(error);
    }
  }

  module.exports = { cambiarPassword, obtenerCuenta, actualizarPerfil, cerrarSesiones, actualizarOrganizacion };