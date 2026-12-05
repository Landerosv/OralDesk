const mongoose = require('mongoose');
const Corte = require('../models/corte');
const MovimientoCuenta = require('../models/movimientoCuenta');
const Sucursal = require('../models/sucursal');
const { HttpError } = require('../middlewares/errorHandler');
const { deMiOrganizacion } = require('../utils/organizacion');
const { leerId } = require('../utils/clinico');
const { leerImporte, aPesos } = require('../utils/dinero');
const { leerDia, diaSiguiente, inicioDelDia, diaEnZona } = require('../utils/fechas');
const { prepararDia } = require('../utils/caja');

const METODOS = Corte.METODOS;
const RELACIONES = [
  { path: 'sucursalId', select: 'nombre zonaHoraria' },
  { path: 'cerradoPor', select: 'nombre' }
];

function leerNumero(valor, defecto, min, max) {
  const n = parseInt(valor, 10);
  if (Number.isNaN(n)) return defecto;
  return Math.min(Math.max(n, min), max);
}

async function cargarSucursal(req, id) {
  const sucursal = await Sucursal.findOne(deMiOrganizacion(req, { _id: id })).select('nombre zonaHoraria activo');
  if (!sucursal) throw new HttpError(404, 'La sucursal no existe');
  return sucursal;
}

// Suma lo cobrado en el día de la sucursal, por método de pago.
//   pagos         = movimientos de tipo "pago"
//   correcciones  = ajustes que AUMENTAN el saldo y corrigen un pago (devolución o captura equivocada): restan del método de ese pago
//   neto          = pagos - correcciones
// Los demás ajustes y los cargos no mueven dinero, así que no entran. Un día va de las 00:00 a las 24:00 en la zona de la sucursal.
async function calcularTotales(req, sucursal, fecha, session) {
  const zona = sucursal.zonaHoraria;
  const rango = { $gte: inicioDelDia(fecha, 'La fecha', zona), $lt: inicioDelDia(diaSiguiente(fecha), 'La fecha', zona) };
  // aggregate no convierte los ids solo, por eso el ObjectId explícito
  const org = new mongoose.Types.ObjectId(req.usuario.organizacionId);
  const suc = new mongoose.Types.ObjectId(String(sucursal._id));

  const pagos = MovimientoCuenta.aggregate([
    { $match: { organizacionId: org, sucursalId: suc, tipo: 'pago', fecha: rango } },
    { $group: { _id: '$metodo', total: { $sum: '$montoCentavos' }, n: { $sum: 1 } } }
  ]);
  const correcciones = MovimientoCuenta.aggregate([
    { $match: { organizacionId: org, sucursalId: suc, tipo: 'ajuste', sentido: 'aumenta', referenciaId: { $exists: true }, fecha: rango } },
    { $lookup: { from: 'movimientoscuenta', localField: 'referenciaId', foreignField: '_id', as: 'original' } },
    { $unwind: '$original' },
    { $match: { 'original.tipo': 'pago' } },
    { $group: { _id: '$original.metodo', total: { $sum: '$montoCentavos' }, n: { $sum: 1 } } }
  ]);
  if (session) { pagos.session(session); correcciones.session(session); }
  // Uno tras otro: dentro de una transacción no se deben mandar operaciones en paralelo
  const p = await pagos;
  const c = await correcciones;

  const porMetodo = METODOS.map((metodo) => {
    const a = p.find((x) => x._id === metodo) || { total: 0, n: 0 };
    const b = c.find((x) => x._id === metodo) || { total: 0, n: 0 };
    return { metodo, pagosCentavos: a.total, numPagos: a.n, correccionesCentavos: b.total, numCorrecciones: b.n, netoCentavos: a.total - b.total };
  });
  return {
    porMetodo,
    totalCentavos: porMetodo.reduce((s, m) => s + m.netoCentavos, 0),
    numPagos: porMetodo.reduce((s, m) => s + m.numPagos, 0),
    numCorrecciones: porMetodo.reduce((s, m) => s + m.numCorrecciones, 0)
  };
}

// Mismo formato que devuelve un corte guardado, pero para un día todavía abierto
function totalesEnPesos(t) {
  return {
    porMetodo: t.porMetodo.map((m) => ({ metodo: m.metodo, pagos: aPesos(m.pagosCentavos), numPagos: m.numPagos, correcciones: aPesos(m.correccionesCentavos), numCorrecciones: m.numCorrecciones, neto: aPesos(m.netoCentavos) })),
    total: aPesos(t.totalCentavos),
    numPagos: t.numPagos,
    numCorrecciones: t.numCorrecciones
  };
}

// Lee sucursalId y fecha de la consulta; si no viene fecha, es hoy en la zona de la sucursal
async function leerSucursalYFecha(req, origen) {
  const sucursal = await cargarSucursal(req, leerId(origen.sucursalId, 'La sucursal'));
  const hoy = diaEnZona(new Date(), sucursal.zonaHoraria);
  const fecha = origen.fecha === undefined ? hoy : leerDia(origen.fecha, 'La fecha');
  return { sucursal, fecha, hoy };
}

