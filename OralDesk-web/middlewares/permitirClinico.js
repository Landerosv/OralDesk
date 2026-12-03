const Usuario = require('../models/usuario');
const { HttpError } = require('./errorHandler');

// Los datos clínicos los ve el propietario y el personal marcado como dentista (esDentista).
// Recepción ve solo datos administrativos. Va después de verificarToken.
module.exports = async function permitirClinico(req, res, next) {
  try {
    if (req.usuario && req.usuario.rol === 'propietario') return next();

    // verificarToken no trae esDentista: se consulta la base para usar el valor actual, no el del token
    const usuario = req.usuario && await Usuario.findById(req.usuario.id).select('esDentista');
    if (usuario && usuario.esDentista === true) return next();

    next(new HttpError(403, 'Solo el propietario y los dentistas pueden consultar o modificar información clínica'));
  } catch (error) {
    next(error);
  }
};
