const sesion = validarAcceso();
const esPropietario = sesion && sesion.usuario.rol === 'propietario';
// Solo el propietario usa esta pantalla; el personal regresa al panel
if (sesion && !esPropietario) window.location.replace('principal.html');

const tabla = document.getElementById('tabla');
const mensaje = document.getElementById('mensaje');
const form = document.getElementById('formUsuario');
const formFiltro = document.getElementById('formFiltro');
const mensajeForm = document.getElementById('mensajeForm');
const tituloForm = document.getElementById('tituloForm');
const textoPassword = document.getElementById('textoPassword');
const btnGuardar = document.getElementById('btnGuardar');
const btnCancelar = document.getElementById('btnCancelar');

let idEditando = null; // null = creando; con valor = editando ese usuario

function limpiarFormulario() {
  form.reset();
  idEditando = null;
  tituloForm.textContent = 'Nuevo usuario (personal)';
  textoPassword.textContent = 'Contraseña (mínimo 8 caracteres)';
  form.elements.password.required = true;
  form.elements.password2.required = true;
  btnGuardar.textContent = 'Crear usuario';
  btnCancelar.hidden = true;
  mensajeForm.textContent = '';
}

function editar(u) {
  const c = form.elements;
  idEditando = u._id;
  c.nombre.value = u.nombre;
  c.correo.value = u.correo;
  c.esDentista.checked = u.esDentista;
  c.password.value = '';
  c.password.required = false; // al editar, vacía significa "no cambiarla"
  c.password2.value = '';
  c.password2.required = false;
  tituloForm.textContent = 'Editar usuario';
  textoPassword.textContent = 'Contraseña nueva (déjala vacía para no cambiarla)';
  btnGuardar.textContent = 'Guardar cambios';
  btnCancelar.hidden = false;
  mensajeForm.textContent = '';
  form.scrollIntoView();
}

function crearBoton(texto, alHacerClic) {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = texto;
  b.addEventListener('click', alHacerClic);
  return b;
}

async function cambiarEstado(u) {
  mensaje.textContent = '';
  if (u.activo && !confirm('¿Desactivar a ' + u.nombre + '? Perderá el acceso de inmediato.')) return;
  try {
    const r = u.activo
      ? await api('/api/usuarios/' + u._id, 'DELETE')
      : await api('/api/usuarios/' + u._id, 'PUT', { activo: true });
    if (!r.ok) {
      mensaje.textContent = r.datos.msg || 'No se pudo cambiar el estado.';
      return;
    }
    if (idEditando === u._id) limpiarFormulario();
    await cargarUsuarios();
  } catch (error) {
    mensaje.textContent = 'No se pudo conectar con el servidor. Intenta de nuevo.';
  }
}

  function crearFila(u) {
    const tr = document.createElement('tr');
    const valores = [u.nombre, u.correo, u.rol, u.esDentista ? 'Sí' : 'No', u.activo ? 'Activo' : 'Inactivo'];
    for (const valor of valores) {
      const td = document.createElement('td');
      td.textContent = valor; // texto, nunca HTML
      tr.appendChild(td);
    }

    const tdAcciones = document.createElement('td');
    if (u.rol !== 'propietario') { // el propietario no se modifica desde aquí
      tdAcciones.appendChild(crearBoton('Editar', () => editar(u)));
      tdAcciones.appendChild(crearBoton(u.activo ? 'Desactivar' : 'Reactivar', () => cambiarEstado(u)));
    }
    tr.appendChild(tdAcciones);
    return tr;
}

  async function cargarUsuarios() {
    mensaje.textContent = 'Cargando...';
    try {
      const params = new URLSearchParams();
      const buscar = formFiltro.elements.buscar.value.trim();
      if (buscar) params.set('buscar', buscar);
      if (formFiltro.elements.activo.value) params.set('activo', formFiltro.elements.activo.value);

      const r = await api('/api/usuarios?' + params.toString());
      if (!r.ok) {
        mensaje.textContent = r.datos.msg || 'No se pudieron cargar los usuarios.';
        return;
      }
      tabla.innerHTML = '';
      for (const usuario of r.datos) tabla.appendChild(crearFila(usuario));
      mensaje.textContent = r.datos.length ? '' : 'No hay usuarios que coincidan.';
    } catch (error) {
      mensaje.textContent = 'No se pudo conectar con el servidor. Intenta de nuevo.';
    }
}

  form.addEventListener('submit', async (evento) => {
    evento.preventDefault();
    mensajeForm.textContent = '';

    const c = form.elements;
  
    if (c.password.value !== c.password2.value) {
      mensajeForm.textContent = 'Las contraseñas no coinciden.';
      c.password2.focus();
      return;
    }
    const datos = {
      nombre: c.nombre.value.trim(),
      correo: c.correo.value.trim(),
      esDentista: c.esDentista.checked
    };
    if (c.password.value) datos.password = c.password.value; // la contraseña no se recorta

    btnGuardar.disabled = true;
    try {
      const r = idEditando
      ? await api('/api/usuarios/' + idEditando, 'PUT', datos)
      : await api('/api/usuarios', 'POST', datos);

      if (!r.ok) {
        mensajeForm.textContent = r.datos.msg || 'No se pudo guardar.';
        return; 
      }

    limpiarFormulario();
    mensajeForm.textContent = 'Usuario guardado correctamente.';
    await cargarUsuarios();
    } catch (error) {
      mensajeForm.textContent = 'No se pudo conectar con el servidor. Intenta de nuevo.';
    } finally {
      btnGuardar.disabled = false;
    }
  });

  formFiltro.addEventListener('submit', (evento) => {
    evento.preventDefault();
    cargarUsuarios();
  });

  formFiltro.elements.activo.addEventListener('change', cargarUsuarios);
  btnCancelar.addEventListener('click', limpiarFormulario);
  if (esPropietario) cargarUsuarios();