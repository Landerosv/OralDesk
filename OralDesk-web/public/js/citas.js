const sesion = validarAcceso();
const puedeUsar = sesion && ['propietario', 'personal'].includes(sesion.usuario.rol);
if (sesion && !puedeUsar) window.location.replace('principal.html');

const ESTADOS = {
  programada: 'Programada', confirmada: 'Confirmada', atendida: 'Atendida',
  cancelada: 'Cancelada', no_asistio: 'No asistió'
};
const CERRADOS = ['atendida', 'cancelada', 'no_asistio']; // ya no se reprograman
const CAMPOS_AGENDA = ['pacienteId', 'dentistaId', 'sucursalId', 'fecha', 'horaInicio', 'horaFin'];
const LIMITE = 20; // citas por página

const tabla = document.getElementById('tabla');
const mensaje = document.getElementById('mensaje');
const resumen = document.getElementById('resumen');
const resumenDentistas = document.getElementById('resumenDentistas');
const form = document.getElementById('formCita');
const formFiltro = document.getElementById('formFiltro');
const mensajeForm = document.getElementById('mensajeForm');
const tituloForm = document.getElementById('tituloForm');
const campoEstado = document.getElementById('campoEstado');
const horarioSucursal = document.getElementById('horarioSucursal');
const buscarPaciente = document.getElementById('buscarPaciente');
const btnBuscarPaciente = document.getElementById('btnBuscarPaciente');
const btnGuardar = document.getElementById('btnGuardar');
const btnCancelar = document.getElementById('btnCancelar');
const btnAnterior = document.getElementById('btnAnterior');
const btnSiguiente = document.getElementById('btnSiguiente');
const infoPagina = document.getElementById('infoPagina');

let pagina = 1;
let idEditando = null; // null = agendando; con valor = editando esa cita
let sucursales = [];   // se guardan para mostrar su horario

const hoy = () => new Date().toLocaleDateString('en-CA'); // AAAA-MM-DD

function formatoFecha(iso) {
  const [a, m, d] = iso.slice(0, 10).split('-');
  return d + '/' + m + '/' + a;
}

const textoPaciente = (p) => p.apellidos + ', ' + p.nombre + ' — ' + p.telefono;

// new Option() pone el texto como texto, nunca como HTML
function llenarSelect(select, opciones, primera) {
  select.innerHTML = '';
  if (primera) select.appendChild(new Option(primera, ''));
  for (const o of opciones) select.appendChild(new Option(o.texto, o.valor));
}

// Si la opción ya no está en la lista (por ejemplo, un dentista desactivado), se agrega para poder editar la cita
function asegurarOpcion(select, valor, texto) {
  if (!valor) return;
  if (![...select.options].some((o) => o.value === valor)) select.add(new Option(texto, valor));
  select.value = valor;
}

async function cargarCatalogos() {
  const r = await api('/api/citas/catalogos');
  if (!r.ok) {
    mensaje.textContent = r.datos.msg || 'No se pudieron cargar los dentistas y las sucursales.';
    return;
  }
  sucursales = r.datos.sucursales;
  const dentistas = r.datos.dentistas.map((d) => ({ valor: d._id, texto: d.nombre }));
  const opcionesSucursal = sucursales.map((s) => ({ valor: s._id, texto: s.nombre }));

  llenarSelect(form.elements.dentistaId, dentistas, '— Elige un dentista —');
  llenarSelect(form.elements.sucursalId, opcionesSucursal, '— Elige una sucursal —');
  llenarSelect(formFiltro.elements.dentistaId, dentistas, 'Todos los dentistas');
  llenarSelect(formFiltro.elements.sucursalId, opcionesSucursal, 'Todas las sucursales');

  if (!dentistas.length) {
    mensajeForm.textContent = 'No hay dentistas activos. El propietario debe marcar al menos un usuario como dentista.';
  } else if (!sucursales.length) {
    mensajeForm.textContent = 'No hay sucursales activas. El propietario debe registrar al menos una.';
  }
}

