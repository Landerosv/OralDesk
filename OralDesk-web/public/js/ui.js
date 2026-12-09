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
    caja.setAttribute('popover', 'manual');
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
      if (caja.showPopover) {
        try { if (caja.matches(':popover-open')) caja.hidePopover(); caja.showPopover(); } catch (e) { /* sin soporte */ }
      }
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

// Pide confirmación en el diálogo compartido <dialog id="dialogoConfirmar">.
function confirmar(texto, { titulo, aceptar } = {}) {
  const dialogo = document.getElementById('dialogoConfirmar');
  document.getElementById('textoConfirmar').textContent = texto;
  if (titulo) document.getElementById('tituloConfirmar').textContent = titulo;
  if (aceptar) document.getElementById('btnAceptarConfirmar').textContent = aceptar;
  return new Promise((resolver) => {
    dialogo.returnValue = 'cancelar';
    dialogo.addEventListener('close', () => resolver(dialogo.returnValue === 'aceptar'), { once: true });
    dialogo.showModal();
  });
}

// Campo numérico que arranca en 0: al entrar se quita el 0 para escribir directo
// y, si se deja vacío al salir, vuelve a 0 (así nunca queda sin valor)
function vaciarCeroAlEnfocar(...campos) {
  for (const campo of campos) {
    campo.addEventListener('focus', () => {
      if (campo.value !== '' && Number(campo.value) === 0) campo.value = '';
    });
    campo.addEventListener('blur', () => {
      if (campo.value === '') campo.value = '0';
    });
  }
}

// "1 caja", "3 cajas", "2 pares"
function conUnidad(cantidad, unidad) {
  if (!unidad) return String(cantidad);
  if (cantidad === 1) return '1 ' + unidad;
  return cantidad + ' ' + unidad + (/[aeiou]$/.test(unidad) ? 's' : 'es');
}

