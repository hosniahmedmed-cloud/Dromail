// Dromail — le dromadaire qui porte les lettres des inconnus, partout dans le monde.
const express = require('express');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
// Modules optionnels : chargés seulement s'ils sont disponibles (sur Netlify, le pays vient des en-têtes).
const optional = (name) => { try { return require(name); } catch { return null; } };

const app = express();
app.set('trust proxy', true);
app.use(express.json({ limit: '20kb' }));

// ---------- Réglages (variables d'environnement) ----------
// Dossier du site : à côté de ce fichier, ou à la racine de la fonction une fois empaquetée sur Netlify.
const HERE = typeof __dirname === 'string' ? __dirname : process.cwd(); // __dirname absent une fois empaqueté
const ROOT = [HERE, process.env.LAMBDA_TASK_ROOT, process.cwd()].filter(Boolean)
  .find(d => fs.existsSync(path.join(d, 'assets', 'camel-art.svgpart'))) || HERE;
const DATA = process.env.DATA_FILE || path.join(ROOT, 'data', 'lettres.json');
const SPONSORS_FILE = process.env.SPONSORS_FILE || path.join(ROOT, 'sponsors.json');
const DEEPL_KEY = process.env.DEEPL_API_KEY || '';
const GOOGLE_KEY = process.env.GOOGLE_TRANSLATE_KEY || '';
const TRANSLATE_MOCK = !!process.env.TRANSLATE_MOCK;
const ADSENSE_CLIENT = process.env.ADSENSE_CLIENT || '';
const ADSENSE_SLOT = process.env.ADSENSE_SLOT || '';
const ADMIN_KEY = process.env.ADMIN_KEY || '';
const TG_TOKEN = process.env.TELEGRAM_BOT_TOKEN || '';
const TG_CHAT = process.env.TELEGRAM_CHAT_ID || '';
const MAX_TRAVELS = 8, MAX_LEN = 3000;

// ---------- Stockage ----------
// Deux modes : fichier JSON (serveur classique / Render) ou Netlify Blobs (fonctions Netlify).
// Chaque requête qui modifie les lettres appelle `await commit()` avant de répondre.
// En mode Blobs, l'écriture est conditionnelle (ETag) : si un autre visiteur a écrit entre-temps,
// la requête est rejouée sur les données fraîches — aucune lettre perdue.
let db = { letters: [], sponsorStats: {} };
let dirty = false;
const save = () => { dirty = true; };
class Conflict extends Error {}

