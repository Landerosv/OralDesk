const form = document.getElementById('formLogin');
const campoCorreo = document.getElementById('correo');
const campoPassword = document.getElementById('password');
const casillaRecordar = document.getElementById('recordar');
const mensaje = document.getElementById('mensaje');
const boton = document.getElementById('btnEntrar');
const TIEMPO_MAXIMO_MS = 15000;

// --- Avisos flotantes (globos) de validación ---
const ESPERA_TECLEO_MS = 1100;   // pausa tras teclear antes de mostrar el globo
const ESPERA_ENFOQUE_MS = 300;  // pausa al llegar a la contraseña vacía
const TEXTO_CORREO = 'Escribe tu correo correctamente';
const TEXTO_PASSWORD = 'Escribe tu contraseña';

const globos = {
  correo:   { el: document.getElementById('globoCorreo'),   timer: null },
  password: { el: document.getElementById('globoPassword'), timer: null }
};

// Evita que un enfoque hecho por código (error del servidor) dispare los globos
let enfoqueProgramado = false;

function mostrarGlobo(clave, texto) {
  const g = globos[clave];
  clearTimeout(g.timer);
  g.el.textContent = texto;
  g.el.classList.add('visible');
}

function ocultarGlobo(clave) {
  const g = globos[clave];
  clearTimeout(g.timer);
  g.el.classList.remove('visible');
}

function programarGlobo(clave, texto, espera, condicion) {
  const g = globos[clave];
  clearTimeout(g.timer);
  g.timer = setTimeout(() => { if (condicion()) mostrarGlobo(clave, texto); }, espera);
}

function correoValido() {
  return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(campoCorreo.value.trim());
}

// Correo: el globo aparece solo cuando el usuario deja de teclear
campoCorreo.addEventListener('input', () => {
  ocultarGlobo('correo');
  programarGlobo('correo', TEXTO_CORREO, ESPERA_TECLEO_MS,
    () => document.activeElement === campoCorreo && !correoValido());
});
campoCorreo.addEventListener('blur', () => ocultarGlobo('correo'));

campoPassword.addEventListener('focus', () => {
  if (enfoqueProgramado) return;
  if (!correoValido()) {
    mostrarGlobo('correo', TEXTO_CORREO); // solo avisa, no quita el foco
    return;
  }
  if (!campoPassword.value) {
    programarGlobo('password', TEXTO_PASSWORD, ESPERA_ENFOQUE_MS,
      () => document.activeElement === campoPassword && !campoPassword.value);
  }
});

campoPassword.addEventListener('input', () => {
  ocultarGlobo('password');
  if (!campoPassword.value) {
    programarGlobo('password', TEXTO_PASSWORD, ESPERA_TECLEO_MS,
      () => document.activeElement === campoPassword && !campoPassword.value);
  }
});

campoPassword.addEventListener('blur', () => {
  ocultarGlobo('password');
  ocultarGlobo('correo'); // si el globo del correo estaba visible, se va al salir
});

// --- Mensaje inferior: solo errores del servidor o de sesión ---
function mostrarError(texto, campo) {
  mensaje.textContent = texto;
  if (campo) {
    enfoqueProgramado = true;
    campo.focus(); // lleva el cursor al campo que hay que corregir
    enfoqueProgramado = false;
  }
}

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

// El aviso inferior desaparece en cuanto el usuario vuelve a escribir
form.addEventListener('input', () => { mensaje.textContent = ''; });

form.addEventListener('submit', async (evento) => {
  evento.preventDefault();
  mostrarError('');
  const correo = campoCorreo.value.trim();
  const password = campoPassword.value;

  // Validaciones: se muestran como globo junto al campo
  if (!correoValido()) {
    enfoqueProgramado = true;
    campoCorreo.focus();
    enfoqueProgramado = false;
    return mostrarGlobo('correo', TEXTO_CORREO);
  }
  if (!password) {
    enfoqueProgramado = true;
    campoPassword.focus();
    enfoqueProgramado = false;
    return mostrarGlobo('password', TEXTO_PASSWORD);
  }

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
      campoPassword.value = ''; // el servidor rechazó los datos: se borra la contraseña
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