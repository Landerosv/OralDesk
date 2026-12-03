// Numeración FDI de las piezas dentales (la usan los dentistas en todo el mundo):
// el primer dígito es el cuadrante y el segundo, la posición desde la línea media.
const rango = (decena, desde, hasta) => {
  const piezas = [];
  for (let i = desde; i <= hasta; i++) piezas.push(decena * 10 + i);
  return piezas;
};

// Dentición permanente: cuadrantes 1 a 4, piezas 1 a 8
const PERMANENTES = [...rango(1, 1, 8), ...rango(2, 1, 8), ...rango(3, 1, 8), ...rango(4, 1, 8)];
// Dentición temporal (de leche): cuadrantes 5 a 8, piezas 1 a 5
const TEMPORALES = [...rango(5, 1, 5), ...rango(6, 1, 5), ...rango(7, 1, 5), ...rango(8, 1, 5)];

const PIEZAS = [...PERMANENTES, ...TEMPORALES];

// "sano" no se guarda: una pieza sin registro se considera sana
const ESTADOS_PIEZA = [
  'sano', 'caries', 'obturado', 'endodoncia', 'corona', 'puente',
  'implante', 'ausente', 'fractura', 'extraccion_indicada'
];

module.exports = { PERMANENTES, TEMPORALES, PIEZAS, ESTADOS_PIEZA };
