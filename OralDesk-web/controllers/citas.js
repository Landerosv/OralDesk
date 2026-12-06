const { DateTime } = require('luxon');
const Cita = require('../models/cita');
const Paciente = require('../models/paciente');
const Sucursal = require('../models/sucursal');
const Usuario = require('../models/usuario');
const Horario = require('../models/horario');
const { cabeEnFranjas, aMinutos, resumen: resumenFranjas } = require('../utils/horarios');
const { HttpError } = require('../middlewares/errorHandler');
const { deMiOrganizacion } = require('../utils/organizacion');
const mongoose = require('mongoose');
const REGEX_ID = /^[0-9a-fA-F]{24}$/;
const REGEX_FECHA = /^\d{4}-\d{2}-\d{2}$/;
const REGEX_HORA = /^([01]\d|2[0-3]):[0-5]\d$/;
const BLOQUE_MS = 15 * 60 * 1000;
const TOLERANCIA_PASADO_MS = 15 * 60 * 1000; // una cita que llega sin avisar puede registrarse hasta 15 min tarde
const MAX_ADELANTE_DIAS = 365;
const MAX_RANGO_DIAS = 31;
const MAX_RESULTADOS = 1000;
const ZONA_POR_DEFECTO = 'America/Mexico_City';

const ESTADOS = Cita.schema.path('estado').enumValues;
const TRANSICIONES = {
  pendiente: ['confirmada', 'atendida', 'cancelada', 'noAsistio'],
  confirmada: ['atendida', 'cancelada', 'noAsistio'],
  atendida: [],
  cancelada: [],
  noAsistio: []
};

// ---------- Lectura y validación de lo que manda el cliente ----------

// Lee ?desde=&hasta= (y ?sucursalId= opcional) y devuelve el rango en UTC. Lo usan la lista y el resumen.
async function leerRango(req) {
  const q = req.query;
  if (q.desde === undefined || q.hasta === undefined) {
    throw new HttpError(400, 'Indica el rango de fechas (desde y hasta)');
  }

  let zona;
  let sucursalId;
  if (q.sucursalId !== undefined) {
    sucursalId = leerId(q.sucursalId, 'La sucursal');
    zona = (await cargarSucursal(req, sucursalId)).zonaHoraria || ZONA_POR_DEFECTO;
  } else {
    zona = await zonaDeLaClinica(req);
  }

  const desde = DateTime.fromISO(leerFechaTexto(q.desde), { zone: zona });
  const hasta = DateTime.fromISO(leerFechaTexto(q.hasta), { zone: zona });
  if (!desde.isValid || !hasta.isValid) throw new HttpError(400, 'Alguna de las fechas no es válida');

  const inicioRango = desde.startOf('day');
  const finRango = hasta.plus({ days: 1 }).startOf('day'); // el día "hasta" se incluye completo
  if (finRango <= inicioRango) throw new HttpError(400, 'La fecha final no puede ser anterior a la inicial');
  if (Math.round(finRango.diff(inicioRango, 'days').days) > MAX_RANGO_DIAS) {
    throw new HttpError(400, `El rango máximo es de ${MAX_RANGO_DIAS} días`);
  }
  return { zona, sucursalId, inicio: inicioRango.toJSDate(), fin: finRango.toJSDate() };
}

function leerId(valor, nombre) {
  if (typeof valor !== 'string' || !REGEX_ID.test(valor)) throw new HttpError(400, `${nombre} no es válido`);
    return valor.toLowerCase();
}

function leerFechaTexto(valor) {
  if (typeof valor !== 'string' || !REGEX_FECHA.test(valor)) {
    throw new HttpError(400, 'La fecha debe tener el formato AAAA-MM-DD');
  }
  return valor;
}

function leerHora(valor) {
  if (typeof valor !== 'string' || !REGEX_HORA.test(valor)) {
    throw new HttpError(400, 'La hora debe tener el formato HH:MM');
  }
  if (Number(valor.slice(3)) % 15 !== 0) {
    throw new HttpError(400, 'La hora debe ser en múltiplos de 15 minutos (:00, :15, :30, :45)');
  }
  return valor;
}

