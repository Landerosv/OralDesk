const form = document.getElementById('formRestablecer');
const c = form.elements;
const boton = document.getElementById('btnGuardar');
const vistaExito = document.getElementById('exito');
const textoExito = document.getElementById('textoExito');
const vistaInvalido = document.getElementById('invalido');

const TIEMPO_MAXIMO_MS = 15000;
const TEXTO_BOTON = 'Guardar contraseña';
const token = new URLSearchParams(window.location.search).get('token') || '';

// El enlace ya se leyó: se quita de la barra de direcciones y del historial
try { window.history.replaceState(null, '', window.location.pathname); } catch (e) { /* no pasa nada */ }

// Cambia el formulario por otra vista de la tarjeta
function mostrarVista(vista) {
  form.hidden = true;
  vista.hidden = false;
  vista.querySelector('h2').focus(); // los lectores de pantalla anuncian el cambio
}

// --- Validaciones con globos ---
const passwordLargo = (campo) => campo.value.length >= 8;
const passwordsIguales = () => c.password.value === c.password2.value;

const reglas = [
  { campo: c.password,  valido: passwordLargo,   texto: 'La contraseña debe tener al menos 8 caracteres' },
  { campo: c.password2, valido: passwordsIguales, texto: 'Las contraseñas no coinciden' }
];

reglas.forEach((r) => Globos.vincular(r.campo, { valido: r.valido, texto: r.texto }));

// Si cambia la contraseña 1, el aviso de la 2 se quita hasta que vuelva a escribir
c.password.addEventListener('input', () => {
  if (c.password2.value) Globos.ocultar(c.password2);
});

// --- Enlace inválido: no se muestra el formulario ---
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
      Aviso.mostrar(datos.msg || 'No se pudo cambiar la contraseña.');
      return; // el formulario conserva lo escrito para que corrija
    }

    guardado = true;
    form.reset(); // no dejar las contraseñas escritas en los campos
    if (datos.msg) textoExito.textContent = datos.msg;
    mostrarVista(vistaExito);
  } catch (error) {
    Aviso.mostrar(error.name === 'AbortError'
      ? 'El servidor tardó demasiado en responder. Intenta de nuevo.'
      : 'No se pudo conectar con el servidor. Intenta de nuevo.');
  } finally {
    clearTimeout(temporizador);
    if (!guardado) {
      boton.disabled = false;
      boton.textContent = TEXTO_BOTON;
    }
  }
});