// Busca pacientes activos para el select (máximo 20 resultados)
async function buscarPacientes(seleccionado) {
  const params = new URLSearchParams({ activo: 'true', limite: 20 });
  const texto = buscarPaciente.value.trim();
  if (texto) params.set('buscar', texto);
  try {
    const r = await api('/api/pacientes?' + params.toString());
    if (!r.ok) {
      mensajeForm.textContent = r.datos.msg || 'No se pudieron buscar los pacientes.';
      return;
    }
    const opciones = r.datos.datos.map((p) => ({ valor: p._id, texto: textoPaciente(p) }));
    llenarSelect(form.elements.pacienteId, opciones, opciones.length ? '— Elige un paciente —' : '— Sin resultados —');
    if (seleccionado) asegurarOpcion(form.elements.pacienteId, seleccionado.valor, seleccionado.texto);
    else if (opciones.length === 1) form.elements.pacienteId.value = opciones[0].valor;
  } catch (error) {
    mensajeForm.textContent = 'No se pudo conectar con el servidor. Intenta de nuevo.';
  }
}

// Muestra el horario de la sucursal elegida y limita las horas a ese horario
function mostrarHorario() {
  const s = sucursales.find((x) => x._id === form.elements.sucursalId.value);
  horarioSucursal.textContent = s ? 'Horario: ' + s.horaApertura + ' a ' + s.horaCierre : '';
  for (const nombre of ['horaInicio', 'horaFin']) {
    form.elements[nombre].min = s ? s.horaApertura : '';
    form.elements[nombre].max = s ? s.horaCierre : '';
  }
}

// Al poner la hora de inicio, si la de fin está vacía se propone media hora después
function proponerHoraFin() {
  const inicio = form.elements.horaInicio.value;
  if (!inicio || form.elements.horaFin.value) return;
  const [h, m] = inicio.split(':').map(Number);
  const total = h * 60 + m + 30;
  if (total >= 24 * 60) return;
  form.elements.horaFin.value = String(Math.floor(total / 60)).padStart(2, '0') + ':' + String(total % 60).padStart(2, '0');
}

// Una cita atendida, cancelada o "no asistió" solo permite cambiar estado y notas
function bloquearAgenda(bloquear) {
  for (const nombre of CAMPOS_AGENDA) form.elements[nombre].disabled = bloquear;
  buscarPaciente.disabled = bloquear;
  btnBuscarPaciente.disabled = bloquear;
}

function limpiarFormulario() {
  form.reset();
  idEditando = null;
  tituloForm.textContent = 'Nueva cita';
  btnGuardar.textContent = 'Agendar cita';
  btnCancelar.hidden = true;
  campoEstado.hidden = true;
  bloquearAgenda(false);
  form.elements.fecha.min = hoy(); // no se agenda en el pasado
  mensajeForm.textContent = '';
  mostrarHorario();
}

function editar(c) {
  const f = form.elements;
  idEditando = c._id;

  if (c.pacienteId) asegurarOpcion(f.pacienteId, c.pacienteId._id, textoPaciente(c.pacienteId));
  if (c.dentistaId) asegurarOpcion(f.dentistaId, c.dentistaId._id, c.dentistaId.nombre + ' (inactivo)');
  if (c.sucursalId) asegurarOpcion(f.sucursalId, c.sucursalId._id, c.sucursalId.nombre + ' (inactiva)');
  f.fecha.min = ''; // la cita puede ser de un día que ya pasó
  f.fecha.value = c.fecha.slice(0, 10);
  f.horaInicio.value = c.horaInicio;
  f.horaFin.value = c.horaFin;
  f.motivo.value = c.motivo;
  f.notas.value = c.notas || '';
  f.estado.value = c.estado;

  const cerrada = CERRADOS.includes(c.estado);
  bloquearAgenda(cerrada);
  campoEstado.hidden = false;
  tituloForm.textContent = 'Editar cita';
  btnGuardar.textContent = 'Guardar cambios';
  btnCancelar.hidden = false;
  mensajeForm.textContent = cerrada
    ? 'Esta cita está ' + ESTADOS[c.estado].toLowerCase() + ': solo puedes cambiar el estado o las notas.'
    : '';
  mostrarHorario();
  form.scrollIntoView();
}

