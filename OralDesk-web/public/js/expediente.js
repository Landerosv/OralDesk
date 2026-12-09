const sesion = validarAcceso();
const puedeUsar = sesion && (
  sesion.usuario.rol === 'propietario' || sesion.usuario.esDentista === true
);
const idPaciente = new URLSearchParams(window.location.search).get('id');
const idValido = /^[0-9a-fA-F]{24}$/.test(idPaciente || '');

if (sesion && !puedeUsar) window.location.replace('principal.html');
if (puedeUsar && !idValido) window.location.replace('pacientes.html');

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

const ARCADAS = [
  {
    titulo: 'Dentición permanente',
    filas: [
      [18, 17, 16, 15, 14, 13, 12, 11, 21, 22, 23, 24, 25, 26, 27, 28],
      [48, 47, 46, 45, 44, 43, 42, 41, 31, 32, 33, 34, 35, 36, 37, 38]
    ]
  },
  {
    titulo: 'Dentición temporal',
    filas: [
      [55, 54, 53, 52, 51, 61, 62, 63, 64, 65],
      [85, 84, 83, 82, 81, 71, 72, 73, 74, 75]
    ]
  }
];

const rutaExpediente = '/api/expedientes/' + idPaciente;
const antecedentes = $('formAntecedentes');
const pieza = $('formPieza');
const consulta = $('formConsulta');
const correccion = $('formCorreccion');
const dialogoPieza = $('dialogoPieza');
const dialogoConsulta = $('dialogoConsulta');
const dialogoDetalle = $('dialogoDetalle');
const tabla = $('consultas');
const columnasEsqueleto = [
  { ancho: 8 }, { ancho: 14 }, { ancho: 7 }, { ancho: 8 }, { ancho: 6, grupo: 1 }
];

let activo = false;
let piezas = new Map();
let diente = null;
let consultaElegida = null;
let pagina = 1;
let peticionConsultas = 0;
let peticionCitas = 0;

function elemento(etiqueta, texto = '', clase = '') {
  const el = document.createElement(etiqueta);
  el.className = clase;
  el.textContent = texto;
  return el;
}

function fecha(iso, zona) {
  const dia = new Date(iso);
  const formato = { dateStyle: 'medium', timeStyle: 'short' };
  try {
    return dia.toLocaleString('es-MX', { ...formato, timeZone: zona });
  } catch {
    return dia.toLocaleString('es-MX', formato);
  }
}

async function guardar(form, url, metodo, cuerpo, error, exito) {
  if (!activo || form.dataset.guardando) return null;

  const dialogo = form.closest('dialog');
  const controles = [
    ...form.querySelectorAll('button, input, select, textarea'),
    ...(dialogo?.querySelectorAll('[data-cerrar]') || [])
  ];
  const bloqueados = [...new Set(controles)].filter((el) => !el.disabled);

  form.dataset.guardando = 'true';
  bloqueados.forEach((el) => { el.disabled = true; });

  try {
    const r = await api(url, metodo, cuerpo);
    Aviso.mostrar(r.ok ? exito : r.datos?.msg || error);
    return r.ok ? r : null;
  } catch {
    Aviso.mostrar(ERROR_RED);
    return null;
  } finally {
    delete form.dataset.guardando;
    bloqueados.forEach((el) => { el.disabled = false; });
  }
}

function filaEditable(contenedor, etiquetas, valores = [], limites = []) {
  const fila = elemento('div', '', 'fila-dinamica');
  const campos = etiquetas.map((etiqueta, i) => {
    const label = elemento('label', etiqueta, 'campo');
    const input = elemento('input', '', 'entrada');
    input.value = valores[i] || '';
    if (limites[i]) input.maxLength = limites[i];
    label.append(input);
    fila.append(label);
    return input;
  });

  fila.append(crearBoton('Quitar', () => fila.remove(), 'boton secundario mini'));
  contenedor.append(fila);
  return campos;
}

