// ---------- Sesión: saludo, iniciales y enlaces según el rol ----------
const sesion = validarAcceso();
if (sesion) {
  document.getElementById('saludo').textContent = 'Hola, ' + sesion.usuario.nombre;
  document.getElementById('enlaceUsuarios').hidden = sesion.usuario.rol !== 'propietario';
  document.getElementById('enlaceReportes').hidden = sesion.usuario.rol !== 'propietario';

  // Iniciales y datos del menú de usuario
  const nombreCompleto = (sesion.usuario.nombre || '').trim();
  const partes = nombreCompleto.split(/\s+/).filter(Boolean);
  document.getElementById('avatarIniciales').textContent = ((partes[0] || '?')[0] + (partes[1] ? partes[1][0] : '')).toUpperCase();
  document.getElementById('menuNombre').textContent = nombreCompleto;
  document.getElementById('menuRol').textContent = sesion.usuario.rol || '';
}

// ---------- Datos de los paneles (citas, saldos, inventario) ----------
(() => {
  const $ = (id) => document.getElementById(id);
  const ZONA_DEFECTO = 'America/Mexico_City';
  const dinero = (n) => Number(n).toLocaleString('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 0 });
  const aTexto = (f) => f.toLocaleDateString('en-CA'); // AAAA-MM-DD
  const enDias = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return aTexto(d); };
  const zonaDe = (c) => (c.sucursalId && c.sucursalId.zonaHoraria) || ZONA_DEFECTO;
  const fechaLocal = (c) => new Date(c.inicio).toLocaleDateString('en-CA', { timeZone: zonaDe(c) });
  const horaLocal = (c) => new Date(c.inicio).toLocaleTimeString('en-GB', { timeZone: zonaDe(c), hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const nombreDe = (p) => (p ? ((p.nombre || '') + ' ' + (p.apellidos || '')).trim() : '—');

  // Insignia ámbar con ícono de advertencia. Usa la clase propia "alerta" (no "aviso",
  // que es la del aviso flotante de ui.js y podría chocar con sus estilos).
  function insigniaAlerta(texto) {
    const insignia = crearInsignia(texto, 'neutra', 'aviso');
    insignia.classList.add('alerta');
    return insignia;
  }

  function el(etiqueta, clase, texto) {
    const nodo = document.createElement(etiqueta);
    if (clase) nodo.className = clase;
    if (texto !== undefined) nodo.textContent = texto; // texto, nunca HTML
    return nodo;
  }
  function setStat(id, valor, nota) {
    const tarjeta = $(id);
    tarjeta.querySelector('strong').textContent = valor;
    if (nota !== undefined) tarjeta.querySelector('span').textContent = nota;
  }
  function aviso(idLista, texto) {
    $(idLista).replaceChildren(el('li', 'vacio', texto));
  }
  // Los errores generales salen en el aviso flotante, una sola vez aunque fallen varios bloques
  let avisoMostrado = false;
  function falla(texto) {
    if (avisoMostrado) return;
    avisoMostrado = true;
    Aviso.mostrar(texto);
  }
  function errorDe(r) {
    if (r.status === 403) return 'Tu rol no tiene acceso a esta información.'; // es esperado: se queda en la tarjeta
    falla((r.datos && r.datos.msg) || 'No se pudieron cargar algunos datos.');
    return 'No se pudo cargar.';
  }
  function llenar(idLista, filas) {
    const ul = $(idLista);
    ul.replaceChildren();
    filas.forEach((fila) => { const li = document.createElement('li'); li.appendChild(fila); ul.appendChild(li); });
  }

  // ---- Fecha de hoy ----
  const fecha = new Date().toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long' });
  $('fechaHoy').textContent = fecha.charAt(0).toUpperCase() + fecha.slice(1) + '\nEsto es lo que hay hoy en tu consultorio.';

  // ---- Citas: próximos 7 días (mismo rango que la pantalla de citas) ----
  async function cargarCitas() {
    const r = await api('/api/citas?' + new URLSearchParams({ desde: aTexto(new Date()), hasta: enDias(6) }).toString());
    if (!r.ok) { aviso('listaCitas', errorDe(r)); return; }
    const ahora = new Date();
    const hoyTxt = aTexto(ahora);
    const manana = enDias(1);
    const todas = r.datos.datos;
    const abiertas = todas.filter((c) => c.estado === 'pendiente' || c.estado === 'confirmada');

    const deHoy = todas.filter((c) => fechaLocal(c) === hoyTxt && !['cancelada', 'noAsistio'].includes(c.estado)).length;
    const porVenir = abiertas.filter((c) => fechaLocal(c) === hoyTxt && new Date(c.fin) >= ahora).length;
    setStat('statCitas', deHoy, porVenir ? porVenir + ' por venir hoy' : 'ninguna por venir');

    const proximas = abiertas
      .filter((c) => new Date(c.fin) >= ahora)
      .sort((a, b) => new Date(a.inicio) - new Date(b.inicio))
      .slice(0, 6);
    if (!proximas.length) { aviso('listaCitas', 'No hay citas próximas.'); return; }

    llenar('listaCitas', proximas.map((c) => {
      const f = fechaLocal(c);
      const dia = f === hoyTxt ? 'Hoy' : f === manana ? 'Mañana'
        : new Date(f + 'T12:00:00').toLocaleDateString('es-MX', { weekday: 'short', day: 'numeric' });
      const fila = el('div', 'fila');
      const hora = el('div', 'fila-hora');
      hora.append(el('b', '', horaLocal(c)), el('small', '', dia));
      const info = el('div', 'fila-info');
      info.append(el('b', '', nombreDe(c.pacienteId)),
        el('small', '', c.motivo + (c.dentistaId ? ' · ' + c.dentistaId.nombre : '')));
      fila.append(hora, info, c.estado === 'confirmada' ? crearInsignia('Confirmada', 'ok') : insigniaAlerta('Pendiente'));
      return fila;
    }));
  }

  // ---- Pacientes activos ----
  async function cargarPacientes() {
    const r = await api('/api/pacientes?activo=true&limite=1');
    if (r.ok && typeof r.datos.total === 'number') setStat('statPacientes', r.datos.total);
  }

  // ---- Saldos pendientes ----
  async function cargarSaldos() {
    const r = await api('/api/cuentas?pagina=1&limite=5');
    if (!r.ok) { aviso('listaSaldos', errorDe(r)); return; }
    const d = r.datos;
    setStat('statSaldos', dinero(d.totalPendiente), d.total + (d.total === 1 ? ' paciente con saldo' : ' pacientes con saldo'));
    if (!d.datos.length) { aviso('listaSaldos', 'Nadie tiene saldo pendiente.'); return; }
    llenar('listaSaldos', d.datos.map((c) => {
      const p = c.pacienteId || {};
      const fila = p._id ? el('a', 'fila') : el('div', 'fila');
      if (p._id) fila.href = 'cobros.html?id=' + encodeURIComponent(p._id);
      const info = el('div', 'fila-info');
      info.append(el('b', '', nombreDe(p)));
      if (p.telefono) info.appendChild(el('small', '', p.telefono));
      fila.append(info, el('div', 'fila-valor', dinero(c.saldo)));
      return fila;
    }));
  }

  // ---- Inventario bajo ----
  async function cargarInventario() {
    const [resumen, agotados, bajos] = await Promise.all([
      api('/api/inventario/resumen'),
      api('/api/inventario/existencias?estado=agotado&limite=5'),
      api('/api/inventario/existencias?estado=bajo&limite=5')
    ]);
    if (resumen.ok) {
      const t = resumen.datos.totales;
      setStat('statStock', t.bajoMinimo, t.agotados + (t.agotados === 1 ? ' agotado' : ' agotados'));
    }
    if (!agotados.ok && !bajos.ok) { aviso('listaStock', errorDe(bajos)); return; }
    const vistos = new Set();
    const filas = [...(agotados.ok ? agotados.datos.datos : []), ...(bajos.ok ? bajos.datos.datos : [])]
      .filter((e) => !vistos.has(e._id) && vistos.add(e._id))
      .slice(0, 5);
    if (!filas.length) { aviso('listaStock', 'Inventario en orden.'); return; }
    llenar('listaStock', filas.map((e) => {
      const fila = el('div', 'fila');
      const info = el('div', 'fila-info');
      const sucursal = e.sucursal ? e.sucursal.nombre : '';
      const detalle = e.cantidad === 0
        ? sucursal
        : conUnidad(e.cantidad, e.producto.unidad) + ' · mínimo ' + e.minimoEfectivo + ' · ' + sucursal;
      const barra = el('div', 'barra');
      const relleno = el('i');
      relleno.style.width = (e.minimoEfectivo ? Math.min(100, Math.round(e.cantidad / e.minimoEfectivo * 100)) : 0) + '%';
      barra.appendChild(relleno);
      info.append(el('b', '', e.producto.nombre), el('small', '', detalle), barra);
      fila.append(info, e.cantidad === 0 ? crearInsignia('Agotado', 'error') : insigniaAlerta('Bajo mínimo'));
      return fila;
    }));
  }

  // Cada bloque carga por su cuenta: si uno falla, los demás siguen
  async function ejecutar(funcion, idLista) {
    try { await funcion(); } catch (error) {
      falla('No se pudo conectar con el servidor. Intenta de nuevo.');
      if (idLista) aviso(idLista, 'No se pudo cargar.');
    }
  }
  if (sesion) {
    ejecutar(cargarCitas, 'listaCitas');
    ejecutar(cargarPacientes);
    ejecutar(cargarSaldos, 'listaSaldos');
    ejecutar(cargarInventario, 'listaStock');
  }
})();


// ---------- Menús desplegables (Finanzas, Productos y usuario) ----------
(() => {
  const grupos = [...document.querySelectorAll('.desplegable')];
  const boton = (g) => g.querySelector('.desplegable-btn');
  function cerrar(excepto) {
    grupos.forEach((g) => {
      if (g === excepto) return;
      g.classList.remove('abierto');
      boton(g).setAttribute('aria-expanded', 'false');
    });
  }
  grupos.forEach((g) => {
    boton(g).addEventListener('click', () => {
      const abrir = !g.classList.contains('abierto');
      cerrar(g);
      g.classList.toggle('abierto', abrir);
      boton(g).setAttribute('aria-expanded', String(abrir));
    });
  });
  document.addEventListener('click', (e) => { if (!e.target.closest('.desplegable')) cerrar(); });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    const abierto = grupos.find((g) => g.classList.contains('abierto'));
    if (abierto) { cerrar(); boton(abierto).focus(); }
  });
})();