function leerDuracion(valor, defecto) {
  if (valor === undefined) return defecto;
  if (!Number.isInteger(valor) || valor < 15 || valor > 240 || valor % 15 !== 0) {
    throw new HttpError(400, 'La duración debe ser un número entero de minutos, múltiplo de 15, entre 15 y 240');
  }
  return valor;
}

function leerMotivo(valor) {
  if (typeof valor !== 'string' || !valor.trim()) throw new HttpError(400, 'El motivo es obligatorio');
  return valor; // el modelo comprueba el largo y que tenga letras
}

function leerNota(valor) {
  if (valor === undefined || valor === null) return undefined;
  if (typeof valor !== 'string') throw new HttpError(400, 'La nota debe ser texto');
  return valor.trim() || undefined;
}

// ---------- Referencias: siempre de MI organización ----------

async function cargarSucursal(req, id) {
  const sucursal = await Sucursal.findOne(deMiOrganizacion(req, { _id: id }));
  if (!sucursal) throw new HttpError(404, 'Sucursal no encontrada');
  return sucursal;
}

async function cargarPaciente(req, id) {
  const paciente = await Paciente.findOne(deMiOrganizacion(req, { _id: id }));
  if (!paciente) throw new HttpError(404, 'Paciente no encontrado');
  return paciente;
}

async function cargarDentista(req, id) {
  const dentista = await Usuario.findOne(deMiOrganizacion(req, { _id: id })).select('nombre activo esDentista');
  if (!dentista) throw new HttpError(404, 'Dentista no encontrado');
  return dentista;
}

// MongoDB no comprueba referencias, así que se revisa a mano que lo elegido esté activo
function exigirActivos({ sucursal, paciente, dentista }) {
  if (sucursal && !sucursal.activo) throw new HttpError(409, 'La sucursal está desactivada');
  if (paciente && !paciente.activo) throw new HttpError(409, 'El paciente está desactivado. Reactívalo para agendarle citas.');
  if (dentista && (!dentista.activo || !dentista.esDentista)) {
    throw new HttpError(409, 'El dentista está desactivado o no atiende como dentista');
  }
}

// ---------- Horarios ----------

// Convierte fecha y hora LOCALES de la sucursal a UTC y comprueba las reglas de horario
function calcularHorario(sucursal, fecha, hora, duracionMin, { permitirPasado = false } = {}) {
  const zona = sucursal.zonaHoraria || ZONA_POR_DEFECTO;
  const inicioLocal = DateTime.fromISO(`${fecha}T${hora}`, { zone: zona });
  if (!inicioLocal.isValid) throw new HttpError(400, 'La fecha u hora no son válidas');
  const finLocal = inicioLocal.plus({ minutes: duracionMin });

  if (finLocal.toISODate() !== inicioLocal.toISODate()) {
    throw new HttpError(400, 'La cita debe empezar y terminar el mismo día');
  }
  if (inicioLocal.toFormat('HH:mm') < sucursal.horaApertura || finLocal.toFormat('HH:mm') > sucursal.horaCierre) {
    throw new HttpError(400, `La cita debe quedar dentro del horario de la sucursal (${sucursal.horaApertura} a ${sucursal.horaCierre})`);
  }

  const inicio = inicioLocal.toUTC().toJSDate();
  const fin = finLocal.toUTC().toJSDate();
  const ahora = Date.now();
  if (!permitirPasado && inicio.getTime() < ahora - TOLERANCIA_PASADO_MS) {
    throw new HttpError(400, 'No se pueden agendar citas en el pasado');
  }
  if (inicio.getTime() > ahora + MAX_ADELANTE_DIAS * 86400000) {
    throw new HttpError(400, 'No se pueden agendar citas con más de un año de anticipación');
  }
  return { inicio, fin };
}

