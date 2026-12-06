// =========================================================
// Utilidades de interfaz para las pantallas internas
// Se carga después de auth.js y antes del script de cada pantalla.
// =========================================================

const reducirMovimiento = window.matchMedia('(prefers-reduced-motion: reduce)');

// Aviso flotante para mensajes generales (errores de servidor, éxito, carga).
// Los globos de cada campo son el módulo Globos, más abajo.
const Aviso = (() => {
  const DURACION_MS = 4500;     // cuánto dura un aviso normal en pantalla
  const SALIDA_MS = 300;        // lo que tarda en bajar y desvanecerse
  const RETRASO_CARGA_MS = 400; // "cargando" solo aparece si la espera dura más que esto

  let caja = null;
  let visible = false;   // el aviso está en pantalla
  let saliendo = false;  // el aviso se está yendo (animación de salida en curso)
  let timer = null, timerEntrada = null, timerSalida = null, timerCarga = null;

  // Crea el recuadro una sola vez y lo agrega al final del <body>
  function crear() {
    if (caja) return caja;
    caja = document.createElement('div');
    caja.className = 'aviso';
    caja.setAttribute('role', 'status');
    caja.setAttribute('aria-live', 'polite'); // los lectores de pantalla lo anuncian
    document.body.appendChild(caja);
    return caja;
  }

  // Inicia la animación de salida (el texto se queda mientras se desvanece)
  function salir() {
    if (!visible) return;
    visible = false;
    saliendo = true;
    caja.classList.remove('visible');
    clearTimeout(timerSalida);
    timerSalida = setTimeout(() => { saliendo = false; }, SALIDA_MS);
  }

  // Muestra un mensaje. Si ya había uno, ese sale primero y luego entra el nuevo.
  //   persistente: true => no se quita solo (para "cargando")
  function mostrar(texto, { persistente = false, duracion = DURACION_MS } = {}) {
    clearTimeout(timerCarga);
    if (!texto) return ocultar();

    crear();
    clearTimeout(timer);
    clearTimeout(timerEntrada);

    const espera = (visible || saliendo) ? SALIDA_MS : 0;
    salir();

    timerEntrada = setTimeout(() => {
      caja.textContent = texto;
      void caja.offsetWidth; // fuerza al navegador a "ver" el estado oculto para que anime
      caja.classList.add('visible');
      visible = true;
      if (!persistente) timer = setTimeout(salir, duracion);
    }, espera);
  }

  // Mensaje de carga: espera un momento antes de aparecer (para no parpadear
  // si la respuesta es rápida) y se queda hasta que llegue otro mensaje u ocultar()
  function cargando(texto) {
    clearTimeout(timerCarga);
    timerCarga = setTimeout(() => mostrar(texto, { persistente: true }), RETRASO_CARGA_MS);
  }

  function ocultar() {
    clearTimeout(timerCarga);
    clearTimeout(timer);
    clearTimeout(timerEntrada);
    salir();
  }

  return { mostrar, cargando, ocultar };
})();

// Compatibilidad: las pantallas internas (Inventario, Catálogo) llaman a avisar(elemento, texto, tipo).
// Ahora ese mensaje sale en el aviso flotante, y el elemento de estado se deja vacío.
//   tipo 'cargando' => se queda hasta que llegue otro mensaje; texto vacío => oculta el aviso
function avisar(elemento, texto, tipo = 'info') {
  if (elemento) elemento.textContent = '';
  if (!texto) return Aviso.ocultar();
  if (tipo === 'cargando') return Aviso.cargando(texto);
  Aviso.mostrar(texto);
}

// Si el elemento quedó fuera de la vista (o muy abajo), lo trae arriba, sin animación.
// Si ya se ve (por ejemplo, el formulario fijo a la derecha), no mueve nada.
function asegurarVisible(elemento) {
  const caja = elemento.getBoundingClientRect();
  if (caja.top < 0 || caja.top > window.innerHeight * 0.6) elemento.scrollIntoView({ block: 'start' });
}

// Para ir a otra sección en acciones ocasionales: desplazamiento suave, salvo con movimiento reducido
function desplazarA(elemento) {
  elemento.scrollIntoView({ block: 'start', behavior: reducirMovimiento.matches ? 'auto' : 'smooth' });
}

// "1 caja", "3 cajas", "2 pares"
function conUnidad(cantidad, unidad) {
  if (!unidad) return String(cantidad);
  if (cantidad === 1) return '1 ' + unidad;
  return cantidad + ' ' + unidad + (/[aeiou]$/.test(unidad) ? 's' : 'es');
}