// Historial clínico y cambios del expediente
function pintarExpediente(datos, leerHistorial = false) {
  const paciente = datos.paciente;
  activo = Boolean(paciente.activo);
  const nombre = [paciente.apellidos, paciente.nombre].filter(Boolean).join(', ');
  const edad = paciente.edad == null ? '' : ' · ' + paciente.edad + ' años';
  $('datosPaciente').textContent = nombre + edad + (activo ? '' : ' · Paciente desactivado (solo lectura)');
  $('camposAntecedentes').disabled = !activo;
  $('btnRegistrar').disabled = !activo;

  if (leerHistorial) {
    const historial = datos.antecedentes || {};
    for (const campo of ['alergias', 'padecimientos', 'medicamentos']) {
      antecedentes.elements[campo].value = (historial[campo] || []).join('\n');
    }
    antecedentes.elements.notas.value = historial.notas || '';
    $('adicionales').replaceChildren();

    for (const { campo, valor } of historial.adicionales || []) {
      filaEditable($('adicionales'), ['Dato', 'Valor'], [campo, valor], [40, 200]);
    }
  }

  piezas = new Map((datos.piezas || []).map((p) => [Number(p.numero), p]));
  for (const boton of $('odontograma').querySelectorAll('.pieza')) {
    const registro = piezas.get(Number(boton.dataset.pieza));
    const estado = ESTADOS[registro?.estado] ? registro.estado : 'sano';
    const titulo = 'Pieza ' + boton.dataset.pieza + ' · ' + ESTADOS[estado];
    boton.dataset.estado = estado;
    boton.dataset.tip = titulo + (registro?.notas ? ' — ' + registro.notas : '');
    boton.setAttribute('aria-label', titulo);
    boton.querySelector('small').textContent = ESTADOS[estado];
  }

  const cambios = (datos.historial || []).map((cambio) => elemento(
    'li',
    fecha(cambio.fecha) + ' · ' + (cambio.usuarioId?.nombre || 'Usuario eliminado') + ' · ' + cambio.detalle
  ));

  if (!cambios.length) cambios.push(elemento('li', 'Todavía no hay cambios registrados.'));
  $('bitacora').replaceChildren(...cambios);
}

$('btnAgregarCampo').addEventListener('click', () => {
  const lista = $('adicionales');
  if (lista.children.length >= 20) {
    Aviso.mostrar('Puedes agregar hasta 20 campos adicionales.');
    return;
  }
  filaEditable(lista, ['Dato', 'Valor'], [], [40, 200])[0].focus();
});

antecedentes.addEventListener('submit', async (evento) => {
  evento.preventDefault();
  if (pieza.dataset.guardando) return;

  const campos = antecedentes.elements;
  const lineas = (texto) => texto.split('\n').map((linea) => linea.trim()).filter(Boolean);
  const adicionales = [...$('adicionales').children].map((fila) => {
    const [campo, valor] = fila.querySelectorAll('input');
    return { campo: campo.value, valor: valor.value };
  }).filter(({ campo, valor }) => campo.trim() || valor.trim());

  const datos = {
    alergias: lineas(campos.alergias.value),
    padecimientos: lineas(campos.padecimientos.value),
    medicamentos: lineas(campos.medicamentos.value),
    notas: campos.notas.value,
    adicionales
  };

  const r = await guardar(antecedentes, rutaExpediente + '/antecedentes', 'PUT', datos,
    'No se pudo guardar el historial clínico.', 'Historial clínico guardado.');
  if (r) pintarExpediente(r.datos, true);
});

// Odontograma
function dibujarOdontograma() {
  for (const { titulo, filas } of ARCADAS) {
    const arcada = elemento('section', '', 'arcada');
    const scroll = elemento('div', '', 'arcada-scroll');
    const rejilla = elemento('div', '', 'arcada-filas');

    filas.forEach((numeros, fila) => {
      const renglon = elemento('div', '', 'arcada-fila');
      renglon.setAttribute('role', 'group');
      renglon.setAttribute('aria-label', fila ? 'Inferior' : 'Superior');

      numeros.forEach((numero, indice) => {
        const boton = crearBoton('', () => abrirPieza(boton), 'pieza');
        boton.classList.toggle('centro', indice === numeros.length / 2);
        boton.dataset.pieza = numero;
        boton.setAttribute('aria-haspopup', 'dialog');
        boton.setAttribute('aria-expanded', 'false');
        boton.append(
          $('formaDiente').content.cloneNode(true),
          elemento('span', String(numero)),
          elemento('small')
        );
        renglon.append(boton);
      });

      rejilla.append(renglon);
    });

    scroll.append(rejilla);
    arcada.append(elemento('h3', titulo), scroll);
    $('odontograma').append(arcada);
  }
}

