// Animaciones al aparecer, filtro del catálogo y "ver todos" de documentos.
(function () {
  const quieto = matchMedia('(prefers-reduced-motion: reduce)').matches;

  function contar(el) {
    const fin = Number(el.dataset.contar);
    const inicio = performance.now();
    (function paso(t) {
      const avance = Math.min(Math.max((t - inicio) / 900, 0), 1);
      el.textContent = Math.round(fin * avance);
      if (avance < 1) requestAnimationFrame(paso);
    })(inicio);
  }

  const observados = document.querySelectorAll('.aparece, .barrido');
  if ('IntersectionObserver' in window) {
    const ojo = new IntersectionObserver((entradas) => entradas.forEach((e) => {
      if (!e.isIntersecting) return;
      e.target.classList.add('visto');
      if (!quieto) e.target.querySelectorAll('[data-contar]').forEach(contar);
      ojo.unobserve(e.target);
    }), { rootMargin: '0px 0px -8% 0px' });
    observados.forEach((el) => ojo.observe(el));
  } else {
    observados.forEach((el) => el.classList.add('visto'));
  }

  const enlaces = [...document.querySelectorAll('.barra nav a')];
  if ('IntersectionObserver' in window) {
    // Franja angosta a media pantalla: la sección que la cruza es la activa.
    const guia = new IntersectionObserver((entradas) => entradas.forEach((e) => {
      const enlace = enlaces.find((a) => a.hash === '#' + e.target.id);
      if (!enlace) return;
      if (e.isIntersecting) enlace.setAttribute('aria-current', 'true');
      else enlace.removeAttribute('aria-current');
    }), { rootMargin: '-45% 0px -50% 0px' });
    enlaces.forEach((a) => { const s = document.querySelector(a.hash); if (s) guia.observe(s); });
  }

  // Profundidad: cada tarjeta de servicio se encoge un poco por cada una que le sube encima.
  const pila = [...document.querySelectorAll('.pila article')];
  let pendiente = false;
  function apilar() {
    pendiente = false;
    let encima = 0;
    for (let i = pila.length - 1; i >= 0; i--) {
      const estilo = getComputedStyle(pila[i]);
      const fija = estilo.position === 'sticky';
      pila[i].style.transform = fija && encima ? `scale(${1 - encima * 0.025})` : '';
      if (!fija) continue;
      const falta = pila[i].getBoundingClientRect().top - parseFloat(estilo.top);
      encima += Math.min(Math.max(1 - falta / pila[i].offsetHeight, 0), 1);
    }
  }
  if (!quieto) {
    const pedir = () => { if (!pendiente) { pendiente = true; requestAnimationFrame(apilar); } };
    addEventListener('scroll', pedir, { passive: true });
    addEventListener('resize', pedir);
    apilar();
  }

  // Portada: las fotos pasan solas hasta que la persona elige una.
  const portada = document.querySelector('.portada');
  const tomas = [...portada.querySelectorAll('.toma')];
  const botones = [...portada.querySelectorAll('.selector button')];
  let actual = 0;
  function mostrar(i) {
    if (i === actual) return;
    tomas.forEach((t) => t.classList.remove('anterior', 'entrando'));
    tomas[actual].classList.replace('activa', 'anterior');
    tomas[i].classList.add('activa', 'entrando');
    botones.forEach((b, n) => b.setAttribute('aria-pressed', String(n === i)));
    actual = i;
  }
  if (!quieto) portada.classList.add('rota');
  botones.forEach((b, i) => b.addEventListener('click', () => { portada.classList.remove('rota'); mostrar(i); }));
  // Cuando se llena la barra del botón activo, pasa a la siguiente.
  portada.querySelector('.selector').addEventListener('animationend', () => mostrar((actual + 1) % tomas.length));

  // erp.js pinta las tarjetas después de consultar al ERP: se espera ese cambio.
  const alPintar = (el, fn) => new MutationObserver(fn).observe(el, { childList: true });

  const catalogo = document.getElementById('lista-catalogo');
  const filtros = document.getElementById('filtros');
  alPintar(catalogo, () => {
    const tarjetas = [...catalogo.querySelectorAll('.erp-card')];
    const categoria = (t) => t.querySelector('small').textContent;
    const nombres = [...new Set(tarjetas.map(categoria))];
    filtros.textContent = '';
    if (nombres.length < 2) return;
    [null, ...nombres].forEach((nombre) => {
      const boton = document.createElement('button');
      boton.type = 'button';
      boton.textContent = nombre || 'Todos';
      boton.setAttribute('aria-pressed', String(!nombre));
      boton.addEventListener('click', () => {
        filtros.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b === boton)));
        tarjetas.forEach((t) => { t.hidden = Boolean(nombre) && categoria(t) !== nombre; });
      });
      filtros.appendChild(boton);
    });
  });

  const documentos = document.getElementById('lista-documentos');
  const verDocs = document.getElementById('ver-docs');
  alPintar(documentos, () => { verDocs.hidden = documentos.querySelectorAll('.erp-card').length <= 4; });
  verDocs.addEventListener('click', () => {
    const abierto = documentos.classList.toggle('abierta');
    verDocs.setAttribute('aria-expanded', String(abierto));
    verDocs.textContent = abierto ? 'Ver menos' : 'Ver todos los documentos';
  });

  // Visita técnica: el mismo servicio y formato de mensaje que usa contacto.html.
  const form = document.getElementById('form-visita');
  const aviso = document.getElementById('aviso-visita');
  const enviar = form.querySelector('button');
  const FALLO = 'No pudimos enviar tu solicitud. Intenta nuevamente más tarde.';
  const MENSAJES = { 400: 'Revisa los campos del formulario.', 429: 'Se enviaron demasiadas solicitudes. Intenta en unos minutos.' };
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const v = (n) => form.elements[n].value.trim();
    aviso.textContent = 'Enviando…';
    enviar.disabled = true;
    try {
      const r = await fetch('http://localhost:3000/web-limpiecito/api/v1/public/contacto', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ nombre: v('nombre'), email: v('email'), celular: '',
          mensaje: 'Tipo: Cotización o visita técnica\nDirección: ' + v('direccion') + '\n\n' + v('detalle') })
      });
      if (!r.ok) throw new Error(MENSAJES[r.status] || FALLO);
      form.reset();
      aviso.textContent = 'Solicitud recibida. Te confirmaremos por correo.';
    } catch (err) {
      // TypeError = sin red; lo escrito se conserva para reintentar.
      aviso.textContent = err instanceof TypeError ? FALLO : err.message;
    } finally {
      enviar.disabled = false;
    }
  });
})();
