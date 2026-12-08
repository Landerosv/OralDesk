const sesion = validarAcceso();
const puedeUsar = sesion && ['propietario', 'personal'].includes(sesion.usuario.rol);
if (sesion && !puedeUsar) window.location.replace('principal.html');

const ESTADOS = {
  pendiente: 'Pendiente', confirmada: 'Confirmada', atendida: 'Atendida',
  cancelada: 'Cancelada', noAsistio: 'No asistió'
};
// Tono e ícono de la insignia de cada estado (crearInsignia en ui.js)
const INSIGNIA_ESTADO = {
  pendiente: ['alerta', 'aviso'],
  confirmada: ['info', 'ok'],
  atendida: ['ok', 'ok'],
  cancelada: ['error', 'error'],
  noAsistio: ['neutra', 'neutra']
};
const ZONA_POR_DEFECTO = 'America/Mexico_City';
const TEXTO_HORA_VACIA = '— Elige dentista, sucursal y fecha —';
const COLUMNAS = 7;

const tabla = $('tabla');
const contador = $('contador');
const resumen = $('resumen');
const form = $('formCita');
const campos = form.elements;
const formFiltro = $('formFiltro');
const dialogoCita = $('dialogoCita');
const tituloForm = $('tituloForm');
const horarioSucursal = $('horarioSucursal');
const buscarPaciente = $('buscarPaciente');
const btnBuscarPaciente = $('btnBuscarPaciente');
const btnGuardar = $('btnGuardar');
const btnCancelar = $('btnCancelar');
const btnNueva = $('btnNueva');
// Cancelar una cita
const dialogoCancelar = $('dialogoCancelar');
const formCancelar = $('formCancelar');
const inMotivoCancelar = $('inMotivoCancelar');
const btnConfirmarCancelar = $('btnConfirmarCancelar');

let idEditando = null;           // null = agendando; con valor = editando esa cita
let original = null;             // la cita tal como estaba al empezar a editarla
let sucursales = [];             // se guardan para mostrar su horario
let opcionesDentista = [];       // para rellenar el formulario cada vez que se abre
let opcionesSucursal = [];
let avisoCatalogo = '';          // "no hay dentistas / sucursales", se muestra dentro del diálogo
let sinHorarios = false;         // el servidor respondió sin horarios libres
let citaCancelando = null;       // cita que se está cancelando en el diálogo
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

const textoPaciente = (p) => p.apellidos + ' ' + p.nombre + ' — ' + p.telefono;
const nombrePaciente = (c) => (c.pacienteId ? c.pacienteId.apellidos + ' ' + c.pacienteId.nombre : '—');

// ---------- Esqueletos de carga ----------

const FILAS_ESQUELETO = 6;
const COLUMNAS_ESQUELETO = [
  { ancho: 7, lineas: 2 },                                      // Fecha y hora
  { ancho: 12, lineas: 2 },                                      // Paciente y teléfono
  { ancho: 7 },                                                 // Dentista
  { ancho: 6 },                                                 // Sucursal
  { ancho: 10 },                                                // Motivo
  { ancho: 5.5, alto: '1.5rem', extra: 'skeleton-pastilla' },   // Estado
  { circulos: 3 }                                               // Acciones (íconos)
];

function mostrarEsqueleto() {
  Esqueleto.tabla(tabla, FILAS_ESQUELETO, COLUMNAS_ESQUELETO);
  Esqueleto.texto(contador);
  esqueletoResumen();
}

// Resumen del periodo fantasma: dos textos a la izquierda y dos chips a la derecha
function esqueletoResumen() {
  const textos = document.createElement('div');
  textos.className = 'resumen-esqueleto-grupo';
  textos.append(Esqueleto.barra('8rem', '.9rem'), Esqueleto.barra('15rem', '.9rem'));

  const chips = document.createElement('div');
  chips.className = 'resumen-esqueleto-grupo';
  chips.append(
    Esqueleto.barra('6.5rem', '1.5rem', 'skeleton-pastilla'),
    Esqueleto.barra('6.5rem', '1.5rem', 'skeleton-pastilla')
  );

  const fila = document.createElement('div');
  fila.className = 'resumen-esqueleto';
  fila.setAttribute('aria-hidden', 'true');
  fila.append(textos, chips);
  resumen.replaceChildren(fila);
}

