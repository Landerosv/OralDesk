const form = document.getElementById('formLogin');
const campoCorreo = document.getElementById('correo');
const campoPassword = document.getElementById('password');
const ocultarPassword = colocarOjito(campoPassword);
const casillaRecordar = document.getElementById('recordar');
const mensaje = document.getElementById('mensaje');
const boton = document.getElementById('btnEntrar');
const TIEMPO_MAXIMO_MS = 15000;

const TEXTO_CORREO = 'Escribe tu correo correctamente';
const TEXTO_PASSWORD = 'Escribe tu contraseña';

const correoValido = (c) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(c.value.trim());
const passwordLleno = (c) => c.value.length > 0;

Globos.vincular(campoCorreo, {
  valido: correoValido,
  texto: TEXTO_CORREO
});

Globos.vincular(campoPassword, {
  valido: passwordLleno,
  texto: TEXTO_PASSWORD,
  alEnfocar: true
});

campoPassword.addEventListener('blur', () => {
  if (!correoValido(campoCorreo)) Globos.mostrar(campoCorreo, TEXTO_CORREO);
});

function mostrarError(texto, campo) {
  Aviso.mostrar(texto);
  if (campo) Globos.enfocar(campo);
}

form.addEventListener('input', () => avisar(mensaje, ''));

function guardarSesion(datos, recordar) {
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
    { campo: campoCorreo, valido: correoValido, texto: TEXTO_CORREO },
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
      ocultarPassword();
      return mostrarError(datos.msg || 'No se pudo iniciar sesión', campoPassword);
    }

    guardarSesion(datos, casillaRecordar.checked);
    window.location.href = 'principal.html';
  } catch (error) {
    mostrarError(error.name === 'AbortError'
      ? 'El servidor tardó demasiado en responder ➜ Intenta de nuevo'
      : 'No se pudo conectar con el servidor ➜ Intenta de nuevo');
  } finally {
    clearTimeout(temporizador);
    boton.disabled = false;
    boton.textContent = 'Entrar';
  }
});

function colocarOjito(campo, etiqueta = 'Mostrar contraseña') {
  const control = document.createElement('div');
  control.className = 'control-contrasena';

  const ojito = document.createElement('button');
  ojito.type = 'button';
  ojito.className = 'ver-contrasena';
  ojito.setAttribute('aria-controls', campo.id);
  ojito.setAttribute('aria-label', etiqueta);
  ojito.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor"
    stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6Z"/>
    <circle cx="12" cy="12" r="2.5"/>
    <path class="ojo-tachado" d="m4 4 16 16"/>
  </svg>`;

  campo.before(control);
  control.append(campo, ojito);

  function mostrar(visible) {
    campo.type = visible ? 'text' : 'password';
    ojito.setAttribute('aria-pressed', String(visible));
  }

  const ocultar = () => mostrar(false);
  ocultar();

  ojito.addEventListener('click', () => mostrar(campo.type === 'password'));
  campo.addEventListener('input', () => {
    if (!campo.value && campo.type === 'text') ocultar();
  });
  campo.form.addEventListener('reset', ocultar);

  return ocultar;
}