const mongoose = require('mongoose');
const { PIEZAS, ESTADOS_PIEZA } = require('../utils/odontograma');

const limpiar = (v) => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ') : v);

// Lista de textos cortos (alergias, padecimientos, medicamentos)
const listaDeTextos = { type: [{ type: String, trim: true, set: limpiar, maxlength: [100, 'Cada elemento puede tener hasta 100 caracteres'] }] };

// Los campos del historial varían entre pacientes: cada uno puede traer los suyos sin afectar a los demás
const adicionalSchema = new mongoose.Schema({
  campo: { type: String, required: [true, 'El nombre del campo es obligatorio'], trim: true, set: limpiar, maxlength: [40, 'El nombre del campo no puede pasar de 40 caracteres'] },
  valor: { type: String, required: [true, 'El valor del campo es obligatorio'], trim: true, set: limpiar, maxlength: [200, 'El valor no puede pasar de 200 caracteres'] }
}, { _id: false });

// Solo se guardan las piezas con algo que registrar; las que no aparecen están sanas
const piezaSchema = new mongoose.Schema({
  numero: { type: Number, required: true, enum: { values: PIEZAS, message: 'La pieza {VALUE} no existe' } },
  estado: {
    type: String,
    required: true,
    enum: { values: ESTADOS_PIEZA.filter((e) => e !== 'sano'), message: 'El estado "{VALUE}" no es válido' }
  },
  notas: { type: String, trim: true, set: limpiar, maxlength: [300, 'Las notas de la pieza no pueden pasar de 300 caracteres'] },
  actualizadaPor: { type: mongoose.Schema.Types.ObjectId, ref: 'Usuario' },
  actualizadaEn: { type: Date }
}, { _id: false });

// Cada cambio queda registrado con fecha y autor (RF006). Son entradas cortas, por eso van incrustadas.
const cambioSchema = new mongoose.Schema({
  fecha: { type: Date, default: Date.now },
  usuarioId: { type: mongoose.Schema.Types.ObjectId, ref: 'Usuario', required: true },
  seccion: { type: String, enum: ['antecedentes', 'odontograma'], required: true },
  detalle: { type: String, required: true, maxlength: 300 }
}, { _id: false });

const expedienteSchema = new mongoose.Schema({
  organizacionId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Organizacion',
    required: [true, 'La organización es obligatoria'],
    immutable: true
  },
  // Un paciente tiene un único expediente, sin importar en cuántas sucursales se atienda (RN-01)
  pacienteId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Paciente',
    required: [true, 'El paciente es obligatorio'],
    immutable: true
  },
  antecedentes: {
    alergias: listaDeTextos,
    padecimientos: listaDeTextos,
    medicamentos: listaDeTextos,
    notas: { type: String, trim: true, maxlength: [1000, 'Las notas no pueden pasar de 1000 caracteres'] },
    adicionales: { type: [adicionalSchema] }
  },
  piezas: { type: [piezaSchema] },
  historial: { type: [cambioSchema] }
}, { timestamps: true });

// Un solo expediente por paciente y clínica; también es el índice con el que se busca
expedienteSchema.index({ organizacionId: 1, pacienteId: 1 }, { unique: true });

module.exports = mongoose.model('Expediente', expedienteSchema, 'expedientes');
