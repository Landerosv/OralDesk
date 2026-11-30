const sesion = validarAcceso();
const esPropietario = sesion && sesion.usuario.rol === 'propietario';

const secciones = document.querySelectorAll('[data-seccion]');
const mensajeGeneral = document.getElementById('mensajeGeneral');
const formPerfil = document.getElementById('formPerfil');
const formPassword = document.getElementById('formPassword');
const formClinica = document.getElementById('formClinica');

// --- Pestañas: solo muestran una sección y ocultan las demás ---
function mostrarPestana(id) {
  for (const s of secciones) s.hidden = s.id !== id;
}
document.querySelectorAll('[data-pestana]').forEach((b) =>
  b.addEventListener('click', () => mostrarPestana(b.dataset.pestana))
);
if (esPropietario) document.getElementById('tabClinica').hidden = false; // solo comodidad: la API lo exige igual
document.getElementById('filaDentista').hidden = !esPropietario;
// --- Envío genérico: bloquea el botón, muestra errores y llama a alExito si salió bien ---
async function enviar(boton, mensajeEl, peticion, alExito) {
  mensajeEl.textContent = '';
  boton.disabled = true;
  try {
    const r = await peticion();
    if (!r.ok) {
      mensajeEl.textContent = r.datos.msg || 'No se pudo guardar.';
      return; // el formulario conserva lo escrito
    }
    await alExito(r.datos);
  } catch (error) {
    mensajeEl.textContent = 'No se pudo conectar con el servidor. Intenta de nuevo.';
  } finally {
    boton.disabled = false;
  }
}

// --- Cargar datos ---
async function cargarCuenta() {
  mensajeGeneral.textContent = 'Cargando...';
  try {
    const r = await api('/api/cuenta');
    if (!r.ok) {
      mensajeGeneral.textContent = r.datos.msg || 'No se pudieron cargar tus datos.';
      return;
    }
    const { usuario, organizacion } = r.datos;
    document.getElementById('datoCorreo').textContent = usuario.correo;
    document.getElementById('datoRol').textContent = usuario.rol;
    document.getElementById('datoDentista').textContent = usuario.esDentista ? 'Sí' : 'No';
    document.getElementById('datoClinica').textContent = organizacion.nombre;
    document.getElementById('datoDesde').textContent = new Date(usuario.createdAt).toLocaleDateString('es-MX');
    formPerfil.elements.nombre.value = usuario.nombre;
    formPerfil.elements.esDentista.checked = usuario.esDentista;
    formClinica.elements.nombre.value = organizacion.nombre;
    mensajeGeneral.textContent = '';
  } catch (error) {
    mensajeGeneral.textContent = 'No se pudo conectar con el servidor. Intenta de nuevo.';
  }
}

// --- Perfil ---
formPerfil.addEventListener('submit', (evento) => {
  evento.preventDefault();
  const datos = { nombre: formPerfil.elements.nombre.value.trim() };
  if (esPropietario) datos.esDentista = formPerfil.elements.esDentista.checked;

  enviar(
    formPerfil.querySelector('button'),
    document.getElementById('mensajePerfil'),
    () => api('/api/cuenta', 'PUT', datos),
    (respuesta) => {
      actualizarUsuarioGuardado({ nombre: respuesta.nombre, esDentista: respuesta.esDentista });
      formPerfil.elements.nombre.value = respuesta.nombre;
      formPerfil.elements.esDentista.checked = respuesta.esDentista;
      document.getElementById('datoDentista').textContent = respuesta.esDentista ? 'Sí' : 'No';
      document.getElementById('mensajePerfil').textContent = 'Perfil actualizado.';
    }
  );
});

// --- Contraseña ---
formPassword.addEventListener('submit', (evento) => {
  evento.preventDefault();
  const c = formPassword.elements;
  const mensajeEl = document.getElementById('mensajePassword');

  if (c.nueva.value !== c.nueva2.value) {
    mensajeEl.textContent = 'Las contraseñas nuevas no coinciden.';
    c.nueva2.focus();
    return;
  }
  enviar(
    formPassword.querySelector('button'),
    mensajeEl,
    () => api('/api/auth/password', 'PUT', { passwordActual: c.actual.value, passwordNueva: c.nueva.value }),
    (datos) => {
      formPassword.reset();
      mensajeEl.textContent = datos.msg;
      setTimeout(cerrarSesion, 2000); // la sesión vieja ya no sirve: se vuelve al login
    }
  );
});

// --- Cerrar todas las sesiones ---
document.getElementById('btnCerrarTodas').addEventListener('click', () => {
  if (!confirm('¿Cerrar tu sesión en todos los dispositivos?')) return;
  enviar(
    document.getElementById('btnCerrarTodas'),
    document.getElementById('mensajeSesiones'),
    () => api('/api/cuenta/cerrar-sesiones', 'POST'),
    (datos) => {
      document.getElementById('mensajeSesiones').textContent = datos.msg;
      setTimeout(cerrarSesion, 1500);
    }
  );
});

// --- Mi clínica (solo propietario) ---
formClinica.addEventListener('submit', (evento) => {
  evento.preventDefault();
  enviar(
    formClinica.querySelector('button'),
    document.getElementById('mensajeClinica'),
    () => api('/api/cuenta/organizacion', 'PUT', { nombre: formClinica.elements.nombre.value.trim() }),
    (datos) => {
      formClinica.elements.nombre.value = datos.nombre;
      document.getElementById('datoClinica').textContent = datos.nombre;
      document.getElementById('mensajeClinica').textContent = 'Nombre de la clínica actualizado.';
    }
  );
});

if (sesion) {
  mostrarPestana('perfil');
  cargarCuenta();
}