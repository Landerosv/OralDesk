const form = document.getElementById('formOlvide');
const campoCorreo = form.elements.correo;
const boton = document.getElementById('btnEnviar');
const confirmacion = document.getElementById('confirmacion');
const correoEnviado = document.getElementById('correoEnviado');
const btnOtro = document.getElementById('btnOtro');

const TIEMPO_MAXIMO_MS = 15000;
const ESPERA_REENVIO_S = 30;   // tras un envío correcto, el botón espera para no pedir varios correos seguidos
const TEXTO_BOTON = 'Enviar enlace';
const TEXTO_CORREO = 'Escribe tu correo correctamente';

const correoValido = (c) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(c.value.trim());

let cuentaAtras = null;

// Globo mientras escribe, igual que en el login
Globos.vincular(campoCorreo, { valido: correoValido, texto: TEXTO_CORREO });

// Bloquea el botón unos segundos mostrando cuánto falta
function bloquearReenvio() {
  clearInterval(cuentaAtras);
  let restante = ESPERA_REENVIO_S;
  boton.disabled = true;
  boton.textContent = `Espera ${restante} s`;

  cuentaAtras = setInterval(() => {
    restante--;
    if (restante <= 0) {
      clearInterval(cuentaAtras);
      boton.disabled = false;
      boton.textContent = TEXTO_BOTON;
    } else {
      boton.textContent = `Espera ${restante} s`;
    }
  }, 1000);
}

// Cambia el formulario por la vista de confirmación
function mostrarConfirmacion(correo) {
  correoEnviado.textContent = correo;
  form.hidden = true;
  confirmacion.hidden = false;
  confirmacion.querySelector('h2').focus(); // los lectores de pantalla anuncian el cambio
}

// "Usar otro correo": vuelve al formulario con el correo escrito y seleccionado
btnOtro.addEventListener('click', () => {
  confirmacion.hidden = true;
  form.hidden = false;
  Globos.enfocar(campoCorreo);
  campoCorreo.select();
});

form.addEventListener('submit', async (evento) => {
  evento.preventDefault();
  if (boton.disabled) return;
  Aviso.ocultar();

  if (!Globos.validar([{ campo: campoCorreo, valido: correoValido, texto: TEXTO_CORREO }])) return;

  const correo = campoCorreo.value.trim();
  boton.disabled = true;
  boton.textContent = 'Enviando...';

  const controlador = new AbortController();
  const temporizador = setTimeout(() => controlador.abort(), TIEMPO_MAXIMO_MS);
  let enviado = false;

  try {
    const respuesta = await fetch('/api/auth/olvide-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ correo }),
      signal: controlador.signal
    });
    const datos = await respuesta.json().catch(() => ({}));

    if (!respuesta.ok) {
      Aviso.mostrar(datos.msg || 'No se pudo enviar la solicitud.');
      return;
    }

    enviado = true;
    mostrarConfirmacion(correo);
  } catch (error) {
    Aviso.mostrar(error.name === 'AbortError'
      ? 'El servidor tardó demasiado en responder. Intenta de nuevo.'
      : 'No se pudo conectar con el servidor. Intenta de nuevo.');
  } finally {
    clearTimeout(temporizador);
    if (enviado) {
      bloquearReenvio();   // envío correcto: espera antes de permitir otro
    } else {
      boton.disabled = false;   // falló: puede reintentar de inmediato
      boton.textContent = TEXTO_BOTON;
    }
  }
});