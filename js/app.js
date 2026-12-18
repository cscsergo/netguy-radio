/* ==========================================================
   NetguY Radio – alkalmazáslogika
   Egyetlen, végig élő <audio> elem szól; a képernyőváltások
   és a lejátszó bezárása nem állítják le a lejátszást.
   ========================================================== */
(() => {
  'use strict';

  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));

  const COUNTRY = { HU: 'Magyarország', RO: 'Románia' };
  const FAV_KEY = 'netguy.favorites';
  const VOL_KEY = 'netguy.volume';
  const TUNE_KEY = 'netguy.tuned';
  const LOAD_TIMEOUT_MS = 15000;   // ennyi idő után hibának tekintjük, ha nem indul el az adás
  const STALL_TIMEOUT_MS = 20000;  // akadozás után ennyi idővel újracsatlakozunk
  // Logók/ikonok verziója: ha új logókat töltesz fel, emeld meg, így a telefonok
  // biztosan az újat töltik le (nem a régi, gyorsítótárazott képet).
  const ASSET_V = '9';
  const logoUrl = (st) => `${st.logo}?v=${ASSET_V}`;

  const ICON = {
    play: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.6v12.8a1 1 0 0 0 1.52.85l10.2-6.4a1 1 0 0 0 0-1.7L9.52 4.75A1 1 0 0 0 8 5.6z"/></svg>',
    pause: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="5" width="4.2" height="14" rx="1.3"/><rect x="13.8" y="5" width="4.2" height="14" rx="1.3"/></svg>',
    heart: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20.5s-7.5-4.6-9.3-9.2C1.5 8.1 3.6 4.5 7.2 4.5c2 0 3.6 1.1 4.8 2.8 1.2-1.7 2.8-2.8 4.8-2.8 3.6 0 5.7 3.6 4.5 6.8-1.8 4.6-9.3 9.2-9.3 9.2z"/></svg>',
  };

  /* ---------- Biztonságos localStorage ---------- */
  const store = {
    get(key, fallback) {
      try { const v = localStorage.getItem(key); return v == null ? fallback : JSON.parse(v); }
      catch { return fallback; }
    },
    set(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* privát mód */ } },
  };

  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const norm = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

  /* ---------- Állapot ---------- */
  let stations = [];
  const byId = new Map();
  let favs = store.get(FAV_KEY, []);
  if (!Array.isArray(favs)) favs = [];
  const isFav = (id) => favs.includes(id);

  const state = {
    view: 'home',
    country: 'ALL',
    region: 'ALL',
    query: '',
    current: null,    // aktuális állomás objektum
    status: 'idle',   // idle | loading | playing | paused | error
    queue: [],        // előző/következő léptetés listája
  };

  /* ==========================================================
     Lejátszómotor
     ========================================================== */
  const audio = $('#audio');
  let wantPlay = false;
  let loadTimer = 0;
  let stallTimer = 0;
  let retries = 0;

  function clearTimers() { clearTimeout(loadTimer); clearTimeout(stallTimer); }

  function startStream(st) {
    clearTimers();
    if (!navigator.onLine) { fail('Nincs internetkapcsolat. Ellenőrizd a hálózatot, majd próbáld újra.'); return; }
    wantPlay = true;
    setStatus('loading');
    audio.src = st.stream;
    const p = audio.play();
    if (p && p.catch) {
      p.catch((err) => {
        if (!wantPlay || state.current !== st) return;
        if (err && err.name === 'NotAllowedError') { wantPlay = false; setStatus('paused'); return; }
        if (err && err.name === 'AbortError') return; // gyors állomásváltáskor természetes
        handleError();
      });
    }
    loadTimer = setTimeout(() => {
      if (wantPlay && state.status === 'loading') fail('Az adás nem indult el. Lehet, hogy az állomás jelenleg nem sugároz.');
    }, LOAD_TIMEOUT_MS);
  }

  // Élő adásnál a szünet valójában leállítás: így folytatáskor mindig az élő adáshoz csatlakozunk,
  // és nem fogy a mobilnet a háttérben.
  function stopStream() {
    wantPlay = false;
    clearTimers();
    audio.pause();
    audio.removeAttribute('src');
    try { audio.load(); } catch { /* nem baj */ }
  }

  function fail(message) {
    stopStream();
    setStatus('error', message);
  }

  function handleError() {
    if (!wantPlay) return;
    if (retries < 1) {          // egy csendes újrapróbálkozás
      retries++;
      const st = state.current;
      clearTimers();
      setTimeout(() => { if (state.current === st && wantPlay) startStream(st); }, 1200);
    } else {
      fail('Az adás jelenleg nem érhető el. Próbáld újra később, vagy válassz másik rádiót.');
    }
  }

  audio.addEventListener('playing', () => {
    if (!wantPlay) return;
    clearTimers();
    retries = 0;
    setStatus('playing');
  });
  audio.addEventListener('waiting', () => {
    if (!wantPlay || state.status !== 'playing') return;
    setStatus('loading');
    clearTimeout(stallTimer);
    stallTimer = setTimeout(() => { if (wantPlay && state.status === 'loading') handleError(); }, STALL_TIMEOUT_MS);
  });
  audio.addEventListener('error', () => { if (wantPlay) handleError(); });
  audio.addEventListener('ended', () => { if (wantPlay) handleError(); }); // a szerver lezárta a kapcsolatot
  audio.addEventListener('pause', () => {
    // pl. telefonhívás, fülhallgató kihúzása, vezérlőközpont
    if (wantPlay && state.status !== 'loading') { stopStream(); setStatus('paused'); }
  });

  function play(st) {
    if (!st) return;
    retries = 0;
    state.current = st;
    startStream(st);
    if (dialOrder.length && st.id !== tunedId) tune(st.id);
    updateMediaSession();
  }
  function pause() {
    if (!state.current) return;
    stopStream();
    setStatus('paused');
  }
  function togglePlay() {
    if (!state.current) return;
    if (state.status === 'playing' || state.status === 'loading') pause();
    else play(state.current);
  }

  /** Állomás kiválasztása kártyáról/sorból: elindul és megnyílik a lejátszó. */
  function selectStation(id, ctx) {
    const st = byId.get(id);
    if (!st) return;
    state.queue = ctx === 'fav' && favs.length > 1 ? favs.slice() : dialIds();
    const same = state.current && state.current.id === id;
    if (!(same && (state.status === 'playing' || state.status === 'loading'))) play(st);
    renderPlayer();
    openPlayer();
  }

  function step(dir) {
    if (!state.current) return;
    const q = state.queue.length ? state.queue : dialIds();
    let i = q.indexOf(state.current.id);
    i = i < 0 ? 0 : (i + dir + q.length) % q.length;
    play(byId.get(q[i]));
    renderPlayer();
  }

  /* ---------- Hangerő ---------- */
  const volRange = $('#volume-range');
  const volumeSupported = (() => {
    try { const a = document.createElement('audio'); a.volume = 0.5; return Math.abs(a.volume - 0.5) < 0.01; }
    catch { return false; }
  })();
  function applyVolume(v) {
    v = Math.max(0, Math.min(100, Number(v) || 0));
    audio.volume = v / 100;
    volRange.value = v;
    volRange.style.setProperty('--v', v + '%');
  }
  if (volumeSupported) {
    applyVolume(store.get(VOL_KEY, 100));
    volRange.addEventListener('input', () => { applyVolume(volRange.value); store.set(VOL_KEY, Number(volRange.value)); });
  } else {
    // iOS-en a weboldalak nem állíthatják a hangerőt – ott a fizikai gombok működnek.
    $('#volume').hidden = true;
    $('#volume-note').hidden = false;
  }

  /* ---------- Media Session (zárolt képernyő, vezérlőközpont) ---------- */
  const abs = (p) => new URL(p, location.href).href;
  function updateMediaSession() {
    if (!('mediaSession' in navigator) || !state.current) return;
    const st = state.current;
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: st.name,
        artist: `${st.city} · ${COUNTRY[st.country] || ''}`,
        album: 'NetguY Radio – élő adás',
        artwork: [
          { src: abs(logoUrl(st)), sizes: '768x768', type: 'image/webp' },
          { src: abs(`icons/icon-512.png?v=${ASSET_V}`), sizes: '512x512', type: 'image/png' },
        ],
      });
    } catch { /* régi böngésző */ }
  }
  if ('mediaSession' in navigator) {
    const ms = navigator.mediaSession;
    const set = (a, h) => { try { ms.setActionHandler(a, h); } catch { /* nem támogatott */ } };
    set('play', () => { if (state.current) play(state.current); });
    set('pause', pause);
    set('stop', pause);
    set('previoustrack', () => step(-1));
    set('nexttrack', () => step(1));
    set('seekbackward', null);
    set('seekforward', null);
    set('seekto', null);
  }

  /* ==========================================================
     Megjelenítés
     ========================================================== */
  const logoHTML = (st, size = '') =>
    `<span class="logo ${size} ${st.fill ? 'fill' : ''}" style="--logo-bg:${esc(st.bg || '#fff')}"><img src="${esc(logoUrl(st))}" alt="" decoding="async" width="768" height="768"></span>`;

  const heartHTML = (st) =>
    `<button class="heart ${isFav(st.id) ? 'is-fav' : ''}" data-fav="${esc(st.id)}" aria-pressed="${isFav(st.id)}" aria-label="${esc(st.name)} – kedvenc">${ICON.heart}</button>`;

  const sub = (st) => `${esc(st.city)} · ${esc(COUNTRY[st.country] || st.country)}`;

  const rowHTML = (st, ctx = 'all') => `
    <div class="row" data-sid="${esc(st.id)}">
      <button class="row-main" data-play="${esc(st.id)}" data-ctx="${ctx}" aria-label="${esc(st.name)} lejátszása">
        ${logoHTML(st, 'md')}
        <span class="row-text">
          <b><span class="live-dot"></span>${esc(st.name)}</b>
          <small>${sub(st)}${st.genre ? ' · ' + esc(st.genre) : ''}</small>
        </span>
      </button>
      ${heartHTML(st)}
    </div>`;

  /* ---------- Hangolóskála (főoldal) ----------
     Az állomások földrajzi sorrendben (a "lon" mező szerint), nyugattól keletre
     sorakoznak. Oldalra húzva hangolsz; ahol a tű megáll, az az állomás lesz kiválasztva. */
  let dialOrder = [];
  let tunedId = store.get(TUNE_KEY, null);
  const track = $('#tuner-track');
  const slotW = () => (track.firstElementChild ? track.firstElementChild.offsetWidth : 84);
  const dialIds = () => dialOrder.map((s) => s.id);

  function renderTuner() {
    let prevCity = '';
    track.innerHTML = dialOrder.map((st) => {
      const city = st.city.replace(/\s*\(.*\)$/, '');
      const lab = city !== prevCity ? `<span class="tune-city">${esc(city)}</span>` : '';
      prevCity = city;
      return `<button class="tune" data-tune="${esc(st.id)}" data-sid="${esc(st.id)}" aria-label="${esc(st.name)}, ${esc(st.city)}">${logoHTML(st, 'dl')}${lab}</button>`;
    }).join('');
  }

  let liveIdx = -1;
  let settleTimer = 0;
  function highlight(i) {
    $$('.tune', track).forEach((b, j) => {
      b.classList.toggle('is-tuned', j === i);
      b.setAttribute('aria-current', j === i ? 'true' : 'false');
    });
  }
  function tune(id, scroll = true, smooth = false) {
    const i = dialOrder.findIndex((s) => s.id === id);
    if (i < 0) return;
    tunedId = id;
    store.set(TUNE_KEY, id);
    if (scroll) track.scrollTo({ left: i * slotW(), behavior: smooth ? 'smooth' : 'auto' });
    liveIdx = i;
    highlight(i);
    renderNow();
  }
  track.addEventListener('scroll', () => {
    if (!dialOrder.length) return;
    const i = Math.max(0, Math.min(dialOrder.length - 1, Math.round(track.scrollLeft / slotW())));
    if (i !== liveIdx) { liveIdx = i; highlight(i); }
    clearTimeout(settleTimer);
    settleTimer = setTimeout(() => { if (dialOrder[i].id !== tunedId) tune(dialOrder[i].id, false); }, 140);
  }, { passive: true });

  const isOn = (st) => !!st && !!state.current && state.current.id === st.id && (state.status === 'playing' || state.status === 'loading');
  function updateNowPlay() {
    const st = byId.get(tunedId);
    if (!st) return;
    const on = isOn(st);
    $('#now-play').innerHTML = on ? ICON.pause : ICON.play;
    $('#now-play').setAttribute('aria-label', on ? 'Szünet' : `${st.name} lejátszása`);
  }
  function renderNow() {
    const st = byId.get(tunedId);
    if (!st) return;
    $('#now-name').textContent = st.name;
    $('#now-sub').textContent = `${st.city}${st.genre ? ', ' + st.genre.toLowerCase() : ''}`;
    const nf = $('#now-fav');
    nf.dataset.fav = st.id;
    nf.classList.toggle('is-fav', isFav(st.id));
    nf.setAttribute('aria-pressed', isFav(st.id));
    nf.setAttribute('aria-label', `${st.name} – kedvenc`);
    updateNowPlay();
    // A skálán a négy legközelebbi szomszéd
    const i = dialOrder.indexOf(st);
    const near = dialOrder.map((s, j) => [s, j]).filter(([, j]) => j !== i)
      .sort((a, b) => Math.abs(a[1] - i) - Math.abs(b[1] - i)).slice(0, 4)
      .sort((a, b) => a[1] - b[1]).map(([s]) => s);
    $('#home-near').innerHTML = near.map((s) => rowHTML(s, 'dial')).join('');
    markPlaying();
  }

  function renderHomeFavs() {
    const favSt = favs.map((id) => byId.get(id)).filter(Boolean);
    $('#home-favs').innerHTML = favSt.map((s) => rowHTML(s, 'fav')).join('');
    $('#home-favs').hidden = favSt.length === 0;
    $('#home-favs-empty').hidden = favSt.length > 0;
  }

  function renderHome() {
    dialOrder = stations.map((s, i) => [s, i])
      .sort((a, b) => ((a[0].lon ?? 99) - (b[0].lon ?? 99)) || a[1] - b[1]).map(([s]) => s);
    renderTuner();
    renderHomeFavs();
    if (!byId.has(tunedId)) tunedId = (stations.find((s) => s.featured) || stations[0]).id;
    tune(tunedId);
  }

  function renderRegions() {
    const pool = stations.filter((s) => state.country === 'ALL' || s.country === state.country);
    const regions = [...new Set(pool.map((s) => s.region))].sort((a, b) => a.localeCompare(b, 'hu'));
    if (state.region !== 'ALL' && !regions.includes(state.region)) state.region = 'ALL';
    $('#region-filter').innerHTML = ['ALL', ...regions].map((r) =>
      `<button class="chip ${state.region === r ? 'is-active' : ''}" data-region="${esc(r)}">${r === 'ALL' ? 'Minden régió' : esc(r)}</button>`
    ).join('');
  }

  function renderBrowse() {
    const q = norm(state.query.trim());
    const list = stations.filter((s) =>
      (state.country === 'ALL' || s.country === state.country) &&
      (state.region === 'ALL' || s.region === state.region) &&
      (!q || norm(`${s.name} ${s.city} ${s.region} ${s.genre || ''}`).includes(q))
    );
    $('#browse-list').innerHTML = list.map((s) => rowHTML(s)).join('');
    $('#browse-empty').hidden = list.length > 0;
    $('#result-count').textContent = list.length ? `${list.length} rádió` : '';
    $$('#country-filter button').forEach((b) => b.classList.toggle('is-active', b.dataset.country === state.country));
    markPlaying();
  }

  function renderFavorites() {
    const favSt = favs.map((id) => byId.get(id)).filter(Boolean);
    $('#fav-list').innerHTML = favSt.map((s) => rowHTML(s, 'fav')).join('');
    $('#fav-empty').hidden = favSt.length > 0;
  }

  function markPlaying() {
    const id = state.current && (state.status === 'playing' || state.status === 'loading') ? state.current.id : null;
    $$('[data-sid]').forEach((el) => el.classList.toggle('is-playing', el.dataset.sid === id));
  }

  const STATUS_TEXT = { idle: '', loading: 'Kapcsolódás…', playing: 'Élő adás', paused: 'Szüneteltetve', error: 'Nem elérhető' };

  function setStatus(s, message) {
    state.status = s;
    const playing = s === 'playing' || s === 'loading';

    // Teljes lejátszó
    const pill = $('#player-status');
    pill.className = 'status ' + (s === 'playing' ? 'live' : s);
    $('#player-status-text').textContent = STATUS_TEXT[s];
    $('#player').classList.toggle('is-playing', s === 'playing');
    $('#player').classList.toggle('is-loading', s === 'loading');
    $('#btn-play').innerHTML = playing ? ICON.pause : ICON.play;
    $('#btn-play').setAttribute('aria-label', playing ? 'Szünet' : 'Lejátszás');
    $('#player-error').hidden = s !== 'error';
    if (s === 'error' && message) $('#player-error-text').textContent = message;

    // Mini lejátszó
    $('#mini-play').innerHTML = playing ? ICON.pause : ICON.play;
    $('#mini-play').setAttribute('aria-label', playing ? 'Szünet' : 'Lejátszás');
    const ms = $('#mini-status');
    ms.textContent = s === 'playing' ? '● Élő adás' : STATUS_TEXT[s];
    ms.className = 'mini-status' + (s === 'playing' ? ' live' : s === 'error' ? ' err' : '');

    if ('mediaSession' in navigator) {
      try { navigator.mediaSession.playbackState = playing ? 'playing' : (state.current ? 'paused' : 'none'); } catch { /* */ }
    }
    updateNowPlay();
    markPlaying();
  }

  function renderPlayer() {
    const st = state.current;
    if (!st) return;
    $('#player').style.setProperty('--glow', st.color || '#ff4f1a');
    $('#player-logo').outerHTML = logoHTML(st, 'art').replace('<span class="logo', '<span id="player-logo" class="logo').replace(' loading="lazy"', '');
    $('#player-name').textContent = st.name;
    $('#player-sub').textContent = `${st.city}${st.genre ? ' · ' + st.genre : ''}`;
    $('#player-country').textContent = COUNTRY[st.country] || '';
    updateFavButton();

    // Szomszédok a sorban (előző / következő)
    const q = state.queue.length ? state.queue : dialIds();
    const qi = Math.max(0, q.indexOf(st.id));
    const p = byId.get(q[(qi - 1 + q.length) % q.length]);
    const n = byId.get(q[(qi + 1) % q.length]);
    $('#nb-prev').textContent = p ? '‹ ' + p.name : '';
    $('#nb-next').textContent = n ? n.name + ' ›' : '';

    // Mini lejátszó
    document.body.classList.add('has-mini');
    $('#mini').hidden = false;
    $('#mini-logo').outerHTML = logoHTML(st, 'sm').replace('<span class="logo', '<span id="mini-logo" class="logo');
    $('#mini-name').textContent = st.name;
  }

  function updateFavButton() {
    if (!state.current) return;
    const f = isFav(state.current.id);
    const b = $('#player-fav');
    b.classList.toggle('is-fav', f);
    b.setAttribute('aria-pressed', f);
    b.setAttribute('aria-label', f ? 'Eltávolítás a kedvencek közül' : 'Kedvencekhez adás');
  }

  /* ---------- Kedvencek ---------- */
  function toggleFav(id) {
    const st = byId.get(id);
    if (!st) return;
    if (isFav(id)) { favs = favs.filter((x) => x !== id); toast('Eltávolítva a kedvencek közül'); }
    else { favs.push(id); toast('Hozzáadva a kedvencekhez ♥'); }
    store.set(FAV_KEY, favs);

    $$(`[data-fav="${CSS.escape(id)}"]`).forEach((b) => {
      b.classList.toggle('is-fav', isFav(id));
      b.setAttribute('aria-pressed', isFav(id));
      b.classList.remove('pop'); void b.offsetWidth; b.classList.add('pop');
    });
    updateFavButton();
    if (state.current && state.current.id === id) {
      const pb = $('#player-fav'); pb.classList.remove('pop'); void pb.offsetWidth; pb.classList.add('pop');
    }
    // a listák újrarajzolása (a görgetési pozíció megmarad, mert külön tárolók)
    renderHomeFavs();
    renderFavorites();
    renderNow();
  }

  /* ---------- Navigáció ---------- */
  function go(view, opts = {}) {
    if (opts.country) {
      state.country = opts.country;
      state.region = 'ALL';
      renderRegions();
      renderBrowse();
    }
    if (state.view === view && !opts.country) {
      $(`#view-${view}`).scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    state.view = view;
    $$('.view').forEach((v) => v.classList.toggle('is-active', v.dataset.view === view));
    $$('.tab').forEach((t) => t.classList.toggle('is-active', t.dataset.goto === view));
    if (opts.country) $(`#view-${view}`).scrollTop = 0;
    if (isPlayerOpen()) closePlayer();
  }

  /* ---------- Teljes lejátszó megnyitása / bezárása ---------- */
  const playerEl = $('#player');
  const isPlayerOpen = () => playerEl.classList.contains('is-open');

  function openPlayer() {
    if (isPlayerOpen()) return;
    playerEl.classList.add('is-open');
    playerEl.setAttribute('aria-hidden', 'false');
    $('#player-inner').scrollTop = 0;
    try { history.pushState({ player: true }, ''); } catch { /* */ }
  }
  function closePlayerUI() {
    playerEl.classList.remove('is-open');
    playerEl.style.transform = '';
    playerEl.setAttribute('aria-hidden', 'true');
  }
  // A bezárás SOHA nem állítja le a lejátszást.
  function closePlayer() {
    if (!isPlayerOpen()) return;
    if (history.state && history.state.player) history.back(); // a popstate zárja be
    else closePlayerUI();
  }
  window.addEventListener('popstate', () => { if (isPlayerOpen()) closePlayerUI(); });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && isPlayerOpen()) closePlayer();
    if (e.key === ' ' && isPlayerOpen() && e.target === document.body) { e.preventDefault(); togglePlay(); }
  });

  // Lehúzással bezárható lejátszó (mobil)
  (() => {
    const inner = $('#player-inner');
    let startY = 0, dy = 0, dragging = false;
    inner.addEventListener('touchstart', (e) => {
      if (e.target.closest('input[type=range]') || inner.scrollTop > 0) return;
      startY = e.touches[0].clientY; dy = 0; dragging = true;
    }, { passive: true });
    inner.addEventListener('touchmove', (e) => {
      if (!dragging) return;
      dy = Math.max(0, e.touches[0].clientY - startY);
      if (dy > 6) { playerEl.classList.add('dragging'); playerEl.style.transform = `translateY(${dy}px)`; }
    }, { passive: true });
    const end = () => {
      if (!dragging) return;
      dragging = false;
      playerEl.classList.remove('dragging');
      if (dy > 110) closePlayer();
      else playerEl.style.transform = '';
    };
    inner.addEventListener('touchend', end);
    inner.addEventListener('touchcancel', end);
  })();

  /* ---------- Toast ---------- */
  let toastTimer = 0;
  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), 1800);
  }

  /* ---------- Események (delegálva) ---------- */
  document.addEventListener('click', (e) => {
    const tn = e.target.closest('[data-tune]');
    if (tn) {
      if (tn.dataset.tune === tunedId) selectStation(tunedId, 'dial');
      else tune(tn.dataset.tune, true, true);
      return;
    }
    const fav = e.target.closest('[data-fav]');
    if (fav) { toggleFav(fav.dataset.fav); return; }
    const pl = e.target.closest('[data-play]');
    if (pl) { selectStation(pl.dataset.play, pl.dataset.ctx); return; }
    const g = e.target.closest('[data-goto]');
    if (g) {
      go(g.dataset.goto, { country: g.dataset.country });
      if ('focusSearch' in g.dataset) search.focus();
      return;
    }
    const c = e.target.closest('#country-filter [data-country]');
    if (c) { state.country = c.dataset.country; state.region = 'ALL'; renderRegions(); renderBrowse(); return; }
    const r = e.target.closest('[data-region]');
    if (r) { state.region = r.dataset.region; renderRegions(); renderBrowse(); }
  });

  $('#btn-play').addEventListener('click', togglePlay);
  $('#mini-play').addEventListener('click', togglePlay);
  $('#btn-prev').addEventListener('click', () => step(-1));
  $('#btn-next').addEventListener('click', () => step(1));
  $('#mini-next').addEventListener('click', () => step(1));
  $('#nb-prev').addEventListener('click', () => step(-1));
  $('#nb-next').addEventListener('click', () => step(1));
  $('#now-play').addEventListener('click', () => {
    const st = byId.get(tunedId);
    if (isOn(st)) pause(); else selectStation(tunedId, 'dial');
  });
  $('#player-close').addEventListener('click', closePlayer);
  $('#player-fav').addEventListener('click', () => state.current && toggleFav(state.current.id));
  $('#player-retry').addEventListener('click', () => { retries = 0; play(state.current); });
  $('#mini-open').addEventListener('click', () => { if (state.current) { renderPlayer(); openPlayer(); } });

  const search = $('#search');
  search.addEventListener('input', () => {
    state.query = search.value;
    $('#search-clear').hidden = !search.value;
    renderBrowse();
  });
  search.addEventListener('keydown', (e) => { if (e.key === 'Enter') search.blur(); });
  $('#search-clear').addEventListener('click', () => {
    search.value = ''; state.query = ''; $('#search-clear').hidden = true; renderBrowse(); search.focus();
  });

  window.addEventListener('online', () => { if (state.status === 'error') toast('Újra van internetkapcsolat'); });

  /* ---------- Indítás ---------- */
  async function init() {
    setStatus('idle');
    try {
      const res = await fetch('data/stations.json', { cache: 'no-cache' });
      if (!res.ok) throw new Error(res.status);
      stations = await res.json();
    } catch {
      $('#home-near').innerHTML = '<p class="hint-card">Nem sikerült betölteni a rádiólistát. Ellenőrizd az internetkapcsolatot, majd töltsd újra az oldalt.</p>';
      return;
    }
    stations.forEach((s) => byId.set(s.id, s));
    favs = favs.filter((id) => byId.has(id)); // megszűnt állomások kiszűrése
    renderHome();
    renderRegions();
    renderBrowse();
    renderFavorites();
  }

  init();

  /* ---------- Service worker (offline felület, telepíthetőség) ---------- */
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
    const sw = navigator.serviceWorker;
    const hadController = !!sw.controller;
    let reloading = false;
    // Új verzió érkezett: az oldal magától újratölt, hogy az új fájlok látszódjanak –
    // de szóló rádió közben nem, hogy ne szakadjon meg az adás.
    sw.addEventListener('controllerchange', () => {
      if (!hadController || reloading) return;
      if (state.status === 'playing' || state.status === 'loading') return;
      reloading = true;
      location.reload();
    });
    window.addEventListener('load', () => {
      sw.register('sw.js', { updateViaCache: 'none' }).then((reg) => {
        // A telefonra telepített app ritkán keres frissítést: előtérbe kerüléskor rákérdezünk.
        document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reg.update().catch(() => {}); });
      }).catch(() => {});
    });
  }
})();
