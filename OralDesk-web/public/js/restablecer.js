const form = document.getElementById('formRestablecer');
const c = form.elements;
colocarOjito(c.password, 'Mostrar contraseña nueva');
colocarOjito(c.password2, 'Mostrar confirmación de contraseña');

const boton = document.getElementById('btnGuardar');
const vistaExito = document.getElementById('exito');
const textoExito = document.getElementById('textoExito');
const vistaInvalido = document.getElementById('invalido');

const TIEMPO_MAXIMO_MS = 15000;
const TEXTO_BOTON = 'Guardar contraseña';
const token = new URLSearchParams(window.location.search).get('token') || '';

// El token ya se leyó y se puede quitar de la barra de direcciones.
try {
  window.history.replaceState(null, '', window.location.pathname);
} catch {
  // El formulario puede continuar aunque el navegador no permita cambiar la URL.
}

function mostrarVista(vista) {
  form.hidden = true;
  vista.hidden = false;
  vista.querySelector('h2').focus();
}

const passwordLargo = (campo) => campo.value.length >= 8;
const passwordsIguales = () => c.password.value === c.password2.value;

const reglas = [
  {
    campo: c.password,
    valido: passwordLargo,
    texto: 'La contraseña debe tener al menos 8 caracteres'
  },
  {
    campo: c.password2,
    valido: passwordsIguales,
    texto: 'Las contraseñas no coinciden'
  }
];

reglas.forEach((r) => Globos.vincular(r.campo, { valido: r.valido, texto: r.texto }));

c.password.addEventListener('input', () => {
  if (c.password2.value) Globos.ocultar(c.password2);
});

if (!/^[0-9a-f]{64}$/.test(token)) {
  mostrarVista(vistaInvalido);
}

form.addEventListener('submit', async (evento) => {
  evento.preventDefault();
  Aviso.ocultar();

  if (!Globos.validar(reglas)) return;

  boton.disabled = true;
  boton.textContent = 'Guardando...';

  const controlador = new AbortController();
  const temporizador = setTimeout(() => controlador.abort(), TIEMPO_MAXIMO_MS);
  let guardado = false;

  try {
    const respuesta = await fetch('/api/auth/restablecer-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token, password: c.password.value }),
      signal: controlador.signal
    });
    const datos = await respuesta.json().catch(() => ({}));

    if (!respuesta.ok) {
      Aviso.mostrar(datos.msg || 'No se pudo cambiar la contraseña');
      return;
    }

    guardado = true;
    form.reset();
    if (datos.msg) textoExito.textContent = datos.msg;
    mostrarVista(vistaExito);
  } catch (error) {
    Aviso.mostrar(error.name === 'AbortError'
      ? 'El servidor tardó demasiado en responder ➜ Intenta de nuevo'
      : 'No se pudo conectar con el servidor ➜ Intenta de nuevo');
  } finally {
    clearTimeout(temporizador);
    if (!guardado) {
      boton.disabled = false;
      boton.textContent = TEXTO_BOTON;
    }
  }
});

function colocarOjito(campo, etiqueta) {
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
}