// Íconos de las insignias (texto fijo, nunca datos del usuario)
const ICONOS_INSIGNIA = {
  ok: '<path d="M3.5 8.5 6.5 11.5 12.5 4.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
  aviso: '<path d="M8 2.2 14.3 13.2H1.7Z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><path d="M8 6.4v3.2" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><circle cx="8" cy="11.4" r=".85" fill="currentColor"/>',
  error: '<circle cx="8" cy="8" r="6.2" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M5.9 5.9 10.1 10.1M10.1 5.9 5.9 10.1" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>',
  neutra: '<circle cx="8" cy="8" r="2.6" fill="currentColor"/>',
  entrada: '<path d="M8 2.5v8M4.8 7.5 8 10.7l3.2-3.2M3 13.5h10" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>',
  salida: '<path d="M8 10.5v-8M4.8 5.5 8 2.3l3.2 3.2M3 13.5h10" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>',
  traspaso: '<path d="M2.5 5.5h10M10 3l2.5 2.5L10 8M13.5 10.5h-10M6 8l-2.5 2.5L6 13" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>',
  ajuste: '<path d="M3 5h10M3 11h10" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><circle cx="6" cy="5" r="1.9" fill="currentColor"/><circle cx="10" cy="11" r="1.9" fill="currentColor"/>'
};

// Insignia de estado: siempre ícono + texto, para que el color nunca sea la única señal
function crearInsignia(texto, tono = 'neutra', icono = tono) {
  const insignia = document.createElement('span');
  insignia.className = 'insignia ' + tono;
  insignia.innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true">' + (ICONOS_INSIGNIA[icono] || ICONOS_INSIGNIA.neutra) + '</svg>';
  insignia.append(texto);
  return insignia;
}

// Safari en iPhone solo muestra :active (la señal de "presionado") si la página escucha toques
document.addEventListener('touchstart', () => {}, { passive: true });


// Módulo compartido para los globos de validación (estilo .globo en estilos.css)
const Globos = (() => {
  const ESPERA_TECLEO_MS = 1100;  // pausa tras teclear antes de mostrar el globo
  const ESPERA_ENFOQUE_MS = 300;  // pausa al llegar a un campo vacío

  // Guarda el globo y el temporizador de cada campo
  const registro = new WeakMap();

  // Evita que un enfoque hecho por código dispare los globos
  let enfocando = false;

  // Devuelve { el, timer } del campo; crea el div .globo si no existe
  function obtener(campo) {
    let g = registro.get(campo);
    if (g) return g;

    const contenedor = campo.closest('.campo, .campo-reg') || campo.parentElement;
    if (getComputedStyle(contenedor).position === 'static') {
      contenedor.style.position = 'relative'; // el globo se posiciona respecto a este contenedor
    }

    let el = contenedor.querySelector(':scope > .globo');
    if (!el) {
      el = document.createElement('div');
      el.className = 'globo';
      el.setAttribute('role', 'alert');
      contenedor.appendChild(el);
    }

    g = { el, timer: null };
    registro.set(campo, g);
    return g;
  }

  function mostrar(campo, texto) {
    const g = obtener(campo);
    clearTimeout(g.timer);
    g.el.textContent = texto;
    g.el.classList.add('visible');
  }

  function ocultar(campo) {
    const g = obtener(campo);
    clearTimeout(g.timer);
    g.el.classList.remove('visible');
  }

  // Muestra el globo después de "espera" ms, solo si la condición sigue cumpliéndose
  function programar(campo, texto, espera, condicion) {
    const g = obtener(campo);
    clearTimeout(g.timer);
    g.timer = setTimeout(() => { if (condicion()) mostrar(campo, texto); }, espera);
  }

  // Enfoca un campo desde código sin disparar los globos de "focus"
  function enfocar(campo) {
    enfocando = true;
    campo.focus();
    enfocando = false;
  }

  // Conecta un campo: el globo aparece cuando el usuario deja de teclear y el valor no es válido
  //   valido:    (campo) => true/false
  //   texto:     string o (campo) => string
  //   alEnfocar: si es true, también avisa al llegar al campo cuando está inválido
  function vincular(campo, { valido, texto, espera = ESPERA_TECLEO_MS, alEnfocar = false }) {
    const obtenerTexto = () => (typeof texto === 'function' ? texto(campo) : texto);
    const hayError = () => document.activeElement === campo && !valido(campo);

    campo.addEventListener('input', () => {
      ocultar(campo);
      programar(campo, obtenerTexto(), espera, hayError);
    });

    campo.addEventListener('blur', () => ocultar(campo));

    if (alEnfocar) {
      campo.addEventListener('focus', () => {
        if (enfocando) return;
        programar(campo, obtenerTexto(), ESPERA_ENFOQUE_MS, hayError);
      });
    }
  }

  // Revisa una lista de reglas en orden. Si alguna falla: enfoca ese campo,
  // muestra su globo y devuelve false. Si todas pasan, devuelve true.
  //   reglas = [{ campo, valido: (campo) => bool, texto: 'mensaje' }, ...]
  function validar(reglas) {
    for (const r of reglas) {
      if (!r.valido(r.campo)) {
        enfocar(r.campo);
        mostrar(r.campo, typeof r.texto === 'function' ? r.texto(r.campo) : r.texto);
        return false;
      }
    }
    return true;
  }

  return { mostrar, ocultar, programar, enfocar, vincular, validar, ESPERA_TECLEO_MS, ESPERA_ENFOQUE_MS };
})();