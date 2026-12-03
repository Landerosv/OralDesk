const sesion = validarAcceso();
// Solo el propietario y los dentistas entran; el servidor lo vuelve a comprobar en cada petición
const puedeUsar = sesion && (sesion.usuario.rol === 'propietario' || sesion.usuario.esDentista === true);
if (sesion && !puedeUsar) window.location.replace('principal.html');

const idPaciente = new URLSearchParams(window.location.search).get('id');
if (sesion && puedeUsar && !/^[0-9a-fA-F]{24}$/.test(idPaciente || '')) window.location.replace('pacientes.html');

const ESTADOS = {
  sano: 'Sano',
  caries: 'Caries',
  obturado: 'Obturado',
  endodoncia: 'Endodoncia',
  corona: 'Corona',
  puente: 'Puente',
  implante: 'Implante',
  ausente: 'Ausente',
  fractura: 'Fractura',
  extraccion_indicada: 'Extracción indicada'
};

// Disposición del odontograma, como lo ve el dentista de frente al paciente
const ARCADAS = [
  { titulo: 'Dentición permanente', filas: [[18, 17, 16, 15, 14, 13, 12, 11, 21, 22, 23, 24, 25, 26, 27, 28], [48, 47, 46, 45, 44, 43, 42, 41, 31, 32, 33, 34, 35, 36, 37, 38]] },
  { titulo: 'Dentición temporal', filas: [[55, 54, 53, 52, 51, 61, 62, 63, 64, 65], [85, 84, 83, 82, 81, 71, 72, 73, 74, 75]] }
];

const $ = (id) => document.getElementById(id);
const mensaje = $('mensaje');
const formAntecedentes = $('formAntecedentes');
const formPieza = $('formPieza');
const formConsulta = $('formConsulta');
const LIMITE = 10; // consultas por página

let piezas = new Map(); // número de pieza -> { estado, notas }
let piezaElegida = null;
let pagina = 1;
let sucursales = []; // para mostrar las horas en la zona de cada sucursal

// ---------- Utilidades ----------
function mostrarError(elemento, r, textoPorDefecto) {
  elemento.textContent = (r && r.datos && r.datos.msg) || textoPorDefecto;
}

function crearBoton(texto, accion, tipo = 'button') {
  const b = document.createElement('button');
  b.type = tipo;
  b.textContent = texto;
  b.addEventListener('click', accion);
  return b;
}

function formatoFecha(iso, zona) {
  try {
    return new Date(iso).toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short', timeZone: zona || undefined });
  } catch (e) {
    return new Date(iso).toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' });
  }
}

const lineas = (texto) => texto.split('\n').map((l) => l.trim()).filter(Boolean);

// ---------- Historial médico ----------
function agregarCampoAdicional(campo = '', valor = '') {
  const fila = document.createElement('p');
  const nombre = document.createElement('input');
  nombre.placeholder = 'Dato (ej. Fuma)';
  nombre.maxLength = 40;
  nombre.value = campo;
  nombre.className = 'adicional-campo';
  const contenido = document.createElement('input');
  contenido.placeholder = 'Valor';
  contenido.maxLength = 200;
  contenido.size = 35;
  contenido.value = valor;
  contenido.className = 'adicional-valor';
  fila.append(nombre, ' ', contenido, ' ', crearBoton('Quitar', () => fila.remove()));
  $('adicionales').appendChild(fila);
}

function llenarAntecedentes(a) {
  const c = formAntecedentes.elements;
  c.alergias.value = a.alergias.join('\n');
  c.padecimientos.value = a.padecimientos.join('\n');
  c.medicamentos.value = a.medicamentos.join('\n');
  c.notas.value = a.notas || '';
  $('adicionales').innerHTML = '';
  for (const item of a.adicionales) agregarCampoAdicional(item.campo, item.valor);
}