function fileStore(file) {
  let timer;
  return {
    async refresh() {},
    load() { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; } },
    async write(data) {
      clearTimeout(timer);
      timer = setTimeout(() => {
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file + '.tmp', JSON.stringify(data));
        fs.renameSync(file + '.tmp', file);
      }, 200);
    },
  };
}
function blobStore(store, key = 'lettres') {
  let etag = null;
  return {
    async refresh() {
      const r = await store.getWithMetadata(key, { type: 'json', consistency: 'strong', ...(etag && !dirty ? { etag } : {}) });
      if (!r) { etag = null; seed(); return; }
      if (r.data !== null) { db = { sponsorStats: {}, ...r.data }; dirty = false; }
      etag = r.etag;
    },
    async write(data) {
      const r = await store.setJSON(key, data, etag ? { onlyIfMatch: etag } : { onlyIfNew: true });
      if (!r.modified) { etag = null; throw new Conflict(); }
      etag = r.etag;
    },
  };
}
let store = fileStore(DATA);
async function commit() {
  if (!dirty) return;
  await store.write(db);
  dirty = false;
}
// Enveloppe pour les routes qui touchent aux lettres : données fraîches + rejeu en cas de conflit.
const tx = (fn) => async (req, res, next) => {
  for (let attempt = 0; ; attempt++) {
    try { await store.refresh(); return await fn(req, res); }
    catch (e) {
      if (e instanceof Conflict && attempt < 4 && !res.headersSent) { await new Promise(r => setTimeout(r, 30 + Math.random() * 120)); continue; }
      return next(e);
    }
  }
};
function useBlobStore(netlifyStore) { store = blobStore(netlifyStore); }
function newLetter({ from, body, signature, to = null, replyTo = null, shareable = false, country = null, scope = 'world', lang = null }) {
  return {
    id: crypto.randomBytes(6).toString('base64url'), from, to, body, signature, replyTo,
    shareable: !!shareable, country, scope, lang, tr: {}, createdAt: Date.now(), status: to ? 'delivered' : 'pool',
    holder: null, seenBy: [], travels: 0, reports: 0, readAt: null, heldAt: null,
  };
}
function seed() {
  const L = [
    ['Le facteur', "Cher inconnu,\n\nJe ne sais pas qui tu es, ni où tu lis ces mots. Peut-être dans un train, peut-être tard le soir. Moi j'écris d'un café où il pleut depuis ce matin.\n\nDis-moi une chose qui t'a fait sourire cette semaine. Une seule. Même toute petite.\n\nÀ bientôt, peut-être."],
    ['Une fille de Bretagne', "Bonjour toi,\n\nAujourd'hui j'ai retrouvé une boîte de lettres de ma grand-mère. Elle écrivait à une amie qu'elle n'a jamais rencontrée. Quarante ans de correspondance.\n\nAlors j'essaie. Est-ce que tu crois qu'on peut être ami avec quelqu'un sans jamais voir son visage ?"],
    ["Quelqu'un qui n'arrive pas à dormir", "Il est 3h12.\n\nJe viens de quitter mon travail pour me lancer dans mon propre projet. J'ai peur et je suis heureux en même temps. C'est bizarre.\n\nToi, c'est quoi la décision la plus folle que tu aies prise ?"],
    ['Un vieux monsieur de Lyon', "Jeune ou moins jeune inconnu,\n\nJ'ai 74 ans et mon petit-fils m'a montré ce site. Je trouve l'idée charmante. De mon temps on mettait des bouteilles à la mer.\n\nRaconte-moi ta ville. Je n'ai pas beaucoup voyagé."],
  ];
  db = { letters: L.map(([s, b]) => newLetter({ from: 'maison', body: b, signature: s, shareable: true, country: 'FR', lang: 'fr' })), sponsorStats: {} };
  save();
}
function loadFile() {
  const data = store.load?.();
  if (data) db = { sponsorStats: {}, ...data }; else { seed(); commit(); }
}

// ---------- Pays ----------
const geoip = optional('geoip-' + 'country'); // nom découpé : pas embarqué dans la fonction Netlify
const ipOf = (req) => String(req.get('x-nf-client-connection-ip') || req.ip || '');
const okCC = (c) => typeof c === 'string' && /^[A-Z]{2}$/.test(c) && !['XX', 'T1', 'ZZ'].includes(c);
function countryOf(req) {
  const h = (n) => String(req.get(n) || '').toUpperCase();
  if (process.env.ALLOW_TEST_COUNTRY && okCC(h('x-test-country'))) return h('x-test-country');
  for (const n of ['x-country', 'cf-ipcountry', 'x-vercel-ip-country', 'x-country-code']) if (okCC(h(n))) return h(n);
  try { const g = JSON.parse(Buffer.from(req.get('x-nf-geo') || '', 'base64').toString()); if (okCC(g?.country?.code)) return g.country.code; } catch {}
  const c = geoip?.lookup(ipOf(req).replace(/^::ffff:/, ''))?.country;
  return okCC(c) ? c : null;
}
const countryName = (cc, loc = 'fr') => { try { return cc ? new Intl.DisplayNames([loc], { type: 'region' }).of(cc) : ''; } catch { return ''; } };
const flag = (cc) => cc ? String.fromCodePoint(...[...cc].map(c => 0x1F1A5 + c.charCodeAt(0))) : '';

