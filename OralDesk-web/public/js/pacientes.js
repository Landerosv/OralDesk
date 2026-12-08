const sesion = validarAcceso();
const puedeUsar = sesion && ['propietario', 'personal'].includes(sesion.usuario.rol);
if (sesion && !puedeUsar) window.location.replace('principal.html');

const tabla = $('tabla');
const form = $('formPaciente');
const campos = form.elements;
const formFiltro = $('formFiltro');
const tituloForm = $('tituloForm');
const avisoContacto = $('avisoContacto');
const textoAvisoContacto = $('textoAvisoContacto');
const btnNuevo = $('btnNuevo');
const btnGuardar = $('btnGuardar');
const btnCancelar = $('btnCancelar');
const btnAnterior = $('btnAnterior');
const btnSiguiente = $('btnSiguiente');
const dialogoPaciente = $('dialogoPaciente');

// La información clínica (expediente) la ven solo el propietario y los dentistas
const verExpediente = !!sesion && (sesion.usuario.rol === 'propietario' || sesion.usuario.esDentista === true);

const COLUMNAS = 6;
let pagina = 1;
let idEditando = null; // null = registrando; con valor = editando ese paciente

const hoy = () => new Date().toLocaleDateString('en-CA'); // AAAA-MM-DD

// La fecha de nacimiento no puede ser futura
campos.fechaNacimiento.max = hoy();

// ---------- Esqueleto de carga: 6 pacientes fantasma mientras llegan los datos ----------

const FILAS_ESQUELETO = 6;
const COLUMNAS_ESQUELETO = [
  { ancho: 12 },                  // Paciente
  { ancho: 1.5, clase: 'num' },   // Edad
  { ancho: 6.5 },                 // Teléfono
  { ancho: 10 },                  // Correo
  { ancho: 3 },                   // Estado
  { ancho: 4.5, grupo: verExpediente ? 2 : 1, circulos: 2 }   // Acciones: Expediente, Cuenta y dos íconos
];

function mostrarEsqueleto() {
  Esqueleto.tabla(tabla, FILAS_ESQUELETO, COLUMNAS_ESQUELETO);
  Esqueleto.texto($('contador'));
}

// Si la carga falla, las filas y el contador fantasma no se quedan para siempre
function mostrarErrorTabla() {
  tabla.replaceChildren();
  $('contador').textContent = '';
  filaVacia(tabla, COLUMNAS, 'No se pudieron cargar los pacientes');
}

mostrarEsqueleto(); // desde el primer momento, antes de pedir nada al servidor

// Los teléfonos solo aceptan dígitos (también al pegar)
for (const nombre of ['telefono', 'contactoTelefono']) {
  campos[nombre].addEventListener('input', (e) => {
    e.target.value = e.target.value.replace(/\D/g, '').slice(0, 10);
  });
}

function edadDe(fechaTexto) {
  if (!fechaTexto) return null;
  const [a, m, d] = fechaTexto.split('-').map(Number);
  const ahora = new Date();
  let edad = ahora.getFullYear() - a;
  if (ahora.getMonth() + 1 < m || (ahora.getMonth() + 1 === m && ahora.getDate() < d)) edad--;
  return edad;
}

// ---------- Validación con globos (ui.js) ----------
// Nombre y apellidos: obligatorios y con al menos una letra (no basta con "123")
const nombreValido = (c) => c.value.trim() !== '' && tieneLetra(c.value);
const textoNombre = (c) => (c.value.trim() === ''
  ? 'Escribe el nombre'
  : 'El nombre debe contener al menos una letra');
const textoApellidos = (c) => (c.value.trim() === ''
  ? 'Escribe los apellidos'
  : 'Los apellidos deben contener al menos una letra');

const fechaValida = (c) => c.value !== '' && c.value >= '1900-01-01' && c.value <= hoy();
const textoFecha = (c) => {
  if (c.value === '') return 'Escribe la fecha de nacimiento';
  return c.value > hoy() ? 'La fecha de nacimiento no puede ser futura' : 'La fecha de nacimiento no es válida';
};
const telefonoValido = (c) => /^\d{10}$/.test(c.value);
const correoValido = (c) => c.value.trim() === '' || /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(c.value.trim());

// El contacto de emergencia es obligatorio si es menor de edad, o si ya se llenó uno de sus dos campos
function contactoObligatorio() {
  const edad = edadDe(campos.fechaNacimiento.value);
  return (edad !== null && edad < 18) || !!campos.contactoNombre.value.trim() || !!campos.contactoTelefono.value;
}

// Nombre del contacto: si se escribe, también necesita al menos una letra
const contactoNombreValido = (c) => (c.value.trim() === '' ? !contactoObligatorio() : tieneLetra(c.value));
const textoContactoNombre = (c) => (c.value.trim() === ''
  ? 'Escribe el nombre del contacto de emergencia'
  : 'El nombre del contacto debe contener al menos una letra');

