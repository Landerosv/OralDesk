const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const Usuario = require('../models/usuario');
const { HttpError } = require('../middlewares/errorHandler');
const { enviarCorreo, urlBase } = require('../utils/correo');

const MINUTOS_VIGENCIA = 60;
const SEGUNDOS_ENTRE_SOLICITUDES = 60;
const REGEX_CORREO = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const REGEX_TOKEN = /^[0-9a-f]{64}$/;
// Siempre la misma respuesta, exista o no el correo, para no revelar quién tiene cuenta
const RESPUESTA = 'Si el correo está registrado, te enviamos un enlace para crear una nueva contraseña. Revisa también tu carpeta de spam.';

const hashDe = (token) => crypto.createHash('sha256').update(token).digest('hex');

// POST /api/auth/olvide-password   { correo }
async function solicitarRestablecer(req, res, next) {
  try {
    const { correo } = req.body || {};
    if (typeof correo !== 'string' || !correo.trim()) throw new HttpError(400, 'El correo es obligatorio');
    const limpio = correo.trim().toLowerCase();
    if (limpio.length > 254 || !REGEX_CORREO.test(limpio)) throw new HttpError(400, 'El correo no tiene un formato válido');

    const usuario = await Usuario.findOne({ correo: limpio, activo: true }).select('_id nombre correo');
    if (usuario) {
      const token = crypto.randomBytes(32).toString('hex');
      const ahora = new Date();
      // Una solicitud por minuto y por cuenta; la condición va en la misma operación para que dos clics seguidos no manden dos correos
      const r = await Usuario.updateOne(
        { _id: usuario._id, $or: [{ restablecerSolicitadoEn: { $exists: false } }, { restablecerSolicitadoEn: { $lt: new Date(ahora.getTime() - SEGUNDOS_ENTRE_SOLICITUDES * 1000) } }] },
        { $set: { restablecerHash: hashDe(token), restablecerExpira: new Date(ahora.getTime() + MINUTOS_VIGENCIA * 60000), restablecerSolicitadoEn: ahora } }
      );
      if (r.modifiedCount === 1) {
        try {
          await enviarCorreo({
            para: usuario.correo,
            asunto: 'Recupera tu contraseña de OralDesk',
            texto: `Hola ${usuario.nombre},\n\nRecibimos una solicitud para cambiar tu contraseña. Abre este enlace para elegir una nueva (vale ${MINUTOS_VIGENCIA} minutos y solo se puede usar una vez):\n\n${urlBase()}/restablecer.html?token=${token}\n\nSi no fuiste tú, ignora este mensaje: tu contraseña no cambia.`
          });
        } catch (error) {
          // El usuario no debe enterarse de si el correo existe; el fallo queda en el registro del servidor
          console.error('No se pudo enviar el correo de recuperación:', error.message);
          await Usuario.updateOne({ _id: usuario._id }, { $unset: { restablecerHash: '', restablecerExpira: '', restablecerSolicitadoEn: '' } });
        }
      }
    }
    res.status(200).json({ msg: RESPUESTA });
  } catch (error) {
    next(error);
  }
}

// POST /api/auth/restablecer-password   { token, password }
async function restablecer(req, res, next) {
  try {
    const { token, password } = req.body || {};
    if (typeof token !== 'string' || !REGEX_TOKEN.test(token)) throw new HttpError(400, 'El enlace no es válido o ya venció. Pide uno nuevo.');
    if (typeof password !== 'string' || password.length < 8) throw new HttpError(400, 'La contraseña debe tener al menos 8 caracteres');
    // bcrypt solo usa los primeros 72 BYTES; con ñ o acentos 72 caracteres pueden pasarse
    if (Buffer.byteLength(password, 'utf8') > 72) throw new HttpError(400, 'La contraseña es demasiado larga (máximo 72 bytes)');

    const ahora = new Date();
    // Un solo paso: el enlace se consume y la contraseña cambia juntos. Con dos usos a la vez, solo uno gana.
    const usuario = await Usuario.findOneAndUpdate(
      { restablecerHash: hashDe(token), restablecerExpira: { $gt: ahora }, activo: true },
      {
        $set: { password: await bcrypt.hash(password, 10), passwordCambiadoEn: ahora, intentosFallidos: 0 },
        $unset: { restablecerHash: '', restablecerExpira: '', restablecerSolicitadoEn: '', bloqueadoHasta: '' }
      }
    );
    if (!usuario) throw new HttpError(400, 'El enlace no es válido o ya venció. Pide uno nuevo.');

    res.status(200).json({ msg: 'Contraseña actualizada. Ya puedes iniciar sesión.' });
  } catch (error) {
    next(error);
  }
}

module.exports = { solicitarRestablecer, restablecer };
