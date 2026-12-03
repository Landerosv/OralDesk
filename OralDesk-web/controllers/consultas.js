const Consulta = require('../models/consulta');
const Cita = require('../models/cita');
const Sucursal = require('../models/sucursal');
const { HttpError } = require('../middlewares/errorHandler');
const { deMiOrganizacion } = require('../utils/organizacion');
const { leerId, leerTextoOpcional, cargarPaciente, exigirActivo } = require('../utils/clinico');
const { PIEZAS } = require('../utils/odontograma');

const TOLERANCIA_FUTURO_MS = 15 * 60 * 1000; // una consulta puede registrarse justo al empezar
const REGEX_FECHA = /^\d{4}-\d{2}-\d{2}$/;

// Datos relacionados que se devuelven con cada consulta (populate)
const RELACIONES = [
  { path: 'sucursalId', select: 'nombre zonaHoraria' },
  { path: 'dentistaId', select: 'nombre' },
  { path: 'registradaPor', select: 'nombre' },
  { path: 'citaId', select: 'inicio motivo estado' },
  { path: 'correcciones.usuarioId', select: 'nombre' }
];

function leerNumero(valor, defecto, min, max) {
  const n = parseInt(valor, 10);
  if (Number.isNaN(n)) return defecto;
  return Math.min(Math.max(n, min), max);
}

function leerFechaTexto(valor, nombre) {
  if (typeof valor !== 'string' || !REGEX_FECHA.test(valor)) throw new HttpError(400, `${nombre} debe tener el formato AAAA-MM-DD`);
  const fecha = new Date(valor + 'T00:00:00Z');
  if (Number.isNaN(fecha.getTime()) || fecha.toISOString().slice(0, 10) !== valor) throw new HttpError(400, `${nombre} no es una fecha válida`);
  return fecha;
}

function leerTratamientos(valor) {
  if (valor === undefined || valor === null) return [];
  if (!Array.isArray(valor)) throw new HttpError(400, 'Los tratamientos deben ser una lista');
  if (valor.length > 30) throw new HttpError(400, 'Una consulta no puede tener más de 30 tratamientos');
  return valor.map((t) => {
    if (!t || typeof t !== 'object' || Array.isArray(t)) throw new HttpError(400, 'Un tratamiento no es válido');
    if (typeof t.descripcion !== 'string' || !t.descripcion.trim()) throw new HttpError(400, 'Cada tratamiento necesita una descripción');
    if (t.descripcion.trim().length > 200) throw new HttpError(400, 'La descripción de un tratamiento no puede pasar de 200 caracteres');
    let piezas = [];
    if (t.piezas !== undefined && t.piezas !== null) {
      if (!Array.isArray(t.piezas)) throw new HttpError(400, 'Las piezas de un tratamiento deben ser una lista');
      piezas = [...new Set(t.piezas)];
      if (piezas.some((p) => !Number.isInteger(p) || !PIEZAS.includes(p))) {
        throw new HttpError(400, 'Alguna pieza dental no es válida (usa la numeración FDI, por ejemplo 11 o 48)');
      }
    }
    return { descripcion: t.descripcion, piezas };
  });
}

// CREATE: POST /api/consultas
// Cuerpo: { pacienteId, motivo, notas?, tratamientos?, citaId? | sucursalId, fecha? }
// Con citaId, la sucursal, el dentista y la fecha salen de la cita.
async function crear(req, res, next) {
  try {
    const b = req.body || {};
    const pacienteId = leerId(b.pacienteId, 'El paciente');
    if (typeof b.motivo !== 'string' || !b.motivo.trim()) throw new HttpError(400, 'El motivo es obligatorio');
    const notas = leerTextoOpcional(b.notas, 'Las notas', 2000);
    const tratamientos = leerTratamientos(b.tratamientos);

    const paciente = await cargarPaciente(req, pacienteId);
    exigirActivo(paciente);

    let citaId, sucursalId, dentistaId, fecha;
    const conCita = b.citaId !== undefined && b.citaId !== null && b.citaId !== '';

    if (conCita) {
      citaId = leerId(b.citaId, 'La cita');
      const cita = await Cita.findOne(deMiOrganizacion(req, { _id: citaId })).select('pacienteId sucursalId dentistaId inicio estado');
      if (!cita) throw new HttpError(404, 'La cita no existe');
      if (String(cita.pacienteId) !== pacienteId) throw new HttpError(400, 'La cita es de otro paciente');
      if (['cancelada', 'noAsistio'].includes(cita.estado)) throw new HttpError(409, 'La cita fue cancelada o el paciente no asistió');
      if (cita.inicio.getTime() > Date.now() + TOLERANCIA_FUTURO_MS) throw new HttpError(409, 'La cita todavía no ha empezado');
      sucursalId = String(cita.sucursalId);
      dentistaId = String(cita.dentistaId);
      fecha = cita.inicio;
    } else {
      sucursalId = leerId(b.sucursalId, 'La sucursal');
      if (!(await Sucursal.exists(deMiOrganizacion(req, { _id: sucursalId })))) throw new HttpError(404, 'La sucursal no existe');
      dentistaId = req.usuario.id;
      fecha = new Date();
      if (b.fecha !== undefined && b.fecha !== null) {
        const dada = typeof b.fecha === 'string' ? new Date(b.fecha) : null;
        if (!dada || Number.isNaN(dada.getTime())) throw new HttpError(400, 'La fecha no es válida (usa el formato AAAA-MM-DDTHH:MM)');
        if (dada.getTime() > Date.now() + TOLERANCIA_FUTURO_MS) throw new HttpError(400, 'La fecha de una consulta no puede ser futura');
        if (dada < new Date('2000-01-01T00:00:00Z')) throw new HttpError(400, 'La fecha de la consulta no es válida');
        fecha = dada;
      }
    }

    const consulta = new Consulta({
      organizacionId: req.usuario.organizacionId,
      pacienteId, citaId, sucursalId, dentistaId,
      registradaPor: req.usuario.id,
      fecha,
      motivo: b.motivo,
      notas,
      tratamientos
    });
    try {
      await consulta.save();
    } catch (error) {
      if (error.code === 11000) throw new HttpError(409, 'Esa cita ya tiene una consulta registrada. Agrega una corrección a la existente.');
      throw error;
    }
    res.status(201).json(await Consulta.findById(consulta._id).populate(RELACIONES).select('-__v'));
  } catch (error) {
    next(error);
  }
}

