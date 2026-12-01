const mongoose = require('mongoose');

const horaRegex = /^([01]\d|2[0-3]):[0-5]\d$/; // formato 24 h, por ejemplo 09:30
const limpiar = (v) => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ') : v);

const ESTADOS = ['programada', 'confirmada', 'atendida', 'cancelada', 'no_asistio'];
// En estos estados la cita ya no ocupa lugar en la agenda (el horario queda libre)
const ESTADOS_LIBRES = ['cancelada', 'no_asistio'];

const citaSchema = new mongoose.Schema({
  organizacionId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Organizacion',
    required: [true, 'La organización es obligatoria'],
    immutable: true
  },
  pacienteId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Paciente',
    required: [true, 'El paciente es obligatorio']
  },
  dentistaId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Usuario', // un usuario con esDentista = true
    required: [true, 'El dentista es obligatorio']
  },
  sucursalId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Sucursal',
    required: [true, 'La sucursal es obligatoria']
  },
  // Solo el día (se guarda a las 00:00 UTC); la hora va aparte en horaInicio / horaFin
  fecha: {
    type: Date,
    required: [true, 'La fecha es obligatoria']
  },
  horaInicio: {
    type: String,
    required: [true, 'La hora de inicio es obligatoria'],
    match: [horaRegex, 'La hora de inicio debe tener formato HH:MM']
  },
  horaFin: {
    type: String,
    required: [true, 'La hora de fin es obligatoria'],
    match: [horaRegex, 'La hora de fin debe tener formato HH:MM']
  },
  motivo: {
    type: String,
    required: [true, 'El motivo es obligatorio'],
    trim: true,
    set: limpiar,
    maxlength: [200, 'El motivo no puede pasar de 200 caracteres'],
    match: [/\p{L}/u, 'El motivo debe contener al menos una letra']
  },
  notas: {
    type: String,
    trim: true,
    maxlength: [500, 'Las notas no pueden pasar de 500 caracteres']
  },
  estado: {
    type: String,
    enum: { values: ESTADOS, message: 'El estado "{VALUE}" no es válido' },
    default: 'programada'
  }
}, { timestamps: true });

// La hora de fin tiene que ser después de la de inicio (HH:MM se puede comparar como texto)
citaSchema.pre('validate', function () {
  if (this.horaInicio && this.horaFin && this.horaInicio >= this.horaFin) {
    this.invalidate('horaFin', 'La hora de fin debe ser posterior a la hora de inicio');
  }
});

// Agenda del día ordenada por hora
citaSchema.index({ organizacionId: 1, fecha: 1, horaInicio: 1 });
// Para revisar empalmes del dentista y del paciente, y el historial del paciente
citaSchema.index({ organizacionId: 1, dentistaId: 1, fecha: 1 });
citaSchema.index({ organizacionId: 1, pacienteId: 1, fecha: -1 });
// Para contar cuántas citas hay a la vez en una sucursal
citaSchema.index({ organizacionId: 1, sucursalId: 1, fecha: 1 });

// Disponibles como Cita.ESTADOS y Cita.ESTADOS_LIBRES en los controladores
citaSchema.statics.ESTADOS = ESTADOS;
citaSchema.statics.ESTADOS_LIBRES = ESTADOS_LIBRES;

module.exports = mongoose.model('Cita', citaSchema, 'citas');
