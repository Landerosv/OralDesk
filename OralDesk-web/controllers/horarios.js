const mongoose = require('mongoose');
const { DateTime } = require('luxon');
const Horario = require('../models/horario');
const Sucursal = require('../models/sucursal');
const Usuario = require('../models/usuario');
const Cita = require('../models/cita');
const { HttpError } = require('../middlewares/errorHandler');
const { deMiOrganizacion } = require('../utils/organizacion');
const { validarFranjas, primerEmpalme, cabeEnFranjas, aMinutos, describir } = require('../utils/horarios');

const REGEX_ID = /^[0-9a-fA-F]{24}$/;
const ZONA_POR_DEFECTO = 'America/Mexico_City';
const MAX_CITAS_REVISADAS = 2000;

function leerId(valor, nombre) {
  if (typeof valor !== 'string' || !REGEX_ID.test(valor)) throw new HttpError(400, `${nombre} no es válido`);
  return valor.toLowerCase();
}

// Cuántas citas futuras del dentista en esa sucursal quedan fuera del horario nuevo.
// Solo se avisa: las citas ya agendadas no se tocan (la recepción decide si las reprograma).
async function contarCitasFuera(req, dentistaId, sucursal, franjas) {
  try {
    const zona = sucursal.zonaHoraria || ZONA_POR_DEFECTO;
    const citas = await Cita.find(deMiOrganizacion(req, {
      dentistaId, sucursalId: sucursal._id, ocupa: true, estado: { $in: ['pendiente', 'confirmada'] }, inicio: { $gte: new Date() }
    })).select('inicio fin').limit(MAX_CITAS_REVISADAS).lean();
    let fuera = 0;
    for (const c of citas) {
      const ini = DateTime.fromJSDate(new Date(c.inicio), { zone: zona });
      const fin = DateTime.fromJSDate(new Date(c.fin), { zone: zona });
      const iniMin = ini.hour * 60 + ini.minute;
      const finMin = fin.hour * 60 + fin.minute;
      if (!cabeEnFranjas(franjas, ini.weekday, iniMin, finMin)) fuera++;
    }
    return fuera;
  } catch (e) {
    return null; // el horario ya quedó guardado; solo no se pudo contar
  }
}

// PUT /api/horarios   Cuerpo: { dentistaId, sucursalId, franjas: [{ dia, desde, hasta }] }
// Crea o reemplaza el horario del dentista en esa sucursal. Solo el propietario.
async function guardar(req, res, next) {
  try {
    const b = req.body || {};
    const dentistaId = leerId(b.dentistaId, 'El dentista');
    const sucursalId = leerId(b.sucursalId, 'La sucursal');

    const sucursal = await Sucursal.findOne(deMiOrganizacion(req, { _id: sucursalId }));
    if (!sucursal) throw new HttpError(404, 'Sucursal no encontrada');
    const dentista = await Usuario.findOne(deMiOrganizacion(req, { _id: dentistaId })).select('nombre activo esDentista');
    if (!dentista) throw new HttpError(404, 'Dentista no encontrado');
    if (!sucursal.activo) throw new HttpError(409, 'La sucursal está desactivada');
    if (!dentista.activo || !dentista.esDentista) throw new HttpError(409, 'El usuario está desactivado o no atiende como dentista');

    const v = validarFranjas(b.franjas, sucursal);
    if (v.error) throw new HttpError(400, v.error);

    let creado = false;
    let guardado;
    await mongoose.connection.transaction(async (session) => {
      // Escribir este contador hace que dos cambios simultáneos del mismo dentista se atiendan uno por uno:
      // el segundo espera, y al revisar los empalmes ya ve lo que guardó el primero.
      await Usuario.updateOne(deMiOrganizacion(req, { _id: dentistaId }), { $inc: { horariosVersion: 1 } }, { session });

      const otros = await Horario.find(deMiOrganizacion(req, { dentistaId, sucursalId: { $ne: sucursalId } })).session(session);
      if (otros.length) {
        const sucs = await Sucursal.find(deMiOrganizacion(req, { _id: { $in: otros.map((o) => o.sucursalId) } })).select('nombre zonaHoraria').session(session);
        const porId = new Map(sucs.map((s) => [String(s._id), s]));
        const zonaPropia = sucursal.zonaHoraria || ZONA_POR_DEFECTO;
        for (const otro of otros) {
          const s = porId.get(String(otro.sucursalId));
          const choque = primerEmpalme(v.franjas, zonaPropia, otro.franjas, (s && s.zonaHoraria) || ZONA_POR_DEFECTO);
          if (choque) {
            throw new HttpError(409, `${describir(choque.a)} se empalma con el horario que ${dentista.nombre} ya tiene en ${s ? s.nombre : 'otra sucursal'} (${describir(choque.b)})`);
          }
        }
      }

      creado = !(await Horario.exists({ dentistaId, sucursalId }).session(session));
      guardado = await Horario.findOneAndUpdate(
        { dentistaId, sucursalId },
        { $set: { franjas: v.franjas, actualizadoPor: req.usuario.id }, $setOnInsert: { organizacionId: req.usuario.organizacionId } },
        { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true, session }
      );
    });

    const citasFueraDeHorario = await contarCitasFuera(req, dentistaId, sucursal, v.franjas);
    res.status(creado ? 201 : 200).json({ ...guardado.toJSON(), citasFueraDeHorario });
  } catch (error) {
    next(error);
  }
}

// GET /api/horarios?dentistaId&sucursalId
async function listar(req, res, next) {
  try {
    const filtro = deMiOrganizacion(req);
    if (req.query.dentistaId !== undefined) filtro.dentistaId = leerId(req.query.dentistaId, 'El dentista');
    if (req.query.sucursalId !== undefined) filtro.sucursalId = leerId(req.query.sucursalId, 'La sucursal');
    const horarios = await Horario.find(filtro)
      .populate('dentistaId', 'nombre activo')
      .populate('sucursalId', 'nombre activo')
      .limit(500);
    const lista = horarios
      .map((h) => ({
        _id: h._id,
        dentista: h.dentistaId ? { _id: h.dentistaId._id, nombre: h.dentistaId.nombre, activo: h.dentistaId.activo } : null,
        sucursal: h.sucursalId ? { _id: h.sucursalId._id, nombre: h.sucursalId.nombre, activo: h.sucursalId.activo } : null,
        franjas: h.franjas,
        actualizado: h.updatedAt
      }))
      .sort((a, b) => String(a.dentista && a.dentista.nombre).localeCompare(String(b.dentista && b.dentista.nombre), 'es') ||
        String(a.sucursal && a.sucursal.nombre).localeCompare(String(b.sucursal && b.sucursal.nombre), 'es'));
    res.status(200).json(lista);
  } catch (error) {
    next(error);
  }
}

// DELETE /api/horarios/:id  Quita la asignación: el dentista vuelve a agendarse con el horario de la sucursal.
async function eliminar(req, res, next) {
  try {
    const id = leerId(req.params.id, 'El horario');
    const h = await Horario.findOneAndDelete(deMiOrganizacion(req, { _id: id }));
    if (!h) throw new HttpError(404, 'Horario no encontrado');
    res.status(200).json({ msg: 'Horario eliminado ➜ El dentista se agenda con el horario de la sucursal' });
  } catch (error) {
    next(error);
  }
}

module.exports = { guardar, listar, eliminar };
