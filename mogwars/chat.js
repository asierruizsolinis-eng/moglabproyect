// Chat general (🌍) y chat de cada país. Nombre libre y anónimo; un mensaje se oculta con 6 reportes.
// Los mensajes se pintan siempre como texto (nunca HTML).
let H = null, room = 'world', timer = 0, ver = '', box = null;
const NK = 'mwb-nick', RK = 'mwb-reported';
const reported = () => { try { return new Set(JSON.parse(localStorage.getItem(RK) || '[]')); } catch { return new Set(); } };
const markReported = (k) => { const s = reported(); s.add(k); try { localStorage.setItem(RK, JSON.stringify([...s].slice(-300))); } catch { /* nada */ } };

export function initChat(helpers) { H = helpers; }

export function openChat(r = 'world') {
  const { el, tr, flag, cname } = H;
  room = r; ver = '';
  const sheet = document.getElementById('chat');
  const tabs = el('div', { class: 'chat-tabs' },
    el('button', { class: r === 'world' ? 'on' : '', onclick: () => openChat('world') }, '🌍 ' + tr('chat_global')),
    ...[...new Set([H.mine(), r !== 'world' ? r : null].filter(Boolean))].map((c) => el('button', { class: r === c ? 'on' : '', onclick: () => openChat(c) }, `${flag(c)} ${cname(c)}`)));
  box = el('div', { class: 'chat-list' }, el('p', { class: 'chat-empty' }, '…'));
  const nick = el('input', { class: 'chat-nick', maxlength: 20, placeholder: tr('chat_nick'), value: localStorage.getItem(NK) || '' });
  const text = el('input', { class: 'chat-text', maxlength: 240, placeholder: tr('chat_ph'), enterkeyhint: 'send' });
  const send = el('button', { class: 'btn hot chat-send', onclick: () => post() }, '➤');
  text.addEventListener('keydown', (e) => { if (e.key === 'Enter') post(); });
  async function post() {
    const x = text.value.trim(); if (!x || send.disabled) return;
    try { localStorage.setItem(NK, nick.value.trim()); } catch { /* nada */ }
    send.disabled = true;
    try {
      const res = await fetch(`/api/chat/${room}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ n: nick.value, x }) });
      const j = await res.json().catch(() => ({}));
      if (res.ok) { text.value = ''; render(j, true); } else H.toast(tr(j.error === 'links' ? 'chat_links' : j.error === 'slow' || j.error === 'dup' ? 'chat_slow' : 'err_net'));
    } catch { H.toast(tr('err_net')); }
    setTimeout(() => { send.disabled = false; }, 1500);
  }
  const card = el('div', { class: 'sheet-card chat-card' },
    el('div', { class: 'chat-head' }, el('h3', {}, '💬 ' + (r === 'world' ? tr('chat_global') : `${tr('chat_country')} ${flag(r)} ${cname(r)}`)), el('button', { class: 'chip', onclick: closeChat, 'aria-label': 'Close' }, '✕')),
    tabs, box, el('p', { class: 'chat-rules' }, tr('chat_rules')), el('div', { class: 'chat-form' }, nick, text, send));
  sheet.replaceChildren(el('div', { class: 'sheet-bg', onclick: closeChat }), card);
  sheet.hidden = false;
  clearInterval(timer); poll(); timer = setInterval(() => { if (!document.hidden) poll(); }, 4000);
}
export function closeChat() { clearInterval(timer); document.getElementById('chat').hidden = true; }

async function poll() {
  const r0 = room;
  try {
    const res = await fetch(`/api/chat/${room}?v=${encodeURIComponent(ver)}`, { cache: 'no-store' });
    if (res.status === 200 && r0 === room) render(await res.json());
  } catch { /* sin conexión: siguiente vuelta */ }
}
function render(j, mine = false) {
  const { el, tr, flag } = H;
  if (!j?.m) return;
  ver = j.v;
  const atEnd = mine || box.scrollHeight - box.scrollTop - box.clientHeight < 60;
  const rep = reported();
  const time = (t) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  box.replaceChildren(...(j.m.length ? j.m.map((m) => {
    if (m.e) { // suceso real de la partida (ataque o caída), escrito por el juego
      const a = `${flag(m.e.a)} ${H.cname(m.e.a)}`, b = `${flag(m.e.b)} ${H.cname(m.e.b)}`;
      return el('div', { class: 'chat-msg bot' + (m.e.k === 'fall' ? ' fall' : '') }, el('div', { class: 'chat-meta' }, '🤖 ', el('b', {}, 'MogBot'), el('small', {}, time(m.t))),
        el('p', {}, m.e.k === 'fall' ? '☠️ ' + tr('fell_toast', { a, b }) : '⚔️ ' + tr('chat_atk', { a, b })));
    }
    const key = `${room}:${m.i}`;
    const btn = el('button', { class: 'chat-rep', title: tr('chat_report'), disabled: rep.has(key), onclick: async () => {
      if (!confirm(tr('chat_report_q'))) return;
      btn.disabled = true; markReported(key);
      try { const r = await fetch(`/api/chat/${room}/report`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ i: m.i }) }); const k = await r.json(); H.toast(tr('chat_reported')); if (k.hidden) { ver = ''; poll(); } } catch { H.toast(tr('err_net')); }
    } }, '⚑');
    return el('div', { class: 'chat-msg' }, el('div', { class: 'chat-meta' }, m.c ? flag(m.c) + ' ' : '', el('b', {}, m.n), el('small', {}, time(m.t)), btn), el('p', {}, m.x));
  }) : [el('p', { class: 'chat-empty' }, tr('chat_empty'))]));
  if (atEnd) box.scrollTop = box.scrollHeight;
}
