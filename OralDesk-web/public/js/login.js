const form = document.getElementById('formLogin');
const campoCorreo = document.getElementById('correo');
const campoPassword = document.getElementById('password');
const casillaRecordar = document.getElementById('recordar');
const mensaje = document.getElementById('mensaje');
const boton = document.getElementById('btnEntrar');
const TIEMPO_MAXIMO_MS = 15000;

// --- Avisos flotantes (globos) de validación ---
const TEXTO_CORREO = 'Escribe tu correo correctamente';
const TEXTO_PASSWORD = 'Escribe tu contraseña';

const correoValido = (c) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(c.value.trim());
const passwordLleno = (c) => c.value.length > 0;

// Correo: avisa cuando deja de teclear
Globos.vincular(campoCorreo, { valido: correoValido, texto: TEXTO_CORREO });

// Contraseña: avisa si queda vacía (al teclear y al llegar al campo)
Globos.vincular(campoPassword, { valido: passwordLleno, texto: TEXTO_PASSWORD, alEnfocar: true });

// Caso especial: al pasar a la contraseña con el correo mal, avisa del correo sin quitar el foco
campoPassword.addEventListener('focus', () => {
  if (!correoValido(campoCorreo)) Globos.mostrar(campoCorreo, TEXTO_CORREO);
});
campoPassword.addEventListener('blur', () => Globos.ocultar(campoCorreo));

function mostrarError(texto, campo) {
  Aviso.mostrar(texto);             
  if (campo) Globos.enfocar(campo);
}

// El aviso inferior desaparece en cuanto el usuario vuelve a escribir
form.addEventListener('input', () => avisar(mensaje, ''));

function guardarSesion(datos, recordar) {
  // Se limpian ambos almacenes para que no quede un token viejo en el otro
  localStorage.removeItem('token');
  localStorage.removeItem('usuario');
  sessionStorage.removeItem('token');
  sessionStorage.removeItem('usuario');

  const almacen = recordar ? localStorage : sessionStorage;
  almacen.setItem('token', datos.token);
  almacen.setItem('usuario', JSON.stringify(datos.usuario));
}

form.addEventListener('submit', async (evento) => {
  evento.preventDefault();
  mostrarError('');

  const correo = campoCorreo.value.trim();
  const password = campoPassword.value;

  const ok = Globos.validar([
    { campo: campoCorreo,   valido: correoValido,  texto: TEXTO_CORREO },
    { campo: campoPassword, valido: passwordLleno, texto: TEXTO_PASSWORD }
  ]);
  if (!ok) return;

  boton.disabled = true;
  boton.textContent = 'Entrando...';

  const controlador = new AbortController();
  const temporizador = setTimeout(() => controlador.abort(), TIEMPO_MAXIMO_MS);

  try {
    const respuesta = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ correo, password, recordar: casillaRecordar.checked }),
      signal: controlador.signal
    });
    const datos = await respuesta.json().catch(() => ({}));

    if (!respuesta.ok) {
      campoPassword.value = '';
      return mostrarError(datos.msg || 'No se pudo iniciar sesión.', campoPassword);
    }

    guardarSesion(datos, casillaRecordar.checked);
    window.location.href = 'principal.html';

  } catch (error) {
    // Falla de red o tiempo agotado: la contraseña NO se borra ya que en si el usuario no se equivocó
    mostrarError(error.name === 'AbortError'
      ? 'El servidor tardó demasiado en responder. Intenta de nuevo.'
      : 'No se pudo conectar con el servidor. Intenta de nuevo.');
  } finally {
    clearTimeout(temporizador);
    boton.disabled = false;
    boton.textContent = 'Entrar';
  }
});