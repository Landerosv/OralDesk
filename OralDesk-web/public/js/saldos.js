const sesion = validarAcceso();
const $ = (id) => document.getElementById(id);
let pagina = 1;
let paginas = 1;

const dinero = (n) => Number(n).toLocaleString('es-MX', { style: 'currency', currency: 'MXN' });

async function cargar() {
  const r = await api('/api/cuentas?pagina=' + pagina + '&limite=20');
  const cuerpo = $('cuerpo');
  cuerpo.replaceChildren();
  $('mensaje').textContent = '';
  if (!r.ok) {
    $('mensaje').textContent = (r.datos && r.datos.msg) || 'No se pudieron cargar los saldos';
    return;
  }
  $('total').textContent = dinero(r.datos.totalPendiente);
  paginas = Math.max(r.datos.paginas, 1);
  if (!r.datos.datos.length) {
    const celda = cuerpo.insertRow().insertCell();
    celda.colSpan = 4;
    celda.textContent = 'Nadie tiene saldo pendiente';
  }
  for (const c of r.datos.datos) {
    const p = c.pacienteId || {};
    const fila = cuerpo.insertRow();
    fila.insertCell().textContent = ((p.nombre || '') + ' ' + (p.apellidos || '')).trim() + (p.activo === false ? ' (desactivado)' : '');
    fila.insertCell().textContent = p.telefono || '';
    const saldo = fila.insertCell();
    saldo.className = 'num';
    saldo.textContent = dinero(c.saldo);
    if (p._id) {
      const enlace = document.createElement('a');
      enlace.href = 'cobros.html?id=' + encodeURIComponent(p._id);
      enlace.textContent = 'Ver cuenta';
      fila.insertCell().appendChild(enlace);
    } else {
      fila.insertCell();
    }
  }
  $('paginacion').textContent = 'Página ' + r.datos.pagina + ' de ' + paginas + ' (' + r.datos.total + ' pacientes)';
  $('btnAnterior').disabled = pagina <= 1;
  $('btnSiguiente').disabled = pagina >= paginas;
}

$('btnAnterior').addEventListener('click', () => { if (pagina > 1) { pagina--; cargar(); } });
$('btnSiguiente').addEventListener('click', () => { if (pagina < paginas) { pagina++; cargar(); } });
if (sesion) cargar();
