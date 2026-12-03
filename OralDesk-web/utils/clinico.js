const Paciente = require('../models/paciente');
const { HttpError } = require('../middlewares/errorHandler');
const { deMiOrganizacion } = require('./organizacion');

const REGEX_ID = /^[0-9a-fA-F]{24}$/;

// Acepta solo texto de 24 caracteres hexadecimales (así no entran objetos como { $ne: null })
function leerId(valor, nombre) {
  if (typeof valor !== 'string' || !REGEX_ID.test(valor)) throw new HttpError(400, `${nombre} no es válido`);
  return valor.toLowerCase();
}

// Texto opcional: undefined o null = sin dato; si viene, debe ser texto dentro del límite
function leerTextoOpcional(valor, nombre, maximo) {
  if (valor === undefined || valor === null) return undefined;
  if (typeof valor !== 'string') throw new HttpError(400, `${nombre} debe ser texto`);
  const texto = valor.trim();
  if (texto.length > maximo) throw new HttpError(400, `${nombre} no puede pasar de ${maximo} caracteres`);
  return texto;
}

// El paciente tiene que ser de mi clínica; si no, para quien pregunta no existe
async function cargarPaciente(req, id) {
  const paciente = await Paciente.findOne(deMiOrganizacion(req, { _id: id }));
  if (!paciente) throw new HttpError(404, 'El paciente no existe');
  return paciente;
}

// A un paciente desactivado se le puede consultar el expediente, pero no agregarle información
function exigirActivo(paciente) {
  if (!paciente.activo) {
    throw new HttpError(409, 'El paciente está desactivado. Reactívalo para registrar información clínica.');
  }
}

module.exports = { leerId, leerTextoOpcional, cargarPaciente, exigirActivo };
