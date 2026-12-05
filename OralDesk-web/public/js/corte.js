const sesion = validarAcceso();
const $ = (id) => document.getElementById(id);
const METODOS = { efectivo: 'Efectivo', tarjeta: 'Tarjeta', transferencia: 'Transferencia' };
let sucursales = [];
let vista = null; // lo que se está mostrando: { sucursalId, fecha, total, cerrado }
let pagina = 1;
let paginas = 1;

const dinero = (n) => Number(n).toLocaleString('es-MX', { style: 'currency', currency: 'MXN' });
const error = (r, porDefecto) => (r && r.datos && r.datos.msg) || porDefecto;

// El día de hoy en la zona horaria de la sucursal (el del navegador podría ser otro)
function hoyEn(zona) {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: zona, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  } catch (e) {
    return new Date().toLocaleDateString('en-CA');
  }
}

function sucursalElegida() {
  return sucursales.find((s) => s._id === $('selSucursal').value);
}

function celda(fila, texto, clase) {
  const td = fila.insertCell();
  td.textContent = texto;
  if (clase) td.className = clase;
  return td;
}

function pintar(datos) {
  const cerrado = datos.cerrado;
  const t = cerrado ? datos.corte : datos;
  $('detalle').hidden = false;
  $('titulo').textContent = datos.sucursal.nombre + ' · ' + datos.fecha;
  const cuerpo = $('cuerpo');
  cuerpo.replaceChildren();
  let pagos = 0;
  let correcciones = 0;
  for (const m of t.porMetodo) {
    const fila = cuerpo.insertRow();
    celda(fila, METODOS[m.metodo] || m.metodo);
    celda(fila, dinero(m.pagos) + ' (' + m.numPagos + ')', 'num');
    celda(fila, m.numCorrecciones ? '−' + dinero(m.correcciones) + ' (' + m.numCorrecciones + ')' : dinero(0), 'num');
    celda(fila, dinero(m.neto), 'num');
    pagos += m.pagos;
    correcciones += m.correcciones;
  }
  $('totPagos').textContent = dinero(pagos);
  $('totCorrecciones').textContent = correcciones ? '−' + dinero(correcciones) : dinero(0);
  $('total').textContent = dinero(t.total);

  if (cerrado) {
    const c = datos.corte;
    const quien = c.cerradoPor && c.cerradoPor.nombre ? ' por ' + c.cerradoPor.nombre : '';
    $('estado').textContent = 'CERRADO · folio ' + c.folio + ' · ' + new Date(c.cerradoEn).toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short', timeZone: datos.sucursal.zonaHoraria || undefined }) + quien + (c.notas ? ' · Notas: ' + c.notas : '');
  } else {
    $('estado').textContent = 'ABIERTO · lo cobrado hasta este momento';
  }
  $('formCierre').hidden = cerrado;
  $('btnImprimir').hidden = !cerrado;
  vista = { sucursalId: datos.sucursal._id, fecha: datos.fecha, total: t.total, cerrado };
}

async function verDia() {
  $('mensaje').textContent = '';
  $('resultado').textContent = '';
  const s = sucursalElegida();
  if (!s) { $('mensaje').textContent = 'Elige una sucursal'; $('detalle').hidden = true; return; }
  const fecha = $('fecha').value;
  const q = new URLSearchParams({ sucursalId: s._id });
  if (fecha) q.set('fecha', fecha);
  const r = await api('/api/cortes/dia?' + q.toString());
  if (!r.ok) {
    $('detalle').hidden = true;
    $('mensaje').textContent = error(r, 'No se pudo cargar el día');
    return;
  }
  if (!fecha) $('fecha').value = r.datos.fecha;
  $('fecha').max = r.datos.hoy;
  pintar(r.datos);
}

