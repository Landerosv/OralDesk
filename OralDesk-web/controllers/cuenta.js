const bcrypt = require('bcryptjs');
const Usuario = require('../models/usuario');
const { HttpError } = require('../middlewares/errorHandler');
const { registrarFallo } = require('./auth');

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

    res.status(200).json({ msg: 'Contraseña actualizada. Inicia sesión de nuevo.' });
  } catch (error) {
    next(error);
  }
}

module.exports = { cambiarPassword };