// Horario de atención del dentista en esa sucursal (RF004). Si no tiene ninguno asignado, se usa el de la sucursal.
async function franjasDelDentista(req, dentistaId, sucursalId) {
  const h = await Horario.findOne(deMiOrganizacion(req, { dentistaId, sucursalId })).select('franjas').lean();
  return h && h.franjas && h.franjas.length ? h.franjas : null;
}

// Comprueba que la cita (fecha y hora locales de la sucursal) caiga dentro de una franja del dentista
async function exigirHorarioDentista(req, dentista, sucursal, fecha, hora, duracionMin) {
  const franjas = await franjasDelDentista(req, dentista._id, sucursal._id);
  if (!franjas) return;
  const dia = DateTime.fromISO(fecha, { zone: sucursal.zonaHoraria || ZONA_POR_DEFECTO }).weekday;
  const ini = aMinutos(hora);
  if (!cabeEnFranjas(franjas, dia, ini, ini + duracionMin)) {
    const delDia = franjas.filter((f) => f.dia === dia);
    const donde = delDia.length ? `ese día atiende ${resumenFranjas(delDia)}` : 'ese día no atiende';
    throw new HttpError(409, `El dentista no atiende en ese horario en esta sucursal (${donde})`);
  }
}

// Si no se indica sucursal, el rango de fechas se interpreta en la zona de la clínica
async function zonaDeLaClinica(req) {
  const zonas = await Sucursal.distinct('zonaHoraria', deMiOrganizacion(req, { activo: true }));
  if (zonas.length > 1) {
    throw new HttpError(400, 'Tu clínica tiene sucursales en distintas zonas horarias: indica la sucursal');
  }
  return zonas[0] || ZONA_POR_DEFECTO;
}
// Los bloques de 15 minutos que ocupa un horario (los mismos que calcula el modelo)
function bloquesDe(inicio, fin) {
  const lista = [];
  for (let b = inicio.getTime() / BLOQUE_MS; b < fin.getTime() / BLOQUE_MS; b++) lista.push(b);
  return lista;
}

// No puede haber más citas a la vez en una sucursal que consultorios tiene.
// Se cuenta bloque por bloque: una cita que toca a otras dos que no coinciden entre sí sí cabe.
async function validarConsultorios(req, sucursal, inicio, fin, excluirCitaId) {
  const bloques = bloquesDe(inicio, fin);
  const filtro = deMiOrganizacion(req, { sucursalId: sucursal._id, ocupa: true, bloques: { $in: bloques } });
  if (excluirCitaId) filtro._id = { $ne: excluirCitaId };

  const propios = new Set(bloques);
  const conteo = new Map();
  const citas = await Cita.find(filtro).select('bloques');
  for (const c of citas) {
    for (const b of c.bloques) {
      if (propios.has(b)) conteo.set(b, (conteo.get(b) || 0) + 1);
    }
  }
  const maximo = Math.max(0, ...conteo.values());
  if (maximo >= sucursal.consultorios) {
    throw new HttpError(409, `No hay consultorios libres en ese horario (la sucursal tiene ${sucursal.consultorios})`);
  }
}
// ---------- Utilidades ----------

// Con la cita, trae los nombres que la pantalla necesita mostrar
function conDetalles(consulta) {
  return consulta
    .populate('pacienteId', 'nombre apellidos telefono')
    .populate('dentistaId', 'nombre')
    .populate('sucursalId', 'nombre zonaHoraria');
}

// Si el error viene de un índice único, hay un empalme: del paciente o del dentista
function traducirError(error) {
  if (error && error.code === 11000) {
    const dePaciente = (error.keyPattern && error.keyPattern.pacienteId) || String(error.message).includes('pacienteId_1_bloques');
    return new HttpError(409, dePaciente ? 'El paciente ya tiene una cita en ese horario' : 'El dentista ya tiene una cita en ese horario');
  }
  return error;
}

// ---------- Endpoints ----------

