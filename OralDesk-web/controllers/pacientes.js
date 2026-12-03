const { bloquearSiHayCitas } = require('../utils/citasPendientes');
const Paciente = require('../models/paciente');
const { HttpError } = require('../middlewares/errorHandler');
const { deMiOrganizacion } = require('../utils/organizacion');

const COLACION = { locale: 'es', strength: 1 }; // ignora mayúsculas y acentos
const REQUERIDOS = ['nombre', 'apellidos', 'telefono'];
const OPCIONALES = ['correo', 'direccion'];

  function leerFecha(valor) {
    if (typeof valor !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(valor)) {
      throw new HttpError(400, 'La fecha de nacimiento debe tener el formato AAAA-MM-DD');
    }
    const fecha = new Date(valor);
    // Rechaza fechas que no existen, como 2023-02-31
    if (Number.isNaN(fecha.getTime()) || fecha.toISOString().slice(0, 10) !== valor) {
      throw new HttpError(400, 'La fecha de nacimiento no es válida');
    }
    return fecha;
  }

  function leerContacto(valor) {
    if (valor === null) return undefined; // null = quitar el contacto
    if (typeof valor !== 'object' || Array.isArray(valor)) {
      throw new HttpError(400, 'El contacto de emergencia no es válido');
    }
    const nombre = valor.nombre ?? '';
    const telefono = valor.telefono ?? '';
    if (typeof nombre !== 'string' || typeof telefono !== 'string') {
      throw new HttpError(400, 'El contacto de emergencia no es válido');
    }
    if (!nombre.trim() && !telefono.trim()) return undefined; // vacío por completo = sin contacto
    return { nombre, telefono };
  }

  // Solo estos campos se aceptan del cliente; el organizacionId sale del token
  function tomarCampos(body) {
    const datos = {};
    for (const campo of REQUERIDOS) {
      if (body[campo] === undefined) continue;
      if (typeof body[campo] !== 'string') throw new HttpError(400, `El campo ${campo} debe ser texto`);
      datos[campo] = body[campo];
    }
    for (const campo of OPCIONALES) {
      if (body[campo] === undefined) continue;
      if (body[campo] !== null && typeof body[campo] !== 'string') {
        throw new HttpError(400, `El campo ${campo} debe ser texto`);
      }
      // Vacío o null = borrar el dato
      datos[campo] = body[campo] && body[campo].trim() ? body[campo] : undefined;
    }
    if (body.fechaNacimiento !== undefined) datos.fechaNacimiento = leerFecha(body.fechaNacimiento);
    if (body.contactoEmergencia !== undefined) datos.contactoEmergencia = leerContacto(body.contactoEmergencia);
    if (body.activo !== undefined) {
      if (typeof body.activo !== 'boolean') throw new HttpError(400, 'activo debe ser verdadero o falso');
      datos.activo = body.activo;
    }
    return datos;
  }

  function leerNumero(valor, defecto, min, max) {
    const n = parseInt(valor, 10);
    if (Number.isNaN(n)) return defecto;
    return Math.min(Math.max(n, min), max);
  }

  // Si el error es por duplicado, lo convierte en un mensaje claro
  async function traducirDuplicado(req, paciente, error) {
    if (!paciente || error.code !== 11000) return error;
    const existente = await Paciente.findOne(deMiOrganizacion(req, {
      nombre: paciente.nombre,
      apellidos: paciente.apellidos,
      fechaNacimiento: paciente.fechaNacimiento,
      _id: { $ne: paciente._id }
    })).collation(COLACION).select('activo');

    if (existente && !existente.activo) {
      return new HttpError(409, 'Ya existe un paciente con esos datos, pero está desactivado. Reactívalo en lugar de registrarlo de nuevo.');
    }
    return new HttpError(409, 'Ya existe un paciente con ese nombre, apellidos y fecha de nacimiento.');
  }

  // CREATE: POST /api/pacientes
  async function crear(req, res, next) {
    let paciente;
    try {
      paciente = new Paciente({
        ...tomarCampos(req.body || {}),
        organizacionId: req.usuario.organizacionId
      });
      await paciente.save(); // save() también ejecuta las validaciones del modelo
      res.status(201).json(paciente);
    } catch (error) {
        try {
          next(await traducirDuplicado(req, paciente, error));
        } catch (e) {
          next(error);
        }
      }
  }

  // READ (lista paginada): GET /api/pacientes?pagina=1&limite=20&activo=true&buscar=juan perez
  async function listar(req, res, next) {
    try {
      const pagina = leerNumero(req.query.pagina, 1, 1, 1000000);
      const limite = leerNumero(req.query.limite, 20, 1, 100);

      const filtro = deMiOrganizacion(req);
      if (req.query.activo === 'true') filtro.activo = true;
      if (req.query.activo === 'false') filtro.activo = false;

      if (req.query.buscar) {
        // Cada palabra debe aparecer en nombre, apellidos, teléfono o correo
        const palabras = String(req.query.buscar).trim().split(/\s+/).filter(Boolean).slice(0, 5);
        
        const condiciones = palabras.map((palabra) => {
          const texto = palabra.slice(0, 50).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          const patron = { $regex: texto, $options: 'i' };
          return { $or: [{ nombre: patron }, { apellidos: patron }, { telefono: patron }, { correo: patron }] };
        });
        if (condiciones.length) filtro.$and = condiciones;
      }

      const [datos, total] = await Promise.all([
        Paciente.find(filtro)
        .collation(COLACION)
        .sort({ apellidos: 1, nombre: 1, _id: 1 }) // el _id desempata para que las páginas no repitan ni se salten registros
        .skip((pagina - 1) * limite)
        .limit(limite)
        .select('-__v'),
        Paciente.countDocuments(filtro)
      ]);

      res.status(200).json({ datos, pagina, limite, total, paginas: Math.ceil(total / limite) });
    } catch (error) {
      next(error);
    }
  }

  // READ (uno): GET /api/pacientes/:id
  async function obtener(req, res, next) {
    try {
      const paciente = await Paciente.findOne(deMiOrganizacion(req, { _id: req.params.id })).select('-__v');
      if (!paciente) throw new HttpError(404, 'Paciente no encontrado');
      res.status(200).json(paciente);
    } catch (error) {
      next(error);
    }
  }

  // UPDATE: PUT /api/pacientes/:id  (también sirve para reactivar con { "activo": true })
  async function actualizar(req, res, next) {
    let paciente;
    try {
      paciente = await Paciente.findOne(deMiOrganizacion(req, { _id: req.params.id }));
      if (!paciente) throw new HttpError(404, 'Paciente no encontrado');

      const datos = tomarCampos(req.body || {});
      if (Object.keys(datos).length === 0) {
        throw new HttpError(400, 'No se envió ningún campo para actualizar');
      }
      if (datos.activo === false && paciente.activo) {
        await bloquearSiHayCitas(req, { pacienteId: paciente._id }, 'No se puede desactivar al paciente');
      }
      Object.assign(paciente, datos);
      await paciente.save();
      res.status(200).json(paciente);
    } catch (error) {
        try {
          next(await traducirDuplicado(req, paciente, error));
        } catch (e) {
          next(error);
        }
      }
  }

  // DELETE: DELETE /api/pacientes/:id  (no borra: desactiva)
  async function desactivar(req, res, next) {
    try {
      const paciente = await Paciente.findOne(deMiOrganizacion(req, { _id: req.params.id }));
      if (!paciente) throw new HttpError(404, 'Paciente no encontrado');
      if (paciente.activo) {
        await bloquearSiHayCitas(req, { pacienteId: paciente._id }, 'No se puede desactivar al paciente');
      }
      paciente.activo = false;
      await paciente.save();
      res.status(200).json({ msg: 'Paciente desactivado' });
    } catch (error) {
      next(error);
    }
  }

  module.exports = { crear, listar, obtener, actualizar, desactivar };