const { Router } = require('express');
const { rateLimit } = require('express-rate-limit');
const verificarToken = require('../middlewares/verificarToken');
const { login } = require('../controllers/auth');
const { registrar } = require('../controllers/registro');
const { cambiarPassword } = require('../controllers/cuenta');
const { solicitarRestablecer, restablecer } = require('../controllers/recuperacion');

const router = Router();

// Máximo 5 registros por hora desde la misma conexión
const limiteRegistro = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { msg: 'Demasiados registros desde esta conexión. Intenta más tarde.' }
});

// Recuperación de contraseña: por conexión, para que nadie use el correo para molestar a otros ni pruebe enlaces a ciegas
const limiteSolicitud = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { msg: 'Demasiadas solicitudes desde esta conexión. Intenta más tarde.' }
});
const limiteRestablecer = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { msg: 'Demasiados intentos desde esta conexión. Intenta más tarde.' }
});

router.post('/login', login);
router.post('/olvide-password', limiteSolicitud, solicitarRestablecer);
router.post('/restablecer-password', limiteRestablecer, restablecer);
router.post('/registro', limiteRegistro, registrar);
router.put('/password', verificarToken, cambiarPassword); // cualquier rol, solo la propia cuenta

module.exports = router;