// Si la carga falla, las filas fantasma no se quedan para siempre
function mostrarErrorTabla(texto) {
  tabla.replaceChildren();
  contador.textContent = '';
  resumen.replaceChildren();
  filaVacia(tabla, COLUMNAS, texto);
}

if (puedeUsar) mostrarEsqueleto(); // desde el primer momento, antes de pedir nada al servidor

// ---------- Selects ----------

// Si la opción ya no está en la lista (por ejemplo, un dentista desactivado), se agrega para poder editar la cita
function asegurarOpcion(select, valor, texto) {
  if (!valor) return;
  if (![...select.options].some((o) => o.value === valor)) select.add(new Option(texto, valor));
  select.value = valor;
}

function llenarCatalogosForm() {
  llenarSelect(campos.dentistaId, opcionesDentista, '— Elige un dentista —');
  llenarSelect(campos.sucursalId, opcionesSucursal, '— Elige una sucursal —');
}

async function cargarCatalogos() {
  const r = await api('/api/citas/catalogos');
  if (!r.ok) {
    Aviso.mostrar(r.datos.msg || 'No se pudieron cargar los dentistas y las sucursales');
    return;
  }
  sucursales = r.datos.sucursales;
  opcionesDentista = r.datos.dentistas.map((d) => ({ valor: d._id, texto: d.nombre }));
  opcionesSucursal = sucursales.map((s) => ({ valor: s._id, texto: s.nombre }));

  llenarCatalogosForm();
  llenarSelect(formFiltro.elements.dentistaId, opcionesDentista, 'Todos los dentistas');
  llenarSelect(formFiltro.elements.sucursalId, opcionesSucursal, 'Todas las sucursales');

  if (!opcionesDentista.length) {
    avisoCatalogo = 'No hay dentistas activos ➜ El propietario debe marcar al menos un usuario como dentista';
  } else if (!sucursales.length) {
    avisoCatalogo = 'No hay sucursales activas ➜ El propietario debe registrar al menos una';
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
      Aviso.mostrar(r.datos.msg || 'No se pudieron buscar los pacientes');
      return;
    }
    const opciones = r.datos.datos.map((p) => ({ valor: p._id, texto: textoPaciente(p) }));
    llenarSelect(campos.pacienteId, opciones, opciones.length ? '— Elige un paciente —' : '— Sin resultados —');
    if (opciones.length === 1) {
      campos.pacienteId.value = opciones[0].valor;
      cargarHorarios(); // el paciente cuenta para los horarios libres
    }
  } catch (error) {
    Aviso.mostrar(ERROR_RED);
  }
}

function mostrarHorario() {
  const s = sucursales.find((x) => x._id === campos.sucursalId.value);
  horarioSucursal.textContent = s ? 'Horario: ' + s.horaApertura + ' a ' + s.horaCierre : '';
}

// ---------- Horarios libres ----------

// Pide al servidor los horarios libres (con las mismas reglas que al agendar) y llena el select de hora.
// horaActual: al editar, la hora que ya tiene la cita, para poder conservarla.
async function cargarHorarios(horaActual) {
  const f = campos;
  const numero = ++ultimaPeticionHorarios;
  const anterior = f.hora.value; // si sigue disponible, se conserva la elección
  sinHorarios = false;

  if (!f.dentistaId.value || !f.sucursalId.value || !f.fecha.value) {
    llenarSelect(f.hora, [], TEXTO_HORA_VACIA);
    if (horaActual) asegurarOpcion(f.hora, horaActual, horaActual + ' (actual)');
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
    if (!r.ok) Aviso.mostrar(r.datos.msg || 'No se pudieron consultar los horarios');
    sinHorarios = r.ok && !horarios.length;

    llenarSelect(f.hora, horarios.map((h) => ({ valor: h, texto: h })), horarios.length ? '— Elige una hora —' : '— Sin horarios libres —');
    if (horaActual) asegurarOpcion(f.hora, horaActual, horaActual + ' (actual)');
    else if (anterior && horarios.includes(anterior)) f.hora.value = anterior;
  } catch (error) {
    if (numero === ultimaPeticionHorarios) {
      llenarSelect(f.hora, [], TEXTO_HORA_VACIA);
      Aviso.mostrar(ERROR_RED);
    }
  }
}