function colocarDialogoPieza() {
  if (!diente || !dialogoPieza.open) return;

  const rect = diente.getBoundingClientRect();
  const ancho = dialogoPieza.offsetWidth;
  const alto = dialogoPieza.offsetHeight;
  const ventana = document.documentElement;
  const margen = 8;
  const x = Math.max(margen, Math.min(
    rect.left + (rect.width - ancho) / 2,
    ventana.clientWidth - ancho - margen
  ));
  const abajo = rect.bottom + margen;
  const y = abajo + alto <= ventana.clientHeight - margen
    ? abajo
    : rect.top - alto - margen;

  dialogoPieza.style.setProperty('--pieza-x', x + 'px');
  dialogoPieza.style.setProperty('--pieza-y', Math.max(margen, y) + 'px');
}

function abrirPieza(boton) {
  const numero = Number(boton.dataset.pieza);
  const registro = piezas.get(numero);
  const campos = pieza.elements;
  diente = boton;
  $('tituloPieza').textContent = 'Pieza ' + numero;

  campos.estado.value = ESTADOS[registro?.estado] ? registro.estado : 'sano';
  campos.notas.value = registro?.notas || '';
  campos.estado.disabled = !activo;
  campos.notas.readOnly = !activo;
  $('btnGuardarPieza').hidden = !activo;
  dialogoPieza.querySelector('[data-cerrar]').textContent = activo ? 'Cancelar' : 'Cerrar';

  Tip.ocultar();
  boton.setAttribute('aria-expanded', 'true');
  dialogoPieza.showModal();
  colocarDialogoPieza();
}

dialogoPieza.addEventListener('close', () => {
  if (dialogoPieza.open) return;
  diente?.setAttribute('aria-expanded', 'false');
  diente = null;
});

window.addEventListener('resize', colocarDialogoPieza);

pieza.addEventListener('submit', async (evento) => {
  evento.preventDefault();
  if (!diente || antecedentes.dataset.guardando) return;

  const { estado, notas } = pieza.elements;
  const cuerpo = { estado: estado.value };
  if (cuerpo.estado !== 'sano' && notas.value.trim()) cuerpo.notas = notas.value;

  const r = await guardar(pieza, rutaExpediente + '/odontograma/' + diente.dataset.pieza, 'PUT',
    cuerpo, 'No se pudo guardar la pieza.', 'Pieza guardada.');
  if (!r) return;

  pintarExpediente(r.datos);
  dialogoPieza.close();
});

// Registro de consultas
const c = consulta.elements;
const requerida = (campo) => Boolean(campo.value.trim());
const reglaMotivo = { campo: c.motivo, valido: requerida, texto: 'Escribe el motivo de la consulta.' };
const reglaCorreccion = { campo: correccion.elements.nota, valido: requerida, texto: 'Escribe la corrección.' };
const numerosDe = (input) => input.value.trim().split(/[\s,;]+/).filter(Boolean).map(Number);

Globos.vincular(c.motivo, reglaMotivo);
Globos.vincular(reglaCorreccion.campo, reglaCorreccion);

$('btnAgregarTratamiento').addEventListener('click', () => {
  const lista = $('tratamientos');
  if (lista.children.length >= 30) {
    Aviso.mostrar('Puedes agregar hasta 30 tratamientos.');
    return;
  }

  const [descripcion, piezasInput] = filaEditable(lista, ['Descripción', 'Piezas (ej. 11, 12)'], [], [200]);
  Globos.vincular(piezasInput, {
    valido: (campo) => numerosDe(campo).every(Number.isInteger),
    texto: 'Separa los números de pieza con comas.'
  });
  descripcion.focus();
});

async function cargarSucursales() {
  try {
    const r = await api('/api/sucursales?activo=true');
    if (!r.ok || !Array.isArray(r.datos)) throw new Error();

    const opciones = r.datos.map((sucursal) => ({ texto: sucursal.nombre, valor: sucursal._id }));
    llenarSelect(c.sucursalId, opciones, opciones.length ? undefined : 'Sin sucursales activas');
  } catch {
    llenarSelect(c.sucursalId, [], 'No se pudieron cargar las sucursales');
    Aviso.mostrar('No se pudieron cargar las sucursales.');
  }
}

