const mongoose = require('mongoose');
const Cuenta = require('../models/cuenta');
const MovimientoCuenta = require('../models/movimientoCuenta');
const Sucursal = require('../models/sucursal');
const Consulta = require('../models/consulta');
const { HttpError } = require('../middlewares/errorHandler');
const { deMiOrganizacion } = require('../utils/organizacion');
const { leerId, cargarPaciente, exigirActivo } = require('../utils/clinico');
const { leerMonto, aPesos, formatoPesos } = require('../utils/dinero');
const { leerZona, inicioDelDia, diaEnZona, diaSiguiente } = require('../utils/fechas');
const { prepararDia, registrarEnDia } = require('../utils/caja');

// Datos relacionados que se devuelven con cada movimiento (populate)
const RELACIONES = [
  { path: 'sucursalId', select: 'nombre zonaHoraria' },
  { path: 'registradoPor', select: 'nombre' }
];

function leerNumero(valor, defecto, min, max) {
  const n = parseInt(valor, 10);
  if (Number.isNaN(n)) return defecto;
  return Math.min(Math.max(n, min), max);
}

// Concepto (o motivo, en los ajustes): texto obligatorio con al menos una letra
function leerConcepto(valor, nombre) {
  if (typeof valor !== 'string' || !valor.trim()) throw new HttpError(400, `${nombre} es obligatorio`);
  const texto = valor.trim().replace(/\s+/g, ' ');
  if (texto.length > 200) throw new HttpError(400, `${nombre} no puede pasar de 200 caracteres`);
  if (!/\p{L}/u.test(texto)) throw new HttpError(400, `${nombre} debe contener al menos una letra`);
  return texto;
}

// Ejecuta los pasos en una transacción: o se guardan el saldo y el movimiento juntos, o ninguno
async function enTransaccion(pasos) {
  let resultado;
  await mongoose.connection.transaction(async (session) => {
    resultado = await pasos(session);
  });
  return resultado;
}

// Aplica un movimiento a la cuenta del paciente.
//   Sube el saldo: cargo y ajuste "aumenta". Baja el saldo: pago y ajuste "disminuye".
// Para bajarlo, la condición "saldo suficiente" va dentro de la misma operación: así dos pagos al mismo
// tiempo nunca cobran de más ni dejan el saldo en negativo.
async function aplicar(req, pacienteId, datos) {
  const sube = datos.tipo === 'cargo' || (datos.tipo === 'ajuste' && datos.sentido === 'aumenta');
  const delta = sube ? datos.montoCentavos : -datos.montoCentavos;

  // Pagos y ajustes entran al corte de caja del día (en la zona horaria de la sucursal); cargos no mueven dinero
  const ahora = new Date();
  const mueveCaja = datos.tipo !== 'cargo';
  let diaCaja;
  if (mueveCaja) {
    const previa = await Sucursal.findOne(deMiOrganizacion(req, { _id: datos.sucursalId })).select('zonaHoraria');
    if (previa) {
      diaCaja = diaEnZona(ahora, previa.zonaHoraria);
      await prepararDia(req.usuario.organizacionId, datos.sucursalId, diaCaja, previa.zonaHoraria);
    }
  }

  return enTransaccion(async (session) => {
    const sucursal = await Sucursal.findOne(deMiOrganizacion(req, { _id: datos.sucursalId })).session(session).select('activo nombre zonaHoraria');
    if (!sucursal) throw new HttpError(404, 'La sucursal no existe');
    if (!sucursal.activo) throw new HttpError(409, 'La sucursal está desactivada');
    if (mueveCaja) {
      // La zona pudo cambiar entre las dos lecturas; se recalcula con la de ahora
      const dia = diaEnZona(ahora, sucursal.zonaHoraria);
      if (dia !== diaCaja) throw new HttpError(409, 'Cambió la configuración de la sucursal ➜ Intenta de nuevo');
      await registrarEnDia(session, req.usuario.organizacionId, datos.sucursalId, dia);
    }

    let cuenta;
    if (sube) {
      // Si el paciente nunca había tenido movimientos, se crea su cuenta (upsert)
      cuenta = await Cuenta.findOneAndUpdate(
        deMiOrganizacion(req, { pacienteId }),
        { $inc: { saldoCentavos: delta } },
        { session, upsert: true, returnDocument: 'after', setDefaultsOnInsert: false }
      );
    } else {
      cuenta = await Cuenta.findOneAndUpdate(
        deMiOrganizacion(req, { pacienteId, saldoCentavos: { $gte: datos.montoCentavos } }),
        { $inc: { saldoCentavos: delta } },
        { session, returnDocument: 'after' }
      );
      if (!cuenta) {
        const actual = await Cuenta.findOne(deMiOrganizacion(req, { pacienteId })).session(session).select('saldoCentavos');
        const saldo = actual ? actual.saldoCentavos : 0;
        const que = datos.tipo === 'pago' ? 'El pago' : 'El ajuste';
        throw new HttpError(409, saldo === 0
          ? 'El paciente no tiene saldo pendiente'
          : `${que} de ${formatoPesos(datos.montoCentavos)} es mayor que el saldo pendiente de ${formatoPesos(saldo)}`);
      }
    }

    const [movimiento] = await MovimientoCuenta.create([{
      ...datos,
      organizacionId: req.usuario.organizacionId,
      pacienteId,
      registradoPor: req.usuario.id, // quién lo registró sale del token
      fecha: ahora, // la misma hora con la que se calculó el día de caja
      saldoDespuesCentavos: cuenta.saldoCentavos
    }], { session });
    return { movimiento, saldoCentavos: cuenta.saldoCentavos };
  });
}