// CREATE: POST /api/citas
// Cuerpo: { pacienteId, dentistaId, sucursalId, fecha: "AAAA-MM-DD", hora: "HH:MM", duracionMin?, motivo }
async function crear(req, res, next) {
  try {
    const b = req.body || {};
    const pacienteId = leerId(b.pacienteId, 'El paciente');
    const dentistaId = leerId(b.dentistaId, 'El dentista');
    const sucursalId = leerId(b.sucursalId, 'La sucursal');
    const fecha = leerFechaTexto(b.fecha);
    const hora = leerHora(b.hora);
    const duracionMin = leerDuracion(b.duracionMin, 30);
    const motivo = leerMotivo(b.motivo);

    const sucursal = await cargarSucursal(req, sucursalId);
    const paciente = await cargarPaciente(req, pacienteId);
    const dentista = await cargarDentista(req, dentistaId);
    exigirActivos({ sucursal, paciente, dentista });

    const { inicio, fin } = calcularHorario(sucursal, fecha, hora, duracionMin);
    await exigirHorarioDentista(req, dentista, sucursal, fecha, hora, duracionMin);

    const cita = new Cita({
      organizacionId: req.usuario.organizacionId,
      pacienteId, dentistaId, sucursalId,
      inicio, fin, motivo,
      creadaPor: req.usuario.id,
      historial: [{ accion: 'creada', estado: 'pendiente', porUsuarioId: req.usuario.id }]
    });
    await cita.validate(); // primero se rechaza lo mal formado (400); los choques de agenda (409) se revisan después
    await validarConsultorios(req, sucursal, inicio, fin);
    await cita.save(); // aquí los índices únicos deciden si el horario del dentista y del paciente sigue libre

    res.status(201).json(await conDetalles(Cita.findById(cita._id)));
  } catch (error) {
    next(traducirError(error));
  }
}

// READ (lista): GET /api/citas?desde=AAAA-MM-DD&hasta=AAAA-MM-DD&sucursalId&dentistaId&pacienteId&estado
// El rango de fechas es obligatorio y de máximo 31 días: nunca se trae "todo".
async function listar(req, res, next) {
  try {
    const q = req.query;
    const { zona, sucursalId, inicio, fin } = await leerRango(req);

    const filtro = deMiOrganizacion(req, { inicio: { $gte: inicio, $lt: fin } });
    if (sucursalId) filtro.sucursalId = sucursalId;
    if (q.dentistaId !== undefined) filtro.dentistaId = leerId(q.dentistaId, 'El dentista');
    if (q.pacienteId !== undefined) filtro.pacienteId = leerId(q.pacienteId, 'El paciente');
    if (q.estado !== undefined) {
      if (typeof q.estado !== 'string' || !ESTADOS.includes(q.estado)) throw new HttpError(400, 'El estado no es válido');
      filtro.estado = q.estado;
    }

    const datos = await conDetalles(
      Cita.find(filtro).sort({ inicio: 1, _id: 1 }).limit(MAX_RESULTADOS).select('-historial -bloques')
    );
    res.status(200).json({
      datos,
      zonaHoraria: zona,
      limiteAlcanzado: datos.length >= MAX_RESULTADOS // si es true, hay que acotar más el rango o los filtros
    });
  } catch (error) {
    next(error);
  }
}

