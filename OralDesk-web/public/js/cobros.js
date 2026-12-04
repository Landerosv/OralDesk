const sesion = validarAcceso();
const idPaciente = new URLSearchParams(window.location.search).get('id');
if (sesion && !/^[0-9a-fA-F]{24}$/.test(idPaciente || '')) window.location.replace('pacientes.html');

const $ = (id) => document.getElementById(id);
const formCargo = $('formCargo');
const formPago = $('formPago');
const formAjuste = $('formAjuste');
const ETIQUETA_TIPO = { cargo: 'Cargo', pago: 'Pago', ajuste: 'Ajuste' };
const ETIQUETA_METODO = { efectivo: 'Efectivo', tarjeta: 'Tarjeta', transferencia: 'Transferencia' };

let pagina = 1;
let paginas = 1;
let corrigiendo = null; // movimiento al que se liga el ajuste

function dinero(n) {
  return Number(n).toLocaleString('es-MX', { style: 'currency', currency: 'MXN' });
}

function fechaHora(iso, zona) {
  try {
    return new Date(iso).toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short', timeZone: zona || undefined });
  } catch (e) {
    return new Date(iso).toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' });
  }
}

function texto(elemento, valor) {
  elemento.textContent = valor;
  return elemento;
}

function error(r, porDefecto) {
  return (r && r.datos && r.datos.msg) || porDefecto;
}

async function cargarCuenta() {
  const r = await api('/api/cuentas/' + idPaciente);
  if (!r.ok) {
    $('mensaje').textContent = error(r, 'No se pudo cargar la cuenta');
    return false;
  }
  const p = r.datos.paciente;
  $('datosPaciente').textContent = [p.nombre + ' ' + p.apellidos, p.telefono, p.activo ? '' : '(paciente desactivado: solo puede registrarse lo que ya debe)'].filter(Boolean).join(' · ');
  $('saldo').textContent = dinero(r.datos.saldo);
  // Un paciente desactivado ya no recibe cargos nuevos
  for (const el of formCargo.elements) el.disabled = !p.activo;
  return true;
}

async function cargarSucursales() {
  const r = await api('/api/sucursales?activo=true');
  const lista = r.ok && Array.isArray(r.datos) ? r.datos : [];
  for (const sel of document.querySelectorAll('.selSucursal')) {
    sel.replaceChildren();
    for (const s of lista) sel.appendChild(new Option(s.nombre, s._id));
    if (!lista.length) sel.appendChild(new Option('No hay sucursales activas', ''));
  }
}

async function cargarHistorial() {
  const q = new URLSearchParams({ pagina: String(pagina), limite: '10' });
  // Los días del filtro son los del navegador, no los de UTC
  try { q.set('zona', Intl.DateTimeFormat().resolvedOptions().timeZone); } catch (e) { /* se usa la zona por defecto */ }
  if ($('filtroTipo').value) q.set('tipo', $('filtroTipo').value);
  if ($('filtroDesde').value) q.set('desde', $('filtroDesde').value);
  if ($('filtroHasta').value) q.set('hasta', $('filtroHasta').value);
  const r = await api('/api/cuentas/' + idPaciente + '/movimientos?' + q.toString());
  const cuerpo = $('cuerpo');
  cuerpo.replaceChildren();
  $('mensajeHistorial').textContent = '';
  if (!r.ok) {
    $('mensajeHistorial').textContent = error(r, 'No se pudo cargar el historial');
    return;
  }
  paginas = Math.max(r.datos.paginas, 1);
  if (!r.datos.datos.length) {
    const fila = cuerpo.insertRow();
    const celda = texto(fila.insertCell(), 'Sin movimientos');
    celda.colSpan = 8;
  }
  for (const m of r.datos.datos) {
    const fila = cuerpo.insertRow();
    const zona = m.sucursalId && m.sucursalId.zonaHoraria;
    texto(fila.insertCell(), fechaHora(m.fecha, zona));
    texto(fila.insertCell(), m.folio);
    let tipo = ETIQUETA_TIPO[m.tipo] || m.tipo;
    if (m.tipo === 'pago') tipo += ' (' + (ETIQUETA_METODO[m.metodo] || m.metodo) + ')';
    if (m.tipo === 'ajuste') tipo += m.sentido === 'aumenta' ? ' (+)' : ' (−)';
    texto(fila.insertCell(), tipo);
    texto(fila.insertCell(), m.concepto);
    texto(fila.insertCell(), (m.sucursalId && m.sucursalId.nombre) || '');
    const signo = m.tipo === 'pago' || (m.tipo === 'ajuste' && m.sentido === 'disminuye') ? '−' : '+';
    texto(fila.insertCell(), signo + dinero(m.monto)).className = 'num';
    texto(fila.insertCell(), dinero(m.saldoDespues)).className = 'num';
    const acciones = fila.insertCell();
    const comprobante = document.createElement('a');
    comprobante.href = 'comprobante.html?paciente=' + encodeURIComponent(idPaciente) + '&id=' + encodeURIComponent(m._id);
    comprobante.textContent = 'Comprobante';
    acciones.appendChild(comprobante);
    if (m.tipo !== 'ajuste') {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = 'Corregir';
      b.addEventListener('click', () => prepararCorreccion(m));
      acciones.append(' ', b);
    }
  }
  $('paginacion').textContent = 'Página ' + r.datos.pagina + ' de ' + paginas + ' (' + r.datos.total + ' movimientos)';
  $('btnAnterior').disabled = pagina <= 1;
  $('btnSiguiente').disabled = pagina >= paginas;
}