async function cargarHistorial() {
  const r = await api('/api/cortes?pagina=' + pagina + '&limite=10');
  const cuerpo = $('cuerpoHistorial');
  cuerpo.replaceChildren();
  $('mensajeHistorial').textContent = '';
  if (!r.ok) { $('mensajeHistorial').textContent = error(r, 'No se pudo cargar el historial'); return; }
  paginas = Math.max(r.datos.paginas, 1);
  if (!r.datos.datos.length) {
    const td = cuerpo.insertRow().insertCell();
    td.colSpan = 6;
    td.textContent = 'Todavía no hay cortes cerrados';
  }
  for (const c of r.datos.datos) {
    const fila = cuerpo.insertRow();
    celda(fila, c.fecha);
    celda(fila, c.folio);
    celda(fila, (c.sucursalId && c.sucursalId.nombre) || '');
    celda(fila, dinero(c.total), 'num');
    celda(fila, (c.cerradoPor && c.cerradoPor.nombre) || '');
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = 'Ver';
    b.addEventListener('click', () => {
      if (c.sucursalId && c.sucursalId._id) $('selSucursal').value = c.sucursalId._id;
      $('fecha').value = c.fecha;
      verDia();
      window.scrollTo(0, 0);
    });
    fila.insertCell().appendChild(b);
  }
  $('paginacion').textContent = 'Página ' + r.datos.pagina + ' de ' + paginas + ' (' + r.datos.total + ' cortes)';
  $('btnAnterior').disabled = pagina <= 1;
  $('btnSiguiente').disabled = pagina >= paginas;
}

$('formCierre').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  if (!vista || vista.cerrado) return;
  const texto = 'Vas a cerrar la caja del ' + vista.fecha + ' con un total de ' + dinero(vista.total) + '. Después no se podrá modificar. ¿Continuar?';
  if (!window.confirm(texto)) return;
  const boton = $('btnCerrar');
  boton.disabled = true;
  $('resultado').className = '';
  $('resultado').textContent = '';
  try {
    const cuerpo = { sucursalId: vista.sucursalId, fecha: vista.fecha, totalConfirmado: vista.total };
    const notas = $('formCierre').elements.notas.value.trim();
    if (notas) cuerpo.notas = notas;
    const r = await api('/api/cortes', 'POST', cuerpo);
    if (!r.ok) {
      $('resultado').className = 'aviso';
      $('resultado').textContent = error(r, 'No se pudo cerrar el corte');
      if (r.status === 409) await verDia2(); // el total cambió o ya estaba cerrado: se muestra lo vigente
      return;
    }
    $('formCierre').reset();
    pagina = 1;
    await Promise.all([verDia(), cargarHistorial()]);
    $('resultado').className = 'ok';
    $('resultado').textContent = 'Corte cerrado: ' + r.datos.folio;
  } catch (e) {
    $('resultado').className = 'aviso';
    $('resultado').textContent = 'No se pudo conectar con el servidor';
  } finally {
    boton.disabled = false;
  }
});

// Recarga el día sin borrar el aviso del intento fallido
async function verDia2() {
  const aviso = $('resultado').textContent;
  await verDia();
  $('resultado').className = 'aviso';
  $('resultado').textContent = aviso;
}

$('btnVer').addEventListener('click', verDia);
$('selSucursal').addEventListener('change', () => {
  const s = sucursalElegida();
  if (s) $('fecha').value = hoyEn(s.zonaHoraria);
  verDia();
});
$('fecha').addEventListener('change', verDia);
$('btnImprimir').addEventListener('click', () => window.print());
$('btnAnterior').addEventListener('click', () => { if (pagina > 1) { pagina--; cargarHistorial(); } });
$('btnSiguiente').addEventListener('click', () => { if (pagina < paginas) { pagina++; cargarHistorial(); } });

async function iniciar() {
  const r = await api('/api/sucursales?activo=true');
  sucursales = r.ok && Array.isArray(r.datos) ? r.datos : [];
  const sel = $('selSucursal');
  for (const s of sucursales) sel.appendChild(new Option(s.nombre, s._id));
  if (!sucursales.length) { sel.appendChild(new Option('No hay sucursales activas', '')); }
  else { $('fecha').value = hoyEn(sucursales[0].zonaHoraria); await verDia(); }
  await cargarHistorial();
}

if (sesion) iniciar();