function crearBoton(texto, alHacerClic) {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = texto;
  b.addEventListener('click', alHacerClic);
  return b;
}

const nombrePaciente = (c) => (c.pacienteId ? c.pacienteId.apellidos + ', ' + c.pacienteId.nombre : '—');

async function cambiarEstado(c, estado) {
  mensaje.textContent = '';
  if (estado === 'cancelada'
      && !confirm('¿Cancelar la cita de ' + nombrePaciente(c) + ' del ' + formatoFecha(c.fecha) + ' a las ' + c.horaInicio + '?')) return;
  try {
    const r = estado === 'cancelada'
      ? await api('/api/citas/' + c._id, 'DELETE')
      : await api('/api/citas/' + c._id, 'PUT', { estado });
    if (!r.ok) {
      mensaje.textContent = r.datos.msg || 'No se pudo cambiar el estado.';
      return;
    }
    if (idEditando === c._id) limpiarFormulario();
    await cargarCitas();
    mensaje.textContent = 'Cita marcada como ' + ESTADOS[estado].toLowerCase() + '.';
  } catch (error) {
    mensaje.textContent = 'No se pudo conectar con el servidor. Intenta de nuevo.';
  }
}

function crearFila(c) {
  const tr = document.createElement('tr');
  const valores = [
    formatoFecha(c.fecha),
    c.horaInicio + ' – ' + c.horaFin,
    nombrePaciente(c),
    c.dentistaId ? c.dentistaId.nombre : '—',
    c.sucursalId ? c.sucursalId.nombre : '—',
    c.motivo,
    ESTADOS[c.estado] || c.estado
  ];
  for (const valor of valores) {
    const td = document.createElement('td');
    td.textContent = valor; // texto, nunca HTML
    tr.appendChild(td);
  }

  const tdAcciones = document.createElement('td');
  tdAcciones.appendChild(crearBoton('Editar', () => editar(c)));
  if (c.estado === 'programada') tdAcciones.appendChild(crearBoton('Confirmar', () => cambiarEstado(c, 'confirmada')));
  if (!CERRADOS.includes(c.estado)) {
    tdAcciones.appendChild(crearBoton('Atendida', () => cambiarEstado(c, 'atendida')));
    tdAcciones.appendChild(crearBoton('No asistió', () => cambiarEstado(c, 'no_asistio')));
    tdAcciones.appendChild(crearBoton('Cancelar', () => cambiarEstado(c, 'cancelada')));
  }
  tr.appendChild(tdAcciones);
  return tr;
}

// Parámetros de fecha que comparten la lista y el resumen
function parametrosFecha() {
  const params = new URLSearchParams();
  if (formFiltro.elements.desde.value) params.set('desde', formFiltro.elements.desde.value);
  if (formFiltro.elements.hasta.value) params.set('hasta', formFiltro.elements.hasta.value);
  return params;
}

function mostrarResumen(r) {
  if (!r.ok) {
    resumen.textContent = '';
    resumenDentistas.textContent = '';
    return;
  }
  const { total, porEstado, porDentista } = r.datos;
  const partes = Object.entries(porEstado)
    .filter(([, n]) => n > 0)
    .map(([estado, n]) => ESTADOS[estado] + ': ' + n);
  resumen.textContent = 'En el periodo: ' + total + ' citas' + (partes.length ? ' (' + partes.join(', ') + ')' : '');
  resumenDentistas.textContent = porDentista.length
    ? 'Por dentista: ' + porDentista.map((d) => d.nombre + ' ' + d.total + ' (' + d.atendidas + ' atendidas)').join(', ')
    : '';
}

