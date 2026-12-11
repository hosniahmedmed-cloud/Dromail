{
  const $ = (s, r = document) => r.querySelector(s);
  const view = $('#view');
  const store = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { return null; } };
  const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2) + 'abcdef');

  let token = store('ci-token');
  if (!token) { token = uid(); store('ci-token', token); }
  let config = { adsense: null, translation: false };
  let me = { unread: 0, country: null };
  const lang = (navigator.languages && navigator.languages[0]) || navigator.language || 'fr';
  const langName = (code) => { try { return new Intl.DisplayNames(['fr'], { type: 'language' }).of(code); } catch { return code; } };
  let mode = store('ci-mode') === 'local' ? 'local' : 'world';

  // ---------- Pays & drapeaux ----------
  const flag = (cc) => /^[A-Z]{2}$/.test(cc || '') ? String.fromCodePoint(...[...cc].map(c => 0x1F1A5 + c.charCodeAt(0))) : '🌍';
  const countryName = (cc) => { try { return cc ? new Intl.DisplayNames(['fr'], { type: 'region' }).of(cc) : ''; } catch { return cc || ''; } };
  const fromLine = (l) => l.country ? `<p class="from"><span class="flag">${flag(l.country)}</span>${esc(countryName(l.country))}</p>` : '';
  function renderMode() {
    const local = mode === 'local' && me.country;
    $('#modeLabel').textContent = local ? `${flag(me.country)} ${countryName(me.country)}` : '🌍 Monde';
    $('#myFlag').textContent = me.country ? flag(me.country) : '🏳️';
    $('#myCountry').textContent = me.country ? `Seulement ${countryName(me.country)}` : 'Mon pays (non détecté)';
    document.querySelectorAll('.mode-opt').forEach(b => b.classList.toggle('on', b.dataset.mode === (local ? 'local' : 'world')));
    const d = $('#dest'); if (d) d.textContent = local ? `Ta lettre partira chez un inconnu : ${flag(me.country)} ${countryName(me.country)} seulement` : 'Ta lettre partira chez un inconnu : 🌍 n\'importe où dans le monde';
  }
  const gBtn = $('#globeBtn'), gMenu = $('#globeMenu');
  gBtn.addEventListener('click', (e) => { e.stopPropagation(); gMenu.hidden = !gMenu.hidden; gBtn.setAttribute('aria-expanded', String(!gMenu.hidden)); });
  document.addEventListener('click', (e) => { if (!gMenu.hidden && !e.target.closest('.globe-wrap')) { gMenu.hidden = true; gBtn.setAttribute('aria-expanded', 'false'); } });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') gMenu.hidden = true; });
  gMenu.querySelectorAll('.mode-opt').forEach(b => b.addEventListener('click', () => {
    if (b.dataset.mode === 'local' && !me.country) { toast("Ton pays n'a pas pu être détecté."); return; }
    mode = b.dataset.mode; store('ci-mode', mode); gMenu.hidden = true; renderMode();
    toast(mode === 'local' ? `Mode ${countryName(me.country)} : tes lettres restent dans ton pays.` : 'Mode monde : tes lettres font le tour de la planète 🌍');
    if (location.hash === '#lire') read();
  }));

  async function api(url, body) {
    const res = await fetch(url, {
      method: body ? 'POST' : 'GET',
      headers: { 'content-type': 'application/json', 'x-token': token, 'x-lang': lang },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { const e = new Error(data.error || 'Le facteur a trébuché. Réessaie.'); e.data = data; throw e; }
    return data;
  }

  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const dateFr = (t) => new Date(t).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
  const sigSaved = () => store('ci-sig') || '';
  function toast(msg) { const d = document.createElement('div'); d.className = 'toast'; d.textContent = msg; document.body.appendChild(d); setTimeout(() => d.remove(), 3500); }
  function mount(id) { view.innerHTML = ''; view.appendChild($('#' + id).content.cloneNode(true)); window.scrollTo(0, 0); }
  $('#year').textContent = new Date().getFullYear();

  // ---------- Timbres & compteurs ----------
  function setMe(s) {
    me = { ...me, ...s };
    $('#unread').hidden = !me.unread; $('#unread').textContent = me.unread;
    const it = $('#introTitle'); if (it && me.unread) it.textContent = 'Une réponse à ta lettre t\'attend.';
    renderMode();
  }
  const refresh = () => api('/api/me').then(setMe).catch(() => {});
  // ---------- Partage sur X ----------
  function xLink(l) {
    let t = l.body.replace(/\s+/g, ' ').trim();
    const tail = `\n— ${l.signature}`;
    const room = 230 - tail.length;
    if (t.length > room) t = t.slice(0, room - 1).replace(/\s\S*$/, '') + '…';
    return 'https://twitter.com/intent/tweet?text=' + encodeURIComponent(t + tail) + '&url=' + encodeURIComponent(location.origin + '/l/' + l.id);
  }
  const xBtn = (l, cls = 'btn ghost') => l.shareable ? `<a class="${cls} xbtn" href="${esc(xLink(l))}" target="_blank" rel="noopener">Poster sur 𝕏</a>` : '';
  // ---------- Publicité ----------
  let adsLoaded = false;
  // Une « petite annonce » discrète, au plus une fois sur 4 pauses (jamais pendant la lecture ou l'écriture)
  let pauses = Number(store('ci-pauses') || 0);
  function adBlock() {
    pauses++; store('ci-pauses', String(pauses));
    if (!config.adsense || pauses % 4) return '';
    return `<div class="annonce"><span class="type small">Petite annonce</span><ins class="adsbygoogle" style="display:block" data-ad-client="${esc(config.adsense.client)}" data-ad-slot="${esc(config.adsense.slot)}" data-ad-format="auto" data-full-width-responsive="true"></ins></div>`;
  }
  function fillAds() {
    if (!config.adsense || !view.querySelector('ins.adsbygoogle')) return;
    if (!adsLoaded) {
      const s = document.createElement('script');
      s.async = true; s.crossOrigin = 'anonymous';
      s.src = 'https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=' + encodeURIComponent(config.adsense.client);
      document.head.appendChild(s); adsLoaded = true;
    }
    view.querySelectorAll('ins.adsbygoogle:not([data-adsbygoogle-status])').forEach(() => { try { (window.adsbygoogle = window.adsbygoogle || []).push({}); } catch {} });
  }

  // ---------- Pages ----------
  const home = () => read(true);

  async function write() {
    mount('v-write');
    $('#today').textContent = 'Le ' + dateFr(Date.now());
    $('#signature').value = sigSaved();
    const draft = store('ci-draft'); if (draft) $('#body').value = draft;
    $('#body').addEventListener('input', e => store('ci-draft', e.target.value));
    refresh();
    $('#writeForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = $('#writeForm .btn'); btn.disabled = true; $('#writeErr').hidden = true;
      try {
        const signature = $('#signature').value.trim();
        store('ci-sig', signature);
        const r = await api('/api/letters', { body: $('#body').value, signature, shareable: $('#shareOk').checked, mode });
        store('ci-draft', null);
        $('#writeForm').classList.add('fly');
        setTimeout(() => {
          view.innerHTML = `<section class="desk"><p class="note hand slide-in">Ta lettre est partie. ✉<br>Un inconnu la lira bientôt.</p>
            <div class="actions"><a class="btn" href="#lire">Ouvrir une lettre à ton tour</a>${xBtn(r.letter)}</div>
            ${adBlock()}</section>`;
          fillAds();
        }, 900);
      } catch (err) {
        $('#writeErr').textContent = err.message;
        $('#writeErr').hidden = false; btn.disabled = false;
      }
    });
  }

  async function read(intro = false) {
    mount('v-read');
    const env = $('#env');
    if (intro) {
      $('#intro').hidden = false; $('#writeCta').hidden = false;
      if (me.unread) $('#introTitle').textContent = 'Une réponse à ta lettre t\'attend.';
    }
    const drawing = api('/api/draw', { mode });
    drawing.then(({ letter }) => { if (letter?.sponsor) showSponsor(letter.sponsor); }).catch(() => {});
    drawing.then(({ letter }) => { if (letter?.country) $('.postmark', env).innerHTML = `<span><span class="flag">${flag(letter.country)}</span>${esc(countryName(letter.country).toUpperCase())}</span>`; }).catch(() => {});
    const open = async () => {
      if (env.classList.contains('open') || env.classList.contains('empty')) return;
      let letter; try { ({ letter } = await drawing); } catch (e) { toast(e.message); return; }
      if (!letter) return;
      env.classList.add('open');
      setTimeout(() => { env.hidden = true; $('#intro').hidden = true; $('#writeCta').hidden = true; showLetter(letter); refresh(); }, 650);
    };
    env.addEventListener('click', open);
    env.addEventListener('keydown', e => (e.key === 'Enter' || e.key === ' ') && open());
    const { letter, localEmpty } = await drawing.catch(() => ({}));
    if (!letter && localEmpty) {
      env.classList.add('empty');
      $('.to', env).textContent = `Pas encore de lettre de ${countryName(me.country)}…`;
      $('.hint', env).textContent = 'écris la première, ou ouvre le monde entier';
      $('#readArea').innerHTML = '<div class="actions"><button class="btn" id="goWorld">🌍 Passer en mode monde</button><a class="btn ghost" href="#ecrire">Écrire une lettre</a></div>';
      $('#goWorld').onclick = () => { mode = 'world'; store('ci-mode', mode); renderMode(); read(); };
    } else if (!letter) {
      env.classList.add('empty');
      $('.to', env).textContent = 'Le sac du facteur est vide…';
      $('.hint', env).textContent = 'reviens plus tard, ou écris la prochaine lettre';
      $('#readArea').innerHTML = '<p style="text-align:center"><a class="btn" href="#ecrire">Écrire une lettre</a></p>';
    }
  }

  function showSponsor(s) {
    const st = $('#stamp'); if (!st) return;
    st.style.setProperty('--stamp', /^#[0-9a-fA-F]{3,8}$/.test(s.color) ? s.color : '#b5302a');
    st.href = '/go/' + encodeURIComponent(s.id); st.target = '_blank'; st.rel = 'noopener sponsored';
    st.title = 'Timbre offert par ' + s.name;
    $('#stampName').textContent = s.name;
    if (s.logo && /^\/sponsors\/[\w.-]+$/.test(s.logo)) { const svg = st.querySelector('svg'); const img = document.createElement('img'); img.src = s.logo; img.alt = s.name; svg.replaceWith(img); }
    st.addEventListener('click', (e) => e.stopPropagation());
    const line = $('#sponsorLine');
    line.innerHTML = s.id === 'maison' ? 'Ta marque sur ce timbre ? <a href="#sponsor">Sponsorise un timbre</a>' : `Timbre offert par <a href="/go/${encodeURIComponent(s.id)}" target="_blank" rel="noopener sponsored"></a>${s.label ? ' — ' + esc(s.label) : ''}`;
    const a = line.querySelector('a[target]'); if (a) a.textContent = s.name;
    line.hidden = false;
  }

  function showLetter(l) {
    const t = l.travels || 0;
    const voyage = l.forMe ? "Cette lettre t'est adressée à toi seul." : t ? `Cette lettre a déjà voyagé chez ${t} inconnu${t > 1 ? 's' : ''} avant toi.` : 'Tu es le premier inconnu à lire cette lettre.';
    $('#readArea').innerHTML = `
      ${l.forMe ? '<p class="note hand" style="margin:0 0 18px">Une réponse à ta lettre est arrivée ! ✉</p>' : ''}
      <article class="letter paper lined slide-in">
        <div class="date hand">Le ${dateFr(l.createdAt)}</div>
        <div class="text">${esc(l.body)}</div>
        <p class="signed hand">— ${esc(l.signature)}</p>
        ${fromLine(l)}
        ${l.original ? `<p class="tr-note">Traduit automatiquement${l.translatedFrom && l.translatedFrom !== 'auto' ? ' · langue d\'origine : ' + esc(langName(l.translatedFrom)) : ''} · <button class="link-btn" id="trToggle">voir l'original</button></p>` : ''}
        <p class="meta">${voyage}</p>
      </article>
      <div class="actions">
        <button class="btn" id="aReply">Répondre ✒</button>
        <button class="btn ghost" id="aPass">${l.forMe ? 'Lettre suivante' : 'Faire suivre ➜'}</button>
        ${xBtn(l)}
      </div>
      ${l.shareable ? '' : '<p class="type small" style="text-align:center">Son auteur a préféré que cette lettre reste entre vous.</p>'}
      <button class="report" id="aReport">signaler cette lettre</button>
      <div id="replyBox"></div>`;
    const trBtn = $('#trToggle');
    if (trBtn) {
      let orig = false;
      trBtn.onclick = () => {
        orig = !orig;
        const v = orig ? l.original : l;
        $('#readArea .text').textContent = v.body; $('#readArea .signed').textContent = '— ' + v.signature;
        trBtn.textContent = orig ? 'voir la traduction' : "voir l'original";
      };
    }
    $('#aReply').onclick = () => {
      $('.actions').hidden = true;
      $('#replyBox').innerHTML = `
        <form class="letter paper lined reply slide-in" id="replyForm">
          <p class="hand salut">Cher ${esc(l.signature)},</p>
          <textarea class="hand" id="replyBody" maxlength="3000" placeholder="Ta réponse, dans ta langue : elle sera traduite pour lui…" required></textarea>
          <div class="sign hand"><label for="replySig">Signé :</label><input id="replySig" maxlength="60" value="${esc(sigSaved())}" placeholder="ton surnom (facultatif)" /></div>
          <label class="share-ok type"><input type="checkbox" id="replyShareOk" /> J'autorise le partage de ma réponse sur X</label>
          <p class="err type" id="replyErr" hidden></p>
          <button class="btn">Envoyer ma réponse ✉</button>
        </form>`;
      $('#replyBody').focus();
      $('#replyForm').onsubmit = async (e) => {
        e.preventDefault();
        const b = $('#replyForm .btn'); b.disabled = true;
        try {
          const sig = $('#replySig').value.trim(); store('ci-sig', sig);
          const r = await api(`/api/letters/${l.id}/reply`, { body: $('#replyBody').value, signature: sig, shareable: $('#replyShareOk').checked, mode });
          $('#replyForm').classList.add('fly');
          setTimeout(() => done(l.fromHouse
            ? 'Ta réponse repart dans le sac du facteur, pour un autre inconnu. ✉'
            : "Ta réponse est en route vers son auteur. ✉<br>S'il te répond, sa lettre t'attendra dans ta prochaine enveloppe.", r.letter), 900);
        } catch (err) { $('#replyErr').textContent = err.message; $('#replyErr').hidden = false; b.disabled = false; }
      };
    };
    $('#aPass').onclick = async () => {
      await api(`/api/letters/${l.id}/pass`, {});
      if (l.forMe) return read();
      $('.letter').classList.add('fly');
      setTimeout(() => done("Le facteur l'emporte chez un autre inconnu. ➜"), 900);
    };
    const rb = $('#aReport');
    rb.onclick = async () => {
      if (!rb.dataset.sure) { rb.dataset.sure = 1; rb.textContent = 'confirmer le signalement ?'; return; }
      await api(`/api/letters/${l.id}/report`, {}); done("Merci. Le facteur s'en occupe.");
    };
  }

  function done(msg, mine) {
    view.innerHTML = `<section class="desk"><p class="note hand slide-in">${msg}</p>
      <div class="actions"><button class="btn" id="again">Ouvrir une autre lettre</button><a class="btn ghost" href="#ecrire">Écrire</a>${mine ? xBtn(mine) : ''}</div>${adBlock()}</section>`;
    $('#again').onclick = read;
    fillAds();
  }

  function page(name) {
    const tpl = $('#p-' + name);
    if (!tpl) return home();
    view.innerHTML = `<section class="desk"><article class="page paper">${tpl.innerHTML}</article></section>`;
  }

  function route() {
    const h = location.hash.slice(1);
    if (h === 'ecrire') write();
    else if (h === 'lire') read();
    else if (['cgu', 'confidentialite', 'mentions', 'sponsor'].includes(h)) page(h);
    else home();
    refresh();
  }

  // ---------- Démarrage ----------
  (async () => {
    config = await api('/api/config').catch(() => config);
    route();
    window.addEventListener('hashchange', route);
    setInterval(refresh, 60000);
  })();
}
