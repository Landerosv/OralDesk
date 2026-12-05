const sesion = validarAcceso();
// Solo el propietario; el servidor lo vuelve a comprobar en cada petición
if (sesion && sesion.usuario.rol !== 'propietario') window.location.replace('principal.html');

const $ = (id) => document.getElementById(id);
const form = $('formReporte');
let ultimo = null; // los parámetros del último reporte generado (para el CSV)

const NOTAS = {
  citas: 'Citas con fecha de inicio dentro del periodo, según su estado actual.',
  ingresos: 'Pagos cobrados en el periodo, por método de pago. Las correcciones son ajustes que devuelven un pago y se restan del método con el que se pagó.',
  tratamientos: 'Tratamientos registrados en las consultas del periodo. Piezas tratadas = suma de las piezas indicadas en cada tratamiento.',
  inventario: 'Entradas, salidas y ajustes del periodo (los traspasos son salida en la sucursal de origen y entrada en la de destino). La existencia y el valor son los de este momento.'
};

const dinero = (n) => Number(n).toLocaleString('es-MX', { style: 'currency', currency: 'MXN' });
function formato(valor, tipo) {
  if (valor === null || valor === undefined) return '';
  if (tipo === 'dinero') return dinero(valor);
  if (tipo === 'numero') return Number(valor).toLocaleString('es-MX');
  return String(valor);
}

function hoy() { return new Date().toLocaleDateString('en-CA'); }

function params() {
  const f = form.elements;
  const q = new URLSearchParams({ desde: f.desde.value, hasta: f.hasta.value });
  if (f.sucursalId.value) q.set('sucursalId', f.sucursalId.value);
  return { tipo: f.tipo.value, q };
}

function pintar(d) {
  $('titulo').textContent = 'Reporte de ' + d.titulo.toLowerCase();
  const donde = d.consolidado ? 'todas las sucursales (consolidado)' : d.sucursales[0].nombre;
  $('subtitulo').textContent = 'Del ' + d.desde + ' al ' + d.hasta + ' · ' + donde + ' · generado ' + new Date(d.generadoEn).toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' });
  const encabezado = $('encabezado');
  encabezado.replaceChildren();
  const trh = encabezado.insertRow();
  for (const c of d.columnas) {
    const th = document.createElement('th');
    th.textContent = c.titulo;
    if (c.tipo !== 'texto') th.className = 'num';
    trh.appendChild(th);
  }
  const cuerpo = $('cuerpo');
  cuerpo.replaceChildren();
  if (!d.filas.length) {
    const td = cuerpo.insertRow().insertCell();
    td.colSpan = d.columnas.length;
    td.textContent = 'No hay datos en este periodo';
  }
  for (const f of d.filas) {
    const tr = cuerpo.insertRow();
    for (const c of d.columnas) {
      const td = tr.insertCell();
      td.textContent = formato(f[c.clave], c.tipo); // texto, nunca HTML
      if (c.tipo !== 'texto') td.className = 'num';
    }
  }
  const pie = $('pie');
  pie.replaceChildren();
  if (d.totales && d.filas.length) {
    const tr = pie.insertRow();
    for (const c of d.columnas) {
      const th = document.createElement('th');
      th.textContent = formato(d.totales[c.clave], c.tipo);
      if (c.tipo !== 'texto') th.className = 'num';
      tr.appendChild(th);
    }
  }
  $('nota').firstChild.textContent = NOTAS[d.tipo] || '';
  $('resultado').hidden = false;
}

form.addEventListener('submit', async (ev) => {
  ev.preventDefault();
  $('mensaje').textContent = '';
  const boton = $('btnGenerar');
  boton.disabled = true;
  try {
    const { tipo, q } = params();
    const r = await api('/api/reportes/' + encodeURIComponent(tipo) + '?' + q.toString());
    if (!r.ok) {
      $('resultado').hidden = true;
      $('mensaje').textContent = (r.datos && r.datos.msg) || 'No se pudo generar el reporte';
      return;
    }
    ultimo = { tipo, q };
    pintar(r.datos);
  } catch (e) {
    $('mensaje').textContent = 'No se pudo conectar con el servidor';
  } finally {
    boton.disabled = false;
  }
});

// El CSV se pide con el token y se baja como archivo (un enlace directo no mandaría el token)
$('btnCsv').addEventListener('click', async () => {
  if (!ultimo) return;
  $('mensaje').textContent = '';
  try {
    const q = new URLSearchParams(ultimo.q);
    q.set('formato', 'csv');
    const r = await fetch('/api/reportes/' + encodeURIComponent(ultimo.tipo) + '?' + q.toString(), { headers: { Authorization: 'Bearer ' + sesion.token } });
    if (!r.ok) {
      const datos = await r.json().catch(() => ({}));
      $('mensaje').textContent = datos.msg || 'No se pudo descargar el CSV';
      return;
    }
    const blob = await r.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'reporte-' + ultimo.tipo + '-' + ultimo.q.get('desde') + '_' + ultimo.q.get('hasta') + '.csv';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch (e) {
    $('mensaje').textContent = 'No se pudo descargar el CSV';
  }
});

$('btnImprimir').addEventListener('click', () => window.print());

async function iniciar() {
  const f = form.elements;
  const dia = hoy();
  f.hasta.value = dia;
  f.desde.value = dia.slice(0, 8) + '01';
  f.hasta.max = dia;
  const r = await api('/api/sucursales');
  const lista = r.ok && Array.isArray(r.datos) ? r.datos : [];
  for (const s of lista) $('selSucursal').appendChild(new Option(s.nombre + (s.activo === false ? ' (desactivada)' : ''), s._id));
}

if (sesion && sesion.usuario.rol === 'propietario') iniciar();
