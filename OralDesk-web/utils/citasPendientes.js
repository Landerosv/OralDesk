const Cita = require('../models/cita');
const { HttpError } = require('../middlewares/errorHandler');

// Solo las citas pendientes o confirmadas que todavía no terminan impiden desactivar o cambiar lo que usan
const ESTADOS_QUE_BLOQUEAN = ['pendiente', 'confirmada'];

// criterio: por ejemplo { pacienteId: paciente._id }, { sucursalId: ... } o { dentistaId: ... }
async function bloquearSiHayCitas(req, criterio, mensaje) {
  const total = await Cita.countDocuments({
    organizacionId: req.usuario.organizacionId,
    ...criterio,
    estado: { $in: ESTADOS_QUE_BLOQUEAN },
    fin: { $gt: new Date() }
  });
  if (total > 0) {
    const citas = total === 1 ? '1 cita pendiente o confirmada' : `${total} citas pendientes o confirmadas`;
    throw new HttpError(409, `${mensaje}: hay ${citas} ➜ Cancélalas o reprográmalas primero`);
  }
}

module.exports = { bloquearSiHayCitas };