// ---------- Langue & traduction automatique ----------
// Langue du lecteur : celle de son navigateur (en-tête x-lang envoyé par la page, sinon Accept-Language).
function langOf(req) {
  const raw = String(req.get('x-lang') || req.get('accept-language') || 'fr').split(',')[0].trim();
  const m = raw.match(/^([a-zA-Z]{2,3})(?:-([a-zA-Z0-9]{2,4}))?/);
  if (!m) return { lang: 'fr', region: '' };
  return { lang: m[1].toLowerCase(), region: (m[2] || '').toUpperCase() };
}
const DEEPL_TARGETS = new Set(['ar', 'bg', 'cs', 'da', 'de', 'el', 'en', 'es', 'et', 'fi', 'fr', 'hu', 'id', 'it', 'ja', 'ko', 'lt', 'lv', 'nb', 'nl', 'pl', 'pt', 'ro', 'ru', 'sk', 'sl', 'sv', 'tr', 'uk', 'zh']);
function deeplTarget({ lang, region }) {
  if (lang === 'en') return region === 'GB' ? 'EN-GB' : 'EN-US';
  if (lang === 'pt') return region === 'PT' ? 'PT-PT' : 'PT-BR';
  if (lang === 'zh') return region === 'TW' || region === 'HK' || region === 'HANT' ? 'ZH-HANT' : 'ZH-HANS';
  if (lang === 'no' || lang === 'nn') return 'NB';
  return lang.toUpperCase();
}
async function translate(texts, reader) {
  if (TRANSLATE_MOCK) return { texts: texts.map(t => `[${reader.lang}] ${t}`), detected: 'xx' };
  if (DEEPL_KEY && DEEPL_TARGETS.has(reader.lang === 'no' ? 'nb' : reader.lang)) {
    const host = DEEPL_KEY.endsWith(':fx') ? 'api-free.deepl.com' : 'api.deepl.com';
    const r = await fetch(`https://${host}/v2/translate`, {
      method: 'POST',
      headers: { Authorization: 'DeepL-Auth-Key ' + DEEPL_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: texts, target_lang: deeplTarget(reader), preserve_formatting: true }),
    });
    if (!r.ok) throw new Error('deepl ' + r.status);
    const j = await r.json();
    return { texts: j.translations.map(t => t.text), detected: (j.translations[0]?.detected_source_language || '').toLowerCase() };
  }
  if (GOOGLE_KEY) {
    const target = reader.lang === 'zh' ? (reader.region === 'TW' || reader.region === 'HK' ? 'zh-TW' : 'zh-CN') : reader.lang;
    const r = await fetch('https://translation.googleapis.com/language/translate/v2?key=' + encodeURIComponent(GOOGLE_KEY), {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ q: texts, target, format: 'text' }),
    });
    if (!r.ok) throw new Error('google ' + r.status);
    const j = await r.json();
    const tr = j.data.translations;
    return { texts: tr.map(t => t.translatedText), detected: (tr[0]?.detectedSourceLanguage || '').split('-')[0].toLowerCase() };
  }
  return null; // aucune clé : on montre la lettre originale
}
// Renvoie { body, signature, translatedFrom } dans la langue du lecteur (avec cache par lettre).
async function localized(l, reader) {
  const original = { body: l.body, signature: l.signature, translatedFrom: null };
  if (l.lang && l.lang === reader.lang) return original;
  l.tr ||= {};
  const key = reader.lang;
  if (!l.tr[key]) {
    try {
      const r = await translate([l.body, l.signature], reader);
      if (!r) return original;
      if (r.detected && r.detected !== 'xx') l.lang = r.detected;
      if (r.detected === reader.lang) { save(); return original; }
      l.tr[key] = { body: r.texts[0], signature: r.texts[1] };
      save();
    } catch (e) { console.warn('traduction', e.message); return original; }
  }
  return { body: l.tr[key].body, signature: l.tr[key].signature, translatedFrom: l.lang || 'auto' };
}

// ---------- Sponsors (timbres sponsorisés) ----------
let sponsors = [];
function loadSponsors() {
  try { sponsors = JSON.parse(fs.readFileSync(SPONSORS_FILE, 'utf8')).filter(s => s.active !== false); }
  catch { sponsors = []; }
}
loadSponsors();
function pickSponsor(cc) {
  const list = sponsors.filter(s => !s.countries || s.countries.includes(cc));
  const total = list.reduce((n, s) => n + (s.weight || 1), 0);
  let x = Math.random() * total;
  const s = list.find(s => (x -= (s.weight || 1)) < 0);
  if (!s) return null;
  const st = db.sponsorStats[s.id] ||= { views: 0, clicks: 0 };
  st.views++; save();
  return { id: s.id, name: s.name, label: s.label || '', color: s.color || '#b5302a', logo: s.logo || null };
}
app.get('/go/:id', tx(async (req, res) => {
  const s = sponsors.find(x => x.id === req.params.id);
  if (!s || !/^(https:\/\/|\/)/.test(s.url || '')) return res.redirect('/');
  (db.sponsorStats[s.id] ||= { views: 0, clicks: 0 }).clicks++; save();
  await commit();
  res.redirect(s.url);
}));
app.get('/api/admin/sponsors', tx(async (req, res) => {
  if (!ADMIN_KEY || req.query.key !== ADMIN_KEY) return res.status(403).end();
  res.json(sponsors.map(s => ({ id: s.id, name: s.name, ...(db.sponsorStats[s.id] || { views: 0, clicks: 0 }) })));
}));

