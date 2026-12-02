const sesion = validarAcceso();
const puedeUsar = sesion && ['propietario', 'personal'].includes(sesion.usuario.rol);
if (sesion && !puedeUsar) window.location.replace('principal.html');

const ESTADOS = {
  pendiente: 'Pendiente', confirmada: 'Confirmada', atendida: 'Atendida',
  cancelada: 'Cancelada', noAsistio: 'No asistió'
};
const ZONA_POR_DEFECTO = 'America/Mexico_City';

const tabla = document.getElementById('tabla');
const mensaje = document.getElementById('mensaje');
const resumen = document.getElementById('resumen');
const resumenDentistas = document.getElementById('resumenDentistas');
const form = document.getElementById('formCita');
const formFiltro = document.getElementById('formFiltro');
const mensajeForm = document.getElementById('mensajeForm');
const tituloForm = document.getElementById('tituloForm');
const horarioSucursal = document.getElementById('horarioSucursal');
const buscarPaciente = document.getElementById('buscarPaciente');
const btnBuscarPaciente = document.getElementById('btnBuscarPaciente');
const btnGuardar = document.getElementById('btnGuardar');
const btnCancelar = document.getElementById('btnCancelar');

let idEditando = null;      // null = agendando; con valor = editando esa cita
let original = null;        // la cita tal como estaba al empezar a editarla
let sucursales = [];        // se guardan para mostrar su horario
let ultimaPeticionCitas = 0;     // para ignorar respuestas viejas que llegan tarde
let ultimaPeticionHorarios = 0;

// ---------- Fechas y horas ----------

const aTexto = (fecha) => fecha.toLocaleDateString('en-CA'); // AAAA-MM-DD, según el navegador
const hoy = () => aTexto(new Date());
function enDias(n) {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return aTexto(d);
}

