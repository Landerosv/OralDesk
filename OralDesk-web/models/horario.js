const mongoose = require('mongoose');

const horaRegex = /^([01]\d|2[0-3]):[0-5]\d$/;

const franjaSchema = new mongoose.Schema({
  dia: { type: Number, required: true, min: 1, max: 7, validate: { validator: Number.isInteger, message: 'El día debe ser un entero' } }, // 1 = lunes … 7 = domingo
  desde: { type: String, required: true, match: [horaRegex, 'La hora debe tener formato HH:MM'] },
  hasta: { type: String, required: true, match: [horaRegex, 'La hora debe tener formato HH:MM'] }
}, { _id: false });

// Un documento por dentista y sucursal: sus franjas de atención en esa sucursal.
// Mientras un dentista no tenga documento en una sucursal, se agenda con el horario de la sucursal.
const horarioSchema = new mongoose.Schema({
  organizacionId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organizacion', required: true },
  dentistaId: { type: mongoose.Schema.Types.ObjectId, ref: 'Usuario', required: true },
  sucursalId: { type: mongoose.Schema.Types.ObjectId, ref: 'Sucursal', required: true },
  franjas: { type: [franjaSchema], validate: [(v) => v.length >= 1 && v.length <= 28, 'Entre 1 y 28 franjas'] },
  actualizadoPor: { type: mongoose.Schema.Types.ObjectId, ref: 'Usuario' }
}, { timestamps: true });

horarioSchema.index({ dentistaId: 1, sucursalId: 1 }, { unique: true });
horarioSchema.index({ organizacionId: 1, sucursalId: 1 });

horarioSchema.set('toJSON', { transform: (doc, ret) => { delete ret.__v; return ret; } });

module.exports = mongoose.model('Horario', horarioSchema, 'horarios');