// ---------- Anti-spam (invisible pour un usage normal) ----------
const hits = new Map();
function tooMany(key, max, windowMs) {
  const now = Date.now();
  const arr = (hits.get(key) || []).filter(t => now - t < windowMs);
  arr.push(now); hits.set(key, arr);
  if (hits.size > 20000) hits.clear();
  return arr.length > max;
}

// ---------- Utilitaires ----------
const validToken = (t) => typeof t === 'string' && /^[a-zA-Z0-9-]{16,64}$/.test(t);
function auth(req, res, next) {
  const t = req.get('x-token');
  if (!validToken(t)) return res.status(401).json({ error: 'Jeton manquant.' });
  req.token = t; next();
}
const clean = (s, max) => String(s || '').replace(/\r/g, '').trim().slice(0, max);
const BAD = ['pédo', 'pedo', 'viol ', 'suicide-toi', 'nique ta'];
const isBad = (s) => BAD.some(w => s.toLowerCase().includes(w));
const baseUrl = (req) => process.env.PUBLIC_URL || `${req.protocol}://${req.get('host')}`;
const unreadOf = (t) => db.letters.filter(l => l.to === t && !l.readAt && l.status !== 'removed').length;
async function view(l, req, withSponsor) {
  const loc = await localized(l, langOf(req));
  return {
    id: l.id, ...loc, original: loc.translatedFrom ? { body: l.body, signature: l.signature } : null,
    createdAt: l.createdAt, travels: l.travels, shareable: l.shareable, forMe: l.to === req.token,
    fromHouse: l.from === 'maison', country: l.country || null,
    sponsor: withSponsor ? pickSponsor(countryOf(req)) : undefined,
  };
}
function canWrite(req, res) {
  if (tooMany('t:' + req.token, 20, 3600e3) || tooMany('ip:' + ipOf(req), 60, 3600e3)) {
    res.status(429).json({ error: 'Le dromadaire a besoin de souffler : réessaie dans un moment.' }); return false;
  }
  return true;
}

// ---------- Alertes Telegram pour le propriétaire ----------
// Actif seulement si TELEGRAM_BOT_TOKEN et TELEGRAM_CHAT_ID sont définis. Ne bloque jamais le site :
// délai maximum 2,5 s, toute erreur est ignorée.
async function notify(text) {
  if (!TG_TOKEN || !TG_CHAT) return;
  try {
    await fetch(`https://api.telegram.org/bot${TG_TOKEN}/sendMessage`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ chat_id: TG_CHAT, text: text.slice(0, 1000), disable_web_page_preview: true }),
      signal: AbortSignal.timeout(2500),
    });
  } catch { /* l'alerte est facultative */ }
}
const excerpt = (b) => b.length > 140 ? b.slice(0, 140) + '…' : b;
const tally = () => `Total : ${db.letters.length} lettres · en route : ${db.letters.filter(l => l.status === 'pool' || l.status === 'held').length}`;

// ---------- API ----------
app.get('/api/config', (_req, res) => res.json({
  adsense: ADSENSE_CLIENT ? { client: ADSENSE_CLIENT, slot: ADSENSE_SLOT } : null,
  translation: !!(DEEPL_KEY || GOOGLE_KEY || TRANSLATE_MOCK),
}));
app.get('/api/stats', tx(async (_req, res) => {
  const enRoute = db.letters.filter(l => l.status === 'pool' || l.status === 'held').length;
  const countries = new Set(db.letters.map(l => l.country).filter(Boolean)).size;
  res.json({ total: db.letters.length, enRoute, countries });
}));
app.get('/api/me', auth, tx(async (req, res) => res.json({ unread: unreadOf(req.token), country: countryOf(req) })));