async function cargarCitas() {
  mensaje.textContent = 'Cargando...';
  try {
    const params = parametrosFecha();
    params.set('pagina', pagina);
    params.set('limite', LIMITE);
    for (const nombre of ['dentistaId', 'sucursalId', 'estado']) {
      if (formFiltro.elements[nombre].value) params.set(nombre, formFiltro.elements[nombre].value);
    }

    const [r, rResumen] = await Promise.all([
      api('/api/citas?' + params.toString()),
      api('/api/citas/resumen?' + parametrosFecha().toString())
    ]);
    mostrarResumen(rResumen);
    if (!r.ok) {
      mensaje.textContent = r.datos.msg || 'No se pudieron cargar las citas.';
      return;
    }

    const { datos, total, paginas } = r.datos;
    // Si la página quedó vacía, se regresa a la última que tenga datos
    if (!datos.length && pagina > 1 && paginas > 0) {
      pagina = paginas;
      return cargarCitas();
    }

    tabla.innerHTML = '';
    for (const cita of datos) tabla.appendChild(crearFila(cita));
    mensaje.textContent = total ? '' : 'No hay citas que coincidan.';
    infoPagina.textContent = total ? 'Página ' + pagina + ' de ' + paginas + ' (' + total + ' citas)' : '';
    btnAnterior.disabled = pagina <= 1;
    btnSiguiente.disabled = pagina >= paginas;
  } catch (error) {
    mensaje.textContent = 'No se pudo conectar con el servidor. Intenta de nuevo.';
  }
}

form.addEventListener('submit', async (evento) => {
  evento.preventDefault();
  mensajeForm.textContent = '';

  const f = form.elements;
  const datos = {
    pacienteId: f.pacienteId.value,
    dentistaId: f.dentistaId.value,
    sucursalId: f.sucursalId.value,
    fecha: f.fecha.value,
    horaInicio: f.horaInicio.value,
    horaFin: f.horaFin.value,
    motivo: f.motivo.value.trim(),
    notas: f.notas.value.trim() // vacío = sin notas
  };
  if (idEditando) datos.estado = f.estado.value;

  btnGuardar.disabled = true; // evita doble clic y citas duplicadas
  try {
    const r = idEditando
      ? await api('/api/citas/' + idEditando, 'PUT', datos)
      : await api('/api/citas', 'POST', datos);

    if (!r.ok) {
      mensajeForm.textContent = r.datos.msg || 'No se pudo guardar.';
      return;
    }

    limpiarFormulario();
    mensajeForm.textContent = 'Cita guardada correctamente.';
    await cargarCitas();
  } catch (error) {
    mensajeForm.textContent = 'No se pudo conectar con el servidor. Intenta de nuevo.';
  } finally {
    btnGuardar.disabled = false;
  }
});

// Enter en la búsqueda de paciente busca, no envía el formulario de la cita
buscarPaciente.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    buscarPacientes();
  }
});
btnBuscarPaciente.addEventListener('click', () => buscarPacientes());
form.elements.sucursalId.addEventListener('change', mostrarHorario);
form.elements.horaInicio.addEventListener('change', proponerHoraFin);

formFiltro.addEventListener('submit', (evento) => {
  evento.preventDefault();
  pagina = 1;
  cargarCitas();
});
for (const nombre of ['dentistaId', 'sucursalId', 'estado']) {
  formFiltro.elements[nombre].addEventListener('change', () => {
    pagina = 1;
    cargarCitas();
  });
}

btnAnterior.addEventListener('click', () => { if (pagina > 1) { pagina--; cargarCitas(); } });
btnSiguiente.addEventListener('click', () => { pagina++; cargarCitas(); });
btnCancelar.addEventListener('click', limpiarFormulario);

async function iniciar() {
  formFiltro.elements.desde.value = hoy(); // por defecto: de hoy en adelante
  form.elements.fecha.min = hoy();
  try {
    await cargarCatalogos();
  } catch (error) {
    mensaje.textContent = 'No se pudo conectar con el servidor. Intenta de nuevo.';
  }
  buscarPacientes();
  cargarCitas();
}

if (puedeUsar) iniciar();
