// ---------- Sesión: encabezado ----------
const sesion = validarAcceso();
if (sesion) {
  iniciarEncabezado(sesion);
}

// ---------- Datos de los paneles (citas, saldos, inventario) ----------
(() => {
  const $ = (id) => document.getElementById(id);
  const ZONA_DEFECTO = 'America/Mexico_City';
  const dinero = (n) => Number(n).toLocaleString('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 0 });
 
  // Conserva las partículas iniciales en el saludo y en los apellidos de las listas.
  const PARTICULAS = new Set(['de', 'del', 'la', 'las', 'los', 'y', 'san', 'santa']);
  const primerNombre = (texto) => String(texto || '').trim().split(/\s+/)[0] || '';

  function primerBloqueNombre(texto) {
    const salida = [];
    for (const palabra of String(texto || '').trim().split(/\s+/).filter(Boolean)) {
      salida.push(palabra);
      if (!PARTICULAS.has(palabra.toLowerCase())) break;
    }
    return salida.join(' ');
  }

  if (sesion) {
    const nombre = primerBloqueNombre(sesion.usuario.nombre);
    $('saludo').textContent = nombre ? 'Hola, ' + nombre : 'Hola';
  }

  const nombreDe = (p) => (p ? (primerNombre(p.nombre) + ' ' + primerBloqueNombre(p.apellidos)).trim() || '—' : '—');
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
    if (r.status === 403) return 'Tu rol no tiene acceso a esta información'; // es esperado: se queda en la tarjeta
    falla((r.datos && r.datos.msg) || 'No se pudieron cargar algunos datos');
    return 'No se pudo cargar';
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
  $('fechaHoy').textContent = fecha.charAt(0).toUpperCase() + fecha.slice(1) + '\nEsto es lo que hay hoy en tu consultorio';

  // Cada bloque tiene dos fases: pide sus datos y devuelve una función que los pinta.
  // Así se espera a que lleguen todos antes de pintar y los esqueletos desaparecen juntos.
  // ---- Citas: siete días del calendario de la sucursal ----
  const selectorSucursal = $('sucursalCitas');
  let sucursalesCitas = [];
  let solicitudCitas = 0;

  function zonaValida(zona) {
    if (!zona) return ZONA_DEFECTO;
    try {
      return new Intl.DateTimeFormat('es-MX', { timeZone: zona }).resolvedOptions().timeZone;
    } catch {
      return ZONA_DEFECTO;
    }
  }

  function fechaEnZona(instante, zona) {
    const formato = new Intl.DateTimeFormat('es-MX', {
      timeZone: zona,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    });
    const partes = Object.fromEntries(
      formato.formatToParts(instante).map(({ type, value }) => [type, value])
    );
    return partes.year + '-' + partes.month + '-' + partes.day;
  }

  function sumarDias(fechaISO, dias) {
    const fecha = new Date(fechaISO + 'T12:00:00Z');
    fecha.setUTCDate(fecha.getUTCDate() + dias);
    return fecha.toISOString().slice(0, 10);
  }

  async function consultarCitas(sucursal, desde) {
    const params = new URLSearchParams({
      sucursalId: sucursal._id,
      desde,
      hasta: sumarDias(desde, 6)
    });
    return api('/api/citas?' + params.toString());
  }

  function mostrarErrorCitas(texto) {
    setStat('statCitas', '—', 'No disponible');
    aviso('listaCitas', texto);
  }

  async function cargarCitasSucursal(sucursal) {
    const ahora = new Date();
    let zona = zonaValida(sucursal.zonaHoraria);
    let hoy = fechaEnZona(ahora, zona);
    let r = await consultarCitas(sucursal, hoy);

    // La respuesta de Citas también proporciona la zona de la sucursal.
    const zonaRespuesta = r.ok && r.datos?.zonaHoraria;
    if (zonaRespuesta) {
      zona = zonaValida(zonaRespuesta);
      const hoySucursal = fechaEnZona(ahora, zona);
      if (hoySucursal !== hoy) {
        hoy = hoySucursal;
        r = await consultarCitas(sucursal, hoy);
      }
    }

    return () => {
      if (!r.ok) {
        mostrarErrorCitas(errorDe(r));
        return;
      }

      const manana = sumarDias(hoy, 1);
      const todas = r.datos.datos;
      const disponibles = todas.filter((c) =>
        c.estado === 'pendiente' || c.estado === 'confirmada'
      );
      const deHoy = todas.filter((c) =>
        fechaEnZona(new Date(c.inicio), zona) === hoy &&
        !['cancelada', 'noAsistio'].includes(c.estado)
      ).length;
      const porVenir = disponibles.filter((c) =>
        fechaEnZona(new Date(c.inicio), zona) === hoy && new Date(c.fin) >= ahora
      ).length;

      setStat('statCitas', deHoy, porVenir ? porVenir + ' por venir hoy' : 'ninguna por venir');

      const proximas = disponibles
        .filter((c) => new Date(c.fin) >= ahora)
        .sort((a, b) => new Date(a.inicio) - new Date(b.inicio))
        .slice(0, 6);

      if (!proximas.length) {
        aviso('listaCitas', 'No hay citas próximas en esta sucursal');
        return;
      }

      llenar('listaCitas', proximas.map((c) => {
        const inicio = new Date(c.inicio);
        const diaLocal = fechaEnZona(inicio, zona);
        const dia = diaLocal === hoy ? 'Hoy' : diaLocal === manana ? 'Mañana'
          : inicio.toLocaleDateString('es-MX', { timeZone: zona, weekday: 'short', day: 'numeric' });
        const horaLocal = inicio.toLocaleTimeString('es-MX', {
          timeZone: zona,
          hour: '2-digit',
          minute: '2-digit',
          hourCycle: 'h23'
        });

        const fila = el('div', 'fila');
        const hora = el('div', 'fila-hora');
        hora.append(el('b', '', horaLocal), el('small', '', dia));

        const info = el('div', 'fila-info');
        info.append(
          nombreConTip(c.pacienteId),
          el('small', '', c.motivo + (c.dentistaId ? ' · ' + c.dentistaId.nombre : ''))
        );

        const estado = c.estado === 'confirmada'
          ? crearInsignia('Confirmada', 'ok')
          : insigniaAlerta('Pendiente');
        fila.append(hora, info, estado);
        return fila;
      }));
    };
  }

  async function cargarCitas() {
    const r = await api('/api/citas/catalogos');
    if (!r.ok) return () => mostrarErrorCitas(errorDe(r));

    sucursalesCitas = (r.datos.sucursales || []).filter((s) => s._id && s.activo !== false);
    if (!sucursalesCitas.length) {
      return () => mostrarErrorCitas('No hay sucursales disponibles');
    }

    const sucursalInicial = sucursalesCitas[0];
    let pintar;
    try {
      pintar = await cargarCitasSucursal(sucursalInicial);
    } catch {
      pintar = () => mostrarErrorCitas('No se pudieron cargar las citas');
    }

    return () => {
      llenarSelect(selectorSucursal, sucursalesCitas.map((s) => ({
        valor: String(s._id),
        texto: s.nombre
      })));
      selectorSucursal.value = String(sucursalInicial._id);
      $('filtroSucursalCitas').hidden = sucursalesCitas.length < 2;
      pintar();
    };
  }

  selectorSucursal.addEventListener('change', async () => {
    const sucursal = sucursalesCitas.find((s) => String(s._id) === selectorSucursal.value);
    if (!sucursal) return;

    const solicitud = ++solicitudCitas;
    Esqueleto.lista($('listaCitas'), 4, esqueletoCita);
    Esqueleto.texto($('statCitas').querySelector('strong'));
    Esqueleto.texto($('statCitas').querySelector(':scope > span'));

    try {
      const pintar = await cargarCitasSucursal(sucursal);
      if (solicitud === solicitudCitas) pintar();
    } catch {
      if (solicitud === solicitudCitas) mostrarErrorCitas('No se pudieron cargar las citas');
    }
  });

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
      if (!d.datos.length) { aviso('listaSaldos', 'Nadie tiene saldo pendiente'); return; }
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
      if (!filas.length) { aviso('listaStock', 'Inventario en orden'); return; }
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
        falla('No se pudo conectar con el servidor ➜ Intenta de nuevo');
        if (lista) aviso(lista, 'No se pudo cargar');
        sinDato(cifra);
      }
    });
  }

  if (sesion) cargarTodo();
})();