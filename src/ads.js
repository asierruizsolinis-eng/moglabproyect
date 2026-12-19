// Espacios publicitarios. Chrome no permite cargar scripts remotos en una
// extensión MV3 (AdSense/AdMob no funcionan aquí), así que los anuncios son
// creatividades propias (imagen + texto + enlace) definidas aquí o en un JSON
// remoto. Sin creatividades, cada espacio muestra "Tu anuncio aquí".

export const ADS_CONFIG = {
  enabled: true,
  // URL https de un JSON con el formato { "slots": { "home": [creatividad, …], … } } (opcional).
  remoteUrl: '',
  // Enlace del anuncio de relleno "Tu anuncio aquí" (vacío = sin enlace).
  contactUrl: '',
  // Creatividad: { title, text, cta, url, image } (image y url deben ser https).
  slots: {
    home: [],     // al abrir, antes de escanear
    loading: [],  // mientras se analiza
    results: [],  // debajo del resultado
    details: [],  // al abrir "Ver análisis completo"
    battle: [],   // en la mog battle
  },
};

const CACHE_MS = 60 * 60 * 1000;
const isHttps = (u) => typeof u === 'string' && /^https:\/\//i.test(u);

function clean(c) {
  if (!c || typeof c !== 'object') return null;
  const str = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');
  const out = { title: str(c.title, 60), text: str(c.text, 140), cta: str(c.cta, 24), url: isHttps(c.url) ? c.url : '', image: isHttps(c.image) ? c.image : '' };
  return out.title || out.image ? out : null;
}

/** Carga (y cachea 1 h) el inventario remoto si hay remoteUrl. */
export async function loadAds(storage) {
  const slots = structuredClone(ADS_CONFIG.slots);
  if (!ADS_CONFIG.enabled) return null;
  if (isHttps(ADS_CONFIG.remoteUrl)) {
    try {
      const cached = await storage.get(['adsCache', 'adsTime']);
      let data = cached.adsCache;
      if (!data || Date.now() - (cached.adsTime || 0) > CACHE_MS) {
        const res = await fetch(ADS_CONFIG.remoteUrl, { cache: 'no-store' });
        data = await res.json();
        await storage.set({ adsCache: data, adsTime: Date.now() });
      }
      for (const k of Object.keys(slots)) {
        const list = (data?.slots?.[k] || []).map(clean).filter(Boolean);
        if (list.length) slots[k] = list;
      }
    } catch { /* sin red: se usan los locales */ }
  }
  return slots;
}

/** Elige una creatividad del espacio (o null para el relleno). */
export function pickAd(slots, slot) {
  const list = (slots?.[slot] || []).map(clean).filter(Boolean);
  return list.length ? list[Math.floor(Math.random() * list.length)] : null;
}
