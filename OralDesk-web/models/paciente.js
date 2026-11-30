const mongoose = require('mongoose');

const limpiar = (v) => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ') : v);
const colacion = { locale: 'es', strength: 1 }; // ignora mayúsculas y acentos

const contactoSchema = new mongoose.Schema({
  nombre: {
    type: String,
    trim: true,
    set: limpiar,
    maxlength: [80, 'El nombre del contacto no puede pasar de 80 caracteres'],
    match: [/\p{L}/u, 'El nombre del contacto debe contener al menos una letra']
  },
  telefono: {
    type: String,
    trim: true,
    match: [/^[0-9]{10}$/, 'El teléfono del contacto debe tener exactamente 10 dígitos']
  }
}, { _id: false });

const pacienteSchema = new mongoose.Schema({
  organizacionId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Organizacion',
    required: [true, 'La organización es obligatoria'],
    immutable: true
  },
  nombre: {
    type: String,
    required: [true, 'El nombre es obligatorio'],
    trim: true,
    set: limpiar,
    maxlength: [80, 'El nombre no puede pasar de 80 caracteres'],
    match: [/\p{L}/u, 'El nombre debe contener al menos una letra']
  },
  apellidos: {
    type: String,
    required: [true, 'Los apellidos son obligatorios'],
    trim: true,
    set: limpiar,
    maxlength: [80, 'Los apellidos no pueden pasar de 80 caracteres'],
    match: [/\p{L}/u, 'Los apellidos deben contener al menos una letra']
  },
  fechaNacimiento: {
    type: Date,
    required: [true, 'La fecha de nacimiento es obligatoria'],
    validate: {
      validator: (v) => v >= new Date('1900-01-01') && v <= new Date(),
      message: 'La fecha de nacimiento no es válida (no puede ser futura ni anterior a 1900)'
    }
  },
  telefono: {
    type: String,
    required: [true, 'El teléfono es obligatorio'],
    trim: true,
    match: [/^[0-9]{10}$/, 'El teléfono debe tener exactamente 10 dígitos']
  },
  correo: {
    type: String,
    trim: true,
    lowercase: true,
    maxlength: [254, 'El correo no puede pasar de 254 caracteres'],
    match: [/^[^@\s]+@[^@\s]+\.[^@\s]+$/, 'El correo no tiene un formato válido']
  },
  direccion: {
    type: String,
    trim: true,
    set: limpiar,
    maxlength: [200, 'La dirección no puede pasar de 200 caracteres']
  },
  contactoEmergencia: { type: contactoSchema },
  activo: { type: Boolean, default: true }
}, { timestamps: true });

// La edad no se guarda (se desactualiza sola): se calcula cada vez
pacienteSchema.virtual('edad').get(function () {
  if (!this.fechaNacimiento) return null;
  const hoy = new Date();
  const n = this.fechaNacimiento;
  let años = hoy.getUTCFullYear() - n.getUTCFullYear();
  const meses = hoy.getUTCMonth() - n.getUTCMonth();
  if (meses < 0 || (meses === 0 && hoy.getUTCDate() < n.getUTCDate())) años--;
  return años;
});
pacienteSchema.set('toJSON', { virtuals: true, id: false });


pacienteSchema.pre('validate', async function () {
  const c = this.contactoEmergencia || {};
  const tieneNombre = !!c.nombre;
  const tieneTelefono = !!c.telefono;

  if (tieneNombre !== tieneTelefono) {
    this.invalidate('contactoEmergencia', 'El contacto de emergencia necesita nombre y teléfono');
  } else if (!tieneNombre && this.fechaNacimiento && this.edad < 18) {
    this.invalidate('contactoEmergencia', 'Los menores de 18 años necesitan un contacto de emergencia');
  }
});

// No puede haber dos pacientes con el mismo nombre, apellidos y fecha de nacimiento en una clínica
pacienteSchema.index(
  { organizacionId: 1, apellidos: 1, nombre: 1, fechaNacimiento: 1 },
  { unique: true, collation: colacion }
);
// Para la lista ordenada: apellidos y nombre, solo activos o inactivos
pacienteSchema.index(
  { organizacionId: 1, activo: 1, apellidos: 1, nombre: 1 },
  { collation: colacion }
);

module.exports = mongoose.model('Paciente', pacienteSchema, 'pacientes');