async function responderMovimiento(res, resultado) {
  await resultado.movimiento.populate(RELACIONES);
  res.status(201).json({ movimiento: resultado.movimiento, saldo: aPesos(resultado.saldoCentavos) });
}

// ---------- Cargos, pagos y ajustes ----------

// POST /api/cuentas/:pacienteId/cargos   { sucursalId, concepto, monto, consultaId? }
async function crearCargo(req, res, next) {
  try {
    const pacienteId = leerId(req.params.pacienteId, 'El paciente');
    const b = req.body || {};
    const sucursalId = leerId(b.sucursalId, 'La sucursal');
    const concepto = leerConcepto(b.concepto, 'El concepto');
    const montoCentavos = leerMonto(b.monto);

    let consultaId;
    if (b.consultaId !== undefined && b.consultaId !== null && b.consultaId !== '') consultaId = leerId(b.consultaId, 'La consulta');

    const paciente = await cargarPaciente(req, pacienteId);
    exigirActivo(paciente); // a un paciente desactivado no se le agregan cargos nuevos

    if (consultaId && !(await Consulta.exists(deMiOrganizacion(req, { _id: consultaId, pacienteId })))) {
      throw new HttpError(404, 'La consulta no existe para este paciente');
    }
    await responderMovimiento(res, await aplicar(req, pacienteId, { tipo: 'cargo', sucursalId, concepto, montoCentavos, consultaId }));
  } catch (error) {
    next(error);
  }
}

// POST /api/cuentas/:pacienteId/pagos   { sucursalId, monto, metodo, concepto }
// Un pago puede ser completo o un abono. Aunque el paciente esté desactivado, puede pagar lo que debe.
async function crearPago(req, res, next) {
  try {
    const pacienteId = leerId(req.params.pacienteId, 'El paciente');
    const b = req.body || {};
    const sucursalId = leerId(b.sucursalId, 'La sucursal');
    const montoCentavos = leerMonto(b.monto);
    if (typeof b.metodo !== 'string' || !MovimientoCuenta.METODOS.includes(b.metodo)) {
      throw new HttpError(400, 'El método de pago debe ser uno de: ' + MovimientoCuenta.METODOS.join(', '));
    }
    const concepto = leerConcepto(b.concepto, 'El concepto');

    await cargarPaciente(req, pacienteId);
    await responderMovimiento(res, await aplicar(req, pacienteId, { tipo: 'pago', sucursalId, concepto, montoCentavos, metodo: b.metodo }));
  } catch (error) {
    next(error);
  }
}