// GET /api/citas/disponibilidad?dentistaId&sucursalId&fecha=AAAA-MM-DD&duracion=30&pacienteId?&excluirCitaId?
// Es una AYUDA para la pantalla: la decisión final siempre la toman los índices y las reglas al guardar.
// Aplica las mismas reglas que al agendar: dentista libre, paciente libre (si se indica) y consultorio libre.
async function disponibilidad(req, res, next) {
  try {
    const q = req.query;
    const dentistaId = leerId(q.dentistaId, 'El dentista');
    const sucursalId = leerId(q.sucursalId, 'La sucursal');
    const pacienteId = q.pacienteId !== undefined ? leerId(q.pacienteId, 'El paciente') : undefined;
    const excluirCitaId = q.excluirCitaId !== undefined ? leerId(q.excluirCitaId, 'La cita') : undefined;
    const fecha = leerFechaTexto(q.fecha);
    const duracionMin = leerDuracion(q.duracion === undefined ? undefined : Number(q.duracion), 30);

    const sucursal = await cargarSucursal(req, sucursalId);
    const dentista = await cargarDentista(req, dentistaId);
    exigirActivos({ sucursal, dentista });
    if (pacienteId) await cargarPaciente(req, pacienteId); // debe ser de MI organización

    const zona = sucursal.zonaHoraria || ZONA_POR_DEFECTO;
    const dia = DateTime.fromISO(fecha, { zone: zona });
    if (!dia.isValid) throw new HttpError(400, 'La fecha no es válida');

    const [hA, mA] = sucursal.horaApertura.split(':').map(Number);
    const [hC, mC] = sucursal.horaCierre.split(':').map(Number);
    let apertura = dia.set({ hour: hA, minute: mA });
    const cierre = dia.set({ hour: hC, minute: mC });
    if (apertura.minute % 15) apertura = apertura.plus({ minutes: 15 - (apertura.minute % 15) });

    // Citas de ese día que pueden estorbar: del dentista, del paciente o de la sucursal
    const quienes = [{ dentistaId }, { sucursalId }];
    if (pacienteId) quienes.push({ pacienteId });
    const filtro = deMiOrganizacion(req, {
      ocupa: true,
      inicio: { $lt: cierre.toJSDate() },
      fin: { $gt: apertura.toJSDate() },
      $or: quienes
    });
    if (excluirCitaId) filtro._id = { $ne: excluirCitaId }; // al editar, la cita no se estorba a sí misma
    const citas = await Cita.find(filtro).select('bloques dentistaId pacienteId sucursalId');

    const ocupados = new Set();   // bloques en que el dentista o el paciente ya tienen cita (en cualquier sucursal)
    const enSucursal = new Map(); // bloque -> cuántas citas hay a la vez en ESTA sucursal
    for (const c of citas) {
      const delDentista = String(c.dentistaId) === dentistaId;
      const delPaciente = pacienteId !== undefined && String(c.pacienteId) === pacienteId;
      const deLaSucursal = String(c.sucursalId) === sucursalId;
      for (const b of c.bloques) {
        if (delDentista || delPaciente) ocupados.add(b);
        if (deLaSucursal) enSucursal.set(b, (enSucursal.get(b) || 0) + 1);
      }
    }

    const franjas = await franjasDelDentista(req, dentistaId, sucursalId);
    const horarios = [];
    const ahora = Date.now();
    for (let t = apertura; t.plus({ minutes: duracionMin }) <= cierre; t = t.plus({ minutes: 15 })) {
      const ini = t.toMillis();
      if (ini < ahora) continue; // no se ofrecen horarios que ya pasaron
      if (franjas) { // con horario asignado, solo se ofrece lo que cabe dentro de una franja del dentista
        const m = t.hour * 60 + t.minute;
        if (!cabeEnFranjas(franjas, dia.weekday, m, m + duracionMin)) continue;
      }
      let libre = true;
      for (let b = ini / BLOQUE_MS; b < (ini + duracionMin * 60000) / BLOQUE_MS; b++) {
        if (ocupados.has(b) || (enSucursal.get(b) || 0) >= sucursal.consultorios) { libre = false; break; }
      }
      if (libre) horarios.push(t.toFormat('HH:mm'));
    }

    res.status(200).json({ fecha, zonaHoraria: zona, duracionMin, horarios });
  } catch (error) {
    next(error);
  }
}

// READ (una): GET /api/citas/:id
async function obtener(req, res, next) {
  try {
    const cita = await conDetalles(Cita.findOne(deMiOrganizacion(req, { _id: req.params.id })).select('-bloques'));
    if (!cita) throw new HttpError(404, 'Cita no encontrada');
    res.status(200).json(cita);
  } catch (error) {
    next(error);
  }
}