// ---------- Validación con globos (ui.js) ----------
const hayValor = (c) => c.value !== '';

const MAX_MOTIVO = 200;
const motivoValido = (c) => {
  const valor = c.value.trim();
  return valor !== '' && valor.length <= MAX_MOTIVO && tieneLetra(valor);
};

const textoMotivo = (c) => {
  const valor = c.value.trim();
  if (valor === '') return 'Escribe el motivo de la cita';
  if (valor.length > MAX_MOTIVO) return 'El motivo puede tener hasta ' + MAX_MOTIVO + ' caracteres';
  return 'El motivo debe contener al menos una letra';
};

const fechaValida = (c) => c.value !== '' && (idEditando !== null || c.value >= hoy());
const textoFechaCita = (c) => (c.value === '' ? 'Elige la fecha de la cita' : 'La fecha no puede ser anterior a hoy');
const textoHora = () => (sinHorarios
  ? 'No hay horarios libres: cambia la fecha, la duración o el dentista'
  : 'Elige una hora libre');

// Se revisan en el orden en que aparecen los campos
const REGLAS = [
  { campo: campos.pacienteId, valido: hayValor, texto: 'Elige un paciente (usa la búsqueda si no aparece)' },
  { campo: campos.dentistaId, valido: hayValor, texto: 'Elige un dentista' },
  { campo: campos.sucursalId, valido: hayValor, texto: 'Elige una sucursal' },
  { campo: campos.fecha, valido: fechaValida, texto: textoFechaCita },
  { campo: campos.hora, valido: hayValor, texto: textoHora },
  { campo: campos.motivo, valido: motivoValido, texto: textoMotivo }
];

const reglaMotivoCancelar = {
  campo: inMotivoCancelar,
  valido: (c) => c.value.trim() !== '' && tieneLetra(c.value),
  texto: (c) => (c.value.trim() === '' ? 'Indica el motivo de la cancelación' : 'El motivo debe contener al menos una letra')
};

for (const regla of REGLAS) Globos.vincular(regla.campo, { valido: regla.valido, texto: regla.texto });
Globos.vincular(inMotivoCancelar, { valido: reglaMotivoCancelar.valido, texto: reglaMotivoCancelar.texto });

function ocultarGlobos() {
  for (const regla of REGLAS) Globos.ocultar(regla.campo);
}

// ---------- Diálogo de agendar / editar ----------

function bloquearPaciente(bloquear) {
  campos.pacienteId.disabled = bloquear;
  buscarPaciente.disabled = bloquear;
  btnBuscarPaciente.disabled = bloquear;
}

// Sin argumento abre el formulario vacío (agendar); con una cita la abre con sus datos (editar)
function abrirFormulario(c = null) {
  form.reset();
  ocultarGlobos();
  buscarPaciente.value = '';
  llenarCatalogosForm(); // quita opciones de dentistas o sucursales inactivos que se agregaron al editar
  campos.duracionMin.value = '30';
  $('textoAvisoForm').textContent = avisoCatalogo;
  $('avisoForm').hidden = !avisoCatalogo;

  if (!c) {
    idEditando = null;
    original = null;
    tituloForm.textContent = 'Nueva cita';
    btnGuardar.textContent = 'Agendar cita';
    btnCancelar.textContent = 'Cancelar registro';
    bloquearPaciente(false);
    campos.fecha.min = hoy(); // no se agenda en el pasado
    llenarSelect(campos.hora, [], TEXTO_HORA_VACIA);
    mostrarHorario();
    buscarPacientes();
    dialogoCita.showModal();
    Globos.enfocar(buscarPaciente);
    return;
  }

  const f = campos;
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
  btnCancelar.textContent = 'Cancelar edición';
  mostrarHorario();
  cargarHorarios(original.hora);
  dialogoCita.showModal();
  Globos.enfocar(f.motivo);
}

