const mongoose = require('mongoose');
const { PIEZAS } = require('../utils/odontograma');

const limpiar = (v) => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ') : v);

const tratamientoSchema = new mongoose.Schema({
  descripcion: {
    type: String,
    required: [true, 'La descripción del tratamiento es obligatoria'],
    trim: true,
    set: limpiar,
    maxlength: [200, 'La descripción del tratamiento no puede pasar de 200 caracteres']
  },
  piezas: {
    type: [{ type: Number, enum: { values: PIEZAS, message: 'La pieza {VALUE} no existe' } }],
    validate: { validator: (v) => v.length <= 32, message: 'Un tratamiento no puede tener más de 32 piezas' }
  }
}, { _id: false });

// Los registros clínicos no se borran ni se editan: un error se corrige agregando una nota (RF007)
const correccionSchema = new mongoose.Schema({
  fecha: { type: Date, default: Date.now },
  usuarioId: { type: mongoose.Schema.Types.ObjectId, ref: 'Usuario', required: true },
  nota: {
    type: String,
    required: [true, 'La nota de corrección es obligatoria'],
    trim: true,
    set: limpiar,
    maxlength: [500, 'La nota de corrección no puede pasar de 500 caracteres']
  }
}, { _id: false });

// Las consultas van en su propia colección: crecen sin límite con los años y no deben inflar el expediente
const consultaSchema = new mongoose.Schema({
  organizacionId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organizacion', required: [true, 'La organización es obligatoria'], immutable: true },
  pacienteId: { type: mongoose.Schema.Types.ObjectId, ref: 'Paciente', required: [true, 'El paciente es obligatorio'], immutable: true },
  citaId: { type: mongoose.Schema.Types.ObjectId, ref: 'Cita', immutable: true },
  sucursalId: { type: mongoose.Schema.Types.ObjectId, ref: 'Sucursal', required: [true, 'La sucursal es obligatoria'], immutable: true },
  // Quien atendió: el dentista de la cita, o quien registra la consulta si no hay cita
  dentistaId: { type: mongoose.Schema.Types.ObjectId, ref: 'Usuario', required: [true, 'El dentista es obligatorio'], immutable: true },
  registradaPor: { type: mongoose.Schema.Types.ObjectId, ref: 'Usuario', required: true, immutable: true },
  fecha: { type: Date, required: [true, 'La fecha es obligatoria'], immutable: true },
  motivo: {
    type: String,
    required: [true, 'El motivo es obligatorio'],
    trim: true,
    set: limpiar,
    maxlength: [200, 'El motivo no puede pasar de 200 caracteres'],
    match: [/\p{L}/u, 'El motivo debe contener al menos una letra'],
    immutable: true
  },
  notas: { type: String, trim: true, maxlength: [2000, 'Las notas no pueden pasar de 2000 caracteres'], immutable: true },
  tratamientos: {
    type: [tratamientoSchema],
    immutable: true,
    validate: { validator: (v) => v.length <= 30, message: 'Una consulta no puede tener más de 30 tratamientos' }
  },
  correcciones: { type: [correccionSchema] }
}, { timestamps: true });

// Historial de un paciente, de la consulta más reciente a la más antigua
consultaSchema.index({ organizacionId: 1, pacienteId: 1, fecha: -1 });
// Una cita tiene como máximo una consulta (las demás consultas no tienen cita y no entran en el índice)
consultaSchema.index(
  { organizacionId: 1, citaId: 1 },
  { unique: true, partialFilterExpression: { citaId: { $type: 'objectId' } } }
);

module.exports = mongoose.model('Consulta', consultaSchema, 'consultas');