formAntecedentes.addEventListener('submit', async (e) => {
  e.preventDefault();
  const c = formAntecedentes.elements;
  const adicionales = [...document.querySelectorAll('#adicionales p')]
    .map((p) => ({ campo: p.querySelector('.adicional-campo').value, valor: p.querySelector('.adicional-valor').value }))
    .filter((x) => x.campo.trim() || x.valor.trim()); // las filas totalmente vacías se ignoran
  const salida = $('mensajeAntecedentes');
  salida.textContent = 'Guardando...';
  $('btnGuardarAntecedentes').disabled = true;
  try {
    const r = await api('/api/expedientes/' + idPaciente + '/antecedentes', 'PUT', {
      alergias: lineas(c.alergias.value),
      padecimientos: lineas(c.padecimientos.value),
      medicamentos: lineas(c.medicamentos.value),
      notas: c.notas.value,
      adicionales
    });
    if (!r.ok) return mostrarError(salida, r, 'No se pudo guardar el historial médico.');
    salida.textContent = 'Historial médico guardado.';
    pintarExpediente(r.datos);
  } catch (error) {
    salida.textContent = 'No se pudo conectar con el servidor. Intenta de nuevo.';
  } finally {
    $('btnGuardarAntecedentes').disabled = false;
  }
});
$('btnAgregarCampo').addEventListener('click', () => {
  if (document.querySelectorAll('#adicionales p').length >= 20) {
    $('mensajeAntecedentes').textContent = 'No puede haber más de 20 campos adicionales.';
    return;
  }
  agregarCampoAdicional();
});

// ---------- Odontograma ----------
function dibujarOdontograma() {
  const cont = $('odontograma');
  cont.innerHTML = '';
  for (const arcada of ARCADAS) {
    const titulo = document.createElement('h3');
    titulo.textContent = arcada.titulo;
    cont.appendChild(titulo);
    const tabla = document.createElement('table');
    tabla.className = 'arcada';
    for (const fila of arcada.filas) {
      const tr = document.createElement('tr');
      fila.forEach((numero, i) => {
        const td = document.createElement('td');
        if (i === fila.length / 2) td.className = 'centro'; // línea media
        const boton = document.createElement('button');
        boton.type = 'button';
        boton.className = 'pieza';
        boton.dataset.pieza = numero;
        boton.textContent = numero;
        boton.addEventListener('click', () => elegirPieza(numero));
        td.appendChild(boton);
        tr.appendChild(td);
      });
      tabla.appendChild(tr);
    }
    cont.appendChild(tabla);
  }
}

function pintarOdontograma() {
  for (const boton of document.querySelectorAll('.pieza')) {
    const numero = Number(boton.dataset.pieza);
    const p = piezas.get(numero);
    boton.className = 'pieza' + (p ? ' e-' + p.estado : '') + (numero === piezaElegida ? ' elegida' : '');
    boton.title = p ? ESTADOS[p.estado] + (p.notas ? ' — ' + p.notas : '') : 'Sano';
    boton.textContent = '';
    boton.append(String(numero));
    if (p) {
      const small = document.createElement('small');
      small.textContent = ESTADOS[p.estado]; // el color no es lo único que indica el estado
      boton.appendChild(small);
    }
  }
}

function elegirPieza(numero) {
  piezaElegida = numero;
  const p = piezas.get(numero);
  $('tituloPieza').textContent = 'Pieza ' + numero;
  formPieza.elements.estado.value = p ? p.estado : 'sano';
  formPieza.elements.notas.value = p && p.notas ? p.notas : '';
  formPieza.hidden = false;
  $('mensajePieza').textContent = '';
  pintarOdontograma();
}

function cerrarPieza() {
  piezaElegida = null;
  formPieza.hidden = true;
  pintarOdontograma();
}
$('btnCancelarPieza').addEventListener('click', cerrarPieza);