app.post('/api/letters', auth, tx(async (req, res) => {
  const body = clean(req.body.body, MAX_LEN);
  const signature = clean(req.body.signature, 60) || 'Un inconnu';
  if (body.length < 20) return res.status(400).json({ error: 'Ta lettre est un peu courte (20 caractères minimum).' });
  if (isBad(body + signature)) return res.status(400).json({ error: 'Ta lettre contient des mots interdits.' });
  if (!canWrite(req, res)) return;
  const country = countryOf(req);
  const scope = req.body.mode === 'local' && country ? 'local' : 'world';
  const l = newLetter({ from: req.token, body, signature, shareable: req.body.shareable, country, scope, lang: langOf(req).lang });
  db.letters.push(l); save();
  await commit();
  await notify(`🐪 Nouvelle lettre ${flag(country)} (${scope === 'local' ? 'locale' : 'monde'})\n« ${excerpt(body)} »\n— ${signature}\n\n${tally()}`);
  res.json({ ok: true, letter: { id: l.id, body, signature, shareable: l.shareable } });
}));

// Une lettre piochée et oubliée plus de 24 h retourne dans le sac
function releaseStale() {
  const limit = Date.now() - 24 * 3600 * 1000;
  for (const l of db.letters) if (l.status === 'held' && l.heldAt < limit) { l.status = 'pool'; l.holder = null; save(); }
}
app.post('/api/draw', auth, tx(async (req, res) => {
  const t = req.token;
  releaseStale();
  const answer = db.letters.filter(l => l.to === t && !l.readAt && l.status !== 'removed').sort((a, b) => a.createdAt - b.createdAt)[0];
  const send = async (l) => { const v = await view(l, req, true); await commit(); res.json({ letter: v }); };
  if (answer) { answer.readAt = Date.now(); save(); return send(answer); }
  const held = db.letters.find(l => l.holder === t && l.status === 'held');
  if (held) return send(held);
  const cc = countryOf(req);
  const local = req.body.mode === 'local' && cc;
  const pool = db.letters.filter(l => l.status === 'pool' && l.from !== t && !l.seenBy.includes(t)
    && (local ? l.country === cc : (l.scope !== 'local' || l.country === cc))).sort((a, b) => a.createdAt - b.createdAt);
  if (!pool.length) { await commit(); return res.json({ letter: null, localEmpty: !!local }); }
  const pick = pool[Math.floor(Math.random() * Math.min(pool.length, 5))];
  Object.assign(pick, { status: 'held', holder: t, heldAt: Date.now() }); pick.seenBy.push(t);
  save();
  return send(pick);
}));

function mine(req, res) {
  const l = db.letters.find(x => x.id === req.params.id);
  if (!l || !((l.holder === req.token && l.status === 'held') || l.to === req.token)) { res.status(404).json({ error: 'Lettre introuvable.' }); return null; }
  return l;
}
app.post('/api/letters/:id/reply', auth, tx(async (req, res) => {
  const l = mine(req, res); if (!l) return;
  const body = clean(req.body.body, MAX_LEN);
  const signature = clean(req.body.signature, 60) || 'Un inconnu';
  if (body.length < 10) return res.status(400).json({ error: 'Ta réponse est un peu courte.' });
  if (isBad(body + signature)) return res.status(400).json({ error: 'Ta réponse contient des mots interdits.' });
  if (!canWrite(req, res)) return;
  l.status = 'kept';
  const common = { from: req.token, body, signature, shareable: req.body.shareable, country: countryOf(req), lang: langOf(req).lang };
  const r = l.from === 'maison' ? newLetter(common) : newLetter({ ...common, to: l.from, replyTo: l.id });
  db.letters.push(r); save();
  await commit();
  await notify(`✉️ Nouvelle réponse ${flag(r.country)}\n« ${excerpt(body)} »\n— ${signature}\n\n${tally()}`);
  res.json({ ok: true, letter: { id: r.id, body, signature, shareable: r.shareable } });
}));
app.post('/api/letters/:id/pass', auth, tx(async (req, res) => {
  const l = mine(req, res); if (!l) return;
  if (l.to) { l.status = 'kept'; save(); await commit(); return res.json({ ok: true }); }
  l.holder = null; l.travels++;
  l.status = l.travels >= MAX_TRAVELS ? 'archived' : 'pool';
  save(); await commit(); res.json({ ok: true });
}));
app.post('/api/letters/:id/report', auth, tx(async (req, res) => {
  const l = mine(req, res); if (!l) return;
  l.reports++;
  if (l.to === req.token) l.status = 'removed';
  else { l.holder = null; l.status = l.reports >= 2 ? 'removed' : 'pool'; }
  save(); await commit();
  await notify(`🚩 Lettre signalée (${l.reports} signalement${l.reports > 1 ? 's' : ''}${l.status === 'removed' ? ', retirée' : ''})\n« ${excerpt(l.body)} »\nId : ${l.id}`);
  res.json({ ok: true });
}));

