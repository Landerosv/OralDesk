// ---------- Sesión: encabezado y saludo ----------
const sesion = validarAcceso();
if (sesion) {
  iniciarEncabezado(sesion);
  document.getElementById('saludo').textContent = 'Hola, ' + sesion.usuario.nombre;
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

  // Nombre corto para las listas: primer nombre + primer apellido 
  // Los apellidos con partícula se respetan: "De la Cruz Pérez" → "De la Cruz".
  const PARTICULAS = new Set(['de', 'del', 'la', 'las', 'los', 'y', 'san', 'santa']);
  const primerNombre = (texto) => String(texto || '').trim().split(/\s+/)[0] || '';
  function primerApellido(texto) {
    const salida = [];
    for (const palabra of String(texto || '').trim().split(/\s+/).filter(Boolean)) {
      salida.push(palabra);
      if (!PARTICULAS.has(palabra.toLowerCase())) break;
    }
    return salida.join(' ');
  }
  const nombreDe = (p) => (p ? (primerNombre(p.nombre) + ' ' + primerApellido(p.apellidos)).trim() || '—' : '—');
  const nombreCompleto = (p) => (p ? ((p.nombre || '') + ' ' + (p.apellidos || '')).trim() : '');  
  
  // El nombre completo sale en un tooltip solo cuando el nombre corto lo recorta
  function nombreConTip(p) {
    const nodo = el('b', '', nombreDe(p));
    const completo = nombreCompleto(p);
    if (completo && completo !== nodo.textContent) nodo.dataset.tip = completo;
    return nodo;
  }
  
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
    tarjeta.querySelector('strong').textContent = valor; // reemplaza la barra fantasma
    if (nota !== undefined) tarjeta.querySelector(':scope > span').textContent = nota;
  }

    // Si una cifra no pudo cargar, las barras fantasma no se quedan para siempre
  function sinDato(id) {
    const tarjeta = $(id);
    const cifra = tarjeta.querySelector('strong');
    if (cifra.querySelector('.skeleton')) cifra.textContent = '—';
    const nota = tarjeta.querySelector(':scope > span');
    if (nota.querySelector('.skeleton')) nota.textContent = 'No disponible';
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

  // ---- Esqueletos de carga: filas "fantasma" con la forma de las reales ----
  const esqueletoCita = () => {
    const fila = el('div', 'fila');
    const hora = el('div', 'fila-hora');
    hora.append(Esqueleto.barra('2.4rem', '1rem'), Esqueleto.barra('1.6rem', '.7rem'));
    const info = el('div', 'fila-info');
    info.append(Esqueleto.barra('55%', '1rem'), Esqueleto.barra('35%', '.75rem'));
    fila.append(hora, info, Esqueleto.barra('5.5rem', '1.6rem', 'skeleton-pastilla'));
    return fila;
  };

  const esqueletoSaldo = () => {
    const fila = el('div', 'fila fila-esqueleto');
    const info = el('div', 'fila-info');
    info.append(Esqueleto.barra('60%', '1rem'), Esqueleto.barra('35%', '.75rem'));
    fila.append(info, Esqueleto.barra('4rem', '1.1rem'));
    return fila;
  };

  const esqueletoStock = () => {
    const fila = el('div', 'fila fila-esqueleto');
    const info = el('div', 'fila-info');
    info.append(Esqueleto.barra('55%', '1rem'), Esqueleto.barra('70%', '.75rem'), Esqueleto.barra('100%', '6px'));
    fila.append(info, Esqueleto.barra('5.5rem', '1.6rem', 'skeleton-pastilla'));
    return fila;
  };

  // Se pintan desde el primer momento: 4 citas, 2 saldos y 2 de inventario
  Esqueleto.lista($('listaCitas'), 4, esqueletoCita);
  Esqueleto.lista($('listaSaldos'), 2, esqueletoSaldo);
  Esqueleto.lista($('listaStock'), 2, esqueletoStock);

  // ---- Fecha de hoy ----
  const fecha = new Date().toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long' });
  $('fechaHoy').textContent = fecha.charAt(0).toUpperCase() + fecha.slice(1) + '\nEsto es lo que hay hoy en tu consultorio.';

  // Cada bloque tiene dos fases: pide sus datos y devuelve una función que los pinta.
  // Así se espera a que lleguen todos antes de pintar y los esqueletos desaparecen juntos.
  // ---- Citas: próximos 7 días (mismo rango que la pantalla de citas) ----
  async function cargarCitas() {
    const r = await api('/api/citas?' + new URLSearchParams({ desde: aTexto(new Date()), hasta: enDias(6) }).toString());
    return () => {
      if (!r.ok) { sinDato('statCitas'); aviso('listaCitas', errorDe(r)); return; }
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
        info.append(nombreConTip(c.pacienteId),
          el('small', '', c.motivo + (c.dentistaId ? ' · ' + c.dentistaId.nombre : '')));
        fila.append(hora, info, c.estado === 'confirmada' ? crearInsignia('Confirmada', 'ok') : insigniaAlerta('Pendiente'));
        return fila;
      }));
    };
  }

  // ---- Pacientes activos ----
  async function cargarPacientes() {
    const r = await api('/api/pacientes?activo=true&limite=1');
    return () => {
      if (r.ok && typeof r.datos.total === 'number') setStat('statPacientes', r.datos.total, 'registrados');
      else sinDato('statPacientes');
    };
  }

  // ---- Saldos pendientes ----
  async function cargarSaldos() {
    const r = await api('/api/cuentas?pagina=1&limite=5');
    return () => {
      if (!r.ok) { sinDato('statSaldos'); aviso('listaSaldos', errorDe(r)); return; }
      const d = r.datos;
      setStat('statSaldos', dinero(d.totalPendiente), d.total + (d.total === 1 ? ' paciente con saldo' : ' pacientes con saldo'));
      if (!d.datos.length) { aviso('listaSaldos', 'Nadie tiene saldo pendiente.'); return; }
      llenar('listaSaldos', d.datos.map((c) => {
        const p = c.pacienteId || {};
        const fila = p._id ? el('a', 'fila') : el('div', 'fila');
        if (p._id) fila.href = 'cobros.html?id=' + encodeURIComponent(p._id);
        const info = el('div', 'fila-info');
        info.append(nombreConTip(p));
        if (p.telefono) info.appendChild(el('small', '', p.telefono));
        fila.append(info, el('div', 'fila-valor', dinero(c.saldo)));
        return fila;
      }));
    };
  }

  // ---- Inventario bajo ----
  async function cargarInventario() {
    const [resumen, agotados, bajos] = await Promise.all([
      api('/api/inventario/resumen'),
      api('/api/inventario/existencias?estado=agotado&limite=5'),
      api('/api/inventario/existencias?estado=bajo&limite=5')
    ]);
    return () => {
      if (resumen.ok) {
        const t = resumen.datos.totales;
        setStat('statStock', t.bajoMinimo, t.agotados + (t.agotados === 1 ? ' agotado' : ' agotados'));
      } else {
        sinDato('statStock');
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
        fila.append(info, e.cantidad === 0 ? crearInsignia('Agotado', 'error') : insigniaAlerta('Bajo stock'));
        return fila;
      }));
    };
  }

  // ---- Carga: las cuatro peticiones corren a la vez y todo se pinta junto ----
  const BLOQUES = [
    { cargar: cargarCitas, lista: 'listaCitas', cifra: 'statCitas' },
    { cargar: cargarPacientes, lista: null, cifra: 'statPacientes' },
    { cargar: cargarSaldos, lista: 'listaSaldos', cifra: 'statSaldos' },
    { cargar: cargarInventario, lista: 'listaStock', cifra: 'statStock' }
  ];

  async function cargarTodo() {
    // Se espera a que termine la última petición (con éxito o con error)...
    const resultados = await Promise.allSettled(BLOQUES.map((b) => b.cargar()));

    // ...y se pinta todo en el mismo instante: los esqueletos desaparecen a la vez.
    // Si un bloque falla, los demás se pintan igual.
    resultados.forEach((resultado, i) => {
      const { lista, cifra } = BLOQUES[i];
      try {
        if (resultado.status === 'rejected') throw resultado.reason;
        resultado.value(); // pinta ese bloque
      } catch (error) {
        falla('No se pudo conectar con el servidor. Intenta de nuevo.');
        if (lista) aviso(lista, 'No se pudo cargar.');
        sinDato(cifra);
      }
    });
  }

  if (sesion) cargarTodo();
})();