formPieza.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (piezaElegida === null) return;
  const salida = $('mensajePieza');
  salida.textContent = 'Guardando...';
  $('btnGuardarPieza').disabled = true;
  try {
    const estado = formPieza.elements.estado.value;
    const cuerpo = { estado };
    if (estado !== 'sano' && formPieza.elements.notas.value.trim()) cuerpo.notas = formPieza.elements.notas.value;
    const r = await api('/api/expedientes/' + idPaciente + '/odontograma/' + piezaElegida, 'PUT', cuerpo);
    if (!r.ok) return mostrarError(salida, r, 'No se pudo guardar la pieza.');
    salida.textContent = 'Pieza ' + piezaElegida + ' guardada.';
    cerrarPieza();
    pintarExpediente(r.datos);
  } catch (error) {
    salida.textContent = 'No se pudo conectar con el servidor. Intenta de nuevo.';
  } finally {
    $('btnGuardarPieza').disabled = false;
  }
});

// ---------- Expediente completo ----------
function pintarExpediente(d) {
  const p = d.paciente;
  $('datosPaciente').textContent = p.apellidos + ', ' + p.nombre + ' · ' + p.edad + ' años' + (p.activo ? '' : ' · PACIENTE DESACTIVADO (solo lectura)');
  const soloLectura = !p.activo;
  for (const el of document.querySelectorAll('#formAntecedentes button, #formAntecedentes input, #formAntecedentes textarea, #formConsulta button, #formConsulta input, #formConsulta textarea, #formConsulta select, #formPieza button')) {
    el.disabled = soloLectura;
  }

  llenarAntecedentes(d.antecedentes);
  piezas = new Map(d.piezas.map((x) => [x.numero, x]));
  pintarOdontograma();

  const lista = $('bitacora');
  lista.innerHTML = '';
  if (!d.historial.length) {
    const li = document.createElement('li');
    li.textContent = 'Todavía no hay cambios registrados.';
    lista.appendChild(li);
  }
  for (const c of d.historial) {
    const li = document.createElement('li');
    const quien = c.usuarioId && c.usuarioId.nombre ? c.usuarioId.nombre : 'Usuario eliminado';
    li.textContent = formatoFecha(c.fecha) + ' — ' + quien + ': ' + c.detalle;
    lista.appendChild(li);
  }
}

async function cargarExpediente() {
  mensaje.textContent = 'Cargando...';
  try {
    const r = await api('/api/expedientes/' + idPaciente);
    if (!r.ok) {
      mostrarError(mensaje, r, 'No se pudo cargar el expediente.');
      if (r.status === 403 || r.status === 404) setTimeout(() => window.location.replace('pacientes.html'), 2500);
      return false;
    }
    mensaje.textContent = '';
    pintarExpediente(r.datos);
    return true;
  } catch (error) {
    mensaje.textContent = 'No se pudo conectar con el servidor. Intenta de nuevo.';
    return false;
  }
}

// ---------- Consultas ----------
function agregarTratamiento() {
  const cont = $('tratamientos');
  if (cont.children.length >= 30) {
    $('mensajeConsulta').textContent = 'Una consulta no puede tener más de 30 tratamientos.';
    return;
  }
  const fila = document.createElement('p');
  const desc = document.createElement('input');
  desc.placeholder = 'Tratamiento (ej. Resina)';
  desc.maxLength = 200;
  desc.size = 30;
  desc.className = 'trat-desc';
  const piezasInput = document.createElement('input');
  piezasInput.placeholder = 'Piezas (ej. 11, 12)';
  piezasInput.size = 14;
  piezasInput.className = 'trat-piezas';
  fila.append(desc, ' ', piezasInput, ' ', crearBoton('Quitar', () => fila.remove()));
  cont.appendChild(fila);
}
$('btnAgregarTratamiento').addEventListener('click', agregarTratamiento);

function leerTratamientos() {
  const resultado = [];
  for (const fila of document.querySelectorAll('#tratamientos p')) {
    const descripcion = fila.querySelector('.trat-desc').value.trim();
    const texto = fila.querySelector('.trat-piezas').value.trim();
    if (!descripcion && !texto) continue; // fila vacía
    if (!descripcion) throw new Error('Cada tratamiento necesita una descripción.');
    const numeros = texto ? texto.split(/[\s,;]+/).filter(Boolean).map(Number) : [];
    if (numeros.some((n) => !Number.isInteger(n))) throw new Error('Las piezas deben ser números, separados por comas (ej. 11, 12).');
    resultado.push({ descripcion, piezas: numeros });
  }
  return resultado;
}

