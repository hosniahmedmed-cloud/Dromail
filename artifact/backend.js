// Démo Dromail sur claude.ai : remplace le serveur par la base partagée de la page
// (ou, sans connexion, par une démo locale dans le navigateur).
{
  const MAX_TRAVELS = 8, MAX_LEN = 3000;
  const BAD = ['pédo', 'pedo', 'viol ', 'suicide-toi', 'nique ta'];
  const isBad = (s) => BAD.some(w => s.toLowerCase().includes(w));
  const store = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch { return null; } };
  const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
  const region = ((navigator.languages && navigator.languages[0]) || navigator.language || '').split('-')[1];
  const myCountry = /^[A-Z]{2}$/.test(region || '') ? region : null;
  const myLang = ((navigator.language || 'fr').split('-')[0] || 'fr').toLowerCase();

  let db = null, me = store('ci-token') || uid(); store('ci-token', me);
  let demo = true, local = null;
  const SEEDS = [
    ['Le facteur', "Cher inconnu,\n\nJe ne sais pas qui tu es, ni où tu lis ces mots. Peut-être dans un train, peut-être tard le soir. Moi j'écris d'un café où il pleut depuis ce matin.\n\nDis-moi une chose qui t'a fait sourire cette semaine. Une seule. Même toute petite.\n\nÀ bientôt, peut-être."],
    ['Un vieux monsieur de Lyon', "Jeune ou moins jeune inconnu,\n\nJ'ai 74 ans et mon petit-fils m'a montré ce site. Je trouve l'idée charmante. De mon temps on mettait des bouteilles à la mer.\n\nRaconte-moi ta ville. Je n'ai pas beaucoup voyagé."],
  ];
  function newLetter(o) {
    return { id: uid().slice(0, 12), from: o.from, to: o.to || null, body: o.body, signature: o.signature, replyTo: o.replyTo || null,
      shareable: !!o.shareable, country: o.country || null, scope: o.scope || 'world', lang: o.lang || null,
      createdAt: Date.now(), status: o.to ? 'delivered' : 'pool', holder: null, seenBy: [], travels: 0, reports: 0, readAt: null, heldAt: null };
  }
  async function all() {
    if (demo) {
      if (!local) { try { local = JSON.parse(store('dm-demo') || 'null'); } catch {} }
      if (!local) local = SEEDS.map(([s, b], i) => ({ ...newLetter({ from: 'maison', body: b, signature: s, shareable: true, country: 'FR', lang: 'fr' }), createdAt: Date.now() - (i + 1) * 3600e3 }));
      return local;
    }
    const snap = await db.collection('letters').get();
    return snap.docs.map(d => ({ id: d.id, ...d.data() }));
  }
  async function put(l) {
    if (demo) { const list = await all(); const i = list.findIndex(x => x.id === l.id); if (i < 0) list.push(l); else list[i] = l; store('dm-demo', JSON.stringify(list)); return; }
    const { id, ...data } = l;
    await db.collection('letters').doc(id).set(data);
  }
  const fail = (msg) => { const e = new Error(msg); e.data = {}; throw e; };
  const view = (l) => ({ id: l.id, body: l.body, signature: l.signature, translatedFrom: null, original: null, createdAt: l.createdAt,
    travels: l.travels || 0, shareable: !!l.shareable, forMe: l.to === me, fromHouse: l.from === 'maison', country: l.country || null,
    sponsor: { id: 'maison', name: 'Dromail', label: 'Ta marque sur ce timbre ?', color: '#b5302a' } });
  const check = (body, sig, min) => {
    if (body.length < min) fail(`C'est un peu court (${min} caractères minimum).`);
    if (isBad(body + sig)) fail('Ta lettre contient des mots interdits.');
  };

  const routes = {
    'GET /api/config': async () => ({ adsense: null, translation: false }),
    'GET /api/stats': async () => {
      const list = await all();
      return { total: list.length, enRoute: list.filter(l => l.status === 'pool' || l.status === 'held').length,
        countries: new Set(list.map(l => l.country).filter(Boolean)).size };
    },
    'GET /api/me': async () => ({ unread: (await all()).filter(l => l.to === me && !l.readAt && l.status !== 'removed').length, country: myCountry }),
    'POST /api/letters': async (b) => {
      const body = String(b.body || '').trim().slice(0, MAX_LEN), signature = String(b.signature || '').trim().slice(0, 60) || 'Un inconnu';
      check(body, signature, 20);
      const l = newLetter({ from: me, body, signature, shareable: b.shareable, country: myCountry, scope: b.mode === 'local' && myCountry ? 'local' : 'world', lang: myLang });
      await put(l);
      return { ok: true, letter: { id: l.id, body, signature, shareable: l.shareable } };
    },
    'POST /api/draw': async (b) => {
      const list = await all();
      const answer = list.filter(l => l.to === me && !l.readAt && l.status !== 'removed').sort((a, c) => a.createdAt - c.createdAt)[0];
      if (answer) { const a = { ...answer, readAt: Date.now() }; await put(a); return { letter: view(a) }; }
      const held = list.find(l => l.holder === me && l.status === 'held');
      if (held) return { letter: view(held) };
      const loc = b.mode === 'local' && myCountry;
      const pool = list.filter(l => l.status === 'pool' && l.from !== me && !(l.seenBy || []).includes(me)
        && (loc ? l.country === myCountry : (l.scope !== 'local' || l.country === myCountry))).sort((a, c) => a.createdAt - c.createdAt);
      if (!pool.length) return { letter: null, localEmpty: !!loc };
      const pick = { ...pool[Math.floor(Math.random() * Math.min(pool.length, 5))] };
      Object.assign(pick, { status: 'held', holder: me, heldAt: Date.now(), seenBy: [...(pick.seenBy || []), me] });
      await put(pick);
      return { letter: view(pick) };
    },
  };
  async function mine(id) {
    const l = (await all()).find(x => x.id === id);
    if (!l || !((l.holder === me && l.status === 'held') || l.to === me)) fail('Lettre introuvable.');
    return { ...l };
  }
  const actions = {
    reply: async (l, b) => {
      const body = String(b.body || '').trim().slice(0, MAX_LEN), signature = String(b.signature || '').trim().slice(0, 60) || 'Un inconnu';
      check(body, signature, 10);
      await put({ ...l, status: 'kept' });
      const common = { from: me, body, signature, shareable: b.shareable, country: myCountry, lang: myLang };
      const r = newLetter(l.from === 'maison' ? common : { ...common, to: l.from, replyTo: l.id });
      await put(r);
      return { ok: true, letter: { id: r.id, body, signature, shareable: r.shareable } };
    },
    pass: async (l) => {
      if (l.to) { await put({ ...l, status: 'kept' }); return { ok: true }; }
      const t = (l.travels || 0) + 1;
      await put({ ...l, holder: null, travels: t, status: t >= MAX_TRAVELS ? 'archived' : 'pool' });
      return { ok: true };
    },
    report: async (l) => {
      const r = (l.reports || 0) + 1;
      if (l.to === me) await put({ ...l, reports: r, status: 'removed' });
      else await put({ ...l, reports: r, holder: null, status: r >= 2 ? 'removed' : 'pool' });
      return { ok: true };
    },
  };

  // Connexion à la base partagée (si la personne est connectée à Claude)
  const ready = new Promise((resolve) => {
    const t = setTimeout(resolve, 3500);
    (async () => {
      try {
        if (!window.claude?.use) return;
        const [d, u] = await Promise.all([claude.use('db'), claude.use('user')]);
        const id = d && u ? await u.id() : null;
        if (!id) return;
        db = d; me = id; demo = false;
        const note = document.getElementById('demoNote'); if (note) note.hidden = true;
        window.dispatchEvent(new HashChangeEvent('hashchange'));
      } catch {} finally { clearTimeout(t); resolve(); }
    })();
  });

  window.localApi = async (url, body) => {
    await ready;
    const m = url.match(/^\/api\/letters\/([\w-]+)\/(reply|pass|report)$/);
    if (m) return actions[m[2]](await mine(m[1]), body || {});
    const fn = routes[(body ? 'POST ' : 'GET ') + url];
    if (!fn) fail('Le facteur a trébuché. Réessaie.');
    return fn(body || {});
  };
}
