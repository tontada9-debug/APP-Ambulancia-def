/* Chequeo diario de ambulancias - lógica de la app
   1. Carga la configuración desde Apps Script (vehículos, técnicos, checklist)
   2. Muestra, agrupados por zona, los puntos que aplican al tipo de ambulancia elegida
   3. Recoge respuestas, observaciones, firma y declaración
   4. Envía el chequeo a Apps Script y muestra OPERATIVA / NO OPERATIVA */
(function () {
  'use strict';

  const URL_API = (window.CONFIG && window.CONFIG.URL_API) || '';
  const $ = (id) => document.getElementById(id);

  const estado = {
    config: null,
    vehiculo: null,     // objeto {id, matricula, tipo, modelo}
    items: [],          // puntos que aplican a la ambulancia elegida
    respuestas: {},     // { P01: 'OK', ... }
    firmaPuntos: 0,     // cuántos puntos se han dibujado en la firma
    enviando: false
  };

  /* ---------- Utilidades ---------- */
  function guardarLocal(clave, valor) {
    try { localStorage.setItem(clave, JSON.stringify(valor)); } catch (e) { /* sin almacenamiento */ }
  }
  function leerLocal(clave) {
    try { const v = localStorage.getItem(clave); return v ? JSON.parse(v) : null; } catch (e) { return null; }
  }
  function crear(etiqueta, clase, texto) {
    const el = document.createElement(etiqueta);
    if (clase) el.className = clase;
    if (texto !== undefined) el.textContent = texto;
    return el;
  }
  function sinAcentos(t) {
    return String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  }
  // Misma regla que en Apps Script: "Aplica a" = Todas, o uno o varios tipos separados por comas
  function aplicaA(item, tipoVehiculo) {
    const a = sinAcentos(item.aplica);
    const t = sinAcentos(tipoVehiculo);
    if (!a || a === 'todas' || !t) return true;
    return a.split(',').map((s) => s.trim()).indexOf(t) > -1;
  }

  /* ---------- Reloj de la cabecera ---------- */
  function reloj() {
    const d = new Date();
    $('fecha').textContent = d.toLocaleDateString('es-ES', { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' });
    $('hora').textContent = d.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
  }
  reloj();
  setInterval(reloj, 15000);

  /* ---------- 1. Cargar configuración ---------- */
  async function cargarConfig() {
    if (URL_API.indexOf('script.google.com') === -1 || URL_API.indexOf('TU_CODIGO') > -1) {
      errorCarga('Falta la URL de Apps Script en js/config.js');
      return;
    }
    try {
      const r = await fetch(URL_API + '?accion=config', { cache: 'no-store' });
      const datos = await r.json();
      if (!datos.ok) throw new Error(datos.error || 'respuesta no válida');
      guardarLocal('configCache', datos);
      iniciar(datos);
      $('info').classList.add('oculto');
    } catch (err) {
      const copia = leerLocal('configCache');
      if (copia) {
        iniciar(copia);
        $('info').textContent = 'Sin conexión: se muestran los últimos datos guardados. Necesitará conexión para enviar.';
      } else {
        errorCarga('No se pudo cargar la configuración. Compruebe la conexión y vuelva a abrir la app. (' + err.message + ')');
      }
    }
  }

  function errorCarga(texto) {
    $('info').classList.add('oculto');
    $('errorCarga').textContent = texto;
    $('errorCarga').classList.remove('oculto');
  }

  function iniciar(cfg) {
    estado.config = cfg;
    $('base').textContent = cfg.base || 'Ambulancias';
    pintarVehiculos();
    pintarTecnicos();
    $('formulario').classList.remove('oculto');
    prepararFirma();
  }

  /* ---------- 2. Ambulancias y técnicos ---------- */
  function pintarVehiculos() {
    const cont = $('vehiculos');
    cont.innerHTML = '';
    estado.config.vehiculos.forEach((v) => {
      const b = crear('button', 'vehiculo');
      b.type = 'button';
      b.dataset.id = v.id;
      b.appendChild(crear('strong', '', v.id));
      if (v.tipo) b.appendChild(crear('span', 'tipo', v.tipo));
      if (v.matricula) b.appendChild(crear('span', '', v.matricula));
      b.addEventListener('click', () => elegirVehiculo(v));
      cont.appendChild(b);
    });
  }

  function elegirVehiculo(v) {
    estado.vehiculo = v;
    estado.respuestas = {};
    document.querySelectorAll('.vehiculo').forEach((b) => b.classList.toggle('activa', b.dataset.id === v.id));
    pintarChecklist();
  }

  function pintarTecnicos() {
    const sel = $('tecnico');
    sel.innerHTML = '';
    const vacio = crear('option', '', '— Elija su nombre —');
    vacio.value = '';
    sel.appendChild(vacio);
    estado.config.tecnicos.forEach((t) => {
      const o = crear('option', '', t.nombre);
      o.value = t.id;
      sel.appendChild(o);
    });
    const ultimo = leerLocal('ultimoTecnico');
    if (ultimo && estado.config.tecnicos.some((t) => t.id === ultimo)) sel.value = ultimo;
  }

  /* ---------- 3. Checklist agrupada por zonas ---------- */
  function pintarChecklist() {
    const cont = $('checklist');
    cont.innerHTML = '';
    $('sinVehiculo').classList.toggle('oculto', !!estado.vehiculo);
    if (!estado.vehiculo) { actualizarProgreso(); return; }

    estado.items = estado.config.checklist.filter((it) => aplicaA(it, estado.vehiculo.tipo));
    let zonaActual = '';
    estado.items.forEach((it) => {
      if (it.zona && it.zona !== zonaActual) {
        zonaActual = it.zona;
        cont.appendChild(crear('h3', 'zona', zonaActual));
      }
      const caja = crear('div', 'item');
      caja.dataset.id = it.id;
      const p = crear('p', 'item-texto');
      p.appendChild(crear('span', 'item-id', it.id));
      p.appendChild(document.createTextNode(it.texto));
      if (it.critico) p.appendChild(crear('span', 'critico', 'CRÍTICO'));
      caja.appendChild(p);

      const ops = crear('div', 'opciones');
      [['OK', '✔ OK'], ['DEFECTO', '✖ Defecto'], ['NA', 'N/A']].forEach(([valor, texto]) => {
        const b = crear('button', 'opcion', texto);
        b.type = 'button';
        b.dataset.valor = valor;
        b.addEventListener('click', () => responder(it.id, valor, caja));
        ops.appendChild(b);
      });
      caja.appendChild(ops);
      cont.appendChild(caja);
    });
    actualizarProgreso();
  }

  function responder(id, valor, caja) {
    estado.respuestas[id] = valor;
    caja.className = 'item respondido-' + valor;
    caja.querySelectorAll('.opcion').forEach((b) => b.classList.toggle('sel', b.dataset.valor === valor));
    actualizarProgreso();
  }

  function calcular() {
    const respondidos = estado.items.filter((it) => estado.respuestas[it.id]).length;
    const defectos = estado.items.filter((it) => estado.respuestas[it.id] === 'DEFECTO');
    const criticos = defectos.filter((it) => it.critico);
    return { respondidos, total: estado.items.length, defectos, criticos };
  }

  function actualizarProgreso() {
    const c = calcular();
    $('progreso').textContent = estado.vehiculo ? c.respondidos + ' / ' + c.total : '';
    $('bloqueObs').classList.toggle('requerido', c.defectos.length > 0);
    const previo = $('previo');
    if (estado.vehiculo && c.total > 0 && c.respondidos === c.total) {
      const operativa = c.criticos.length === 0;
      previo.className = 'previo ' + (operativa ? 'apta' : 'noapta');
      previo.textContent = operativa
        ? 'Resultado previsto: OPERATIVA' + (c.defectos.length ? ' (con ' + c.defectos.length + ' defecto/s no crítico/s)' : '')
        : 'Resultado previsto: NO OPERATIVA. La ambulancia no sale de servicio.';
    } else {
      previo.className = 'previo oculto';
    }
  }

  /* ---------- 4. Firma con el dedo ---------- */
  let lienzo, ctx, dibujando = false, ultimo = null;

  function prepararFirma() {
    if (lienzo) return;
    lienzo = $('firma');
    ctx = lienzo.getContext('2d');
    ajustarLienzo();
    window.addEventListener('orientationchange', () => setTimeout(ajustarLienzo, 300));

    lienzo.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      lienzo.setPointerCapture(e.pointerId);
      dibujando = true;
      ultimo = posicion(e);
      punto(ultimo);
    });
    lienzo.addEventListener('pointermove', (e) => {
      if (!dibujando) return;
      e.preventDefault();
      const p = posicion(e);
      ctx.beginPath();
      ctx.moveTo(ultimo.x, ultimo.y);
      ctx.lineTo(p.x, p.y);
      ctx.stroke();
      ultimo = p;
      estado.firmaPuntos++;
    });
    const fin = () => { dibujando = false; };
    lienzo.addEventListener('pointerup', fin);
    lienzo.addEventListener('pointercancel', fin);
    $('borrarFirma').addEventListener('click', borrarFirma);
  }

  // Ajusta la resolución del lienzo a la pantalla (nítido en móviles). Borra la firma.
  function ajustarLienzo() {
    const r = lienzo.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    lienzo.width = Math.round(r.width * dpr);
    lienzo.height = Math.round(r.height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.lineWidth = 2.5;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#0B1F4A';
    ctx.fillStyle = '#0B1F4A';
    estado.firmaPuntos = 0;
    $('firmaAyuda').classList.remove('oculto');
  }

  function posicion(e) {
    const r = lienzo.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  function punto(p) {
    ctx.beginPath();
    ctx.arc(p.x, p.y, 1.3, 0, Math.PI * 2);
    ctx.fill();
    estado.firmaPuntos++;
    $('firmaAyuda').classList.add('oculto');
  }

  function borrarFirma() {
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, lienzo.width, lienzo.height);
    ctx.restore();
    estado.firmaPuntos = 0;
    $('firmaAyuda').classList.remove('oculto');
  }

  // Imagen PNG pequeña con fondo blanco (para el correo y Drive)
  function firmaComoPNG() {
    const ancho = 480;
    const alto = Math.round(ancho * lienzo.height / lienzo.width);
    const tmp = document.createElement('canvas');
    tmp.width = ancho;
    tmp.height = alto;
    const t = tmp.getContext('2d');
    t.fillStyle = '#fff';
    t.fillRect(0, 0, ancho, alto);
    t.drawImage(lienzo, 0, 0, ancho, alto);
    return tmp.toDataURL('image/png');
  }

  /* ---------- 5. Validar y enviar ---------- */
  function validar() {
    const errores = [];
    const c = calcular();
    if (!estado.vehiculo) errores.push('Elija la ambulancia.');
    if (!$('tecnico').value) errores.push('Elija su nombre.');
    if (!/^\d{4}$/.test($('pin').value.trim())) errores.push('Escriba su PIN de 4 cifras.');
    if (estado.vehiculo && c.respondidos < c.total) errores.push('Faltan ' + (c.total - c.respondidos) + ' punto/s por revisar.');
    if (c.defectos.length > 0 && !$('observaciones').value.trim()) errores.push('Describa el defecto en Observaciones.');
    if (estado.firmaPuntos < 10) errores.push('Firme en el recuadro.');
    if (!$('declaracion').checked) errores.push('Marque la declaración.');
    return errores;
  }

  function mostrarErrores(lista) {
    const caja = $('errores');
    caja.innerHTML = '';
    if (!lista.length) { caja.classList.add('oculto'); return; }
    caja.appendChild(crear('strong', '', 'Revise lo siguiente:'));
    const ul = crear('ul');
    lista.forEach((t) => ul.appendChild(crear('li', '', t)));
    caja.appendChild(ul);
    caja.classList.remove('oculto');
    caja.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  async function enviar(e) {
    e.preventDefault();
    if (estado.enviando) return;
    const errores = validar();
    mostrarErrores(errores);
    if (errores.length) return;

    const datos = {
      vehiculo: estado.vehiculo.id,
      tecnico: $('tecnico').value,
      pin: $('pin').value.trim(),
      km: $('km').value.trim(),
      respuestas: estado.respuestas,
      observaciones: $('observaciones').value.trim(),
      firma: firmaComoPNG(),
      declaracion: $('declaracion').checked,
      horaMovil: new Date().toISOString()   // solo informativo; la hora oficial la pone el servidor
    };

    estado.enviando = true;
    $('enviar').disabled = true;
    $('enviando').classList.remove('oculto');
    try {
      // text/plain evita la "petición previa" (CORS) que Apps Script no admite
      const r = await fetch(URL_API, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(datos)
      });
      const res = await r.json();
      if (!res.ok) {
        mostrarErrores([res.error || 'Error al guardar el chequeo.']);
        if (/PIN/i.test(res.error || '')) { $('pin').value = ''; $('pin').focus(); }
        return;
      }
      guardarLocal('ultimoTecnico', datos.tecnico);
      mostrarResultado(res);
    } catch (err) {
      mostrarErrores(['No se pudo enviar. Compruebe la conexión e inténtelo de nuevo. Los datos del formulario no se han perdido.']);
    } finally {
      estado.enviando = false;
      $('enviar').disabled = false;
      $('enviando').classList.add('oculto');
    }
  }

  function mostrarResultado(res) {
    const operativa = res.resultado === 'OPERATIVA';
    $('resultadoCaja').className = 'resultado-caja ' + (operativa ? 'apta' : 'noapta');
    $('resultadoTitulo').textContent = operativa ? '✔ OPERATIVA' : '✖ NO OPERATIVA';
    $('resultadoTexto').textContent = operativa
      ? 'La ambulancia ' + estado.vehiculo.id + ' puede salir de servicio.'
      : 'La ambulancia ' + estado.vehiculo.id + ' NO SALE DE SERVICIO. Avise al responsable.';
    $('resultadoDetalle').textContent = 'Registro ' + res.id + ' · Defectos: ' + res.defectos + ' (críticos: ' + res.criticos + ')';
    $('formulario').classList.add('oculto');
    $('resultado').classList.remove('oculto');
    window.scrollTo(0, 0);
  }

  function nuevoChequeo() {
    estado.vehiculo = null;
    estado.items = [];
    estado.respuestas = {};
    document.querySelectorAll('.vehiculo').forEach((b) => b.classList.remove('activa'));
    pintarChecklist();
    $('pin').value = '';
    $('km').value = '';
    $('observaciones').value = '';
    $('declaracion').checked = false;
    mostrarErrores([]);
    $('resultado').classList.add('oculto');
    $('formulario').classList.remove('oculto');
    borrarFirma();
    window.scrollTo(0, 0);
  }

  /* ---------- Arranque ---------- */
  $('formulario').addEventListener('submit', enviar);
  $('nuevo').addEventListener('click', nuevoChequeo);
  cargarConfig();

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => navigator.serviceWorker.register('service-worker.js').catch(() => {}));
  }
})();
