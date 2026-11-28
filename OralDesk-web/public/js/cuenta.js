const sesion = validarAcceso();
const form = document.getElementById('formPassword');
const mensaje = document.getElementById('mensaje');
const boton = document.getElementById('btnCambiar');

if (sesion) {
  document.getElementById('datos').textContent = sesion.usuario.nombre + ' (' + sesion.usuario.correo + ')';
}

form.addEventListener('submit', async (evento) => {
  evento.preventDefault();
  mensaje.textContent = '';
  const c = form.elements;

  if (c.nueva.value !== c.nueva2.value) {
    mensaje.textContent = 'Las contraseñas nuevas no coinciden.';
    c.nueva2.focus();
    return;
  }

  boton.disabled = true;
  try {
    const r = await api('/api/auth/password', 'PUT', {
      passwordActual: c.actual.value,
      passwordNueva: c.nueva.value
    });
    if (!r.ok) {
      mensaje.textContent = r.datos.msg || 'No se pudo cambiar la contraseña.';
      return; // el formulario conserva lo escrito
    }
    form.reset();
    mensaje.textContent = r.datos.msg;
    setTimeout(cerrarSesion, 2000); // la sesión vieja ya no sirve: se vuelve al login
  } catch (error) {
      mensaje.textContent = 'No se pudo conectar con el servidor. Intenta de nuevo.';
  } finally {
      boton.disabled = false;
  }
});