// Al menos una letra. Sirve para nombres y motivos
function tieneLetra(texto) {
  return /\p{L}/u.test(texto);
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

// Íconos de las acciones de una fila (texto fijo, nunca datos del usuario)
const ICONOS_ACCION = {
  editar: '<path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/><path d="m15 5 4 4"/>',
  desactivar: '<circle cx="12" cy="12" r="10"/><path d="m4.9 4.9 14.2 14.2"/>',
  reactivar: '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/>',
  // Acciones de las citas
  confirmar: '<path d="M8 2v4M16 2v4"/><rect width="18" height="18" x="3" y="4" rx="2"/><path d="M3 10h18"/><path d="m9 16 2 2 4-4"/>',
  atendida: '<rect width="8" height="4" x="8" y="2" rx="1" ry="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><path d="m9 14 2 2 4-4"/>',
  noAsistio: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="m17 8 5 5M22 8l-5 5"/>',
  cancelar: '<circle cx="12" cy="12" r="10"/><path d="m4.9 4.9 14.2 14.2"/>',
  entrada: '<path d="M12 3v12m-5-5 5 5 5-5M4 20h16"/>',
  salida: '<path d="M12 15V3m-5 5 5-5 5 5M4 20h16"/>',
  traspaso: '<path d="M4 8h16m-4-4 4 4-4 4M20 16H4m4-4-4 4 4 4"/>',
  ajuste: '<path d="M4 8h4m4 0h8M4 16h8m4 0h4"/><circle cx="10" cy="8" r="2"/><circle cx="14" cy="16" r="2"/>',
  comprobante: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2Z"/><path d="M9 8h6M9 12h6"/>',
  corregir: '<path d="M4 11a8 8 0 1 1 1.5 5"/><path d="M4 5v6h6"/>',
};

// Botón de ícono con tooltip (lo muestra Tip con data-tip).
function crearBotonIcono(icono, accion, nombre, alHacerClic) {
  const boton = document.createElement('button');
  boton.type = 'button';
  boton.className = 'icono-btn';
  boton.dataset.tip = accion;
  boton.setAttribute('aria-label', accion + ' ' + nombre);
  boton.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + ICONOS_ACCION[icono] + '</svg>';
  boton.addEventListener('click', alHacerClic);
  return boton;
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

// ==========================================================
// Esqueletos de carga ("skeleton")
// Se pintan mientras llegan los datos; el contenido real los reemplaza solo.
// Estilos: sección "Esqueletos de carga" de app.css
// ==========================================================
const Esqueleto = (() => {
  // Cada fila usa un ancho distinto para que no parezca una cuadrícula perfecta
  const VARIACION = [1, .85, .95, .75, .9, .8];

  // Una barra gris animada. ancho y alto son texto CSS ('55%', '1rem'); extra = clases opcionales
  function barra(ancho, alto, extra = '') {
    const b = document.createElement('span');
    b.className = ('skeleton skeleton-barra ' + extra).trim();
    if (ancho) b.style.width = ancho;
    if (alto) b.style.height = alto;
    return b;
  }

  // Tabla fantasma. Una entrada por columna:
  //   { ancho: 9 }                  barra de 9 rem
  //   { ancho: 9, lineas: 2 }       dos líneas (por ejemplo, nombre y código)
  //   { ancho: 3.5, clase: 'num' }  la celda lleva esa clase (alineación a la derecha)
  //   { ancho: 5, alto: '1.5rem', extra: 'skeleton-pastilla' }   barra con alto y forma propios
  //   { ancho: 4.5, grupo: 2 }      dos botones de texto en fila (acciones)
  //   { circulos: 2 }               dos botones redondos (acciones de ícono)
  //   { ancho: 4.5, grupo: 2, circulos: 2 }   las dos cosas juntas, a la derecha
  function tabla(tbody, filas, columnas) {
    tbody.replaceChildren();
    for (let i = 0; i < filas; i++) {
      const factor = VARIACION[i % VARIACION.length];
      const tr = document.createElement('tr');
      tr.className = 'esqueleto-fila';
      tr.setAttribute('aria-hidden', 'true'); // los lectores de pantalla las ignoran

      for (const col of columnas) {
        const td = document.createElement('td');
        if (col.clase) td.className = col.clase;

        if (col.grupo || col.circulos) {
          const acciones = document.createElement('div');
          acciones.className = 'esqueleto-grupo';
          for (let g = 0; g < (col.grupo || 0); g++) {
            // los botones miden siempre lo mismo: aquí no se aplica la variación por fila
            acciones.appendChild(barra(col.ancho + 'rem', '1.4rem', 'skeleton-pastilla'));
          }
          if (col.circulos) {
            const circulos = document.createElement('div');
            circulos.className = 'esqueleto-circulos';
            for (let c = 0; c < col.circulos; c++) {
              const circulo = document.createElement('span');
              circulo.className = 'skeleton skeleton-redondo';
              circulos.appendChild(circulo);
            }
            acciones.appendChild(circulos);
          }
          td.appendChild(acciones);
        } else {
          for (let l = 0; l < (col.lineas || 1); l++) {
            const ancho = col.ancho * factor * (l ? .6 : 1); // la segunda línea es más corta
            td.appendChild(barra(ancho.toFixed(2) + 'rem', l ? '.75rem' : (col.alto || ''), l ? '' : (col.extra || '')));
          }
        }
        tr.appendChild(td);
      }
      tbody.appendChild(tr);
    }
  }

  // Lista fantasma: crearItem(i) devuelve el elemento que va dentro de cada <li>
  function lista(ul, cantidad, crearItem) {
    ul.replaceChildren();
    for (let i = 0; i < cantidad; i++) {
      const li = document.createElement('li');
      li.setAttribute('aria-hidden', 'true');
      li.appendChild(crearItem(i));
      ul.appendChild(li);
    }
  }

  // Barra dentro de un texto: sirve para una cifra o un contador que todavía no llega.
  // El ancho lo define el CSS del contexto; al poner el texto real con textContent, la barra desaparece sola.
  function texto(elemento, ancho) {
    const b = document.createElement('span');
    b.className = 'skeleton skeleton-texto';
    if (ancho) b.style.width = ancho;
    elemento.replaceChildren(b);
  }

  return { barra, tabla, lista, texto };
})();

// ============================================================================
// Tooltip: texto flotante blanco con letras azules al pasar el mouse
// Uso: cualquier elemento con  data-tip="Texto"  (celdas, botones, nombres...)
// ============================================================================
const Tip = (() => {
  const ESPERA_MS = 250;   // pausa antes de mostrarse al pasar el mouse
  const SEPARACION = 8;    // px entre el elemento y el tooltip
  const MARGEN = 8;        // px mínimos al borde de la pantalla
  const conMouse = window.matchMedia('(hover: hover) and (pointer: fine)');

  let caja = null;
  let objetivo = null;     // elemento al que pertenece el tooltip (pendiente o visible)
  let timer = null;

  // Un solo recuadro para toda la página, en la capa superior (queda sobre los diálogos)
  function crear() {
    if (caja) return caja;
    caja = document.createElement('div');
    caja.className = 'tip';
    caja.id = 'tipGlobal';
    caja.setAttribute('role', 'tooltip');
    caja.setAttribute('popover', 'manual');
    document.body.appendChild(caja);
    return caja;
  }

  // Arriba del elemento y centrado; si no cabe, se voltea y se ajusta a los bordes de la pantalla
  function colocar(elemento) {
    const r = elemento.getBoundingClientRect();
    const t = caja.getBoundingClientRect();

    let arriba = elemento.dataset.tipLado !== 'abajo';
    let y = arriba ? r.top - t.height - SEPARACION : r.bottom + SEPARACION;
    if (arriba && y < MARGEN) {
      arriba = false;
      y = r.bottom + SEPARACION;
    } else if (!arriba && y + t.height > window.innerHeight - MARGEN) {
      arriba = true;
      y = r.top - t.height - SEPARACION;
    }

    const x = Math.max(MARGEN, Math.min(r.left + r.width / 2 - t.width / 2, window.innerWidth - t.width - MARGEN));

    caja.style.left = x + 'px';
    caja.style.top = y + 'px';
    caja.dataset.lado = arriba ? 'arriba' : 'abajo'; // de qué lado se desliza al aparecer
  }

  function mostrar(elemento) {
    const texto = elemento.dataset.tip;
    if (!texto || !elemento.isConnected) return;
    crear();
    caja.classList.remove('visible');
    caja.textContent = texto;
    // Se sube al frente de todo (incluso sobre un <dialog> abierto)
    if (caja.showPopover) {
      try { if (caja.matches(':popover-open')) caja.hidePopover(); caja.showPopover(); } catch (e) { /* sin soporte */ }
    }
    colocar(elemento);
    void caja.offsetWidth; // fuerza al navegador a "ver" el estado oculto para que anime
    caja.classList.add('visible');
    elemento.setAttribute('aria-describedby', caja.id);
  }

  function ocultar() {
    clearTimeout(timer);
    if (objetivo) {
      objetivo.removeAttribute('aria-describedby');
      objetivo = null;
    }
    if (caja) caja.classList.remove('visible');
  }

  const buscar = (e) => (e.target instanceof Element ? e.target.closest('[data-tip]') : null);

  // Mouse: aparece tras una breve pausa
  document.addEventListener('mouseover', (e) => {
    if (!conMouse.matches) return;
    if (objetivo && !objetivo.isConnected) ocultar(); // la fila se repintó con el tooltip visible
    const elemento = buscar(e);
    if (!elemento || elemento === objetivo) return;
    ocultar();
    objetivo = elemento;
    timer = setTimeout(() => mostrar(elemento), ESPERA_MS);
  });

  document.addEventListener('mouseout', (e) => {
    const elemento = buscar(e);
    if (!elemento || elemento !== objetivo) return;
    if (e.relatedTarget instanceof Node && elemento.contains(e.relatedTarget)) return; // sigue dentro del mismo elemento
    ocultar();
  });

  // Teclado: aparece al llegar con Tab
  document.addEventListener('focusin', (e) => {
    const elemento = buscar(e);
    if (!elemento || !elemento.matches(':focus-visible')) return;
    ocultar();
    objetivo = elemento;
    mostrar(elemento);
  });
  document.addEventListener('focusout', ocultar);

  // Se quita al hacer clic, desplazarse, redimensionar o pulsar Escape
  document.addEventListener('pointerdown', ocultar);
  document.addEventListener('click', ocultar);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') ocultar(); });
  window.addEventListener('scroll', ocultar, true);
  window.addEventListener('resize', ocultar);

  return { ocultar };
})();

// ==========================================================
// Encabezado compartido de las pantallas internas
// Cada pantalla lo llama con su sesión:  if (sesion) iniciarEncabezado(sesion);
// ==========================================================

function iniciarEncabezado(sesion) {
  const usuario = sesion.usuario;
  const nombre = usuario.nombre || '';
  const iniciales = nombre.trim().split(/\s+/).slice(0, 2).map((p) => p.charAt(0).toUpperCase()).join('');

  document.getElementById('avatarIniciales').textContent = iniciales || '?';
  document.getElementById('menuNombre').textContent = nombre;
  document.getElementById('menuRol').textContent = usuario.rol || '';

  // Reportes y Usuarios solo para el propietario
  const esPropietario = usuario.rol === 'propietario';
  document.getElementById('enlaceReportes').hidden = !esPropietario;
  document.getElementById('enlaceUsuarios').hidden = !esPropietario;

  // Menús desplegables: uno abierto a la vez
  const menus = [...document.querySelectorAll('.app-header .desplegable')];

  function cerrar(menu) {
    menu.classList.remove('abierto');
    menu.querySelector('.desplegable-btn').setAttribute('aria-expanded', 'false');
  }

  for (const menu of menus) {
    const boton = menu.querySelector('.desplegable-btn');
    boton.addEventListener('click', () => {
      const estabaAbierto = menu.classList.contains('abierto');
      menus.forEach(cerrar);
      if (!estabaAbierto) {
        menu.classList.add('abierto');
        boton.setAttribute('aria-expanded', 'true');
      }
    });
  }

  // Clic fuera o Escape cierran los menús
  document.addEventListener('click', (e) => {
    for (const menu of menus) if (!menu.contains(e.target)) cerrar(menu);
  });

  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    const abierto = menus.find((m) => m.classList.contains('abierto'));
    if (!abierto) return;
    cerrar(abierto);
    abierto.querySelector('.desplegable-btn').focus();
  });
}

