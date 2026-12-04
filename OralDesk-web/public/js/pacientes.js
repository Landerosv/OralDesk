const sesion = validarAcceso();
const puedeUsar = sesion && ['propietario', 'personal'].includes(sesion.usuario.rol);
if (sesion && !puedeUsar) window.location.replace('principal.html');

const tabla = document.getElementById('tabla');
const mensaje = document.getElementById('mensaje');
const form = document.getElementById('formPaciente');
const formFiltro = document.getElementById('formFiltro');
const mensajeForm = document.getElementById('mensajeForm');
const tituloForm = document.getElementById('tituloForm');
const avisoContacto = document.getElementById('avisoContacto');
const btnGuardar = document.getElementById('btnGuardar');
const btnCancelar = document.getElementById('btnCancelar');
const btnAnterior = document.getElementById('btnAnterior');
const btnSiguiente = document.getElementById('btnSiguiente');
const infoPagina = document.getElementById('infoPagina');

const LIMITE = 20; // pacientes por página
let pagina = 1;
let idEditando = null; // null = registrando; con valor = editando ese paciente

// La fecha de nacimiento no puede ser futura
form.elements.fechaNacimiento.max = new Date().toLocaleDateString('en-CA'); // formato AAAA-MM-DD

// Los teléfonos solo aceptan dígitos (también al pegar)
for (const nombre of ['telefono', 'contactoTelefono']) {
  form.elements[nombre].addEventListener('input', (e) => {
    e.target.value = e.target.value.replace(/\D/g, '').slice(0, 10);
  });
}

function edadDe(fechaTexto) {
  if (!fechaTexto) return null;
  const [a, m, d] = fechaTexto.split('-').map(Number);
  const hoy = new Date();
  let edad = hoy.getFullYear() - a;
  if (hoy.getMonth() + 1 < m || (hoy.getMonth() + 1 === m && hoy.getDate() < d)) edad--;
  return edad;
}

// El contacto de emergencia es obligatorio si es menor de edad, o si ya se llenó uno de sus dos campos
function revisarContacto() {
  const c = form.elements;
  const edad = edadDe(c.fechaNacimiento.value);
  const menor = edad !== null && edad < 18;
  const alguno = c.contactoNombre.value.trim() || c.contactoTelefono.value;
  const obligatorio = menor || !!alguno;
  c.contactoNombre.required = obligatorio;
  c.contactoTelefono.required = obligatorio;
  avisoContacto.textContent = menor ? 'El paciente es menor de 18 años: el contacto de emergencia es obligatorio.' : '';
}
form.addEventListener('input', revisarContacto);
form.addEventListener('change', revisarContacto);

function limpiarFormulario() {
  form.reset();
  idEditando = null;
  tituloForm.textContent = 'Nuevo paciente';
  btnGuardar.textContent = 'Registrar paciente';
  btnCancelar.hidden = true;
  mensajeForm.textContent = '';
  revisarContacto();
}

function editar(p) {
  const c = form.elements;
  idEditando = p._id;
  c.nombre.value = p.nombre;
  c.apellidos.value = p.apellidos;
  c.fechaNacimiento.value = p.fechaNacimiento.slice(0, 10);
  c.telefono.value = p.telefono;
  c.correo.value = p.correo || '';
  c.direccion.value = p.direccion || '';
  c.contactoNombre.value = p.contactoEmergencia ? p.contactoEmergencia.nombre : '';
  c.contactoTelefono.value = p.contactoEmergencia ? p.contactoEmergencia.telefono : '';

  tituloForm.textContent = 'Editar paciente';
  btnGuardar.textContent = 'Guardar cambios';
  btnCancelar.hidden = false;
  mensajeForm.textContent = '';
  revisarContacto();
  form.scrollIntoView();
}

function crearBoton(texto, alHacerClic) {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = texto;
  b.addEventListener('click', alHacerClic);
  return b;
}

async function cambiarEstado(p) {
  mensaje.textContent = '';
  if (p.activo && !confirm('¿Desactivar a ' + p.nombre + ' ' + p.apellidos + '? Dejará de salir en las listas, pero se puede reactivar.')) return;
  try {
    const r = p.activo
      ? await api('/api/pacientes/' + p._id, 'DELETE')
      : await api('/api/pacientes/' + p._id, 'PUT', { activo: true });
    if (!r.ok) {
      mensaje.textContent = r.datos.msg || 'No se pudo cambiar el estado.';
      return;
    }
    if (idEditando === p._id) limpiarFormulario();
    await cargarPacientes();
  } catch (error) {
    mensaje.textContent = 'No se pudo conectar con el servidor. Intenta de nuevo.';
  }
}

