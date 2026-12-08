const sesion = validarAcceso();
const cuerpo = $('cuerpo');
const btnAnterior = $('btnAnterior');
const btnSiguiente = $('btnSiguiente');
const COLUMNAS = 4;

let pagina = 1;
let paginas = 1;
let cargando = false;

function crearFila(cuenta) {
  const paciente = cuenta.pacienteId || {};
  const fila = document.createElement('tr');
  const nombre = [paciente.nombre, paciente.apellidos].filter(Boolean).join(' ').trim();
  const estado = paciente.activo === false ? 'Desactivado' : '';

  crearCelda(fila, dosLineas(nombre || '—', estado));
  crearCelda(fila, paciente.telefono || '—');
  crearCelda(fila, dinero.format(cuenta.saldo), 'num');

  const acciones = crearCelda(fila, '');
  if (paciente._id) {
    const enlace = document.createElement('a');
    enlace.className = 'boton discreto';
    enlace.href = 'cobros.html?id=' + encodeURIComponent(paciente._id);
    enlace.textContent = 'Ver cuenta';
    if (nombre) enlace.setAttribute('aria-label', 'Ver cuenta de ' + nombre);
    acciones.appendChild(enlace);
  }

  return fila;
}

function mostrarError(mensaje) {
  Aviso.mostrar(mensaje);
  if (cuerpo.querySelector('.esqueleto-fila')) {
    $('total').textContent = '—';
    $('contador').textContent = '';
    cuerpo.replaceChildren();
    filaVacia(cuerpo, COLUMNAS, mensaje);
  }
}

async function cargar(solicitada) {
  if (cargando) return;
  cargando = true;
  cuerpo.setAttribute('aria-busy', 'true');
  btnAnterior.disabled = true;
  btnSiguiente.disabled = true;

  try {
    const params = new URLSearchParams({ pagina: solicitada, limite: LIMITE });
    const r = await api('/api/cuentas?' + params);
    if (!r.ok) {
      mostrarError(r.datos?.msg || 'No se pudieron cargar los saldos');
      return;
    }

    const { datos, total, totalPendiente } = r.datos;
    pagina = Number(r.datos.pagina) || solicitada;
    paginas = Math.max(Number(r.datos.paginas) || 1, 1);
    $('total').textContent = dinero.format(totalPendiente);
    cuerpo.replaceChildren(...datos.map(crearFila));
    if (!datos.length) filaVacia(cuerpo, COLUMNAS, 'Nadie tiene saldo pendiente');
    pintarPaginacion('', pagina, paginas, total, total === 1 ? 'paciente' : 'pacientes');
  } catch {
    mostrarError(ERROR_RED);
  } finally {
    cargando = false;
    cuerpo.removeAttribute('aria-busy');
    btnAnterior.disabled = pagina <= 1;
    btnSiguiente.disabled = pagina >= paginas;
  }
}

btnAnterior.addEventListener('click', () => {
  if (pagina > 1) cargar(pagina - 1);
});

btnSiguiente.addEventListener('click', () => {
  if (pagina < paginas) cargar(pagina + 1);
});

if (sesion) {
  iniciarEncabezado(sesion);
  Esqueleto.tabla(cuerpo, 4, [
    { ancho: 11 },
    { ancho: 6 },
    { ancho: 5, clase: 'num' },
    { ancho: 5 }
  ]);
  cargar(1);
}