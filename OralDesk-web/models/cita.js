const mongoose = require('mongoose');

const limpiar = (v) => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ') : v);

const ESTADOS = ['pendiente', 'confirmada', 'atendida', 'cancelada', 'noAsistio'];
const ESTADOS_QUE_OCUPAN = ['pendiente', 'confirmada', 'atendida']; // los demás liberan el horario
const BLOQUE_MS = 15 * 60 * 1000;

// Cada cambio importante de la cita queda registrado aquí (incrustado: son pocos y siempre se leen con la cita)
const cambioSchema = new mongoose.Schema({
  accion: { type: String, enum: ['creada', 'cambioEstado', 'reprogramada'], required: true },
  estado: { type: String, enum: ESTADOS, required: true }, // estado en que quedó tras el cambio
  fecha: { type: Date, default: Date.now },
  porUsuarioId: { type: mongoose.Schema.Types.ObjectId, ref: 'Usuario', required: true },
  nota: { type: String, trim: true, maxlength: [200, 'La nota no puede pasar de 200 caracteres'] }
}, { _id: false });

const citaSchema = new mongoose.Schema({
  organizacionId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Organizacion',
    required: [true, 'La organización es obligatoria'],
    immutable: true
  },
  // Una cita es de un paciente: cambiar de paciente es otra cita, por eso no se puede modificar
  pacienteId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Paciente',
    required: [true, 'El paciente es obligatorio'],
    immutable: true
  },
  dentistaId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Usuario',
    required: [true, 'El dentista es obligatorio']
  },
  sucursalId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Sucursal',
    required: [true, 'La sucursal es obligatoria']
  },
  inicio: { type: Date, required: [true, 'La fecha y hora de inicio son obligatorias'] },
  fin: { type: Date, required: [true, 'La hora de fin es obligatoria'] },
  // Se calcula sola a partir de inicio y fin
  duracionMin: {
    type: Number,
    min: [15, 'La cita debe durar al menos 15 minutos'],
    max: [240, 'La cita no puede durar más de 4 horas']
  },
  motivo: {
    type: String,
    required: [true, 'El motivo es obligatorio'],
    trim: true,
    set: limpiar,
    maxlength: [200, 'El motivo no puede pasar de 200 caracteres'],
    match: [/\p{L}/u, 'El motivo debe contener al menos una letra']
  },
  estado: { type: String, enum: ESTADOS, default: 'pendiente' },
  motivoCancelacion: {
    type: String,
    trim: true,
    set: limpiar,
    maxlength: [200, 'El motivo de cancelación no puede pasar de 200 caracteres']
  },
  historial: {
    type: [cambioSchema],
    validate: [(v) => v.length <= 50, 'La cita tiene demasiados cambios; crea una nueva']
  },
  creadaPor: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Usuario',
    required: [true, 'El usuario que agenda es obligatorio'],
    immutable: true
  },
  // --- Campos internos (los calcula el modelo; no se aceptan del cliente) ---
  bloques: { type: [Number] }, // los bloques de 15 minutos que ocupa la cita
  ocupa: { type: Boolean, default: true } // si la cita ocupa horario (cancelada y no asistió lo liberan)
}, { timestamps: true });

citaSchema.pre('validate', async function () {
  if (this.inicio && this.fin) {
    const ini = this.inicio.getTime();
    const fin = this.fin.getTime();
    if (ini % BLOQUE_MS !== 0 || fin % BLOQUE_MS !== 0) {
      this.invalidate('inicio', 'La cita debe empezar y terminar en múltiplos de 15 minutos');
    } else if (fin <= ini) {
      this.invalidate('fin', 'La hora de fin debe ser posterior al inicio');
    } else {
      this.duracionMin = (fin - ini) / 60000;
      const bloques = [];
      for (let b = ini / BLOQUE_MS; b < fin / BLOQUE_MS; b++) bloques.push(b);
      this.bloques = bloques;
    }
  }
  this.ocupa = ESTADOS_QUE_OCUPAN.includes(this.estado);
});

// Datos internos fuera de las respuestas
citaSchema.set('toJSON', {
  transform: (doc, ret) => {
    delete ret.bloques;
    delete ret.ocupa;
    delete ret.__v;
    return ret;
  }
});

// LA REGLA MÁS IMPORTANTE: un dentista no puede tener dos citas en el mismo bloque de 15 minutos.
// El índice único solo cuenta las citas que ocupan horario. Si dos personas agendan a la vez,
// MongoDB rechaza a la segunda de forma atómica (error 11000).
citaSchema.index(
  { dentistaId: 1, bloques: 1 },
  { unique: true, partialFilterExpression: { ocupa: true } }
);
// Lo mismo para el paciente: no puede estar en dos citas a la vez (con el mismo dentista o con otro)
citaSchema.index(
  { pacienteId: 1, bloques: 1 },
  { unique: true, partialFilterExpression: { ocupa: true } }
);
// Para las consultas frecuentes (siempre por rango de fechas)
citaSchema.index({ organizacionId: 1, inicio: 1 });
citaSchema.index({ organizacionId: 1, sucursalId: 1, inicio: 1 });
citaSchema.index({ organizacionId: 1, dentistaId: 1, inicio: 1 });
citaSchema.index({ organizacionId: 1, pacienteId: 1, inicio: -1 });

citaSchema.statics.ESTADOS = ESTADOS;
citaSchema.statics.ESTADOS_QUE_OCUPAN = ESTADOS_QUE_OCUPAN;

module.exports = mongoose.model('Cita', citaSchema, 'citas');