// POST /api/cuentas/:pacienteId/ajustes   { sentido, monto, motivo, movimientoId?, sucursalId? }
// Los movimientos no se borran: un error se corrige con un ajuste. Ejemplo: un pago capturado de más se
// corrige con un ajuste "aumenta" ligado a ese pago. Con movimientoId, la sucursal sale del movimiento.
async function crearAjuste(req, res, next) {
  try {
    const pacienteId = leerId(req.params.pacienteId, 'El paciente');
    const b = req.body || {};
    if (typeof b.sentido !== 'string' || !MovimientoCuenta.SENTIDOS.includes(b.sentido)) {
      throw new HttpError(400, 'El sentido del ajuste debe ser uno de: ' + MovimientoCuenta.SENTIDOS.join(', '));
    }
    const montoCentavos = leerMonto(b.monto);
    const concepto = leerConcepto(b.motivo, 'El motivo');

    let referenciaId;
    if (b.movimientoId !== undefined && b.movimientoId !== null && b.movimientoId !== '') referenciaId = leerId(b.movimientoId, 'El movimiento');
    let sucursalId;
    if (b.sucursalId !== undefined && b.sucursalId !== null && b.sucursalId !== '') sucursalId = leerId(b.sucursalId, 'La sucursal');
    if (!referenciaId && !sucursalId) throw new HttpError(400, 'Indica la sucursal del ajuste o el movimiento que corrige');

    await cargarPaciente(req, pacienteId);

    if (referenciaId) {
      const original = await MovimientoCuenta.findOne(deMiOrganizacion(req, { _id: referenciaId, pacienteId })).select('sucursalId montoCentavos');
      if (!original) throw new HttpError(404, 'El movimiento que se quiere corregir no existe');
      if (montoCentavos > original.montoCentavos) throw new HttpError(400, 'El ajuste no puede ser mayor que el movimiento que corrige');
      if (!sucursalId) sucursalId = String(original.sucursalId);
    }
    await responderMovimiento(res, await aplicar(req, pacienteId, { tipo: 'ajuste', sucursalId, concepto, montoCentavos, sentido: b.sentido, referenciaId }));
  } catch (error) {
    next(error);
  }
}

// ---------- Consultas ----------

// GET /api/cuentas/:pacienteId  → el paciente y su saldo pendiente
async function verCuenta(req, res, next) {
  try {
    const paciente = await cargarPaciente(req, leerId(req.params.pacienteId, 'El paciente'));
    const cuenta = await Cuenta.findOne(deMiOrganizacion(req, { pacienteId: paciente._id })).select('saldoCentavos');
    res.status(200).json({
      paciente: { _id: paciente._id, nombre: paciente.nombre, apellidos: paciente.apellidos, telefono: paciente.telefono, edad: paciente.edad, activo: paciente.activo },
      saldo: cuenta ? aPesos(cuenta.saldoCentavos) : 0
    });
  } catch (error) {
    next(error);
  }
}

