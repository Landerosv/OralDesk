// =========================================================
// Utilidades de interfaz para las pantallas internas
// (por ahora: Inventario y Catálogo de productos).
// Se carga después de auth.js y antes del script de cada pantalla.
// =========================================================

const reducirMovimiento = window.matchMedia('(prefers-reduced-motion: reduce)');

// Muestra un mensaje en una línea de estado.
// tipo: 'ok' (se guardó), 'error', 'info' (texto normal) o 'cargando' (solo se ve si tarda)
function avisar(elemento, texto, tipo = 'info') {
  elemento.classList.remove('ok', 'error', 'info', 'cargando');
  elemento.textContent = texto || '';
  if (!texto) return;
  elemento.classList.add(tipo);
  if (tipo === 'cargando') return; // el CSS lo muestra con retraso

  // Entrada breve: deja claro que el mensaje es nuevo aunque se parezca al anterior
  const cuadros = reducirMovimiento.matches
    ? [{ opacity: 0 }, { opacity: 1 }]
    : [{ opacity: 0, transform: 'translateY(-4px)' }, { opacity: 1, transform: 'none' }];
  elemento.animate(cuadros, { duration: 180, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' });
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