// Se cierre como se cierre (cancelar, Esc o guardado), se limpia el estado
dialogoCita.addEventListener('close', () => {
  idEditando = null;
  original = null;
  ocultarGlobos();
});

btnNueva.addEventListener('click', () => abrirFormulario());
btnCancelar.addEventListener('click', () => dialogoCita.close());

// Al editar solo se mandan los campos que cambiaron: así cambiar el motivo de una cita no cuenta como reprogramarla
function construirCambios() {
  const f = campos;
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
  if (!Globos.validar(REGLAS)) return;
  const f = campos;

  let cuerpo = null;
  if (idEditando) {
    cuerpo = construirCambios();
    if (Object.keys(cuerpo).length === 0) {
      Aviso.mostrar('No hay cambios que guardar');
      return;
    }
  }

  const editaba = !!idEditando;
  btnGuardar.disabled = true; // evita doble clic y citas duplicadas
  Aviso.cargando('Guardando…');
  try {
    const r = editaba
      ? await api('/api/citas/' + idEditando, 'PUT', cuerpo)
      : await api('/api/citas', 'POST', {
        pacienteId: f.pacienteId.value,
        dentistaId: f.dentistaId.value,
        sucursalId: f.sucursalId.value,
        fecha: f.fecha.value,
        hora: f.hora.value,
        duracionMin: Number(f.duracionMin.value),
        motivo: f.motivo.value.trim()
      });

    if (!r.ok) {
      Aviso.mostrar(r.datos.msg || 'No se pudo guardar'); // el diálogo sigue abierto para corregir
      if (r.status === 409) cargarHorarios(); // alguien ocupó ese horario: se actualiza la lista de libres
      return;
    }

    dialogoCita.close();
    Aviso.mostrar(editaba ? 'Cita actualizada' : 'Cita agendada correctamente');
    cargarCitas(true); // la lista se actualiza sin parpadear
  } catch (error) {
    Aviso.mostrar(ERROR_RED);
  } finally {
    btnGuardar.disabled = false;
  }
});

// ---------- Cancelar una cita ----------

function abrirCancelar(c) {
  citaCancelando = c;
  formCancelar.reset();
  Globos.ocultar(inMotivoCancelar);
  $('cancelarDe').textContent = nombrePaciente(c) + ' · ' + formatoFecha(fechaLocal(c)) + ' a las ' + horaLocal(c.inicio, zonaDe(c));
  dialogoCancelar.showModal();
  Globos.enfocar(inMotivoCancelar);
}

dialogoCancelar.addEventListener('close', () => {
  citaCancelando = null;
  Globos.ocultar(inMotivoCancelar);
});
$('btnVolverCancelar').addEventListener('click', () => dialogoCancelar.close());

formCancelar.addEventListener('submit', async (evento) => {
  evento.preventDefault();
  if (!citaCancelando) return;
  if (!Globos.validar([reglaMotivoCancelar])) return;

  btnConfirmarCancelar.disabled = true;
  const cambiado = await cambiarEstado(citaCancelando, 'cancelada', inMotivoCancelar.value.trim());
  btnConfirmarCancelar.disabled = false;
  if (cambiado) dialogoCancelar.close();
});

// ---------- Lista ----------

// Devuelve true si el estado cambió
async function cambiarEstado(c, estado, motivo) {
  const cuerpo = { estado };
  if (motivo) cuerpo.motivo = motivo;
  Aviso.cargando('Actualizando…');
  try {
    const r = await api('/api/citas/' + c._id + '/estado', 'PUT', cuerpo);
    if (!r.ok) {
      Aviso.mostrar(r.datos.msg || 'No se pudo cambiar el estado');
      return false;
    }
    if (idEditando === c._id) dialogoCita.close();
    Aviso.mostrar('Cita marcada como ' + ESTADOS[estado].toLowerCase());
    cargarCitas(true);
    return true;
  } catch (error) {
    Aviso.mostrar(ERROR_RED);
    return false;
  }
}