// GET /api/cuentas/:pacienteId/movimientos?tipo=pago&desde=AAAA-MM-DD&hasta=AAAA-MM-DD&pagina=1&limite=20
async function listarMovimientos(req, res, next) {
  try {
    const q = req.query;
    const pacienteId = leerId(req.params.pacienteId, 'El paciente');
    await cargarPaciente(req, pacienteId);

    const pagina = leerNumero(q.pagina, 1, 1, 1000000);
    const limite = leerNumero(q.limite, 20, 1, 100);

    const filtro = deMiOrganizacion(req, { pacienteId });
    if (q.tipo !== undefined) {
      if (typeof q.tipo !== 'string' || !MovimientoCuenta.TIPOS.includes(q.tipo)) throw new HttpError(400, 'El tipo debe ser uno de: ' + MovimientoCuenta.TIPOS.join(', '));
      filtro.tipo = q.tipo;
    }
    if (q.desde !== undefined || q.hasta !== undefined) {
      const zona = leerZona(q.zona);
      filtro.fecha = {};
      if (q.desde !== undefined) filtro.fecha.$gte = inicioDelDia(q.desde, 'La fecha "desde"', zona);
      if (q.hasta !== undefined) {
        // el día "hasta" se incluye completo: se llega al inicio del día siguiente
        inicioDelDia(q.hasta, 'La fecha "hasta"', zona); // valida formato
        filtro.fecha.$lt = inicioDelDia(diaSiguiente(q.hasta), 'La fecha "hasta"', zona);
      }
      if (filtro.fecha.$gte && filtro.fecha.$lt && filtro.fecha.$gte >= filtro.fecha.$lt) throw new HttpError(400, 'La fecha "hasta" no puede ser anterior a "desde"');
    }

    const [datos, total] = await Promise.all([
      MovimientoCuenta.find(filtro)
        .sort({ fecha: -1, _id: -1 }) // el _id desempata para que las páginas no repitan ni se salten registros
        .skip((pagina - 1) * limite)
        .limit(limite)
        .populate(RELACIONES)
        .select('-__v'),
      MovimientoCuenta.countDocuments(filtro)
    ]);
    res.status(200).json({ datos, pagina, limite, total, paginas: Math.ceil(total / limite) });
  } catch (error) {
    next(error);
  }
}

// GET /api/cuentas/:pacienteId/movimientos/:id  → un movimiento, con lo necesario para el comprobante
async function obtenerMovimiento(req, res, next) {
  try {
    const pacienteId = leerId(req.params.pacienteId, 'El paciente');
    const id = leerId(req.params.id, 'El movimiento');
    const paciente = await cargarPaciente(req, pacienteId);
    const movimiento = await MovimientoCuenta.findOne(deMiOrganizacion(req, { _id: id, pacienteId }))
      .populate([...RELACIONES, { path: 'referenciaId', select: 'tipo fecha concepto montoCentavos' }])
      .select('-__v');
    if (!movimiento) throw new HttpError(404, 'El movimiento no existe');
    const cuenta = await Cuenta.findOne(deMiOrganizacion(req, { pacienteId })).select('saldoCentavos');
    res.status(200).json({
      movimiento,
      paciente: { _id: paciente._id, nombre: paciente.nombre, apellidos: paciente.apellidos },
      saldoActual: cuenta ? aPesos(cuenta.saldoCentavos) : 0
    });
  } catch (error) {
    next(error);
  }
}

// GET /api/cuentas?pagina=1&limite=20  → pacientes con saldo pendiente, de mayor a menor
async function listarSaldos(req, res, next) {
  try {
    const pagina = leerNumero(req.query.pagina, 1, 1, 1000000);
    const limite = leerNumero(req.query.limite, 20, 1, 100);
    const filtro = deMiOrganizacion(req, { saldoCentavos: { $gt: 0 } });

    const [datos, total, suma] = await Promise.all([
      Cuenta.find(filtro)
        .sort({ saldoCentavos: -1, _id: 1 })
        .skip((pagina - 1) * limite)
        .limit(limite)
        .populate('pacienteId', 'nombre apellidos telefono activo')
        .select('-__v'),
      Cuenta.countDocuments(filtro),
      // aggregate no convierte los ids solo, por eso el ObjectId explícito
      Cuenta.aggregate([
        { $match: { organizacionId: new mongoose.Types.ObjectId(req.usuario.organizacionId), saldoCentavos: { $gt: 0 } } },
        { $group: { _id: null, total: { $sum: '$saldoCentavos' } } }
      ])
    ]);
    res.status(200).json({ datos, pagina, limite, total, paginas: Math.ceil(total / limite), totalPendiente: aPesos(suma.length ? suma[0].total : 0) });
  } catch (error) {
    next(error);
  }
}

module.exports = { crearCargo, crearPago, crearAjuste, verCuenta, listarMovimientos, obtenerMovimiento, listarSaldos };