async function cargarSucursales() {
  const r = await api('/api/sucursales?activo=true');
  sucursales = r.ok && Array.isArray(r.datos) ? r.datos : [];
  const select = formConsulta.elements.sucursalId;
  select.innerHTML = '';
  for (const s of sucursales) select.appendChild(new Option(s.nombre, s._id));
  if (!sucursales.length) select.appendChild(new Option('No hay sucursales activas', ''));
}

// Las citas del paciente en esa sucursal durante los últimos 30 días (el máximo que permite la API es un rango de 31 días)
async function cargarCitasDelPaciente() {
  const select = formConsulta.elements.citaId;
  select.innerHTML = '';
  select.appendChild(new Option('Sin cita (consulta sin agendar)', ''));
  const sucursalId = formConsulta.elements.sucursalId.value;
  if (!sucursalId) return;
  const hoy = new Date();
  const hace30 = new Date(hoy.getTime() - 30 * 86400000);
  const fecha = (d) => d.toLocaleDateString('en-CA');
  try {
    const params = new URLSearchParams({ sucursalId, pacienteId: idPaciente, desde: fecha(hace30), hasta: fecha(hoy) });
    const r = await api('/api/citas?' + params.toString());
    if (!r.ok) return;
    const zona = r.datos.zonaHoraria;
    for (const c of r.datos.datos) {
      if (['cancelada', 'noAsistio'].includes(c.estado)) continue;
      if (new Date(c.inicio).getTime() > Date.now() + 15 * 60 * 1000) continue; // la cita aún no ha empezado
      select.appendChild(new Option(formatoFecha(c.inicio, zona) + ' — ' + c.motivo, c._id));
    }
  } catch (error) {
    // si no se pueden cargar las citas, se puede registrar la consulta sin cita
  }
}
formConsulta.elements.sucursalId.addEventListener('change', cargarCitasDelPaciente);

// Con una cita elegida, la sucursal sale de la cita
formConsulta.elements.citaId.addEventListener('change', () => {
  formConsulta.elements.sucursalId.disabled = !!formConsulta.elements.citaId.value;
});

formConsulta.addEventListener('submit', async (e) => {
  e.preventDefault();
  const salida = $('mensajeConsulta');
  let tratamientos;
  try {
    tratamientos = leerTratamientos();
  } catch (error) {
    salida.textContent = error.message;
    return;
  }
  const c = formConsulta.elements;
  const cuerpo = { pacienteId: idPaciente, motivo: c.motivo.value, notas: c.notas.value, tratamientos };
  if (c.citaId.value) cuerpo.citaId = c.citaId.value;
  else cuerpo.sucursalId = c.sucursalId.value;

  salida.textContent = 'Guardando...';
  $('btnGuardarConsulta').disabled = true;
  try {
    const r = await api('/api/consultas', 'POST', cuerpo);
    if (!r.ok) return mostrarError(salida, r, 'No se pudo guardar la consulta.');
    salida.textContent = 'Consulta guardada.';
    formConsulta.reset();
    $('tratamientos').innerHTML = '';
    c.sucursalId.disabled = false;
    await cargarCitasDelPaciente();
    pagina = 1;
    await cargarConsultas();
  } catch (error) {
    salida.textContent = 'No se pudo conectar con el servidor. Intenta de nuevo.';
  } finally {
    $('btnGuardarConsulta').disabled = false;
  }
});

