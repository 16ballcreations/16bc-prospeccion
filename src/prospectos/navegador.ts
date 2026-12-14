/**
 * navegador.ts — lo que corre en el navegador en las pantallas de prospección:
 * copiar el primer mensaje, el mapa de la ficha (buscar o tocar el punto) y el
 * mapa de la campaña con sus filtros.
 *
 * Leaflet llega por un <script> con su huella (src/prospectos/panel.ts,
 * LEAFLET) y deja `window.L`. Las teselas son las de OpenStreetMap y la
 * búsqueda, Nominatim: libres y sin clave. Si Leaflet no cargó (sin red), el
 * resto de la página funciona igual.
 */

/* eslint-disable @typescript-eslint/no-explicit-any */
type Leaflet = any;
const leaflet = (): Leaflet | null => (window as unknown as { L?: Leaflet }).L ?? null;

const TESELAS = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const ATRIBUCION = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';

function datos<T>(id: string): T | null {
  const el = document.getElementById(id);
  if (!el?.textContent) return null;
  try {
    return JSON.parse(el.textContent) as T;
  } catch {
    return null;
  }
}

const escapar = (s: unknown) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

function marca(L: Leaflet, nivel: number, color: string | null, tinta: string, clase = '') {
  return L.divIcon({
    className: `pr-marca ${clase}`,
    iconSize: [28, 28],
    iconAnchor: [14, 14],
    popupAnchor: [0, -14],
    html: `<i class="pr-nivel" style="--n:${color ?? '#24252a'};--t:${tinta}">${nivel}</i>`,
  });
}

/** Los botones `data-copiar="<id del textarea>"`. */
export function copiarAlPortapapeles(): void {
  document.querySelectorAll<HTMLButtonElement>('[data-copiar]').forEach((b) => {
    const etiqueta = b.textContent;
    b.addEventListener('click', async () => {
      const el = document.getElementById(b.dataset.copiar ?? '') as HTMLTextAreaElement | null;
      if (!el) return;
      try {
        await navigator.clipboard.writeText(el.value);
        b.textContent = 'Copiado';
      } catch {
        el.select();
        b.textContent = 'Selecciónalo y cópialo';
      }
      setTimeout(() => (b.textContent = etiqueta), 1800);
    });
  });
}

interface DatosMini {
  lat: number | null;
  lng: number | null;
  nivel: number;
  color: string | null;
  tinta: string;
  centro: [number, number];
  zoom: number;
  pais: string | null;
  ciudad: string | null;
}

/** La ficha: tocar el mapa, arrastrar el punto o buscar la dirección; después «Guardar la ubicación». */
export function miniMapa(): void {
  const M = datos<DatosMini>('pr-mini-datos');
  const L = leaflet();
  const form = document.getElementById('pr-ubicar') as HTMLFormElement | null;
  const aviso = document.getElementById('pr-mapa-aviso');
  if (!M || !form) return;
  if (!L) {
    if (aviso) aviso.textContent = 'El mapa no cargó (¿sin conexión?). Lo demás de la ficha funciona igual.';
    return;
  }
  const guardar = document.getElementById('pr-guardar-lugar') as HTMLButtonElement;
  const mapa = L.map('pr-mini-mapa', { scrollWheelZoom: false });
  L.tileLayer(TESELAS, { maxZoom: 19, attribution: ATRIBUCION }).addTo(mapa);
  const icono = marca(L, M.nivel, M.color, M.tinta);
  let punto: Leaflet = null;
  const poner = (lat: number, lng: number, porque: string) => {
    if (punto) punto.setLatLng([lat, lng]);
    else {
      punto = L.marker([lat, lng], { icon: icono, draggable: true }).addTo(mapa);
      punto.on('dragend', () => {
        const q = punto.getLatLng();
        poner(q.lat, q.lng, 'Movido. Guarda para dejarlo ahí.');
      });
    }
    (form.elements.namedItem('lat') as HTMLInputElement).value = lat.toFixed(6);
    (form.elements.namedItem('lng') as HTMLInputElement).value = lng.toFixed(6);
    guardar.disabled = false;
    if (aviso) aviso.textContent = porque;
  };
  if (M.lat !== null && M.lng !== null) {
    punto = L.marker([M.lat, M.lng], { icon: icono, draggable: true }).addTo(mapa);
    punto.on('dragend', () => {
      const q = punto.getLatLng();
      poner(q.lat, q.lng, 'Movido. Guarda para dejarlo ahí.');
    });
    mapa.setView([M.lat, M.lng], 17);
  } else mapa.setView(M.centro, M.zoom);
  mapa.on('click', (e: Leaflet) => poner(e.latlng.lat, e.latlng.lng, 'Marcado. Guarda para dejarlo ahí.'));

  const q = document.getElementById('pr-buscar-lugar') as HTMLInputElement;
  const buscar = async () => {
    if (!q.value.trim()) return;
    if (aviso) aviso.textContent = 'Buscando…';
    const u = new URL('https://nominatim.openstreetmap.org/search');
    u.searchParams.set('format', 'json');
    u.searchParams.set('limit', '1');
    if (M.pais) u.searchParams.set('countrycodes', M.pais);
    u.searchParams.set('q', [q.value, M.ciudad].filter(Boolean).join(', '));
    try {
      const j = (await (await fetch(u)).json()) as Array<{ lat: string; lon: string }>;
      if (!j[0]) {
        if (aviso) aviso.textContent = 'No la encontré. Toca el punto en el mapa.';
        return;
      }
      mapa.setView([+j[0].lat, +j[0].lon], 17);
      poner(+j[0].lat, +j[0].lon, 'Encontrado: revisa que esté bien y guarda. Si no, toca el punto exacto.');
    } catch {
      if (aviso) aviso.textContent = 'No pude buscar ahora. Toca el punto en el mapa.';
    }
  };
  document.getElementById('pr-buscar-boton')?.addEventListener('click', buscar);
  q.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      void buscar();
    }
  });
}