function insigniaEstado(estado) {
  const [tono, icono] = INSIGNIA_ESTADO[estado] || ['neutra', 'neutra'];
  return crearInsignia(ESTADOS[estado] || estado, tono, icono);
}

// Motivo con el que se canceló la cita (el servidor lo guarda en cita.motivoCancelacion)
const motivoCancelacionDe = (c) => c.motivoCancelacion || '';

// Motivo de la consulta y, si la cita se canceló, " - Cancelada por: ..."
function celdaMotivo(c) {
  let texto = c.motivo || '—';
  const cancelacion = c.estado === 'cancelada' ? motivoCancelacionDe(c) : '';
  if (cancelacion) texto += ' - Cancelada por: ' + cancelacion;
  const span = document.createElement('span');
  span.className = 'motivo-celda';
  span.textContent = texto;
  if (texto.length > 80) span.dataset.tip = texto;
  return span;
}

function crearFila(c) {
  const zona = zonaDe(c);
  const tr = document.createElement('tr');

  const hora = horaLocal(c.inicio, zona) + ' – ' + horaLocal(c.fin, zona) + ' · ' + formatoDuracion(c.duracionMin);
  crearCelda(tr, dosLineas(formatoFecha(fechaLocal(c)), hora), 'sin-corte');
  crearCelda(tr, dosLineas(nombrePaciente(c), c.pacienteId && c.pacienteId.telefono));
  crearCelda(tr, c.dentistaId ? c.dentistaId.nombre : '—');
  crearCelda(tr, c.sucursalId ? c.sucursalId.nombre : '—');
  crearCelda(tr, celdaMotivo(c));
  crearCelda(tr, insigniaEstado(c.estado));

  // Solo se muestran los botones que pueden aplicar
  const abierta = c.estado === 'pendiente' || c.estado === 'confirmada';
  const yaEmpezo = new Date(c.inicio) <= new Date();
  const acciones = document.createElement('div');
  acciones.className = 'acciones';
  const de = 'cita de ' + nombrePaciente(c);
  const boton = (icono, accion, fn) => acciones.appendChild(crearBotonIcono(icono, accion, de, fn));
  if (abierta) boton('editar', 'Editar', () => abrirFormulario(c));
  if (c.estado === 'pendiente') boton('confirmar', 'Confirmar', () => cambiarEstado(c, 'confirmada'));
  if (abierta && yaEmpezo) {
    boton('atendida', 'Marcar como atendida', () => cambiarEstado(c, 'atendida'));
    boton('noAsistio', 'Marcar como no asistió', () => cambiarEstado(c, 'noAsistio'));
  }
  if (abierta) boton('cancelar', 'Cancelar', () => abrirCancelar(c));
  crearCelda(tr, acciones);
  return tr;
}

function mostrarResumen(r) {
  resumen.replaceChildren();
  if (!r || !r.ok) return;

  const { total, porEstado, porDentista } = r.datos;

  // Izquierda: totales en una sola línea
  const texto = document.createElement('p');
  texto.className = 'resumen-texto';
  const totalTexto = document.createElement('b');
  totalTexto.textContent = 'En el periodo: ' + total + (total === 1 ? ' cita' : ' citas');
  texto.appendChild(totalTexto);
  if (porDentista.length) {
    const dentistas = document.createElement('span');
    dentistas.textContent = 'Por dentista: ' + porDentista.map((d) => d.nombre + ' ' + d.total + ' (' + d.atendidas + ' atendidas)').join(', ');
    texto.append(dentistas);
  }
  resumen.appendChild(texto);

  // Derecha: un chip por estado
  const chips = document.createElement('div');
  chips.className = 'resumen-chips';
  for (const estado of Object.keys(ESTADOS)) {
    const n = porEstado[estado];
    if (!n) continue;
    const [tono, icono] = INSIGNIA_ESTADO[estado];
    chips.appendChild(crearInsignia(ESTADOS[estado] + ': ' + n, tono, icono));
  }
  resumen.appendChild(chips);
}