// Corregir un cargo o un pago: el ajuste queda ligado a él y toma su sucursal
function prepararCorreccion(m) {
  corrigiendo = m;
  formAjuste.elements.sentido.value = m.tipo === 'pago' ? 'aumenta' : 'disminuye';
  formAjuste.elements.monto.value = String(m.monto);
  formAjuste.elements.motivo.value = '';
  $('corrigiendo').hidden = false;
  $('corrigiendo').textContent = 'Corrigiendo ' + (ETIQUETA_TIPO[m.tipo] || m.tipo).toLowerCase() + ' ' + m.folio + ' por ' + dinero(m.monto) + ' (el ajuste no puede pasar de ese monto).';
  $('filaSucursalAjuste').hidden = true;
  $('btnQuitarCorreccion').hidden = false;
  formAjuste.elements.motivo.focus();
}

function quitarCorreccion() {
  corrigiendo = null;
  $('corrigiendo').hidden = true;
  $('corrigiendo').textContent = '';
  $('filaSucursalAjuste').hidden = false;
  $('btnQuitarCorreccion').hidden = true;
}

// Envía un formulario; evita el doble clic y deja el resultado junto al botón
async function enviar(form, url, cuerpo, alTerminar) {
  const resultado = form.querySelector('.resultado');
  const boton = form.querySelector('button[type="submit"]');
  resultado.className = 'resultado';
  resultado.textContent = '';
  boton.disabled = true;
  try {
    const r = await api(url, 'POST', cuerpo);
    if (!r.ok) {
      resultado.className = 'resultado aviso';
      resultado.textContent = error(r, 'No se pudo registrar');
      return;
    }
    resultado.className = 'resultado ok';
    resultado.textContent = 'Registrado: ' + r.datos.movimiento.folio + '. Saldo: ' + dinero(r.datos.saldo);
    form.reset();
    if (alTerminar) alTerminar();
    pagina = 1;
    await Promise.all([cargarCuenta(), cargarHistorial()]);
  } catch (e) {
    resultado.className = 'resultado aviso';
    resultado.textContent = 'No se pudo conectar con el servidor';
  } finally {
    boton.disabled = false;
  }
}

formCargo.addEventListener('submit', (ev) => {
  ev.preventDefault();
  const f = formCargo.elements;
  enviar(formCargo, '/api/cuentas/' + idPaciente + '/cargos', { sucursalId: f.sucursalId.value, concepto: f.concepto.value, monto: Number(f.monto.value) });
});

formPago.addEventListener('submit', (ev) => {
  ev.preventDefault();
  const f = formPago.elements;
  enviar(formPago, '/api/cuentas/' + idPaciente + '/pagos', { sucursalId: f.sucursalId.value, monto: Number(f.monto.value), metodo: f.metodo.value, concepto: f.concepto.value }, () => { f.concepto.value = 'Abono'; });
});

formAjuste.addEventListener('submit', (ev) => {
  ev.preventDefault();
  const f = formAjuste.elements;
  const cuerpo = { sentido: f.sentido.value, monto: Number(f.monto.value), motivo: f.motivo.value };
  if (corrigiendo) cuerpo.movimientoId = corrigiendo._id;
  else cuerpo.sucursalId = f.sucursalId.value;
  enviar(formAjuste, '/api/cuentas/' + idPaciente + '/ajustes', cuerpo, quitarCorreccion);
});

$('btnQuitarCorreccion').addEventListener('click', quitarCorreccion);
$('btnFiltrar').addEventListener('click', () => { pagina = 1; cargarHistorial(); });
$('btnAnterior').addEventListener('click', () => { if (pagina > 1) { pagina--; cargarHistorial(); } });
$('btnSiguiente').addEventListener('click', () => { if (pagina < paginas) { pagina++; cargarHistorial(); } });

if (sesion && /^[0-9a-fA-F]{24}$/.test(idPaciente || '')) {
  cargarSucursales();
  cargarCuenta().then((ok) => { if (ok) cargarHistorial(); });
}