// UPDATE: PUT /api/citas/:id  (reprogramar, cambiar dentista, sucursal, duración o motivo)
// El estado NO se cambia aquí: se usa PUT /api/citas/:id/estado
async function actualizar(req, res, next) {
  try {
    const cita = await Cita.findOne(deMiOrganizacion(req, { _id: req.params.id }));
    if (!cita) throw new HttpError(404, 'Cita no encontrada');
    if (!['pendiente', 'confirmada'].includes(cita.estado)) {
      throw new HttpError(409, 'Una cita atendida, cancelada o marcada como no asistió ya no se puede modificar');
    }

    const b = req.body || {};
    const cambios = {};
    let sucursalDestino; // solo si se toca el horario: sirve para revisar los consultorios
    if (b.motivo !== undefined) cambios.motivo = leerMotivo(b.motivo);
    const nota = leerNota(b.nota);

    const toca = ['fecha', 'hora', 'duracionMin', 'dentistaId', 'sucursalId'].some((c) => b[c] !== undefined);
    if (toca) {
      const sucursalId = b.sucursalId !== undefined ? leerId(b.sucursalId, 'La sucursal') : String(cita.sucursalId);
      const dentistaId = b.dentistaId !== undefined ? leerId(b.dentistaId, 'El dentista') : String(cita.dentistaId);
      const cambiaSucursal = sucursalId !== String(cita.sucursalId);
      if (cambiaSucursal && (b.fecha === undefined || b.hora === undefined)) {
        throw new HttpError(400, 'Al cambiar de sucursal indica también la nueva fecha y hora');
      }

      const sucursal = await cargarSucursal(req, sucursalId);
      const dentista = await cargarDentista(req, dentistaId);
      exigirActivos({ sucursal, dentista });

      // Lo que no se manda se conserva, leído en la zona horaria de la sucursal
      const actual = DateTime.fromJSDate(cita.inicio, { zone: sucursal.zonaHoraria || ZONA_POR_DEFECTO });
      const fecha = b.fecha !== undefined ? leerFechaTexto(b.fecha) : actual.toISODate();
      const hora = b.hora !== undefined ? leerHora(b.hora) : actual.toFormat('HH:mm');
      const duracionMin = leerDuracion(b.duracionMin, cita.duracionMin);
      const cambiaInicio = b.fecha !== undefined || b.hora !== undefined || cambiaSucursal;

      const { inicio, fin } = calcularHorario(sucursal, fecha, hora, duracionMin, { permitirPasado: !cambiaInicio });
      await exigirHorarioDentista(req, dentista, sucursal, fecha, hora, duracionMin);
      sucursalDestino = sucursal;
      Object.assign(cambios, { inicio, fin, dentistaId, sucursalId });
    }

    if (Object.keys(cambios).length === 0) throw new HttpError(400, 'No se envió ningún campo para actualizar');

    Object.assign(cita, cambios);
    if (toca) {
      cita.historial.push({ accion: 'reprogramada', estado: cita.estado, porUsuarioId: req.usuario.id, nota });
    }
    await cita.validate(); // primero se rechaza lo mal formado (400); los choques de agenda (409) se revisan después
    if (toca) await validarConsultorios(req, sucursalDestino, cita.inicio, cita.fin, cita._id); // se excluye a sí misma
    await cita.save();

    res.status(200).json(await conDetalles(Cita.findById(cita._id).select('-bloques')));
  } catch (error) {
    next(traducirError(error));
  }
}