// READ (lista paginada de un paciente): GET /api/consultas?pacienteId=...&desde=AAAA-MM-DD&hasta=AAAA-MM-DD&pagina=1&limite=20
async function listar(req, res, next) {
  try {
    const q = req.query;
    const pacienteId = leerId(q.pacienteId, 'El paciente');
    await cargarPaciente(req, pacienteId);

    const pagina = leerNumero(q.pagina, 1, 1, 1000000);
    const limite = leerNumero(q.limite, 20, 1, 100);

    const filtro = deMiOrganizacion(req, { pacienteId });
    if (q.desde !== undefined || q.hasta !== undefined) {
      filtro.fecha = {};
      if (q.desde !== undefined) filtro.fecha.$gte = leerFechaTexto(q.desde, 'La fecha "desde"');
      if (q.hasta !== undefined) {
        const hasta = leerFechaTexto(q.hasta, 'La fecha "hasta"');
        filtro.fecha.$lt = new Date(hasta.getTime() + 86400000); // el día "hasta" se incluye completo
      }
      if (filtro.fecha.$gte && filtro.fecha.$lt && filtro.fecha.$gte >= filtro.fecha.$lt) {
        throw new HttpError(400, 'La fecha "hasta" no puede ser anterior a "desde"');
      }
    }

    const [datos, total] = await Promise.all([
      Consulta.find(filtro)
        .sort({ fecha: -1, _id: -1 }) // el _id desempata para que las páginas no repitan ni se salten registros
        .skip((pagina - 1) * limite)
        .limit(limite)
        .populate(RELACIONES)
        .select('-__v'),
      Consulta.countDocuments(filtro)
    ]);
    res.status(200).json({ datos, pagina, limite, total, paginas: Math.ceil(total / limite) });
  } catch (error) {
    next(error);
  }
}

// READ (una): GET /api/consultas/:id
async function obtener(req, res, next) {
  try {
    const consulta = await Consulta.findOne(deMiOrganizacion(req, { _id: leerId(req.params.id, 'La consulta') }))
      .populate(RELACIONES).select('-__v');
    if (!consulta) throw new HttpError(404, 'La consulta no existe');
    res.status(200).json(consulta);
  } catch (error) {
    next(error);
  }
}

// POST /api/consultas/:id/correcciones   Cuerpo: { nota }
// La consulta no se edita ni se borra: se agrega una nota de modificación con fecha y autor.
async function corregir(req, res, next) {
  try {
    const id = leerId(req.params.id, 'La consulta');
    const nota = leerTextoOpcional((req.body || {}).nota, 'La nota', 500);
    if (!nota) throw new HttpError(400, 'La nota de corrección es obligatoria');

    const r = await Consulta.updateOne(
      deMiOrganizacion(req, { _id: id }),
      { $push: { correcciones: { fecha: new Date(), usuarioId: req.usuario.id, nota } } },
      { runValidators: true }
    );
    if (r.matchedCount === 0) throw new HttpError(404, 'La consulta no existe');
    res.status(201).json(await Consulta.findById(id).populate(RELACIONES).select('-__v'));
  } catch (error) {
    next(error);
  }
}

module.exports = { crear, listar, obtener, corregir };