interface PuntoMapa {
  id: number;
  href: string;
  codigo: string;
  puesto: number | null;
  nivel: number;
  color: string | null;
  tinta: string;
  etiquetaNivel: string;
  negocio: string;
  categoria: string | null;
  direccion: string | null;
  canal: string | null;
  enlace: string | null;
  etapa: string;
  etiquetaEtapa: string;
  proxima: string | null;
  fecha: string | null;
  lat: number;
  lng: number;
  geo: string | null;
  etiquetaGeo: string;
}
interface DatosMapa {
  puntos: PuntoMapa[];
  origen: { lat: number; lng: number; lugar: string | null } | null;
  foco: number | null;
  centro: [number, number];
  zoom: number;
}

/** El mapa de la campaña: un punto por prospecto, con el número de su nivel; filtros por nivel y etapa. */
export function mapaCampana(): void {
  const D = datos<DatosMapa>('pr-mapa-datos');
  const L = leaflet();
  if (!D) return;
  if (!L) {
    const c = document.getElementById('pr-mapa');
    if (c) c.textContent = 'El mapa no cargó (¿sin conexión?).';
    return;
  }
  const mapa = L.map('pr-mapa', { scrollWheelZoom: true });
  L.tileLayer(TESELAS, { maxZoom: 19, attribution: ATRIBUCION }).addTo(mapa);
  const marcas: Array<{ m: Leaflet; p: PuntoMapa }> = [];
  const limites: Array<[number, number]> = [];
  for (const p of D.puntos) {
    const m = L.marker([p.lat, p.lng], {
      icon: marca(L, p.nivel, p.color, p.tinta, `${p.geo === 'aproximada' ? 'pr-marca--aprox' : ''} ${p.id === D.foco ? 'pr-marca--foco' : ''}`),
      riseOnHover: true,
    });
    const llegar = `https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lng}`;
    m.bindPopup(
      `<div class="pr-globo"><p>${escapar(p.codigo)}${p.puesto !== null ? ` · puesto ${escapar(p.puesto)}` : ''} · ${escapar(p.etiquetaNivel)}</p>` +
        `<h4>${escapar(p.negocio)}</h4><p>${escapar(p.categoria ?? '')}</p>` +
        `<p>${escapar(p.direccion ?? '')}<br>${escapar(p.etiquetaGeo)}</p>` +
        `<p><span class="pr-etapa">${escapar(p.etiquetaEtapa)}</span>${p.proxima ? ` ${escapar(p.proxima)}${p.fecha ? ` · ${escapar(p.fecha)}` : ''}` : ''}</p>` +
        `<p class="pr-globo__enlaces"><a href="${escapar(p.href)}">Abrir ficha</a>` +
        `${p.enlace && /^https?:\/\//i.test(p.enlace) ? `<a href="${escapar(p.enlace)}" target="_blank" rel="noopener">${escapar(p.canal || 'Chat')}</a>` : ''}` +
        `<a href="${llegar}" target="_blank" rel="noopener">Cómo llegar</a></p></div>`,
    );
    marcas.push({ m, p });
    limites.push([p.lat, p.lng]);
  }
  if (D.origen) {
    L.marker([D.origen.lat, D.origen.lng], {
      icon: L.divIcon({ className: 'pr-marca pr-marca--origen', iconSize: [30, 30], iconAnchor: [15, 15], html: '<i class="pr-nivel">★</i>' }),
      zIndexOffset: 2000,
    })
      .bindPopup(`<div class="pr-globo"><h4>Punto de partida</h4><p>${escapar(D.origen.lugar ?? '')}</p></div>`)
      .addTo(mapa);
    limites.push([D.origen.lat, D.origen.lng]);
  }
  const aplicar = () => {
    const niveles = [...document.querySelectorAll<HTMLInputElement>('#pr-mapa-niveles input:checked')].map((i) => Number(i.value));
    const etapas = [...document.querySelectorAll<HTMLInputElement>('#pr-mapa-etapas input:checked')].map((i) => i.value);
    for (const { m, p } of marcas) {
      const ver = (niveles.includes(p.nivel) && etapas.includes(p.etapa)) || p.id === D.foco;
      if (ver && !mapa.hasLayer(m)) m.addTo(mapa);
      else if (!ver && mapa.hasLayer(m)) mapa.removeLayer(m);
    }
  };
  document.querySelectorAll<HTMLInputElement>('.pr-mapa-filtro input').forEach((i) =>
    i.addEventListener('change', () => {
      i.parentElement?.setAttribute('aria-pressed', String(i.checked));
      aplicar();
    }),
  );
  aplicar();
  const foco = marcas.find((x) => x.p.id === D.foco);
  if (foco) {
    mapa.setView(foco.m.getLatLng(), 17);
    foco.m.openPopup();
  } else if (limites.length) mapa.fitBounds(limites, { padding: [30, 30] });
  else mapa.setView(D.centro, D.zoom);
}
