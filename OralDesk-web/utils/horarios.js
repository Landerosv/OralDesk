// Reglas puras de los horarios de atención del dentista (sin base de datos, fáciles de probar).
// Un horario es una lista de franjas { dia: 1..7 (1 = lunes), desde: "HH:MM", hasta: "HH:MM" }.
const { DateTime } = require('luxon');

const DIAS = ['', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];
const REGEX_HORA = /^([01]\d|2[0-3]):[0-5]\d$/;
const MIN_SEMANA = 7 * 1440;
const MAX_FRANJAS = 28; // cuatro franjas por día como máximo ya es más de lo razonable

const aMinutos = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3));
const aTexto = (min) => String(Math.floor(min / 60)).padStart(2, '0') + ':' + String(min % 60).padStart(2, '0');
const describir = (f) => `${DIAS[f.dia]} ${f.desde}–${f.hasta}`;

// Revisa y ordena las franjas que manda el cliente. Devuelve { error } o { franjas }.
function validarFranjas(entrada, sucursal) {
  if (!Array.isArray(entrada) || entrada.length === 0) return { error: 'Agrega al menos una franja de horario' };
  if (entrada.length > MAX_FRANJAS) return { error: `Máximo ${MAX_FRANJAS} franjas por dentista y sucursal` };
  const franjas = [];
  for (const f of entrada) {
    if (!f || typeof f !== 'object' || Array.isArray(f)) return { error: 'Cada franja debe indicar día, hora de inicio y hora de fin' };
    if (!Number.isInteger(f.dia) || f.dia < 1 || f.dia > 7) return { error: 'El día debe ser un número del 1 (lunes) al 7 (domingo)' };
    if (typeof f.desde !== 'string' || !REGEX_HORA.test(f.desde) || typeof f.hasta !== 'string' || !REGEX_HORA.test(f.hasta)) {
      return { error: 'Las horas deben tener formato HH:MM' };
    }
    if (aMinutos(f.desde) % 15 || aMinutos(f.hasta) % 15) return { error: 'Las horas deben ser múltiplos de 15 minutos' };
    if (f.desde >= f.hasta) return { error: `En ${DIAS[f.dia]}, la hora de inicio debe ser anterior a la de fin` };
    if (sucursal && (f.desde < sucursal.horaApertura || f.hasta > sucursal.horaCierre)) {
      return { error: `${describir(f)} queda fuera del horario de la sucursal (${sucursal.horaApertura} a ${sucursal.horaCierre})` };
    }
    franjas.push({ dia: f.dia, desde: f.desde, hasta: f.hasta });
  }
  franjas.sort((a, b) => a.dia - b.dia || a.desde.localeCompare(b.desde));
  for (let i = 1; i < franjas.length; i++) {
    const a = franjas[i - 1], b = franjas[i];
    if (a.dia === b.dia && b.desde < a.hasta) return { error: `Las franjas ${describir(a)} y ${describir(b)} se empalman` };
  }
  return { franjas };
}

// Minutos de la semana en UTC de una franja, según la zona de su sucursal.
// Se usa el desfase de hoy: sirve para comparar sucursales de distintas zonas.
function enSemanaUtc(franja, zona) {
  const desfase = DateTime.now().setZone(zona).offset; // minutos respecto de UTC
  const ini = (((franja.dia - 1) * 1440 + aMinutos(franja.desde) - desfase) % MIN_SEMANA + MIN_SEMANA) % MIN_SEMANA;
  return [ini, ini + aMinutos(franja.hasta) - aMinutos(franja.desde)];
}

// Primer empalme entre dos listas de franjas (cada una con la zona de su sucursal), o null
function primerEmpalme(franjasA, zonaA, franjasB, zonaB) {
  for (const a of franjasA) {
    const [a1, a2] = enSemanaUtc(a, zonaA);
    for (const b of franjasB) {
      const [b1, b2] = enSemanaUtc(b, zonaB);
      // la semana es circular: se prueba también corrida una semana hacia cada lado
      for (const corre of [-MIN_SEMANA, 0, MIN_SEMANA]) {
        if (a1 < b2 + corre && b1 + corre < a2) return { a, b };
      }
    }
  }
  return null;
}

// ¿Cabe una cita (día de la semana, minutos de inicio y de fin) dentro de alguna franja?
function cabeEnFranjas(franjas, dia, iniMin, finMin) {
  return franjas.some((f) => f.dia === dia && aMinutos(f.desde) <= iniMin && finMin <= aMinutos(f.hasta));
}

const resumen = (franjas) => franjas.map(describir).join(', ');

module.exports = { DIAS, MAX_FRANJAS, aMinutos, aTexto, describir, validarFranjas, primerEmpalme, cabeEnFranjas, resumen };