// silencioso = true: refresca sin mostrar las filas fantasma (por ejemplo, tras guardar)
async function cargarCitas(silencioso = false) {
  const f = formFiltro.elements;
  if (!f.desde.value || !f.hasta.value) return; // sin periodo no hay qué pedir
  const numero = ++ultimaPeticionCitas;
  if (!silencioso) mostrarEsqueleto();

  try {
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

    if (!r.ok) {
      Aviso.mostrar(r.datos.msg || 'No se pudieron cargar las citas');
      if (!silencioso) mostrarErrorTabla('No se pudieron cargar las citas');
      return;
    }

    mostrarResumen(rResumen);
    const citas = r.datos.datos;
    tabla.replaceChildren(); // aquí desaparecen las filas fantasma
    for (const cita of citas) tabla.appendChild(crearFila(cita));
    if (!citas.length) filaVacia(tabla, COLUMNAS, 'No hay citas en ese periodo');
    contador.textContent = citas.length ? citas.length + (citas.length === 1 ? ' cita' : ' citas') : '';
    if (r.datos.limiteAlcanzado) Aviso.mostrar('Se muestran las primeras 1000 citas: acota más el periodo o los filtros');
  } catch (error) {
    if (numero !== ultimaPeticionCitas) return;
    Aviso.mostrar(ERROR_RED);
    if (!silencioso) mostrarErrorTabla('No se pudieron cargar las citas');
  }
}

// ---------- Eventos ----------

// Los filtros se aplican solos al cambiar cualquier opción
formFiltro.addEventListener('change', (e) => {
  const f = formFiltro.elements;
  if (e.target.name === 'desde' && f.hasta.value && f.hasta.value < f.desde.value) f.hasta.value = f.desde.value;
  if (f.hasta.value && f.desde.value && f.hasta.value < f.desde.value) {
    Globos.mostrar(f.hasta, 'La fecha final debe ser igual o posterior a la inicial');
    return;
  }
  if (!f.desde.value || !f.hasta.value) {
    Globos.mostrar(!f.desde.value ? f.desde : f.hasta, 'Elige el periodo completo');
    return;
  }
  Globos.ocultar(f.desde);
  Globos.ocultar(f.hasta);
  cargarCitas();
});
formFiltro.addEventListener('submit', (e) => e.preventDefault());
for (const nombre of ['desde', 'hasta']) {
  formFiltro.elements[nombre].addEventListener('blur', () => Globos.ocultar(formFiltro.elements[nombre]));
}

for (const nombre of ['pacienteId', 'dentistaId', 'fecha', 'duracionMin']) {
  campos[nombre].addEventListener('change', () => cargarHorarios());
}
campos.sucursalId.addEventListener('change', () => {
  mostrarHorario();
  cargarHorarios();
});

// Enter en la búsqueda de paciente busca, no envía el formulario de la cita
buscarPaciente.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    buscarPacientes();
  }
});
btnBuscarPaciente.addEventListener('click', buscarPacientes);

async function iniciar() {
  const duraciones = [];
  for (let m = 15; m <= 240; m += 15) duraciones.push({ valor: String(m), texto: formatoDuracion(m) });
  llenarSelect(campos.duracionMin, duraciones);
  campos.duracionMin.value = '30';
  llenarSelect(campos.hora, [], TEXTO_HORA_VACIA);

  formFiltro.elements.desde.value = hoy();       // por defecto: la próxima semana
  formFiltro.elements.hasta.value = enDias(6);
  try {
    await cargarCatalogos();
  } catch (error) {
    Aviso.mostrar(ERROR_RED);
  }
  cargarCitas();
}

if (puedeUsar) {
  iniciarEncabezado(sesion);
  iniciar();
}
