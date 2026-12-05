// CSV que Excel abre bien: con BOM (para los acentos), comillas dobles escapadas y protección contra fórmulas.
// Una celda de TEXTO que empieza con = + - @ (o tabulador / retorno) se leería como fórmula al abrirla en Excel:
// se le antepone un apóstrofo. Los números no se tocan.
function celda(valor, tipo) {
  if (valor === null || valor === undefined) return '';
  if (tipo === 'numero') return String(valor);
  if (tipo === 'dinero') return Number(valor).toFixed(2);
  let texto = String(valor).replace(/\r?\n/g, ' ');
  if (/^[=+\-@\t\r]/.test(texto)) texto = "'" + texto;
  return /[",;]/.test(texto) ? '"' + texto.replace(/"/g, '""') + '"' : texto;
}

function aCsv(columnas, filas, totales) {
  const linea = (fila) => columnas.map((c) => celda(fila[c.clave], c.tipo)).join(',');
  const lineas = [columnas.map((c) => celda(c.titulo, 'texto')).join(',')];
  for (const f of filas) lineas.push(linea(f));
  if (totales) lineas.push(linea(totales));
  return '﻿' + lineas.join('\r\n') + '\r\n';
}

module.exports = { celda, aCsv };
