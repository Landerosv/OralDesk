const form = document.getElementById('formOlvide');
const mensaje = document.getElementById('mensaje');
const boton = document.getElementById('btnEnviar');

form.addEventListener('submit', async (evento) => {
  evento.preventDefault();
  mensaje.className = '';
  mensaje.textContent = '';
  const correo = form.elements.correo.value.trim();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(correo)) {
    mensaje.className = 'aviso';
    mensaje.textContent = 'Escribe tu correo correctamente';
    return;
  }
  boton.disabled = true;
  try {
    const r = await fetch('/api/auth/olvide-password', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ correo }) });
    const datos = await r.json().catch(() => ({}));
    mensaje.className = r.ok ? 'ok' : 'aviso';
    mensaje.textContent = datos.msg || (r.ok ? 'Solicitud enviada' : 'No se pudo enviar la solicitud');
    // Tras un envío correcto el botón sigue desactivado unos segundos: así no se piden varios correos seguidos
    if (r.ok) { setTimeout(() => { boton.disabled = false; }, 30000); return; }
  } catch (error) {
    mensaje.className = 'aviso';
    mensaje.textContent = 'No se pudo conectar con el servidor';
  }
  boton.disabled = false;
});