async function cargarCitas() {
  const peticion = ++peticionCitas;
  llenarSelect(c.citaId, [], 'Sin cita');
  const sucursalId = c.sucursalId.value;
  c.citaId.disabled = !sucursalId;
  if (!sucursalId) return;

  const hoy = new Date();
  const hace30 = new Date(hoy.getTime() - 30 * 86400000);
  const formato = (dia) => {
    const partes = new Intl.DateTimeFormat('en', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).formatToParts(dia);
    const { year, month, day } = Object.fromEntries(partes.map(({ type, value }) => [type, value]));
    return year + '-' + month + '-' + day;
  };

  const params = new URLSearchParams({
    sucursalId,
    pacienteId: idPaciente,
    desde: formato(hace30),
    hasta: formato(hoy)
  });

  try {
    const r = await api('/api/citas?' + params);
    if (peticion !== peticionCitas || !dialogoConsulta.open) return;
    if (!r.ok) throw new Error();

    const limite = Date.now() + 15 * 60000;
    const opciones = r.datos.datos.filter((cita) =>
      !['cancelada', 'noAsistio'].includes(cita.estado) && new Date(cita.inicio).getTime() <= limite
    ).map((cita) => ({
      texto: fecha(cita.inicio, r.datos.zonaHoraria) + ' · ' + cita.motivo,
      valor: cita._id
    }));

    llenarSelect(c.citaId, opciones, 'Sin cita');
  } catch {
    if (peticion === peticionCitas && dialogoConsulta.open) {
      llenarSelect(c.citaId, [], 'Sin cita · lista no disponible');
    }
  }
}

$('btnRegistrar').addEventListener('click', async () => {
  const boton = $('btnRegistrar');
  if (!activo) return;
  boton.disabled = true;

  try {
    if (!c.sucursalId.value) await cargarSucursales();
    if (!activo) return;

    consulta.reset();
    c.sucursalId.disabled = false;
    $('tratamientos').replaceChildren();
    Globos.ocultar(c.motivo);
    Tip.ocultar();
    dialogoConsulta.showModal();
    cargarCitas();
  } finally {
    boton.disabled = !activo;
  }
});

c.sucursalId.addEventListener('change', cargarCitas);
c.citaId.addEventListener('change', () => {
  c.sucursalId.disabled = Boolean(c.citaId.value);
});

consulta.addEventListener('submit', async (evento) => {
  evento.preventDefault();

  const reglas = [
    { campo: c.sucursalId, valido: requerida, texto: 'Selecciona una sucursal.' },
    reglaMotivo
  ];
  const tratamientos = [];

  for (const fila of $('tratamientos').children) {
    const [descripcion, piezasInput] = fila.querySelectorAll('input');
    if (!requerida(descripcion) && !requerida(piezasInput)) continue;

    const numeros = numerosDe(piezasInput);
    reglas.push(
      { campo: descripcion, valido: requerida, texto: 'Escribe la descripción del tratamiento.' },
      { campo: piezasInput, valido: () => numeros.every(Number.isInteger), texto: 'Separa los números de pieza con comas.' }
    );
    tratamientos.push({ descripcion: descripcion.value.trim(), piezas: numeros });
  }

  if (!Globos.validar(reglas)) return;

  const datos = {
    pacienteId: idPaciente,
    motivo: c.motivo.value,
    notas: c.notas.value,
    tratamientos
  };
  if (c.citaId.value) datos.citaId = c.citaId.value;
  else datos.sucursalId = c.sucursalId.value;

  const r = await guardar(consulta, '/api/consultas', 'POST', datos,
    'No se pudo guardar la consulta.', 'Consulta guardada.');
  if (!r) return;

  dialogoConsulta.close();
  await cargarConsultas(1);
});

// Historial de consultas, detalle y correcciones
function abrirDetalle(registro) {
  consultaElegida = registro;
  const zona = registro.sucursalId?.zonaHoraria;
  const detalle = $('detalleConsulta');
  const dato = (etiqueta, valor) => {
    if (!valor) return;
    const p = elemento('p');
    p.append(elemento('strong', etiqueta + ' '), valor);
    detalle.append(p);
  };

  detalle.replaceChildren();
  dato('Fecha', fecha(registro.fecha, zona));
  dato('Motivo', registro.motivo);
  dato('Sucursal', registro.sucursalId?.nombre);
  dato('Dentista', registro.dentistaId?.nombre);

  if (registro.registradaPor?._id !== registro.dentistaId?._id) {
    dato('Registró', registro.registradaPor?.nombre);
  }

  dato('Notas', registro.notas);
  if (registro.tratamientos?.length) {
    const lista = elemento('ul');
    for (const tratamiento of registro.tratamientos) {
      const numeros = tratamiento.piezas?.length ? ' · Piezas ' + tratamiento.piezas.join(', ') : '';
      lista.append(elemento('li', tratamiento.descripcion + numeros));
    }
    detalle.append(elemento('strong', 'Tratamientos'), lista);
  }

  for (const cambio of registro.correcciones || []) {
    const autor = cambio.usuarioId?.nombre || 'Usuario eliminado';
    dato('Corrección · ' + fecha(cambio.fecha, zona) + ' · ' + autor, cambio.nota);
  }

  correccion.reset();
  correccion.hidden = !activo;
  Globos.ocultar(reglaCorreccion.campo);
  Tip.ocultar();
  dialogoDetalle.showModal();
}

