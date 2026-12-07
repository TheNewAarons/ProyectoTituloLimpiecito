// Catálogo, anuncios y documentos publicados desde el ERP.
(function () {
  const LOCAL = ['localhost', '127.0.0.1'].includes(location.hostname);
  // ?api= solo en local: en un dominio público permitiría mostrar contenido ajeno con un enlace.
  const API = (LOCAL && new URLSearchParams(location.search).get('api')) || 'http://localhost:3000/web-limpiecito';
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const enlace = (u) => { try { const x = new URL(u, API); return /^https?:$/.test(x.protocol) ? x.href : ''; } catch (e) { return ''; } };
  const imagen = (u, alt) => (u && enlace(u) ? `<img src="${esc(enlace(u))}" alt="${esc(alt)}" loading="lazy">` : '');
  const clp = (n) => (n == null ? 'Consultar precio' : '$' + Number(n).toLocaleString('es-CL'));
  const fecha = (d) => (d ? new Date(d).toLocaleDateString('es-CL', { timeZone: 'America/Santiago' }) : '—');

  async function pintar(seccion, ruta, campo, plantilla) {
    const el = document.getElementById('lista-' + seccion);
    try {
      // no-store: el backend manda max-age=60 y se verían datos viejos al probar.
      const r = await fetch(API + ruta, { cache: 'no-store' });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const items = (await r.json())[campo] || [];
      el.innerHTML = items.length ? items.map(plantilla).join('') : '<p class="erp-estado">Por ahora no hay registros publicados.</p>';
    } catch (e) {
      console.error(seccion, e);
      el.innerHTML = '<p class="erp-estado">No pudimos cargar esta sección. Intenta nuevamente más tarde.</p>';
    }
  }

  pintar('catalogo', '/api/v1/public/catalogo', 'data', (c) => `
    <article class="erp-card">${imagen(c.imagen_url, c.nombre)}<div>
      <small>${esc(c.categoria || 'Servicio')}</small>
      <h3>${esc(c.nombre)}</h3>
      <p>${esc(c.descripcion)}</p>
      <div class="erp-pie"><strong>${esc(clp(c.precio))}</strong><a class="erp-reservar" href="${esc(document.body.dataset.raiz || '')}reservas-web.html?servicio=${encodeURIComponent(c.nombre)}" aria-label="Reservar ${esc(c.nombre)}">Reservar ↗</a></div>
    </div></article>`);

  // Este endpoint entrega las publicaciones vigentes y los anuncios antiguos juntos.
  pintar('anuncios', '/anuncios_web/obtener_anuncio/obtener/', 'anuncios', (a) => `
    <article class="erp-card">${a.imagen ? imagen('/web-limpiecito/' + a.imagen, a.titulo) : ''}<div>
      ${a.sub_titulo ? `<small>${esc(a.sub_titulo)}</small>` : ''}
      <h3>${esc(a.titulo)}</h3>
      <p>${esc(a.descripcion)}</p>
    </div></article>`);

  pintar('documentos', '/api/v1/public/documentos', 'data', (d) => `
    <article class="erp-card"><div>
      <small>${esc(d.categoria || 'General')}</small>
      <h3>${esc(d.titulo)}</h3>
      <p>Publicado ${esc(fecha(d.fecha_publicacion))}</p>
      <div class="erp-pie"><a href="${esc(API + '/api/v1/public/documentos/' + encodeURIComponent(d.id) + '/descargar')}" target="_blank" rel="noopener">Descargar PDF ↓</a></div>
    </div></article>`);
})();