// La cita se guarda en hora universal: se muestra en la hora de su sucursal
const zonaDe = (c) => (c.sucursalId && c.sucursalId.zonaHoraria) || ZONA_POR_DEFECTO;
const fechaLocal = (c) => new Date(c.inicio).toLocaleDateString('en-CA', { timeZone: zonaDe(c) }); // AAAA-MM-DD
const horaLocal = (iso, zona) => new Date(iso).toLocaleTimeString('en-GB', { timeZone: zona, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

function formatoFecha(texto) {
  const [a, m, d] = texto.split('-');
  return d + '/' + m + '/' + a;
}

function formatoDuracion(min) {
  if (min < 60) return min + ' min';
  const h = Math.floor(min / 60);
  return h + ' h' + (min % 60 ? ' ' + (min % 60) + ' min' : '');
}

const textoPaciente = (p) => p.apellidos + ', ' + p.nombre + ' — ' + p.telefono;
const nombrePaciente = (c) => (c.pacienteId ? c.pacienteId.apellidos + ', ' + c.pacienteId.nombre : '—');

// ---------- Selects ----------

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
async function buscarPacientes() {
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
    if (opciones.length === 1) {
      form.elements.pacienteId.value = opciones[0].valor;
      alCambiarDatos(); // el paciente cuenta para los horarios libres
    }
  } catch (error) {
    mensajeForm.textContent = 'No se pudo conectar con el servidor. Intenta de nuevo.';
  }
}

function mostrarHorario() {
  const s = sucursales.find((x) => x._id === form.elements.sucursalId.value);
  horarioSucursal.textContent = s ? 'Horario: ' + s.horaApertura + ' a ' + s.horaCierre : '';
}

// ---------- Horarios libres ----------

// Pide al servidor los horarios libres (con las mismas reglas que al agendar) y llena el select de hora.
// horaActual: al editar, la hora que ya tiene la cita, para poder conservarla.
async function cargarHorarios(horaActual) {
  const f = form.elements;
  const numero = ++ultimaPeticionHorarios;
  const anterior = f.hora.value; // si sigue disponible, se conserva la elección

  if (!f.dentistaId.value || !f.sucursalId.value || !f.fecha.value) {
    llenarSelect(f.hora, [], '— Elige dentista, sucursal y fecha —');
    return;
  }
  llenarSelect(f.hora, [], 'Buscando horarios...');

  const params = new URLSearchParams({
    dentistaId: f.dentistaId.value,
    sucursalId: f.sucursalId.value,
    fecha: f.fecha.value,
    duracion: f.duracionMin.value
  });
  const pacienteId = idEditando ? original.pacienteId._id : f.pacienteId.value;
  if (pacienteId) params.set('pacienteId', pacienteId);
  if (idEditando) params.set('excluirCitaId', idEditando); // al editar, la cita no se estorba a sí misma

  try {
    const r = await api('/api/citas/disponibilidad?' + params.toString());
    if (numero !== ultimaPeticionHorarios) return; // llegó una respuesta vieja: se ignora
    const horarios = r.ok ? r.datos.horarios : [];
    if (!r.ok) mensajeForm.textContent = r.datos.msg || 'No se pudieron consultar los horarios.';

    llenarSelect(f.hora, horarios.map((h) => ({ valor: h, texto: h })), horarios.length ? '— Elige una hora —' : '— Sin horarios libres —');
    if (horaActual) asegurarOpcion(f.hora, horaActual, horaActual + ' (actual)');
    else if (anterior && horarios.includes(anterior)) f.hora.value = anterior;
  } catch (error) {
    if (numero === ultimaPeticionHorarios) mensajeForm.textContent = 'No se pudo conectar con el servidor. Intenta de nuevo.';
  }
}

// Cualquier cambio que afecte a los horarios libres
function alCambiarDatos() {
  mensajeForm.textContent = '';
  cargarHorarios();
}

// ---------- Formulario ----------

function bloquearPaciente(bloquear) {
  form.elements.pacienteId.disabled = bloquear;
  buscarPaciente.disabled = bloquear;
  btnBuscarPaciente.disabled = bloquear;
}

function limpiarFormulario() {
  form.reset();
  idEditando = null;
  original = null;
  tituloForm.textContent = 'Nueva cita';
  btnGuardar.textContent = 'Agendar cita';
  btnCancelar.hidden = true;
  bloquearPaciente(false);
  form.elements.fecha.min = hoy(); // no se agenda en el pasado
  form.elements.duracionMin.value = '30';
  llenarSelect(form.elements.hora, [], '— Elige dentista, sucursal y fecha —');
  mensajeForm.textContent = '';
  mostrarHorario();
}

function editar(c) {
  const f = form.elements;
  idEditando = c._id;
  original = {
    pacienteId: c.pacienteId,
    dentistaId: c.dentistaId._id,
    sucursalId: c.sucursalId._id,
    fecha: fechaLocal(c),
    hora: horaLocal(c.inicio, zonaDe(c)),
    duracionMin: c.duracionMin,
    motivo: c.motivo
  };

  asegurarOpcion(f.pacienteId, c.pacienteId._id, textoPaciente(c.pacienteId));
  asegurarOpcion(f.dentistaId, c.dentistaId._id, c.dentistaId.nombre + ' (inactivo)');
  asegurarOpcion(f.sucursalId, c.sucursalId._id, c.sucursalId.nombre + ' (inactiva)');
  f.fecha.min = ''; // la cita puede ser de un día que ya pasó
  f.fecha.value = original.fecha;
  f.duracionMin.value = String(c.duracionMin);
  f.motivo.value = c.motivo;
  bloquearPaciente(true); // una cita es de un paciente: para cambiarlo, se cancela y se agenda otra

  tituloForm.textContent = 'Editar cita';
  btnGuardar.textContent = 'Guardar cambios';
  btnCancelar.hidden = false;
  mensajeForm.textContent = '';
  mostrarHorario();
  cargarHorarios(original.hora);
  form.scrollIntoView();
}

// Al editar solo se mandan los campos que cambiaron: así cambiar el motivo de una cita no cuenta como reprogramarla
function construirCambios() {
  const f = form.elements;
  const actual = {
    dentistaId: f.dentistaId.value,
    sucursalId: f.sucursalId.value,
    fecha: f.fecha.value,
    hora: f.hora.value,
    duracionMin: Number(f.duracionMin.value),
    motivo: f.motivo.value.trim()
  };
  const cambios = {};
  if (actual.motivo !== original.motivo) cambios.motivo = actual.motivo;
  if (actual.dentistaId !== original.dentistaId) cambios.dentistaId = actual.dentistaId;
  if (actual.duracionMin !== original.duracionMin) cambios.duracionMin = actual.duracionMin;

  const cambiaSucursal = actual.sucursalId !== original.sucursalId;
  const cambiaMomento = actual.fecha !== original.fecha || actual.hora !== original.hora;
  if (cambiaSucursal) cambios.sucursalId = actual.sucursalId;
  // Al cambiar de sucursal el servidor exige la fecha y la hora nuevas
  if (cambiaSucursal || cambiaMomento) {
    cambios.fecha = actual.fecha;
    cambios.hora = actual.hora;
  }
  return cambios;
}

form.addEventListener('submit', async (evento) => {
  evento.preventDefault();
  mensajeForm.textContent = '';
  const f = form.elements;

  let r;
  btnGuardar.disabled = true; // evita doble clic y citas duplicadas
  try {
    if (idEditando) {
      const cambios = construirCambios();
      if (Object.keys(cambios).length === 0) {
        mensajeForm.textContent = 'No hay cambios que guardar.';
        return;
      }
      r = await api('/api/citas/' + idEditando, 'PUT', cambios);
    } else {
      r = await api('/api/citas', 'POST', {
        pacienteId: f.pacienteId.value,
        dentistaId: f.dentistaId.value,
        sucursalId: f.sucursalId.value,
        fecha: f.fecha.value,
        hora: f.hora.value,
        duracionMin: Number(f.duracionMin.value),
        motivo: f.motivo.value.trim()
      });
    }

    if (!r.ok) {
      mensajeForm.textContent = r.datos.msg || 'No se pudo guardar.';
      if (r.status === 409) cargarHorarios(); // alguien ocupó ese horario: se actualiza la lista de libres
      return; // el formulario conserva lo escrito para que corrija
    }

    const editaba = !!idEditando;
    limpiarFormulario();
    mensajeForm.textContent = editaba ? 'Cita actualizada.' : 'Cita agendada correctamente.';
    await cargarCitas();
  } catch (error) {
    mensajeForm.textContent = 'No se pudo conectar con el servidor. Intenta de nuevo.';
  } finally {
    btnGuardar.disabled = false;
  }
});

// ---------- Lista ----------

function crearBoton(texto, alHacerClic) {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = texto;
  b.addEventListener('click', alHacerClic);
  return b;
}

async function cambiarEstado(c, estado) {
  mensaje.textContent = '';
  const cuerpo = { estado };
  if (estado === 'cancelada') {
    const motivo = prompt('¿Por qué se cancela la cita de ' + nombrePaciente(c) + ' del ' + formatoFecha(fechaLocal(c)) +
      ' a las ' + horaLocal(c.inicio, zonaDe(c)) + '?');
    if (motivo === null) return; // canceló el aviso
    if (!motivo.trim()) {
      mensaje.textContent = 'Indica el motivo de la cancelación.';
      return;
    }
    cuerpo.motivo = motivo.trim();
  }
  try {
    const r = await api('/api/citas/' + c._id + '/estado', 'PUT', cuerpo);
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
  const zona = zonaDe(c);
  const tr = document.createElement('tr');
  const valores = [
    formatoFecha(fechaLocal(c)),
    horaLocal(c.inicio, zona) + ' – ' + horaLocal(c.fin, zona) + ' (' + formatoDuracion(c.duracionMin) + ')',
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

  // Solo se muestran los botones que pueden aplicar
  const abierta = c.estado === 'pendiente' || c.estado === 'confirmada';
  const yaEmpezo = new Date(c.inicio) <= new Date();
  const tdAcciones = document.createElement('td');
  if (abierta) tdAcciones.appendChild(crearBoton('Editar', () => editar(c)));
  if (c.estado === 'pendiente') tdAcciones.appendChild(crearBoton('Confirmar', () => cambiarEstado(c, 'confirmada')));
  if (abierta && yaEmpezo) {
    tdAcciones.appendChild(crearBoton('Atendida', () => cambiarEstado(c, 'atendida')));
    tdAcciones.appendChild(crearBoton('No asistió', () => cambiarEstado(c, 'noAsistio')));
  }
  if (abierta) tdAcciones.appendChild(crearBoton('Cancelar', () => cambiarEstado(c, 'cancelada')));
  tr.appendChild(tdAcciones);
  return tr;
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
    .map(([estado, n]) => (ESTADOS[estado] || estado) + ': ' + n);
  resumen.textContent = 'En el periodo: ' + total + ' citas' + (partes.length ? ' (' + partes.join(', ') + ')' : '');
  resumenDentistas.textContent = porDentista.length
    ? 'Por dentista: ' + porDentista.map((d) => d.nombre + ' ' + d.total + ' (' + d.atendidas + ' atendidas)').join(', ')
    : '';
}

async function cargarCitas() {
  const numero = ++ultimaPeticionCitas;
  mensaje.textContent = 'Cargando...';
  try {
    const f = formFiltro.elements;
    const rango = new URLSearchParams({ desde: f.desde.value, hasta: f.hasta.value });
    if (f.sucursalId.value) rango.set('sucursalId', f.sucursalId.value);

    const params = new URLSearchParams(rango);
    for (const nombre of ['dentistaId', 'estado']) {
      if (f[nombre].value) params.set(nombre, f[nombre].value);
    }

    const [r, rResumen] = await Promise.all([
      api('/api/citas?' + params.toString()),
      api('/api/citas/resumen?' + rango.toString()) // el resumen no se filtra por dentista ni estado: los desglosa
    ]);
    if (numero !== ultimaPeticionCitas) return; // llegó una respuesta vieja: se ignora

    mostrarResumen(rResumen);
    tabla.innerHTML = '';
    if (!r.ok) {
      mensaje.textContent = r.datos.msg || 'No se pudieron cargar las citas.';
      return;
    }
    for (const cita of r.datos.datos) tabla.appendChild(crearFila(cita));
    mensaje.textContent = r.datos.datos.length ? '' : 'No hay citas en ese periodo.';
    if (r.datos.limiteAlcanzado) mensaje.textContent = 'Se muestran las primeras 1000 citas: acota más el periodo o los filtros.';
  } catch (error) {
    if (numero === ultimaPeticionCitas) mensaje.textContent = 'No se pudo conectar con el servidor. Intenta de nuevo.';
  }
}

// ---------- Eventos ----------

// Los filtros se aplican solos al cambiar cualquier opción
formFiltro.addEventListener('change', (e) => {
  const f = formFiltro.elements;
  if (e.target.name === 'desde' && f.hasta.value && f.hasta.value < f.desde.value) f.hasta.value = f.desde.value;
  cargarCitas();
});
formFiltro.addEventListener('submit', (e) => e.preventDefault());

for (const nombre of ['pacienteId', 'dentistaId', 'fecha', 'duracionMin']) {
  form.elements[nombre].addEventListener('change', alCambiarDatos);
}
form.elements.sucursalId.addEventListener('change', () => {
  mostrarHorario();
  alCambiarDatos();
});

// Enter en la búsqueda de paciente busca, no envía el formulario de la cita
buscarPaciente.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    buscarPacientes();
  }
});
btnBuscarPaciente.addEventListener('click', buscarPacientes);
btnCancelar.addEventListener('click', limpiarFormulario);

async function iniciar() {
  const duraciones = [];
  for (let m = 15; m <= 240; m += 15) duraciones.push({ valor: String(m), texto: formatoDuracion(m) });
  llenarSelect(form.elements.duracionMin, duraciones);
  limpiarFormulario();

  formFiltro.elements.desde.value = hoy();       // por defecto: la próxima semana
  formFiltro.elements.hasta.value = enDias(6);
  try {
    await cargarCatalogos();
  } catch (error) {
    mensaje.textContent = 'No se pudo conectar con el servidor. Intenta de nuevo.';
  }
  buscarPacientes();
  cargarCitas();
}

if (puedeUsar) iniciar();