function dibujarConsulta(c) {
  const zona = c.sucursalId && c.sucursalId.zonaHoraria;
  const div = document.createElement('div');
  div.className = 'consulta';
  const agregar = (etiqueta, texto) => {
    const p = document.createElement('p');
    const b = document.createElement('strong');
    b.textContent = etiqueta + ' ';
    p.append(b, document.createTextNode(texto)); // texto, nunca HTML
    div.appendChild(p);
  };
  agregar(formatoFecha(c.fecha, zona), '— ' + c.motivo);
  agregar('Sucursal:', (c.sucursalId && c.sucursalId.nombre) || '—');
  agregar('Atendió:', (c.dentistaId && c.dentistaId.nombre) || '—');
  if (c.registradaPor && c.dentistaId && c.registradaPor._id !== c.dentistaId._id) agregar('Registrada por:', c.registradaPor.nombre);
  if (c.notas) agregar('Notas:', c.notas);
  if (c.tratamientos.length) {
    const ul = document.createElement('ul');
    for (const t of c.tratamientos) {
      const li = document.createElement('li');
      li.textContent = t.descripcion + (t.piezas.length ? ' (piezas ' + t.piezas.join(', ') + ')' : '');
      ul.appendChild(li);
    }
    div.appendChild(ul);
  }
  for (const k of c.correcciones) {
    const p = document.createElement('p');
    p.textContent = 'Corrección (' + formatoFecha(k.fecha, zona) + ', ' + ((k.usuarioId && k.usuarioId.nombre) || 'Usuario eliminado') + '): ' + k.nota;
    div.appendChild(p);
  }
  div.appendChild(crearBoton('Agregar corrección', () => corregir(c)));
  return div;
}

async function corregir(c) {
  const nota = prompt('Escribe la corrección o aclaración para esta consulta (no se podrá borrar):');
  if (nota === null) return;
  if (!nota.trim()) {
    $('mensajeConsulta').textContent = 'La corrección no puede estar vacía.';
    return;
  }
  try {
    const r = await api('/api/consultas/' + c._id + '/correcciones', 'POST', { nota });
    if (!r.ok) return mostrarError($('mensajeConsulta'), r, 'No se pudo guardar la corrección.');
    $('mensajeConsulta').textContent = 'Corrección guardada.';
    await cargarConsultas();
  } catch (error) {
    $('mensajeConsulta').textContent = 'No se pudo conectar con el servidor. Intenta de nuevo.';
  }
}

async function cargarConsultas() {
  const cont = $('consultas');
  try {
    const params = new URLSearchParams({ pacienteId: idPaciente, pagina, limite: LIMITE });
    const r = await api('/api/consultas?' + params.toString());
    if (!r.ok) {
      cont.textContent = (r.datos && r.datos.msg) || 'No se pudieron cargar las consultas.';
      return;
    }
    const { datos, total, paginas } = r.datos;
    if (!datos.length && pagina > 1 && paginas > 0) {
      pagina = paginas;
      return cargarConsultas();
    }
    cont.innerHTML = '';
    if (!datos.length) cont.textContent = 'Este paciente todavía no tiene consultas registradas.';
    for (const c of datos) cont.appendChild(dibujarConsulta(c));
    $('infoPagina').textContent = 'Página ' + pagina + ' de ' + Math.max(paginas, 1) + ' (' + total + ' consultas)';
    $('btnAnterior').disabled = pagina <= 1;
    $('btnSiguiente').disabled = pagina >= paginas;
  } catch (error) {
    cont.textContent = 'No se pudo conectar con el servidor. Intenta de nuevo.';
  }
}
$('btnAnterior').addEventListener('click', () => { pagina--; cargarConsultas(); });
$('btnSiguiente').addEventListener('click', () => { pagina++; cargarConsultas(); });

// ---------- Arranque ----------
async function iniciar() {
  dibujarOdontograma();
  for (const [valor, texto] of Object.entries(ESTADOS)) formPieza.elements.estado.appendChild(new Option(texto, valor));
  if (!(await cargarExpediente())) return;
  await cargarSucursales();
  await cargarCitasDelPaciente();
  await cargarConsultas();
  // Si el paciente está desactivado, cargarExpediente ya bloqueó los formularios; las listas que se llenaron después se vuelven a bloquear
  if ($('datosPaciente').textContent.includes('DESACTIVADO')) {
    for (const el of document.querySelectorAll('#formConsulta select')) el.disabled = true;
  }
}
if (sesion && puedeUsar && /^[0-9a-fA-F]{24}$/.test(idPaciente || '')) iniciar();
