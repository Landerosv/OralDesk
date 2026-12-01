const mongoose = require('mongoose');
const Cita = require('../models/cita');
const Paciente = require('../models/paciente');
const Usuario = require('../models/usuario');
const Sucursal = require('../models/sucursal');
const { HttpError } = require('../middlewares/errorHandler');
const { deMiOrganizacion } = require('../utils/organizacion');

const REFERENCIAS = ['pacienteId', 'dentistaId', 'sucursalId'];
const TEXTOS = ['horaInicio', 'horaFin', 'motivo'];
// Si cambia alguno de estos campos, la cita se está reprogramando
const CAMPOS_AGENDA = ['pacienteId', 'dentistaId', 'sucursalId', 'fecha', 'horaInicio', 'horaFin'];
// Citas que ya terminaron su ciclo: no se reprograman (solo se corrige estado o notas)
const CERRADOS = ['atendida', 'cancelada', 'no_asistio'];
const NOMBRE_ESTADO = {
  programada: 'programada', confirmada: 'confirmada', atendida: 'atendida',
  cancelada: 'cancelada', no_asistio: 'marcada como no asistió'
};
const REGEX_ID = /^[0-9a-f]{24}$/i;

// Datos relacionados que se devuelven junto con cada cita (populate)
const RELACIONES = [
  { path: 'pacienteId', select: 'nombre apellidos telefono' },
  { path: 'dentistaId', select: 'nombre' },
  { path: 'sucursalId', select: 'nombre horaApertura horaCierre' }
];

  // Fecha de hoy en formato AAAA-MM-DD (hora local del servidor)
  const hoyTexto = () => new Date().toLocaleDateString('en-CA');

  function leerFecha(valor, campo = 'La fecha') {
    if (typeof valor !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(valor)) {
      throw new HttpError(400, `${campo} debe tener el formato AAAA-MM-DD`);
    }
    const fecha = new Date(valor);
    // Rechaza fechas que no existen, como 2026-02-31
    if (Number.isNaN(fecha.getTime()) || fecha.toISOString().slice(0, 10) !== valor) {
      throw new HttpError(400, `${campo} no es válida`);
    }
    return fecha;
  }

  function leerId(valor, campo) {
    if (typeof valor !== 'string' || !REGEX_ID.test(valor)) {
      throw new HttpError(400, `El campo ${campo} no es un identificador válido`);
    }
    return valor;
  }

  function leerNumero(valor, defecto, min, max) {
    const n = parseInt(valor, 10);
    if (Number.isNaN(n)) return defecto;
    return Math.min(Math.max(n, min), max);
  }

  // Solo estos campos se aceptan del cliente; el organizacionId sale del token
  function tomarCampos(body) {
    const datos = {};
    for (const campo of REFERENCIAS) {
      if (body[campo] !== undefined) datos[campo] = leerId(body[campo], campo);
    }
    for (const campo of TEXTOS) {
      if (body[campo] === undefined) continue;
      if (typeof body[campo] !== 'string') throw new HttpError(400, `El campo ${campo} debe ser texto`);
      datos[campo] = body[campo];
    }
    if (body.notas !== undefined) {
      if (body.notas !== null && typeof body.notas !== 'string') throw new HttpError(400, 'Las notas deben ser texto');
      datos.notas = body.notas && body.notas.trim() ? body.notas : undefined; // vacío = sin notas
    }
    if (body.fecha !== undefined) datos.fecha = leerFecha(body.fecha);
    if (body.estado !== undefined) {
      if (typeof body.estado !== 'string') throw new HttpError(400, 'El estado debe ser texto');
      datos.estado = body.estado; // el enum del modelo valida el valor
    }
    return datos;
  }

  // Filtro de fechas para ?desde=AAAA-MM-DD&hasta=AAAA-MM-DD (ambos opcionales, inclusivos)
  function filtroFechas(query) {
    if (!query.desde && !query.hasta) return undefined;
    const rango = {};
    if (query.desde) rango.$gte = leerFecha(String(query.desde), 'La fecha "desde"');
    if (query.hasta) rango.$lte = leerFecha(String(query.hasta), 'La fecha "hasta"');
    if (rango.$gte && rango.$lte && rango.$gte > rango.$lte) {
      throw new HttpError(400, 'La fecha "desde" no puede ser posterior a la fecha "hasta"');
    }
    return rango;
  }

  // El paciente, el dentista y la sucursal deben existir, estar activos y ser de la misma organización
  async function validarReferencias(req, cita) {
    const [paciente, dentista, sucursal] = await Promise.all([
      Paciente.findOne(deMiOrganizacion(req, { _id: cita.pacienteId })).select('activo'),
      Usuario.findOne(deMiOrganizacion(req, { _id: cita.dentistaId })).select('activo esDentista'),
      Sucursal.findOne(deMiOrganizacion(req, { _id: cita.sucursalId })).select('activo horaApertura horaCierre consultorios')
    ]);
    if (!paciente) throw new HttpError(400, 'El paciente no existe');
    if (!paciente.activo) throw new HttpError(409, 'El paciente está desactivado');
    if (!dentista || !dentista.esDentista) throw new HttpError(400, 'El usuario elegido no existe o no es dentista');
    if (!dentista.activo) throw new HttpError(409, 'El dentista está desactivado');
    if (!sucursal) throw new HttpError(400, 'La sucursal no existe');
    if (!sucursal.activo) throw new HttpError(409, 'La sucursal está desactivada');
    return sucursal;
  }

  function validarHorario(cita, sucursal) {
    if (cita.horaInicio < sucursal.horaApertura || cita.horaFin > sucursal.horaCierre) {
      throw new HttpError(400, `La cita debe quedar dentro del horario de la sucursal (${sucursal.horaApertura} a ${sucursal.horaCierre})`);
    }
  }

  // Dos citas se empalman si una empieza antes de que termine la otra, y viceversa
  async function validarEmpalmes(req, cita, sucursal) {
    if (Cita.ESTADOS_LIBRES.includes(cita.estado)) return; // no ocupa lugar

    const base = deMiOrganizacion(req, {
      _id: { $ne: cita._id },
      fecha: cita.fecha,
      estado: { $nin: Cita.ESTADOS_LIBRES },
      horaInicio: { $lt: cita.horaFin },
      horaFin: { $gt: cita.horaInicio }
    });
    const [delDentista, delPaciente, enSucursal] = await Promise.all([
      Cita.exists({ ...base, dentistaId: cita.dentistaId }),
      Cita.exists({ ...base, pacienteId: cita.pacienteId }),
      Cita.countDocuments({ ...base, sucursalId: cita.sucursalId })
    ]);
    if (delDentista) throw new HttpError(409, 'El dentista ya tiene una cita en ese horario');
    if (delPaciente) throw new HttpError(409, 'El paciente ya tiene una cita en ese horario');
    // Cálculo conservador: cuenta todas las citas que tocan este horario en la sucursal
    if (enSucursal >= sucursal.consultorios) {
      throw new HttpError(409, `No hay consultorios libres en ese horario (la sucursal tiene ${sucursal.consultorios})`);
    }
  }

  // Todas las reglas de agenda juntas
  async function revisarAgenda(req, cita, { revisarFecha }) {
    if (revisarFecha && cita.fecha.toISOString().slice(0, 10) < hoyTexto()) {
      throw new HttpError(400, 'No se pueden agendar citas en fechas pasadas');
    }
    const sucursal = await validarReferencias(req, cita);
    validarHorario(cita, sucursal);
    await validarEmpalmes(req, cita, sucursal);
  }

  // CREATE: POST /api/citas
  async function crear(req, res, next) {
    try {
      const datos = tomarCampos(req.body || {});
      delete datos.estado; // toda cita nueva empieza como "programada"
      const cita = new Cita({ ...datos, organizacionId: req.usuario.organizacionId });
      await cita.validate();
      await revisarAgenda(req, cita, { revisarFecha: true });
      await cita.save();
      await cita.populate(RELACIONES);
      res.status(201).json(cita);
    } catch (error) {
      next(error);
    }
  }

  // READ (lista paginada):
  // GET /api/citas?desde=2026-12-01&hasta=2026-12-07&estado=programada&dentistaId=...&sucursalId=...&pacienteId=...&pagina=1&limite=20&orden=asc
  async function listar(req, res, next) {
    try {
      const pagina = leerNumero(req.query.pagina, 1, 1, 1000000);
      const limite = leerNumero(req.query.limite, 20, 1, 100);
      const orden = req.query.orden === 'desc' ? -1 : 1;

      const filtro = deMiOrganizacion(req);
      const fechas = filtroFechas(req.query);
      if (fechas) filtro.fecha = fechas;
      if (req.query.estado) {
        const estado = String(req.query.estado);
        if (!Cita.ESTADOS.includes(estado)) throw new HttpError(400, 'El estado no es válido');
        filtro.estado = estado;
      }
      for (const campo of REFERENCIAS) {
        if (req.query[campo]) filtro[campo] = leerId(String(req.query[campo]), campo);
      }

      const [datos, total] = await Promise.all([
        Cita.find(filtro)
          .populate(RELACIONES)
          .sort({ fecha: orden, horaInicio: orden, _id: orden }) // el _id desempata para que las páginas no repitan registros
          .skip((pagina - 1) * limite)
          .limit(limite)
          .select('-__v'),
        Cita.countDocuments(filtro)
      ]);

      res.status(200).json({ datos, pagina, limite, total, paginas: Math.ceil(total / limite) });
    } catch (error) {
      next(error);
    }
  }

  // READ (una): GET /api/citas/:id
  async function obtener(req, res, next) {
    try {
      const cita = await Cita.findOne(deMiOrganizacion(req, { _id: req.params.id }))
        .populate(RELACIONES)
        .select('-__v');
      if (!cita) throw new HttpError(404, 'Cita no encontrada');
      res.status(200).json(cita);
    } catch (error) {
      next(error);
    }
  }

  // UPDATE: PUT /api/citas/:id  (reprogramar, cambiar estado o notas)
  async function actualizar(req, res, next) {
    try {
      const cita = await Cita.findOne(deMiOrganizacion(req, { _id: req.params.id }));
      if (!cita) throw new HttpError(404, 'Cita no encontrada');

      const datos = tomarCampos(req.body || {});
      if (Object.keys(datos).length === 0) {
        throw new HttpError(400, 'No se envió ningún campo para actualizar');
      }

      const estadoAnterior = cita.estado;
      Object.assign(cita, datos);
      // isModified ignora los campos que llegaron con el mismo valor que ya tenían
      const reprograma = CAMPOS_AGENDA.some((campo) => cita.isModified(campo));

      if (reprograma && CERRADOS.includes(estadoAnterior)) {
        throw new HttpError(409, `La cita ya está ${NOMBRE_ESTADO[estadoAnterior]}; solo se pueden cambiar su estado o sus notas`);
      }
      await cita.validate();

      if (cita.isModified('estado') && ['atendida', 'no_asistio'].includes(cita.estado)
          && cita.fecha.toISOString().slice(0, 10) > hoyTexto()) {
        throw new HttpError(400, 'No se puede marcar como atendida (o no asistió) una cita que todavía no llega');
      }

      // Si se reprograma, o una cita cancelada vuelve a ocupar lugar, se revisa la agenda otra vez
      const vuelveAOcupar = Cita.ESTADOS_LIBRES.includes(estadoAnterior) && !Cita.ESTADOS_LIBRES.includes(cita.estado);
      if (reprograma || vuelveAOcupar) {
        await revisarAgenda(req, cita, {
          revisarFecha: reprograma || ['programada', 'confirmada'].includes(cita.estado)
        });
      }

      await cita.save();
      await cita.populate(RELACIONES);
      res.status(200).json(cita);
    } catch (error) {
      next(error);
    }
  }

  // DELETE: DELETE /api/citas/:id  (no borra: cancela, para conservar el historial)
  async function cancelar(req, res, next) {
    try {
      const cita = await Cita.findOne(deMiOrganizacion(req, { _id: req.params.id }));
      if (!cita) throw new HttpError(404, 'Cita no encontrada');
      if (CERRADOS.includes(cita.estado)) {
        throw new HttpError(409, `La cita ya está ${NOMBRE_ESTADO[cita.estado]}`);
      }
      cita.estado = 'cancelada';
      await cita.save();
      res.status(200).json({ msg: 'Cita cancelada' });
    } catch (error) {
      next(error);
    }
  }

  // Agregación: GET /api/citas/resumen?desde=...&hasta=...
  // Cuenta las citas por estado y por dentista (con $lookup para traer el nombre)
  async function resumen(req, res, next) {
    try {
      // aggregate() no convierte tipos solo: el id de la organización se pasa como ObjectId
      const coincidir = { organizacionId: new mongoose.Types.ObjectId(req.usuario.organizacionId) };
      const fechas = filtroFechas(req.query);
      if (fechas) coincidir.fecha = fechas;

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
      const porEstado = Object.fromEntries(Cita.ESTADOS.map((e) => [e, 0]));
      let total = 0;
      for (const fila of porEstadoLista) {
        porEstado[fila._id] = fila.total;
        total += fila.total;
      }

      res.status(200).json({ total, porEstado, porDentista });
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
        Sucursal.find(deMiOrganizacion(req, { activo: true })).select('nombre horaApertura horaCierre').sort({ nombre: 1 })
      ]);
      res.status(200).json({ dentistas, sucursales });
    } catch (error) {
      next(error);
    }
  }

  module.exports = { crear, listar, obtener, actualizar, cancelar, resumen, catalogos };