function crearFila(p) {
  const tr = document.createElement('tr');
  const valores = [
    p.apellidos + ', ' + p.nombre,
    p.edad,
    p.telefono,
    p.correo || '—',
    p.activo ? 'Activo' : 'Inactivo'
  ];
  for (const valor of valores) {
    const td = document.createElement('td');
    td.textContent = valor; // texto, nunca HTML
    tr.appendChild(td);
  }
  const tdAcciones = document.createElement('td');
  tdAcciones.appendChild(crearBoton('Editar', () => editar(p)));
  tdAcciones.appendChild(crearBoton(p.activo ? 'Desactivar' : 'Reactivar', () => cambiarEstado(p)));
  // La información clínica la ven solo el propietario y los dentistas
  if (sesion.usuario.rol === 'propietario' || sesion.usuario.esDentista === true) {
    const enlace = document.createElement('a');
    enlace.href = 'expediente.html?id=' + encodeURIComponent(p._id);
    enlace.textContent = 'Expediente';
    tdAcciones.append(' ', enlace);
  }
  // Cobros y abonos: los ven el propietario y todo el personal
  const enlaceCuenta = document.createElement('a');
  enlaceCuenta.href = 'cobros.html?id=' + encodeURIComponent(p._id);
  enlaceCuenta.textContent = 'Cuenta';
  tdAcciones.append(' ', enlaceCuenta);
  tr.appendChild(tdAcciones);
  return tr;
}

async function cargarPacientes() {
  mensaje.textContent = 'Cargando...';
  try {
    const params = new URLSearchParams({ pagina, limite: LIMITE });
    const buscar = formFiltro.elements.buscar.value.trim();
    if (buscar) params.set('buscar', buscar);
    if (formFiltro.elements.activo.value) params.set('activo', formFiltro.elements.activo.value);

    const r = await api('/api/pacientes?' + params.toString());
    if (!r.ok) {
      mensaje.textContent = r.datos.msg || 'No se pudieron cargar los pacientes.';
      return;
    }

    const { datos, total, paginas } = r.datos;
    // Si la página quedó vacía (por ejemplo, tras desactivar al último de ella), se regresa a la última que tenga datos
    if (!datos.length && pagina > 1 && paginas > 0) {
      pagina = paginas;
      return cargarPacientes();
    }

    tabla.innerHTML = '';
    for (const paciente of datos) tabla.appendChild(crearFila(paciente));
    mensaje.textContent = total ? '' : 'No hay pacientes que coincidan.';
    infoPagina.textContent = total ? 'Página ' + pagina + ' de ' + paginas + ' (' + total + ' pacientes)' : '';
    btnAnterior.disabled = pagina <= 1;
    btnSiguiente.disabled = pagina >= paginas;
  } catch (error) {
    mensaje.textContent = 'No se pudo conectar con el servidor. Intenta de nuevo.';
  }
}

form.addEventListener('submit', async (evento) => {
  evento.preventDefault();
  mensajeForm.textContent = '';

  const c = form.elements;
  const nombreContacto = c.contactoNombre.value.trim();
  const telefonoContacto = c.contactoTelefono.value;

  const datos = {
    nombre: c.nombre.value.trim(),
    apellidos: c.apellidos.value.trim(),
    fechaNacimiento: c.fechaNacimiento.value,
    telefono: c.telefono.value,
    correo: c.correo.value.trim(),       // vacío = sin correo
    direccion: c.direccion.value.trim(), // vacío = sin dirección
    contactoEmergencia: (nombreContacto || telefonoContacto)
      ? { nombre: nombreContacto, telefono: telefonoContacto }
      : null
  };

  btnGuardar.disabled = true; // evita doble clic y fichas duplicadas
  try {
    const r = idEditando
      ? await api('/api/pacientes/' + idEditando, 'PUT', datos)
      : await api('/api/pacientes', 'POST', datos);

    if (!r.ok) {
      mensajeForm.textContent = r.datos.msg || 'No se pudo guardar.';
      return;
    }

    limpiarFormulario();
    mensajeForm.textContent = 'Paciente guardado correctamente.';
    await cargarPacientes();
  } catch (error) {
    mensajeForm.textContent = 'No se pudo conectar con el servidor. Intenta de nuevo.';
  } finally {
    btnGuardar.disabled = false;
  }
});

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
btnCancelar.addEventListener('click', limpiarFormulario);

if (puedeUsar) cargarPacientes();