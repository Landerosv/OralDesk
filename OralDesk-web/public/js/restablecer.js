const form = document.getElementById('formRestablecer');
const mensaje = document.getElementById('mensaje');
const boton = document.getElementById('btnGuardar');
const token = new URLSearchParams(window.location.search).get('token') || '';

// El enlace ya se leyó: se quita de la barra de direcciones y del historial
try { window.history.replaceState(null, '', window.location.pathname); } catch (e) { /* no pasa nada */ }

if (!/^[0-9a-f]{64}$/.test(token)) {
  form.hidden = true;
  mensaje.className = 'aviso';
  mensaje.textContent = 'El enlace no es válido. Pide uno nuevo.';
}

form.addEventListener('submit', async (evento) => {
  evento.preventDefault();
  mensaje.className = '';
  mensaje.textContent = '';
  const password = form.elements.password.value;
  if (password.length < 8) { mensaje.className = 'aviso'; mensaje.textContent = 'La contraseña debe tener al menos 8 caracteres'; return; }
  if (password !== form.elements.password2.value) { mensaje.className = 'aviso'; mensaje.textContent = 'Las contraseñas no coinciden'; return; }
  boton.disabled = true;
  try {
    const r = await fetch('/api/auth/restablecer-password', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token, password }) });
    const datos = await r.json().catch(() => ({}));
    if (r.ok) {
      form.hidden = true;
      mensaje.className = 'ok';
      mensaje.textContent = datos.msg || 'Contraseña actualizada';
      document.getElementById('enlaces').textContent = '';
      const enlace = document.createElement('a');
      enlace.href = 'index.html';
      enlace.textContent = 'Iniciar sesión';
      document.getElementById('enlaces').appendChild(enlace);
      return;
    }
    mensaje.className = 'aviso';
    mensaje.textContent = datos.msg || 'No se pudo cambiar la contraseña';
  } catch (error) {
    mensaje.className = 'aviso';
    mensaje.textContent = 'No se pudo conectar con el servidor';
  }
  boton.disabled = false;
});