// ==========================================================
// Utilidades de tablas y formularios (Inventario y Catálogo)
// ==========================================================

// Se envuelve en una función y se publica en window: así otras pantallas pueden
// declarar sus propios const $, dinero, LIMITE… sin chocar con estos nombres.
(() => {
  const $ = (id) => document.getElementById(id);

  const ERROR_RED = 'No se pudo conectar con el servidor ➜ Intenta de nuevo';
  const LIMITE = 20; // filas por página

  const CATEGORIAS = {
    material: 'Material', instrumental: 'Instrumental', medicamento: 'Medicamento', desechable: 'Desechable',
    limpieza: 'Limpieza', oficina: 'Oficina', otro: 'Otro'
  };

  const dinero = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' });

  // ---------- Aviso de "Cargando…" ----------
  // Varias cargas pueden correr a la vez: el aviso se quita cuando termina la última,
  // salvo que alguna haya fallado (el mensaje de error se queda).
  let cargasEnCurso = 0;
  let cargaConError = false;

  function iniciarCarga() {
    if (cargasEnCurso === 0) cargaConError = false;
    cargasEnCurso++;
    Aviso.cargando('Cargando…');
  }

  function terminarCarga(conError = false) {
    if (conError) cargaConError = true;
    cargasEnCurso--;
    if (cargasEnCurso === 0 && !cargaConError) Aviso.ocultar();
  }

  // ---------- Selects y tablas ----------

  // new Option() pone el texto como texto, nunca como HTML
  function llenarSelect(select, opciones, primera) {
    const anterior = select.value;
    select.innerHTML = '';
    if (primera) select.appendChild(new Option(primera, ''));
    for (const o of opciones) select.appendChild(new Option(o.texto, o.valor));
    if ([...select.options].some((o) => o.value === anterior)) select.value = anterior;
  }

  function crearBoton(texto, alHacerClic, clase = 'boton discreto') {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = clase;
    b.textContent = texto;
    b.addEventListener('click', alHacerClic);
    return b;
  }

  // contenido puede ser texto o un elemento (insignia, dos líneas, botones)
  function crearCelda(tr, contenido, clase) {
    const td = document.createElement('td');
    if (clase) td.className = clase;
    if (contenido instanceof Node) td.appendChild(contenido);
    else td.textContent = contenido; // texto, nunca HTML
    tr.appendChild(td);
    return td;
  }

  // Texto principal con una línea secundaria debajo (por ejemplo, nombre y código)
  function dosLineas(principal, secundaria) {
    const fragmento = document.createDocumentFragment();
    const linea = document.createElement('span');
    linea.textContent = principal;
    fragmento.appendChild(linea);
    if (secundaria) {
      const sub = document.createElement('span');
      sub.className = 'sub';
      sub.textContent = secundaria;
      fragmento.appendChild(sub);
    }
    return fragmento;
  }

  // Fila que ocupa todo el ancho cuando no hay resultados
  function filaVacia(tbody, columnas, texto) {
    const tr = document.createElement('tr');
    crearCelda(tr, texto, 'vacio').colSpan = columnas;
    tbody.appendChild(tr);
  }

  // Los ids llevan el prefijo de la tabla: contadorEx, paginacionEx, infoPaginaEx, btnAnteriorEx, btnSiguienteEx
  // Si todo cabe en una página, la paginación se oculta
  function pintarPaginacion(prefijo, pagina, paginas, total, nombre) {
    $('contador' + prefijo).textContent = total ? total + ' ' + nombre : '';
    $('paginacion' + prefijo).hidden = paginas <= 1;
    $('infoPagina' + prefijo).textContent = 'Página ' + pagina + ' de ' + paginas;
    $('btnAnterior' + prefijo).disabled = pagina <= 1;
    $('btnSiguiente' + prefijo).disabled = pagina >= paginas;
  }

  Object.assign(window, {
    $, ERROR_RED, LIMITE, CATEGORIAS, dinero,
    iniciarCarga, terminarCarga, llenarSelect, crearBoton, crearCelda,
    dosLineas, filaVacia, pintarPaginacion
  });
})();

// Botones del diálogo de confirmación 
(() => {
  const dialogo = document.getElementById('dialogoConfirmar');
  if (!dialogo) return;
  document.getElementById('btnAceptarConfirmar').addEventListener('click', () => dialogo.close('aceptar'));
  document.getElementById('btnCancelarConfirmar').addEventListener('click', () => dialogo.close('cancelar'));
})();
