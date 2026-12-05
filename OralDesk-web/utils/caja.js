const Corte = require('../models/corte');
const { HttpError } = require('../middlewares/errorHandler');

// Deja listo el registro del día de caja de una sucursal (si ya existe, no hace nada).
// Se hace ANTES de la transacción: dentro de ella, dos peticiones que crean el mismo registro chocarían.
async function prepararDia(organizacionId, sucursalId, fecha, zonaHoraria) {
  const filtro = { organizacionId, sucursalId, fecha };
  const crear = () => Corte.updateOne(filtro, { $setOnInsert: { cerrado: false, movimientos: 0, zonaHoraria } }, { upsert: true });
  try {
    await crear();
  } catch (error) {
    if (error.code !== 11000) throw error;
    // otra petición lo creó al mismo tiempo: ya existe, que es lo que se necesitaba
  }
}

// Dentro de la transacción de un pago o ajuste: avisa que hay un movimiento en ese día y comprueba que no esté cerrado.
// Como toca el mismo documento que el cierre, un pago y un cierre simultáneos no pueden pasar los dos: uno se repite y ve el resultado del otro.
async function registrarEnDia(session, organizacionId, sucursalId, fecha) {
  const r = await Corte.updateOne(
    { organizacionId, sucursalId, fecha, cerrado: { $ne: true } },
    { $inc: { movimientos: 1 } },
    { session }
  );
  if (r.matchedCount === 0) {
    throw new HttpError(409, `La caja del ${fecha} de esta sucursal ya tiene corte cerrado: no se pueden registrar pagos ni ajustes en ese día.`);
  }
}

module.exports = { prepararDia, registrarEnDia };