correccion.addEventListener('submit', async (evento) => {
  evento.preventDefault();
  if (!consultaElegida || !Globos.validar([reglaCorreccion])) return;

  const url = '/api/consultas/' + consultaElegida._id + '/correcciones';
  const r = await guardar(correccion, url, 'POST', { nota: correccion.elements.nota.value },
    'No se pudo guardar la corrección.', 'Corrección guardada.');
  if (!r) return;

  dialogoDetalle.close();
  await cargarConsultas(pagina);
});

async function cargarConsultas(destino) {
  const peticion = ++peticionConsultas;
  $('btnAnterior').disabled = true;
  $('btnSiguiente').disabled = true;
  tabla.setAttribute('aria-busy', 'true');
  Esqueleto.tabla(tabla, 4, columnasEsqueleto);

  try {
    const params = new URLSearchParams({ pacienteId: idPaciente, pagina: destino, limite: 10 });
    let r = await api('/api/consultas?' + params);

    if (r.ok && !r.datos.datos.length && destino > 1) {
      destino = Math.max(1, Math.min(destino - 1, r.datos.paginas));
      params.set('pagina', destino);
      r = await api('/api/consultas?' + params);
    }

    if (peticion !== peticionConsultas) return;
    tabla.replaceChildren();
    if (!r.ok) throw new Error(r.datos?.msg || 'No se pudieron cargar las consultas.');

    const { datos, total, paginas } = r.datos;
    pagina = destino;
    pintarPaginacion('', pagina, Math.max(paginas, 1), total, total === 1 ? 'consulta' : 'consultas');

    if (!datos.length) filaVacia(tabla, 5, 'Este paciente todavía no tiene consultas registradas.');

    for (const registro of datos) {
      const fila = elemento('tr');
      crearCelda(fila, fecha(registro.fecha, registro.sucursalId?.zonaHoraria));
      crearCelda(fila, registro.motivo || '—');
      crearCelda(fila, registro.sucursalId?.nombre || '—');
      crearCelda(fila, registro.dentistaId?.nombre || '—');
      crearCelda(fila, crearBoton('Ver consulta', () => abrirDetalle(registro)));
      tabla.append(fila);
    }
  } catch (error) {
    if (peticion !== peticionConsultas) return;
    tabla.replaceChildren();
    filaVacia(tabla, 5, error instanceof TypeError ? ERROR_RED : error.message);
    pintarPaginacion('', 1, 1, 0, 'consultas');
  } finally {
    if (peticion === peticionConsultas) tabla.setAttribute('aria-busy', 'false');
  }
}

$('btnAnterior').addEventListener('click', () => cargarConsultas(pagina - 1));
$('btnSiguiente').addEventListener('click', () => cargarConsultas(pagina + 1));

for (const dialogo of [dialogoPieza, dialogoConsulta, dialogoDetalle]) {
  dialogo.querySelector('[data-cerrar]').addEventListener('click', () => dialogo.close());
  dialogo.addEventListener('cancel', (evento) => {
    if (dialogo.querySelector('form[data-guardando]')) evento.preventDefault();
  });
}

async function iniciar() {
  iniciarEncabezado(sesion);
  Esqueleto.tabla(tabla, 4, columnasEsqueleto);
  $('bitacora').append(elemento('li', 'Cargando cambios…'));
  $('odontograma').textContent = 'Cargando odontograma…';

  let r;
  try {
    r = await api(rutaExpediente);
  } catch {
    r = null;
  }

  $('bitacora').replaceChildren();
  $('odontograma').replaceChildren();

  if (!r?.ok) {
    $('datosPaciente').textContent = r ? r.datos?.msg || 'No se pudo cargar el expediente.' : ERROR_RED;
    pintarPaginacion('', 1, 1, 0, 'consultas');
    tabla.replaceChildren();
    filaVacia(tabla, 5, 'El historial no está disponible.');

    if (r?.status === 403 || r?.status === 404) {
      setTimeout(() => window.location.replace('pacientes.html'), 2500);
    }
    return;
  }

  llenarSelect(pieza.elements.estado, Object.entries(ESTADOS).map(([valor, texto]) => ({ valor, texto })));
  dibujarOdontograma();
  pintarExpediente(r.datos, true);
  await cargarConsultas(1);
}

if (puedeUsar && idValido) iniciar();