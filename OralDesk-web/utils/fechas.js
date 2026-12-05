const { HttpError } = require('../middlewares/errorHandler');

const REGEX_FECHA = /^\d{4}-\d{2}-\d{2}$/;
const ZONA_POR_DEFECTO = 'America/Mexico_City';

// Zona horaria opcional (?zona=America/Mazatlan); si no viene, se usa la del país de la clínica
function leerZona(valor) {
  if (valor === undefined) return ZONA_POR_DEFECTO;
  try {
    if (typeof valor !== 'string') throw new Error();
    new Intl.DateTimeFormat('en-US', { timeZone: valor });
    return valor;
  } catch (e) {
    throw new HttpError(400, 'La zona horaria no es válida');
  }
}

// Valida un texto AAAA-MM-DD que sea un día real del calendario
function leerDia(valor, nombre) {
  if (typeof valor !== 'string' || !REGEX_FECHA.test(valor)) throw new HttpError(400, `${nombre} debe tener el formato AAAA-MM-DD`);
  const utc = new Date(valor + 'T00:00:00Z');
  if (Number.isNaN(utc.getTime()) || utc.toISOString().slice(0, 10) !== valor) throw new HttpError(400, `${nombre} no es una fecha válida`);
  return valor;
}

// El día siguiente de un AAAA-MM-DD (aritmética de calendario, sin zonas)
function diaSiguiente(valor) {
  return new Date(new Date(valor + 'T00:00:00Z').getTime() + 86400000).toISOString().slice(0, 10);
}

// Instante en que empieza el día AAAA-MM-DD en esa zona (el día del usuario, no el de UTC)
function inicioDelDia(valor, nombre, zona) {
  leerDia(valor, nombre);
  const utc = new Date(valor + 'T00:00:00Z');
  const formato = new Intl.DateTimeFormat('en-US', { timeZone: zona, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' });
  const desfase = (instante) => {
    const p = Object.fromEntries(formato.formatToParts(instante).map((x) => [x.type, Number(x.value)]));
    return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - instante.getTime();
  };
  let instante = new Date(utc.getTime() - desfase(utc));
  instante = new Date(utc.getTime() - desfase(instante)); // segunda pasada por si cambia el horario en medio
  return instante;
}

// Qué día (AAAA-MM-DD) es un instante en esa zona
function diaEnZona(instante, zona) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: zona, year: 'numeric', month: '2-digit', day: '2-digit' }).format(instante);
}

module.exports = { ZONA_POR_DEFECTO, leerZona, leerDia, diaSiguiente, inicioDelDia, diaEnZona };