// GET /api/cortes/dia?sucursalId=...&fecha=AAAA-MM-DD
// Si el día ya se cerró, devuelve el corte guardado; si no, lo que lleva cobrado hasta este momento.
async function verDia(req, res, next) {
  try {
    const { sucursal, fecha, hoy } = await leerSucursalYFecha(req, req.query);
    if (fecha > hoy) throw new HttpError(400, 'Ese día todavía no llega');
    const cerrado = await Corte.findOne(deMiOrganizacion(req, { sucursalId: sucursal._id, fecha, cerrado: true })).populate(RELACIONES).select('-__v');
    const base = { sucursal: { _id: sucursal._id, nombre: sucursal.nombre, zonaHoraria: sucursal.zonaHoraria }, fecha, hoy };
    if (cerrado) return res.status(200).json({ ...base, cerrado: true, corte: cerrado });
    res.status(200).json({ ...base, cerrado: false, ...totalesEnPesos(await calcularTotales(req, sucursal, fecha)) });
  } catch (error) {
    next(error);
  }
}

// POST /api/cortes   { sucursalId, fecha?, totalConfirmado, notas? }
// El usuario confirma el total que vio en pantalla; si cambió mientras tanto (entró otro pago), no se cierra.
async function cerrar(req, res, next) {
  try {
    const b = req.body || {};
    const { sucursal, fecha, hoy } = await leerSucursalYFecha(req, b);
    if (fecha > hoy) throw new HttpError(400, 'No se puede cerrar un día que todavía no llega');
    const confirmado = leerImporte(b.totalConfirmado, 'El total confirmado');
    let notas;
    if (b.notas !== undefined && b.notas !== null && b.notas !== '') {
      if (typeof b.notas !== 'string') throw new HttpError(400, 'Las notas deben ser texto');
      notas = b.notas.trim().replace(/\s+/g, ' ');
      if (notas.length > 500) throw new HttpError(400, 'Las notas no pueden pasar de 500 caracteres');
    }

    await prepararDia(req.usuario.organizacionId, sucursal._id, fecha, sucursal.zonaHoraria);

    let corte;
    await mongoose.connection.transaction(async (session) => {
      // Se calcula dentro de la transacción: si entra un pago al mismo tiempo, esta se repite y ve el total nuevo
      const t = await calcularTotales(req, sucursal, fecha, session);
      if (t.totalCentavos !== confirmado) {
        throw new HttpError(409, `El total cambió: ahora es $${aPesos(t.totalCentavos).toFixed(2)} y confirmaste $${aPesos(confirmado).toFixed(2)}. Revisa los montos y vuelve a confirmar.`);
      }
      const set = { cerrado: true, porMetodo: t.porMetodo, totalCentavos: t.totalCentavos, numPagos: t.numPagos, numCorrecciones: t.numCorrecciones, cerradoPor: req.usuario.id, cerradoEn: new Date(), zonaHoraria: sucursal.zonaHoraria };
      if (notas) set.notas = notas;
      corte = await Corte.findOneAndUpdate(
        deMiOrganizacion(req, { sucursalId: sucursal._id, fecha, cerrado: { $ne: true } }),
        { $set: set },
        { session, returnDocument: 'after' }
      );
      if (!corte) throw new HttpError(409, `La caja del ${fecha} de ${sucursal.nombre} ya está cerrada.`);
    });
    await corte.populate(RELACIONES);
    res.status(201).json(corte);
  } catch (error) {
    next(error);
  }
}

// GET /api/cortes?sucursalId&desde&hasta&pagina&limite  → cortes cerrados, del más reciente al más antiguo
async function listar(req, res, next) {
  try {
    const q = req.query;
    const pagina = leerNumero(q.pagina, 1, 1, 1000000);
    const limite = leerNumero(q.limite, 20, 1, 100);
    const filtro = deMiOrganizacion(req, { cerrado: true });
    if (q.sucursalId !== undefined) filtro.sucursalId = leerId(q.sucursalId, 'La sucursal');
    if (q.desde !== undefined || q.hasta !== undefined) {
      filtro.fecha = {};
      if (q.desde !== undefined) filtro.fecha.$gte = leerDia(q.desde, 'La fecha "desde"');
      if (q.hasta !== undefined) filtro.fecha.$lte = leerDia(q.hasta, 'La fecha "hasta"');
      if (filtro.fecha.$gte && filtro.fecha.$lte && filtro.fecha.$gte > filtro.fecha.$lte) throw new HttpError(400, 'La fecha "hasta" no puede ser anterior a "desde"');
    }
    const [datos, total] = await Promise.all([
      Corte.find(filtro).sort({ fecha: -1, _id: -1 }).skip((pagina - 1) * limite).limit(limite).populate(RELACIONES).select('-__v'),
      Corte.countDocuments(filtro)
    ]);
    res.status(200).json({ datos, pagina, limite, total, paginas: Math.ceil(total / limite) });
  } catch (error) {
    next(error);
  }
}

// GET /api/cortes/:id
async function obtener(req, res, next) {
  try {
    const corte = await Corte.findOne(deMiOrganizacion(req, { _id: leerId(req.params.id, 'El corte'), cerrado: true })).populate(RELACIONES).select('-__v');
    if (!corte) throw new HttpError(404, 'El corte no existe');
    res.status(200).json(corte);
  } catch (error) {
    next(error);
  }
}

module.exports = { verDia, cerrar, listar, obtener };