// ---------- Pages publiques des lettres partagées (pour X) ----------
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const publicLetter = (id) => db.letters.find(l => l.id === id && l.shareable && l.status !== 'removed');
const FONT = path.join(ROOT, 'assets', 'Caveat-SemiBold.ttf');
const resvg = optional('@resvg/resvg-js');
const CAMEL = fs.readFileSync(path.join(ROOT, 'assets', 'camel-art.svgpart'), 'utf8');
// Largeur approximative : les caractères chinois/japonais/coréens comptent double.
const wide = (ch) => /[\u1100-\u115F\u2E80-\uA4CF\uAC00-\uD7A3\uF900-\uFAFF\uFE30-\uFE4F\uFF00-\uFF60\uFFE0-\uFFE6]/.test(ch);
const width = (str) => [...str].reduce((n, ch) => n + (wide(ch) ? 2.2 : 1), 0);
function wrap(text, maxW, maxLines) {
  const lines = [];
  for (const para of text.split('\n')) {
    if (!para.trim()) { if (lines.length && lines[lines.length - 1] !== '') lines.push(''); continue; }
    let cur = '';
    // mots séparés par des espaces ; les mots trop longs (ou sans espaces, comme le japonais) sont coupés caractère par caractère
    for (const word of para.split(/(\s+)/)) {
      if (/^\s+$/.test(word)) { if (cur) cur += ' '; continue; }
      if (width(cur + word) <= maxW) { cur += word; continue; }
      if (cur.trim() && width(word) <= maxW) { lines.push(cur.trim()); cur = word; continue; }
      for (const ch of word) {
        if (width(cur + ch) > maxW) { lines.push(cur.trim()); cur = ''; }
        cur += ch;
      }
    }
    if (cur.trim()) lines.push(cur.trim());
  }
  while (lines.length && lines[0] === '') lines.shift();
  if (lines.length > maxLines) { lines.length = maxLines; const last = lines[maxLines - 1]; lines[maxLines - 1] = (/\s/.test(last) ? last.replace(/\s+\S*$/, '') : [...last].slice(0, -2).join('')) + '…'; }
  return lines;
}
const ogCache = new Map();
function ogImage(l) {
  if (ogCache.has(l.id)) return ogCache.get(l.id);
  const lines = wrap(l.body, 42, 8);
  const rules = Array.from({ length: 13 }, (_, i) => `<line x1="0" x2="1200" y1="${112 + i * 46}" y2="${112 + i * 46}" stroke="#b9cde4" stroke-width="1.5"/>`).join('');
  const text = lines.map((s, i) => `<text x="150" y="${150 + i * 46}" font-size="40">${esc(s)}</text>`).join('');
  const where = l.country ? ' · ' + esc(countryName(l.country)) : '';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630">
    <rect width="1200" height="630" fill="#e9dcc0"/>
    <g transform="rotate(-1.2 600 315)">
      <rect x="60" y="30" width="1080" height="570" fill="#fbf6e9" stroke="#4a4a4a" stroke-width="3" rx="6"/>
      <clipPath id="c"><rect x="60" y="30" width="1080" height="570"/></clipPath>
      <g clip-path="url(#c)">${rules}<line x1="125" x2="125" y1="30" y2="600" stroke="#e8a0a0" stroke-width="3"/></g>
      <g font-family="Caveat, Noto Sans, sans-serif" fill="#1f2a44">${text}
        <text x="1090" y="${Math.min(Math.max(150 + lines.length * 46 + 30, 270), 570)}" font-size="42" text-anchor="end">— ${esc(l.signature)}${where}</text></g>
      <g transform="translate(960 46)">
        <rect width="150" height="140" fill="#b5302a" rx="3"/><rect x="9" y="9" width="132" height="122" fill="#fbf6e9"/>
        <circle cx="105" cy="45" r="20" fill="#f5cd78"/>
        <path d="M10 96 C40 88 80 100 140 90 L140 130 L10 130 Z" fill="#e7c48d"/>
        <g transform="translate(20 36) scale(.2)">${CAMEL}</g>
      </g>
      <text x="1035" y="216" font-family="Caveat" font-size="34" fill="#b5302a" text-anchor="middle">Dromail</text>
    </g></svg>`;
  if (!resvg) return null;
  const png = new resvg.Resvg(svg, { font: { fontFiles: [FONT], loadSystemFonts: true, defaultFontFamily: 'Caveat' } }).render().asPng();
  if (ogCache.size > 500) ogCache.clear();
  ogCache.set(l.id, png);
  return png;
}
app.get('/og/:id.png', tx(async (req, res) => {
  const l = publicLetter(req.params.id);
  let png = null;
  try { png = l && ogImage(l); } catch (e) { console.warn('og', e.message); }
  if (!png) return res.redirect('/og.png'); // image générique si la lettre ou le moteur d'image manque
  res.set('Content-Type', 'image/png').set('Cache-Control', 'public, max-age=86400').send(png);
}));
app.get('/l/:id', tx(async (req, res) => {
  const l = publicLetter(req.params.id);
  if (!l) return res.redirect('/');
  const url = baseUrl(req);
  const loc = await localized(l, langOf(req));
  try { await commit(); } catch (e) { if (!(e instanceof Conflict)) throw e; dirty = false; } // cache de traduction : au mieux
  const excerpt = l.body.replace(/\s+/g, ' ').slice(0, 180);
  const date = new Date(l.createdAt).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
  const ad = ADSENSE_CLIENT ? `<div class="annonce"><span class="type small">Petite annonce</span><ins class="adsbygoogle" style="display:block" data-ad-client="${esc(ADSENSE_CLIENT)}" data-ad-slot="${esc(ADSENSE_SLOT)}" data-ad-format="auto" data-full-width-responsive="true"></ins></div>
    <script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${esc(ADSENSE_CLIENT)}" crossorigin="anonymous"></script><script>(adsbygoogle=window.adsbygoogle||[]).push({});</script>` : '';
  res.send(`<!DOCTYPE html><html lang="fr"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Une lettre de « ${esc(l.signature)} » — Dromail</title>
<meta name="description" content="${esc(excerpt)}"><link rel="icon" href="/favicon.svg" type="image/svg+xml">
<meta property="og:type" content="article"><meta property="og:site_name" content="Dromail">
<meta property="og:title" content="${esc(flag(l.country))} Une lettre d'un inconnu — ${esc(l.signature)}">
<meta property="og:description" content="${esc(excerpt)}"><meta property="og:image" content="${url}/og/${l.id}.png">
<meta property="og:url" content="${url}/l/${l.id}"><meta name="twitter:card" content="summary_large_image">
<meta name="twitter:image" content="${url}/og/${l.id}.png">
<link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=Caveat:wght@400;600;700&family=Special+Elite&family=Kalam:wght@300;400&display=swap" rel="stylesheet">
<link rel="stylesheet" href="/style.css"></head><body>
<header class="top"><a href="/" class="logo"><img src="/logo.svg" alt="" width="40" height="46"><span>Dromail</span></a><nav><a href="/#ecrire">Écrire</a><a href="/#lire">Ouvrir une lettre</a></nav></header>
<main><section class="desk">
<article class="letter paper lined"><div class="date hand">Le ${date}</div>
<div class="text" id="t">${esc(loc.body)}</div><p class="signed hand" id="s">— ${esc(loc.signature)}</p>
${l.country ? `<p class="from"><span class="flag">${flag(l.country)}</span>${esc(countryName(l.country))}</p>` : ''}
${loc.translatedFrom ? `<p class="meta"><button class="link-btn" id="orig" data-o="${esc(JSON.stringify({ b: l.body, s: l.signature }))}">Traduit automatiquement · voir l'original</button></p>` : ''}
</article>
<p class="note hand">Toi aussi, écris à un inconnu.<br>Le dromadaire la portera n'importe où dans le monde.</p>
<div class="actions"><a class="btn" href="/#ecrire">Écrire ma lettre ✒</a><a class="btn ghost" href="/#lire">Ouvrir une lettre</a></div>
${ad}</section></main>
<script>{const b=document.getElementById('orig');if(b)b.onclick=()=>{const o=JSON.parse(b.dataset.o);document.getElementById('t').textContent=o.b;document.getElementById('s').textContent='— '+o.s;b.remove();};}</script>
</body></html>`);
}));

app.use(express.static(path.join(ROOT, 'public')));
app.use((err, _req, res, _next) => { console.error(err); if (!res.headersSent) res.status(500).json({ error: 'Le dromadaire a trébuché. Réessaie.' }); });

module.exports = { app, loadFile, loadSponsors, useBlobStore, SPONSORS_FILE };