// PUT /api/citas/:id/estado   Cuerpo: { estado, motivo? (obligatorio al cancelar), nota? }
async function cambiarEstado(req, res, next) {
  try {
    const cita = await Cita.findOne(deMiOrganizacion(req, { _id: req.params.id }));
    if (!cita) throw new HttpError(404, 'Cita no encontrada');

    const b = req.body || {};
    const nuevo = b.estado;
    if (typeof nuevo !== 'string' || !ESTADOS.includes(nuevo)) throw new HttpError(400, 'El estado no es válido');
    if (!TRANSICIONES[cita.estado].includes(nuevo)) {
      throw new HttpError(409, `No se puede cambiar una cita de "${cita.estado}" a "${nuevo}"`);
    }

    let nota = leerNota(b.nota);
    if (nuevo === 'cancelada') {
      const motivo = typeof b.motivo === 'string' ? b.motivo.trim() : '';
      if (!motivo) throw new HttpError(400, 'Indica el motivo de la cancelación');
      cita.motivoCancelacion = motivo;
      nota = motivo;
    }
    if ((nuevo === 'atendida' || nuevo === 'noAsistio') && cita.inicio.getTime() > Date.now()) {
      throw new HttpError(409, 'No se puede marcar como atendida ni como no asistió una cita que todavía no empieza');
    }

    cita.estado = nuevo; // al cancelar o marcar "no asistió", el modelo libera el horario solo
    cita.historial.push({ accion: 'cambioEstado', estado: nuevo, porUsuarioId: req.usuario.id, nota });
    await cita.save();

    res.status(200).json(await conDetalles(Cita.findById(cita._id).select('-bloques')));
  } catch (error) {
    next(error);
  }
}

// GET /api/citas/catalogos: dentistas y sucursales activos para llenar los selects de la pantalla
// (el personal no puede usar /api/usuarios, que es solo del propietario)
async function catalogos(req, res, next) {
  try {
    const [dentistas, sucursales] = await Promise.all([
      Usuario.find(deMiOrganizacion(req, { activo: true, esDentista: true })).select('nombre').sort({ nombre: 1 }),
      Sucursal.find(deMiOrganizacion(req, { activo: true })).select('nombre horaApertura horaCierre zonaHoraria').sort({ nombre: 1 })
    ]);
    res.status(200).json({ dentistas, sucursales });
  } catch (error) {
    next(error);
  }
}

// GET /api/citas/resumen?desde&hasta&sucursalId?  Cuenta las citas por estado y por dentista
async function resumen(req, res, next) {
  try {
    const { zona, sucursalId, inicio, fin } = await leerRango(req);

    // aggregate() no convierte tipos solo: los ids se pasan como ObjectId
    const coincidir = {
      organizacionId: new mongoose.Types.ObjectId(req.usuario.organizacionId),
      inicio: { $gte: inicio, $lt: fin }
    };
    if (sucursalId) coincidir.sucursalId = new mongoose.Types.ObjectId(sucursalId);

    const [porEstadoLista, porDentista] = await Promise.all([
      Cita.aggregate([
        { $match: coincidir },
        { $group: { _id: '$estado', total: { $sum: 1 } } }
      ]),
      Cita.aggregate([
        { $match: coincidir },
        {
          $group: {
            _id: '$dentistaId',
            total: { $sum: 1 },
            atendidas: { $sum: { $cond: [{ $eq: ['$estado', 'atendida'] }, 1, 0] } },
            canceladas: { $sum: { $cond: [{ $eq: ['$estado', 'cancelada'] }, 1, 0] } }
          }
        },
        { $lookup: { from: 'usuarios', localField: '_id', foreignField: '_id', as: 'dentista' } },
        { $unwind: '$dentista' },
        { $project: { _id: 0, dentistaId: '$_id', nombre: '$dentista.nombre', total: 1, atendidas: 1, canceladas: 1 } },
        { $sort: { total: -1, nombre: 1 } }
      ])
    ]);

    // Siempre se devuelven todos los estados, aunque tengan 0
    const porEstado = Object.fromEntries(ESTADOS.map((e) => [e, 0]));
    let total = 0;
    for (const fila of porEstadoLista) {
      porEstado[fila._id] = fila.total;
      total += fila.total;
    }

    res.status(200).json({ total, porEstado, porDentista, zonaHoraria: zona });
  } catch (error) {
    next(error);
  }
}

module.exports = { crear, listar, disponibilidad, obtener, actualizar, cambiarEstado, catalogos, resumen };