const contactoTelefonoValido = (c) => (c.value === '' && !contactoObligatorio()) || /^\d{10}$/.test(c.value);
const textoContactoTelefono = (c) => (c.value === '' ? 'Escribe el teléfono del contacto' : 'Escribe un teléfono de 10 dígitos');

// Se revisan en el orden en que aparecen los campos
const REGLAS = [
  { campo: campos.nombre, valido: nombreValido, texto: textoNombre },
  { campo: campos.apellidos, valido: nombreValido, texto: textoApellidos },
  { campo: campos.fechaNacimiento, valido: fechaValida, texto: textoFecha },
  { campo: campos.telefono, valido: telefonoValido, texto: 'Escribe un teléfono de 10 dígitos' },
  { campo: campos.correo, valido: correoValido, texto: 'Escribe un correo válido' },
  { campo: campos.contactoNombre, valido: contactoNombreValido, texto: textoContactoNombre },
  { campo: campos.contactoTelefono, valido: contactoTelefonoValido, texto: textoContactoTelefono }
];

for (const regla of REGLAS) Globos.vincular(regla.campo, { valido: regla.valido, texto: regla.texto });

function ocultarGlobos() {
  for (const regla of REGLAS) Globos.ocultar(regla.campo);
}

// Avisa en la tarjeta de contacto cuando el paciente es menor de edad
function revisarContacto() {
  const edad = edadDe(campos.fechaNacimiento.value);
  const menor = edad !== null && edad < 18;
  avisoContacto.hidden = !menor;
  textoAvisoContacto.textContent = menor ? 'El paciente es menor de 18 años: el contacto de emergencia es obligatorio' : '';
}
campos.fechaNacimiento.addEventListener('input', revisarContacto);
campos.fechaNacimiento.addEventListener('change', revisarContacto);

// ---------- Diálogo de registrar / editar ----------

// Sin argumento abre el formulario vacío (registrar); con un paciente lo abre con sus datos (editar)
function abrirFormulario(p = null) {
  form.reset();
  ocultarGlobos();
  idEditando = p ? p._id : null;

  if (p) {
    campos.nombre.value = p.nombre;
    campos.apellidos.value = p.apellidos;
    campos.fechaNacimiento.value = p.fechaNacimiento.slice(0, 10);
    campos.telefono.value = p.telefono;
    campos.correo.value = p.correo || '';
    campos.direccion.value = p.direccion || '';
    campos.contactoNombre.value = p.contactoEmergencia ? p.contactoEmergencia.nombre : '';
    campos.contactoTelefono.value = p.contactoEmergencia ? p.contactoEmergencia.telefono : '';
  }
  revisarContacto();

  tituloForm.textContent = p ? 'Editar paciente' : 'Nuevo paciente';
  btnGuardar.textContent = p ? 'Guardar cambios' : 'Registrar paciente';
  btnCancelar.textContent = p ? 'Cancelar edición' : 'Cancelar registro';

  dialogoPaciente.showModal(); // el foco queda en el nombre
}

// Se cierre como se cierre (cancelar, Esc o guardado), se limpia el estado
dialogoPaciente.addEventListener('close', () => {
  idEditando = null;
  ocultarGlobos();
});

btnNuevo.addEventListener('click', () => abrirFormulario());
btnCancelar.addEventListener('click', () => dialogoPaciente.close());

// ---------- Activar / desactivar ----------

async function cambiarEstado(p) {
  const nombre = p.nombre + ' ' + p.apellidos;
  if (p.activo) {
    const aceptado = await confirmar(nombre + ' dejará de salir en las listas, pero se puede reactivar cuando quieras.');
    if (!aceptado) return;
  }
  try {
    const r = p.activo
      ? await api('/api/pacientes/' + p._id, 'DELETE')
      : await api('/api/pacientes/' + p._id, 'PUT', { activo: true });
    if (!r.ok) {
      Aviso.mostrar(r.datos.msg || 'No se pudo cambiar el estado');
      return;
    }
    Aviso.mostrar(nombre + (p.activo ? ' quedó desactivado' : ' quedó reactivado'));
    cargarPacientes(true);
  } catch (error) {
    Aviso.mostrar(ERROR_RED);
  }
}

// ---------- Lista ----------

// Enlace con aspecto de botón de texto (Expediente, Cuenta)
function crearEnlaceAccion(texto, href, etiqueta) {
  const enlace = document.createElement('a');
  enlace.className = 'boton discreto';
  enlace.href = href;
  enlace.textContent = texto;
  enlace.setAttribute('aria-label', etiqueta);
  return enlace;
}

function crearFila(p) {
  const tr = document.createElement('tr');
  const nombre = p.apellidos + ' ' + p.nombre;

  crearCelda(tr, nombre);
  crearCelda(tr, p.edad ?? '—', 'num');
  crearCelda(tr, p.telefono);
  crearCelda(tr, p.correo || '—');

  // Activo e Inactivo se muestran igual: solo el texto
  const estado = document.createElement('span');
  estado.className = 'ayuda';
  estado.textContent = p.activo ? 'Activo' : 'Inactivo';
  crearCelda(tr, estado);

  // Primero los accesos con palabra, después los íconos
  const acciones = document.createElement('div');
  acciones.className = 'acciones';
  if (verExpediente) {
    acciones.appendChild(crearEnlaceAccion('Expediente', 'expediente.html?id=' + encodeURIComponent(p._id), 'Expediente de ' + nombre));
  }
  acciones.appendChild(crearEnlaceAccion('Cuenta', 'cobros.html?id=' + encodeURIComponent(p._id), 'Cuenta de ' + nombre));
  acciones.appendChild(crearBotonIcono('editar', 'Editar', nombre, () => abrirFormulario(p)));
  acciones.appendChild(p.activo
    ? crearBotonIcono('desactivar', 'Desactivar', nombre, () => cambiarEstado(p))
    : crearBotonIcono('reactivar', 'Reactivar', nombre, () => cambiarEstado(p)));
  crearCelda(tr, acciones);
  return tr;
}

// silencioso = true: refresca la lista sin mostrar las filas fantasma (por ejemplo, tras guardar)
async function cargarPacientes(silencioso = false) {
  if (!silencioso) mostrarEsqueleto();
  try {
    const params = new URLSearchParams({ pagina, limite: LIMITE });
    const buscar = formFiltro.elements.buscar.value.trim();
    if (buscar) params.set('buscar', buscar);
    if (formFiltro.elements.activo.value) params.set('activo', formFiltro.elements.activo.value);

    const r = await api('/api/pacientes?' + params.toString());
    if (!r.ok) {
      Aviso.mostrar(r.datos.msg || 'No se pudieron cargar los pacientes');
      if (!silencioso) mostrarErrorTabla();
      return;
    }

    const { datos, total, paginas } = r.datos;
    // Si la página quedó vacía (por ejemplo, tras desactivar al último de ella), se regresa a la última que tenga datos
    if (!datos.length && pagina > 1 && paginas > 0) {
      pagina = paginas;
      return cargarPacientes(silencioso);
    }

    tabla.replaceChildren(); // aquí desaparecen las filas fantasma
    for (const paciente of datos) tabla.appendChild(crearFila(paciente));
    if (!total) filaVacia(tabla, COLUMNAS, 'No hay pacientes que coincidan');
    pintarPaginacion('', pagina, paginas, total, total === 1 ? 'paciente' : 'pacientes');
  } catch (error) {
    Aviso.mostrar(ERROR_RED);
    if (!silencioso) mostrarErrorTabla();
  }
}

// ---------- Eventos ----------

form.addEventListener('submit', async (evento) => {
  evento.preventDefault();
  if (!Globos.validar(REGLAS)) return;

  const nombreContacto = campos.contactoNombre.value.trim();
  const telefonoContacto = campos.contactoTelefono.value;

  const datos = {
    nombre: campos.nombre.value.trim(),
    apellidos: campos.apellidos.value.trim(),
    fechaNacimiento: campos.fechaNacimiento.value,
    telefono: campos.telefono.value,
    correo: campos.correo.value.trim(),       // vacío = sin correo
    direccion: campos.direccion.value.trim(), // vacío = sin dirección
    contactoEmergencia: (nombreContacto || telefonoContacto)
      ? { nombre: nombreContacto, telefono: telefonoContacto }
      : null
  };

  const editando = idEditando;
  btnGuardar.disabled = true; // evita doble clic y fichas duplicadas
  Aviso.cargando('Guardando…');
  try {
    const r = editando
      ? await api('/api/pacientes/' + editando, 'PUT', datos)
      : await api('/api/pacientes', 'POST', datos);

    if (!r.ok) {
      Aviso.mostrar(r.datos.msg || 'No se pudo guardar'); // el diálogo sigue abierto para corregir
      return;
    }

    dialogoPaciente.close();
    Aviso.mostrar((editando ? 'Cambios guardados: ' : 'Paciente registrado: ') + datos.nombre + ' ' + datos.apellidos);
    cargarPacientes(true); // la lista se actualiza sin parpadear
  } catch (error) {
    Aviso.mostrar(ERROR_RED);
  } finally {
    btnGuardar.disabled = false;
  }
});

// Buscar: con Enter o con la lupa
formFiltro.addEventListener('submit', (evento) => {
  evento.preventDefault();
  pagina = 1;
  cargarPacientes();
});

formFiltro.elements.activo.addEventListener('change', () => {
  pagina = 1;
  cargarPacientes();
});

btnAnterior.addEventListener('click', () => { if (pagina > 1) { pagina--; cargarPacientes(); } });
btnSiguiente.addEventListener('click', () => { pagina++; cargarPacientes(); });

if (puedeUsar) {
  iniciarEncabezado(sesion);
  cargarPacientes();
}