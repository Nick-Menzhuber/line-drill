'use strict';
/*
 * Line Drill: type in your lines and cues, then drill them.
 * Everything is stored in this browser's localStorage. Nothing is sent anywhere.
 */
(() => {
  const KEY = 'line-drill:v1';
  const app = document.getElementById('app');

  // ---------- helpers ----------
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const uid = () => (window.crypto && crypto.randomUUID)
    ? crypto.randomUUID()
    : Date.now().toString(36) + Math.random().toString(36).slice(2);
  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

  let toastTimer;
  function toast(msg) {
    const t = document.getElementById('toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), 2200);
  }

  // ---------- state ----------
  const defaultSettings = () => ({
    cueLines: 1,          // how many spoken lines of context before your line
    showDirections: true, // show stage directions in drill context
    font: 'typewriter',   // 'typewriter' | 'clean'
    startWith: 'hidden',  // 'hidden' | 'letters'
    order: 'inorder',     // 'inorder' | 'shuffle' | 'weakest'
    runCover: 'hidden',   // Run lines: 'hidden' | 'letters' | 'shown'
    runBlocking: true,    // Run lines: show blocking notes
    drillBlocking: 'show', // Drill: 'show' | 'hide' blocking notes
  });
  const blankPoints = () => ({ total: 0, days: {}, lastDay: '', streak: 0, solidScenes: [] });
  const blank = () => ({
    version: 1, title: '', characters: [], me: '', scenes: [], progress: {},
    settings: defaultSettings(), points: blankPoints(), rewards: [],
  });
  // Fill in anything an older save or backup doesn't have yet.
  const normalize = (data) => ({
    ...blank(), ...data,
    settings: { ...defaultSettings(), ...(data.settings || {}) },
    points: { ...blankPoints(), ...(data.points || {}) },
    rewards: Array.isArray(data.rewards) ? data.rewards : [],
  });

  function load() {
    try {
      const s = JSON.parse(localStorage.getItem(KEY));
      if (s && s.version === 1) return normalize(s);
    } catch (e) { /* fall through */ }
    return blank();
  }
  let state = load();
  let session = null; // current drill run

  function save() {
    try {
      localStorage.setItem(KEY, JSON.stringify(state));
    } catch (e) {
      toast('Could not save. Is storage full?');
    }
  }

  // Ask the browser not to evict our data.
  if (navigator.storage && navigator.storage.persist) {
    navigator.storage.persist().catch(() => {});
  }

  const sceneById = (id) => state.scenes.find((s) => s.id === id);
  const isMine = (e) => e.speaker && e.speaker === state.me;
  const myEntries = (scene) => scene.entries.filter(isMine);

  // Grades: 'got' (clean), 'hint' (got it with first letters), 'close' (a few words off), 'missed'.
  // A line is solid after two clean runs in a row; anything in between is shaky.
  function lineStatus(id) {
    const p = state.progress[id];
    if (!p) return 'unseen';
    if (p.last === 'missed') return 'missed';
    if (p.last === 'got' && p.streak >= 2) return 'solid';
    return 'shaky';
  }
  function stats(entries) {
    const st = { total: entries.length, solid: 0, shaky: 0, missed: 0, unseen: 0 };
    for (const e of entries) st[lineStatus(e.id)]++;
    return st;
  }

  // ---------- points & rewards ----------
  const POINTS = {
    got: 10, hint: 6, close: 4, missed: 1, // per graded line
    newlySolid: 20,                        // a line reaches two clean runs in a row
    sceneSolid: 100,                       // every one of your lines in a scene is solid (first time)
    daily: 15, streakStep: 5, streakMax: 50, // first drill of the day, growing with your streak
  };
  const today = () => new Date().toLocaleDateString('en-CA'); // YYYY-MM-DD, local time
  const dayBefore = (d) => {
    const t = new Date(`${d}T12:00:00`);
    t.setDate(t.getDate() - 1);
    return t.toLocaleDateString('en-CA');
  };
  const fmt = (n) => n.toLocaleString();
  function currentStreak() {
    const { lastDay, streak } = state.points;
    return lastDay === today() || lastDay === dayBefore(today()) ? streak : 0;
  }
  function award(n, why, log) {
    state.points.total += n;
    const d = today();
    state.points.days[d] = (state.points.days[d] || 0) + n;
    if (log && why) log.push({ n, why });
  }
  function dailyBonus(log) {
    const pts = state.points, d = today();
    if (pts.lastDay === d) return;
    pts.streak = pts.lastDay === dayBefore(d) ? pts.streak + 1 : 1;
    pts.lastDay = d;
    const n = POINTS.daily + Math.min(POINTS.streakMax, POINTS.streakStep * (pts.streak - 1));
    award(n, pts.streak > 1 ? `Day ${pts.streak} in a row` : 'First drill today', log);
  }
  const allMine = () => state.scenes.flatMap(myEntries);
  function rewardProgress(r) {
    if (r.kind === 'points') return { have: state.points.total, need: r.points, unit: 'points' };
    const lines = r.kind === 'scene' ? (sceneById(r.sceneId) ? myEntries(sceneById(r.sceneId)) : []) : allMine();
    return { have: lines.filter((e) => lineStatus(e.id) === 'solid').length, need: lines.length, unit: 'lines solid' };
  }
  function rewardLabel(r) {
    if (r.kind === 'points') return `${fmt(r.points)} points`;
    if (r.kind === 'scene') return `${sceneById(r.sceneId) ? sceneById(r.sceneId).name : 'Deleted scene'} fully solid`;
    return 'Off book: every line solid';
  }
  // Marks newly reached rewards as earned and returns them.
  function checkRewards() {
    const fresh = [];
    for (const r of state.rewards) {
      if (r.earnedAt) continue;
      const { have, need } = rewardProgress(r);
      if (need > 0 && have >= need) { r.earnedAt = Date.now(); fresh.push(r); }
    }
    if (fresh.length) save();
    return fresh;
  }

  // ---------- text helpers ----------
  // Split text into [{paren:bool, text}] so parentheticals stay readable.
  function segments(text) {
    const out = [];
    const re = /\([^)]*\)/g;
    let last = 0, m;
    while ((m = re.exec(text))) {
      if (m.index > last) out.push({ paren: false, text: text.slice(last, m.index) });
      out.push({ paren: true, text: m[0] });
      last = m.index + m[0].length;
    }
    if (last < text.length) out.push({ paren: false, text: text.slice(last) });
    return out;
  }
  // Split spoken text into [{em:bool, text}]: *like this* means italics (the playwright's emphasis).
  function emphParts(text) {
    const out = [];
    const re = /\*([^*]+)\*/g;
    let last = 0, m;
    while ((m = re.exec(text))) {
      if (m.index > last) out.push({ em: false, text: text.slice(last, m.index) });
      out.push({ em: true, text: m[1] });
      last = m.index + m[0].length;
    }
    if (last < text.length) out.push({ em: false, text: text.slice(last) });
    return out;
  }
  const firstLetters = (s) => s.replace(/[\p{L}\p{N}][\p{L}\p{N}'’]*/gu, (w) => w[0]);
  const wordsIn = (s) => s.replace(/\*/g, '').split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
  const hasInlineDirection = (text) => segments(text).some((x) => x.paren);
  // mode: 'full' (default) | 'letters' (first letters only) | 'blank' (word-count gaps, directions kept)
  function renderLine(text, mode) {
    return segments(text).map((seg) => {
      if (seg.paren) return `<em class="paren">${esc(seg.text.replace(/\*/g, ''))}</em>`;
      if (mode === 'blank') {
        const n = wordsIn(seg.text);
        return n ? ` <span class="blank">${plural(n, 'word')}</span> ` : '';
      }
      return emphParts(seg.text).map((part) => {
        const t = esc(mode === 'letters' ? firstLetters(part.text) : part.text);
        return part.em ? `<em class="emph">${t}</em>` : t;
      }).join('');
    }).join('');
  }
  // Words in the order they're spoken, skipping (directions). Used for counts and word-by-word reveal.
  const isWord = (tok) => /[\p{L}\p{N}]/u.test(tok);
  const wordCount = (text) => segments(text).filter((x) => !x.paren)
    .flatMap((x) => emphParts(x.text)).flatMap((part) => part.text.split(/\s+/)).filter(isWord).length;
  // Show the first k words; the rest as first letters (base 'letters') or as word-count gaps.
  function renderPartial(text, k, base) {
    let i = 0;
    return segments(text).map((seg) => {
      if (seg.paren) return `<em class="paren">${esc(seg.text.replace(/\*/g, ''))}</em>`;
      let out = '', gap = 0; // gap: covered words not yet written, carried across italic runs
      const flush = () => {
        if (gap) out += `<span class="blank">${plural(gap, 'word')}</span> `;
        gap = 0;
      };
      for (const part of emphParts(seg.text)) {
        let piece = '';
        const put = () => { if (piece) out += part.em ? `<em class="emph">${piece}</em>` : piece; piece = ''; };
        for (const tok of part.text.split(/(\s+)/)) {
          if (!tok) continue;
          if (!isWord(tok)) { if (!gap) piece += esc(tok); continue; }
          if (i++ < k) {
            if (gap) { put(); flush(); }
            piece += `<span class="${i === k ? 'just' : ''}">${esc(tok)}</span>`;
          } else if (base === 'letters') piece += esc(firstLetters(tok));
          else gap++;
        }
        put();
      }
      flush();
      return out;
    }).join('');
  }

  function speakerClass(name) {
    if (!name) return 'dir';
    if (name === state.me) return 'me';
    const i = state.characters.filter((c) => c !== state.me).indexOf(name);
    return `c${(i < 0 ? 0 : i) % 4}`;
  }

  function applyFont() {
    document.documentElement.classList.toggle('font-clean', state.settings.font === 'clean');
  }

  // ---------- router ----------
  function route() {
    const [a, b, c] = location.hash.replace(/^#\/?/, '').split('/');
    if (a !== 'drill') session = null; // leaving a drill ends it
    applyFont();
    if (!state.me || a === 'setup') return renderSetup();
    if (a === 'scene' && c === 'edit' && sceneById(b)) return renderEdit(b);
    if (a === 'drill' && (b === 'all' || sceneById(b))) return renderDrill(b);
    if (a === 'run' && sceneById(b)) return renderRun(b);
    if (a === 'rewards') return renderRewards();
    if (a === 'settings') return renderSettings();
    return renderHome();
  }
  window.addEventListener('hashchange', route);
  const go = (hash) => {
    if (location.hash === hash) route(); else location.hash = hash;
  };

  // ---------- backup import (used by setup and settings) ----------
  async function importBackup(file, { ask = true } = {}) {
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      if (data.version !== 1 || !Array.isArray(data.scenes) || !Array.isArray(data.characters)) throw new Error('bad');
      if (ask && !confirm('Replace everything on this device with this backup?')) return;
      state = normalize(data);
      save();
      const n = state.scenes.reduce((k, s) => k + myEntries(s).length, 0);
      toast(`Backup restored: ${plural(n, 'line')} of yours`);
      go('#/');
    } catch (err) {
      toast("That file isn't a Line Drill backup.");
    }
  }

  // ---------- setup ----------
  function renderSetup() {
    const chars = state.characters.join('\n');
    app.innerHTML = `
      <header class="bar"><h1>Line Drill</h1></header>
      <main class="page">
        <p class="lede">Type in your lines and their cues, then drill them.
          Everything stays on this device.</p>
        <label class="field">Play title
          <input id="s-title" value="${esc(state.title)}" placeholder="e.g. My play" autocomplete="off">
        </label>
        <label class="field">Characters (one per line)
          <textarea id="s-chars" rows="4" placeholder="WALLACE&#10;VALDEZ&#10;SMASH">${esc(chars)}</textarea>
        </label>
        <label class="field">Who are you playing?
          <select id="s-me"></select>
        </label>
        <button class="btn primary block" id="s-go">${state.me ? 'Save' : 'Get started'}</button>
        ${state.me ? '' : `<div class="restore">
          <p class="muted small">Already entered lines on another device? Export a backup
            there (Settings → Export backup), send the file here, then:</p>
          <label class="btn block">Restore from a backup
            <input type="file" id="s-import" accept="application/json,.json" hidden></label>
          <p class="muted small">Expected to see your lines already? On iPhone, Safari and the Home
            Screen icon keep separate copies. Try opening Line Drill the other way.</p>
        </div>`}
      </main>`;
    const charsEl = document.getElementById('s-chars');
    const meEl = document.getElementById('s-me');
    const parseChars = () => [...new Set(charsEl.value.split(/[\n,]/)
      .map((s) => s.trim().toUpperCase()).filter(Boolean))];
    const fillMe = () => {
      const list = parseChars();
      const cur = meEl.value || state.me;
      meEl.innerHTML = list.length
        ? list.map((c) => `<option ${c === cur ? 'selected' : ''}>${esc(c)}</option>`).join('')
        : '<option value="">Add characters first</option>';
    };
    const imp = document.getElementById('s-import');
    if (imp) imp.onchange = (e) => importBackup(e.target.files[0], { ask: false });
    charsEl.addEventListener('input', fillMe);
    fillMe();
    document.getElementById('s-go').onclick = () => {
      const list = parseChars();
      if (!list.length || !meEl.value) return toast('Add at least one character.');
      const used = new Set(state.scenes.flatMap((s) => s.entries.map((e) => e.speaker)).filter(Boolean));
      const missing = [...used].filter((u) => !list.includes(u));
      if (missing.length) return toast(`${missing.join(', ')} still has lines. Rename it in Settings instead.`);
      state.title = document.getElementById('s-title').value.trim() || 'My play';
      state.characters = list;
      state.me = meEl.value;
      if (!state.scenes.length) state.scenes.push({ id: uid(), name: 'Scene 1', entries: [] });
      save();
      go('#/');
    };
  }

  // ---------- home ----------
  function renderHome() {
    const totalMine = state.scenes.reduce((n, s) => n + myEntries(s).length, 0);
    const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
    app.innerHTML = `
      <header class="bar">
        <h1>${esc(state.title)}</h1>
        <a class="icon-btn" href="#/settings" aria-label="Settings">⚙︎</a>
      </header>
      <main class="page">
        <p class="sub">Playing <strong class="me-name">${esc(state.me)}</strong> ·
          ${plural(totalMine, 'line')} entered</p>
        ${standalone ? '' : `<div class="tip">You're in the browser. If you normally open Line Drill
          from its Home Screen icon, your lines are saved there, not here.
          New? Add it to your Home Screen (Share → Add to Home Screen) so it works offline
          and your phone won't clear your lines.</div>`}
        ${pointsCard()}
        <ul class="scenes">
          ${state.scenes.map((s) => {
            const st = stats(myEntries(s));
            const pct = (n) => (st.total ? (n / st.total) * 100 : 0);
            const parts = [[st.solid, 'solid'], [st.shaky, 'shaky'], [st.missed, 'missed last time'], [st.unseen, 'not drilled']]
              .filter(([n]) => n).map(([n, label]) => `${n} ${label}`);
            return `<li class="card">
              <div class="card-head">
                <h2>${esc(s.name)}</h2>
                <span class="muted">${plural(st.total, 'line')}</span>
              </div>
              <div class="meter" title="${Math.round(pct(st.solid))}% solid">
                <span class="solid" style="width:${pct(st.solid)}%"></span><span class="shaky" style="width:${pct(st.shaky)}%"></span>
              </div>
              <p class="muted small">${parts.join(' · ') || 'No lines of yours yet'}</p>
              <div class="row">
                <a class="btn" href="#/scene/${s.id}/edit">Edit</a>
                <a class="btn ${s.entries.length ? '' : 'disabled'}" href="#/run/${s.id}">Run lines</a>
                <a class="btn primary ${st.total ? '' : 'disabled'}" href="#/drill/${s.id}">Drill</a>
              </div>
            </li>`;
          }).join('')}
        </ul>
        <div class="row">
          <button class="btn" id="add-scene">+ Add scene</button>
          ${state.scenes.length > 1 && totalMine ? '<a class="btn primary" href="#/drill/all">Drill all scenes</a>' : ''}
        </div>
      </main>`;
    document.getElementById('add-scene').onclick = () => {
      const name = prompt('Scene name', `Scene ${state.scenes.length + 1}`);
      if (!name) return;
      const s = { id: uid(), name: name.trim(), entries: [] };
      state.scenes.push(s);
      save();
      go(`#/scene/${s.id}/edit`);
    };
  }

  function pointsCard() {
    checkRewards();
    const streak = currentStreak();
    const earned = state.rewards.filter((r) => r.earnedAt && !r.claimedAt);
    const upcoming = state.rewards.filter((r) => !r.earnedAt)
      .map((r) => ({ r, ...rewardProgress(r) }))
      .sort((a, b) => (b.have / (b.need || 1)) - (a.have / (a.need || 1)));
    const next = upcoming[0];
    let line;
    if (earned.length) {
      line = `<p class="reward-ready">🎉 Earned: <strong>${esc(earned[0].name)}</strong>${earned.length > 1 ? ` and ${earned.length - 1} more` : ''}. Go treat yourself!</p>`;
    } else if (next) {
      const pct = next.need ? Math.min(100, (next.have / next.need) * 100) : 0;
      const togo = next.unit === 'points' ? `${fmt(Math.max(0, next.need - next.have))} to go` : `${next.have} of ${next.need} lines solid`;
      line = `<p class="small">Next: <strong>${esc(next.r.name)}</strong> · ${togo}</p>
        <div class="meter"><span class="solid" style="width:${pct}%"></span></div>`;
    } else {
      line = '<p class="small muted">Set yourself a reward →</p>';
    }
    return `<a class="card points-card" href="#/rewards">
      <div class="card-head"><strong>★ ${fmt(state.points.total)} points</strong>
        <span class="muted small">${streak ? `${streak}-day streak` : 'No streak yet'}</span></div>
      ${line}</a>`;
  }

  // ---------- blocking notes (shared dialog) ----------
  const SHORTHAND = ['X', 'DS', 'US', 'SL', 'SR', 'C', 'DSL', 'DSR', 'USL', 'USR', 'sit', 'stand', 'turn', 'kneel', 'enter', 'exit', "on '…'"];
  function editBlocking(entry, onDone) {
    let dlg = document.getElementById('block-dlg');
    if (!dlg) {
      dlg = document.createElement('dialog');
      dlg.id = 'block-dlg';
      document.body.appendChild(dlg);
    }
    const who = entry.speaker ? `<span class="who ${speakerClass(entry.speaker)}">${esc(entry.speaker)}</span>` : '';
    dlg.innerHTML = `<form method="dialog" class="dlg">
      <h2>Blocking</h2>
      <p class="block-line">${who}${renderLine(entry.text)}</p>
      <textarea id="block-text" class="pencil" rows="3" placeholder="e.g. X DSL to cot on 'ocean'">${esc(entry.blocking || '')}</textarea>
      <div class="shorthand">${SHORTHAND.map((t) => `<button type="button" data-sh="${esc(t)}">${esc(t)}</button>`).join('')}</div>
      <div class="row">
        ${entry.blocking ? '<button class="btn danger" value="clear">Clear</button>' : ''}
        <span class="spacer"></span>
        <button class="btn" value="cancel">Cancel</button>
        <button class="btn primary" value="ok">Save</button>
      </div>
    </form>`;
    const ta = dlg.querySelector('#block-text');
    const sh = dlg.querySelector('.shorthand');
    sh.addEventListener('mousedown', (ev) => ev.preventDefault());
    sh.addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-sh]');
      if (!b) return;
      const v = ta.value, at = ta.selectionStart, end = ta.selectionEnd;
      const quoted = b.dataset.sh === "on '…'";
      const word = quoted ? "on ''" : b.dataset.sh;
      const pre = at > 0 && !/\s$/.test(v.slice(0, at)) ? ' ' : '';
      const post = quoted ? '' : ' ';
      ta.value = v.slice(0, at) + pre + word + post + v.slice(end);
      const caret = at + pre.length + (quoted ? word.length - 1 : word.length + post.length);
      ta.setSelectionRange(caret, caret);
      ta.focus();
    });
    dlg.onclose = () => {
      if (dlg.returnValue === 'ok') {
        const note = ta.value.trim().replace(/\s+/g, ' ');
        if (note) entry.blocking = note; else delete entry.blocking;
      } else if (dlg.returnValue === 'clear') {
        delete entry.blocking;
      } else return;
      save();
      onDone();
    };
    dlg.returnValue = '';
    dlg.showModal();
    ta.focus();
  }
  const blockingHtml = (e) => (e.blocking ? `<span class="blocking">✎ ${esc(e.blocking)}</span>` : '');

  // ---------- edit ----------
  function renderEdit(sceneId) {
    const scene = sceneById(sceneId);
    // composer: { mode: 'append' } | { mode: 'edit', id } | { mode: 'insert', beforeId }
    let composer = { mode: 'append' };
    let speaker = lastOtherSpeaker(scene.entries) || state.me;

    app.innerHTML = `
      <header class="bar">
        <a class="icon-btn" href="#/" aria-label="Back">‹</a>
        <h1 class="tap" id="rename" title="Rename scene">${esc(scene.name)}</h1>
        <button class="icon-btn" id="more" aria-label="Scene options">⋯</button>
      </header>
      <div class="menu" id="menu" hidden>
        <button type="button" data-menu="paste">Paste lines in bulk</button>
        <button type="button" data-menu="run">Run lines</button>
        <button type="button" data-menu="drill">Drill this scene</button>
        <button type="button" data-menu="delete" class="danger">Delete this scene</button>
      </div>
      <main class="page edit">
        <ol class="script" id="entries"></ol>
        <p class="empty muted" id="empty">Pick who's speaking, type the line, tap Add.
          You only need your lines and the line just before each one (your cue).
          Your keyboard's dictation works well here.</p>
      </main>
      <form class="composer" id="composer" autocomplete="off">
        <div class="composer-mode" id="mode"></div>
        <div class="chips" id="chips"></div>
        <div class="fmt" id="fmt">
          <button type="button" class="fmt-btn" data-fmt="em" aria-label="Italic"><em>I</em> Italic</button>
          <button type="button" class="fmt-btn" data-fmt="dir" aria-label="Insert a stage direction">( ) Direction</button>
          <span class="fmt-tip muted">select words first</span>
        </div>
        <div class="composer-row">
          <textarea id="text" rows="2" placeholder="Type a line…" enterkeyhint="done"></textarea>
          <button class="btn primary" id="add" type="submit">Add</button>
        </div>
        <div class="composer-actions" id="edit-actions" hidden>
          <button type="button" class="btn small" id="blocking">✎ Blocking</button>
          <button type="button" class="btn small" id="insert-above">Insert line above</button>
          <button type="button" class="btn small danger" id="delete">Delete</button>
          <button type="button" class="btn small" id="cancel">Cancel</button>
        </div>
      </form>
      <dialog id="paste-dlg">
        <form method="dialog" class="dlg">
          <h2>Paste lines</h2>
          <p class="muted small">One line per row, starting with the character name, like
            <code>${esc(state.me)}. Your line here.</code> Rows in parentheses become stage
            directions. Any other row is joined onto the line before it.
            Put *asterisks* around words that are in italics.</p>
          <textarea id="paste-text" rows="10"></textarea>
          <div class="row">
            <button class="btn" value="cancel">Cancel</button>
            <button class="btn primary" value="ok" id="paste-ok">Add to end of scene</button>
          </div>
        </form>
      </dialog>`;

    const listEl = document.getElementById('entries');
    const textEl = document.getElementById('text');
    const chipsEl = document.getElementById('chips');
    const modeEl = document.getElementById('mode');
    const addBtn = document.getElementById('add');
    const actionsEl = document.getElementById('edit-actions');

    function renderEntries() {
      document.getElementById('empty').hidden = scene.entries.length > 0;
      listEl.innerHTML = scene.entries.map((e) => {
        const sel = (composer.mode === 'edit' && composer.id === e.id) ||
          (composer.mode === 'insert' && composer.beforeId === e.id);
        if (!e.speaker) {
          return `<li class="entry dir ${sel ? 'selected' : ''}" data-id="${e.id}">
            <em>${esc(e.text)}</em>${blockingHtml(e)}</li>`;
        }
        return `<li class="entry ${isMine(e) ? 'mine' : ''} ${sel ? 'selected' : ''} ${composer.mode === 'insert' && composer.beforeId === e.id ? 'insert-before' : ''}" data-id="${e.id}">
          <span class="who ${speakerClass(e.speaker)}">${esc(e.speaker)}</span>
          <span class="what">${renderLine(e.text)}</span>${blockingHtml(e)}</li>`;
      }).join('');
    }

    function renderChips() {
      chipsEl.innerHTML = state.characters.map((c) =>
        `<button type="button" class="chip ${speakerClass(c)} ${c === speaker ? 'on' : ''}" data-speaker="${esc(c)}">${esc(c)}</button>`
      ).join('') + `<button type="button" class="chip dir ${speaker === null ? 'on' : ''}" data-speaker="">( direction )</button>`;
      textEl.placeholder = speaker === null ? 'Stage direction…'
        : speaker === state.me ? 'Your line…' : `${speaker}'s line…`;
    }

    function renderComposer() {
      if (composer.mode === 'edit') {
        modeEl.textContent = 'Editing line';
        addBtn.textContent = 'Save';
      } else if (composer.mode === 'insert') {
        modeEl.textContent = 'Inserting above the highlighted line';
        addBtn.textContent = 'Insert';
      } else {
        modeEl.textContent = '';
        addBtn.textContent = 'Add';
      }
      modeEl.hidden = !modeEl.textContent;
      actionsEl.hidden = composer.mode !== 'edit';
      renderChips();
    }

    function resetComposer() {
      composer = { mode: 'append' };
      textEl.value = '';
      speaker = lastOtherSpeaker(scene.entries) ?? state.me;
      renderComposer();
      renderEntries();
    }

    chipsEl.addEventListener('mousedown', (ev) => ev.preventDefault()); // keep keyboard up
    chipsEl.addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-speaker]');
      if (!b) return;
      speaker = b.dataset.speaker || null;
      renderChips();
      textEl.focus();
    });
    addBtn.addEventListener('mousedown', (ev) => ev.preventDefault());

    // Formatting: wrap the selection in *italics* or insert an inline (direction).
    const fmtEl = document.getElementById('fmt');
    fmtEl.addEventListener('mousedown', (ev) => ev.preventDefault());
    fmtEl.addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-fmt]');
      if (!b) return;
      const v = textEl.value;
      let start = textEl.selectionStart, end = textEl.selectionEnd;
      // Don't wrap stray spaces picked up by a double-tap selection.
      while (start < end && v[start] === ' ') start++;
      while (end > start && v[end - 1] === ' ') end--;
      const sel = v.slice(start, end);
      if (b.dataset.fmt === 'em') {
        if (v[start - 1] === '*' && v[end] === '*') { // already italic: undo
          textEl.value = v.slice(0, start - 1) + sel + v.slice(end + 1);
          textEl.setSelectionRange(start - 1, end - 1);
        } else {
          textEl.value = v.slice(0, start) + '*' + sel + '*' + v.slice(end);
          textEl.setSelectionRange(start + 1, end + 1);
        }
      } else {
        const inner = sel || 'A brief pause.';
        const pre = start > 0 && !/\s$/.test(v.slice(0, start)) ? ' (' : '(';
        const post = end < v.length && !/^\s/.test(v.slice(end)) ? ') ' : ')';
        textEl.value = v.slice(0, start) + pre + inner + post + v.slice(end);
        const a = start + pre.length;
        textEl.setSelectionRange(a, a + inner.length); // placeholder is selected: just type over it
      }
      textEl.focus();
    });

    textEl.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter' && !ev.shiftKey) {
        ev.preventDefault();
        document.getElementById('composer').requestSubmit();
      }
    });

    document.getElementById('composer').addEventListener('submit', (ev) => {
      ev.preventDefault();
      const text = textEl.value.trim().replace(/\s+/g, ' ');
      if (!text) return textEl.focus();
      if (composer.mode === 'edit') {
        const e = scene.entries.find((x) => x.id === composer.id);
        if (e) { e.text = text; e.speaker = speaker; }
        save();
        resetComposer();
        return;
      }
      const entry = { id: uid(), speaker, text };
      if (composer.mode === 'insert') {
        const i = scene.entries.findIndex((x) => x.id === composer.beforeId);
        scene.entries.splice(i < 0 ? scene.entries.length : i, 0, entry);
      } else {
        scene.entries.push(entry);
      }
      save();
      textEl.value = '';
      // Flip to the likely next speaker: after your line, the other person; after theirs, you.
      if (speaker !== null) speaker = speaker === state.me ? (lastOtherSpeaker(scene.entries) ?? state.me) : state.me;
      if (composer.mode === 'insert') composer = { mode: 'insert', beforeId: composer.beforeId };
      renderComposer();
      renderEntries();
      if (composer.mode === 'append') window.scrollTo(0, document.body.scrollHeight);
      textEl.focus();
    });

    listEl.addEventListener('click', (ev) => {
      const li = ev.target.closest('[data-id]');
      if (!li) return;
      const e = scene.entries.find((x) => x.id === li.dataset.id);
      if (!e) return;
      if (composer.mode === 'edit' && composer.id === e.id) return resetComposer();
      composer = { mode: 'edit', id: e.id };
      speaker = e.speaker || null;
      textEl.value = e.text;
      renderComposer();
      renderEntries();
      textEl.focus();
    });

    document.getElementById('cancel').onclick = resetComposer;
    document.getElementById('blocking').onclick = () => {
      const e = scene.entries.find((x) => x.id === composer.id);
      if (e) editBlocking(e, () => { renderEntries(); toast(e.blocking ? 'Blocking saved' : 'Blocking cleared'); });
    };
    document.getElementById('delete').onclick = () => {
      const i = scene.entries.findIndex((x) => x.id === composer.id);
      if (i < 0) return;
      if (!confirm('Delete this line?')) return;
      const [gone] = scene.entries.splice(i, 1);
      delete state.progress[gone.id];
      save();
      resetComposer();
      toast('Line deleted');
    };
    document.getElementById('insert-above').onclick = () => {
      composer = { mode: 'insert', beforeId: composer.id };
      textEl.value = '';
      renderComposer();
      renderEntries();
      textEl.focus();
    };

    document.getElementById('rename').onclick = () => {
      const name = prompt('Scene name', scene.name);
      if (!name || !name.trim()) return;
      scene.name = name.trim();
      save();
      document.getElementById('rename').textContent = scene.name;
    };

    const menuEl = document.getElementById('menu');
    document.getElementById('more').onclick = () => { menuEl.hidden = !menuEl.hidden; };
    menuEl.addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-menu]');
      if (!b) return;
      menuEl.hidden = true;
      const choice = b.dataset.menu;
      if (choice === 'paste') {
        document.getElementById('paste-text').value = '';
        document.getElementById('paste-dlg').showModal();
      } else if (choice === 'run') {
        go(`#/run/${scene.id}`);
      } else if (choice === 'drill') {
        go(`#/drill/${scene.id}`);
      } else if (choice === 'delete') {
        if (!confirm(`Delete "${scene.name}" and all its lines? This can't be undone.`)) return;
        for (const e of scene.entries) delete state.progress[e.id];
        state.scenes = state.scenes.filter((s) => s !== scene);
        save();
        go('#/');
      }
    });

    document.getElementById('paste-dlg').addEventListener('close', () => {
      const dlg = document.getElementById('paste-dlg');
      if (dlg.returnValue !== 'ok') return;
      const parsed = parsePaste(document.getElementById('paste-text').value);
      if (!parsed.length) return toast('Nothing recognized. Check the character names.');
      scene.entries.push(...parsed);
      save();
      resetComposer();
      toast(`Added ${plural(parsed.length, 'line')}`);
    });

    renderComposer();
    renderEntries();
  }

  function lastOtherSpeaker(entries) {
    for (let i = entries.length - 1; i >= 0; i--) {
      const s = entries[i].speaker;
      if (s && s !== state.me) return s;
    }
    return state.characters.find((c) => c !== state.me) ?? null;
  }

  function parsePaste(raw) {
    const names = [...state.characters].sort((a, b) => b.length - a.length);
    const out = [];
    for (let row of raw.split(/\r?\n/)) {
      row = row.trim();
      if (!row) continue;
      const upper = row.toUpperCase();
      const name = names.find((n) => upper.startsWith(n) && /^[\s.:]/.test(row.slice(n.length)));
      if (name) {
        const text = row.slice(name.length).replace(/^[\s.:]+/, '').trim();
        out.push({ id: uid(), speaker: name, text });
      } else if (/^\(.*\)$/.test(row)) {
        out.push({ id: uid(), speaker: null, text: row });
      } else if (out.length) {
        out[out.length - 1].text += ' ' + row;
      }
    }
    return out.filter((e) => e.text);
  }

  // ---------- drill ----------

  function buildItems(sceneKey) {
    const scenes = sceneKey === 'all' ? state.scenes : [sceneById(sceneKey)];
    const items = [];
    for (const s of scenes) {
      s.entries.forEach((e, idx) => { if (isMine(e)) items.push({ scene: s, idx }); });
    }
    return items;
  }

  function orderItems(items, order) {
    if (order === 'shuffle') {
      const a = items.slice();
      for (let i = a.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [a[i], a[j]] = [a[j], a[i]];
      }
      return a;
    }
    if (order === 'weakest') {
      const rank = { missed: 0, close: 1, hint: 3 };
      const score = (it) => {
        const p = state.progress[it.scene.entries[it.idx].id];
        if (!p) return 2;                          // never drilled
        if (p.last in rank) return rank[p.last];   // missed, then close, then hinted
        return 4 + p.streak;                       // clean: the more solid, the later
      };
      return items.map((it, i) => ({ it, i, s: score(it) }))
        .sort((a, b) => a.s - b.s || a.i - b.i).map((x) => x.it);
    }
    return items;
  }

  function renderDrill(sceneKey) {
    if (!session || session.key !== sceneKey) {
      session = { key: sceneKey, started: false };
    }
    if (!session.started) return renderDrillStart(sceneKey);
    if (session.i >= session.items.length) return renderDrillDone(sceneKey);
    return renderDrillCard(sceneKey);
  }

  function renderDrillStart(sceneKey) {
    const st = state.settings;
    const name = sceneKey === 'all' ? 'All scenes' : sceneById(sceneKey).name;
    const items = buildItems(sceneKey);
    const seg = (key, opts) => `<div class="seg" data-key="${key}">${opts.map(([v, label]) =>
      `<button type="button" class="${st[key] === v ? 'on' : ''}" data-val="${v}">${label}</button>`).join('')}</div>`;
    app.innerHTML = `
      <header class="bar">
        <a class="icon-btn" href="#/" aria-label="Back">‹</a>
        <h1>Drill: ${esc(name)}</h1><span class="icon-btn"></span>
      </header>
      <main class="page">
        <p class="sub">${plural(items.length, 'line')} of yours</p>
        <div class="field">Order ${seg('order', [['inorder', 'In order'], ['weakest', 'Weakest first'], ['shuffle', 'Shuffle']])}</div>
        <div class="field">Your line starts ${seg('startWith', [['hidden', 'Hidden'], ['letters', 'As first letters']])}</div>
        <div class="field">Context before your line ${seg('cueLines', [[1, '1 line'], [2, '2 lines'], [3, '3 lines']])}</div>
        <div class="field">Blocking notes ${seg('drillBlocking', [['show', 'Show'], ['hide', 'Hide']])}</div>
        <button class="btn primary block" id="start" ${items.length ? '' : 'disabled'}>Start</button>
      </main>`;
    app.querySelectorAll('.seg').forEach((el) => {
      el.addEventListener('click', (ev) => {
        const b = ev.target.closest('button');
        if (!b) return;
        const key = el.dataset.key;
        state.settings[key] = key === 'cueLines' ? Number(b.dataset.val) : b.dataset.val;
        save();
        renderDrillStart(sceneKey);
      });
    });
    document.getElementById('start').onclick = () => startSession(sceneKey, items);
  }

  function startSession(sceneKey, items) {
    Object.assign(session, {
      started: true,
      items: orderItems(items, state.settings.order),
      i: 0,
      stage: state.settings.startWith,
      hinted: state.settings.startWith === 'letters',
      words: 0,
      results: [],
      earned: 0,
      log: [],
      newRewards: [],
    });
    renderDrill(sceneKey);
  }

  function contextFor(item) {
    const { scene, idx } = item;
    const out = [];
    let spoken = 0;
    for (let j = idx - 1; j >= 0 && spoken < state.settings.cueLines; j--) {
      const e = scene.entries[j];
      if (!e.speaker) {
        if (state.settings.showDirections) out.unshift(e);
        continue;
      }
      out.unshift(e);
      spoken++;
    }
    return out;
  }

  function renderDrillCard(sceneKey) {
    const item = session.items[session.i];
    const entry = item.scene.entries[item.idx];
    const ctx = contextFor(item);
    const lastSpokenIdx = ctx.map((e) => !!e.speaker).lastIndexOf(true);
    const n = session.i + 1, total = session.items.length;
    const words = wordCount(entry.text);
    const stage = session.stage;
    const showBlock = state.settings.drillBlocking !== 'hide';
    const bk = (e) => (showBlock ? blockingHtml(e) : '');

    app.innerHTML = `
      <header class="bar">
        <a class="icon-btn" href="#/" aria-label="Stop">✕</a>
        <h1>${n} / ${total}</h1>
        <span class="icon-btn"></span>
      </header>
      <div class="progress"><span style="width:${((n - 1) / total) * 100}%"></span></div>
      <main class="page drill">
        ${sceneKey === 'all' ? `<p class="muted small">${esc(item.scene.name)}</p>` : ''}
        <div class="context">
          ${ctx.length ? ctx.map((e, i) => e.speaker
            ? `<p class="ctx ${i === lastSpokenIdx ? 'cue' : ''}">
                 <span class="who ${speakerClass(e.speaker)}">${esc(e.speaker)}</span>
                 ${renderLine(e.text)}${bk(e)}</p>`
            : `<p class="ctx dir"><em>${esc(e.text)}</em>${bk(e)}</p>`).join('')
          : `<p class="ctx muted"><em>You open the scene.</em></p>`}
        </div>
        <div class="yours ${stage}" id="yours">
          <span class="who me">${esc(state.me)}</span>
          ${stage === 'revealed'
            ? `<p class="line revealed">${renderLine(entry.text)}</p>${bk(entry)}`
            : session.words > 0
              ? `<p class="line partial ${stage}">${renderPartial(entry.text, session.words, stage)}</p>
                 <p class="muted small word-count">${session.words} of ${words} · tap for the next word</p>`
              : stage === 'letters'
                ? `<p class="line letters">${renderLine(entry.text, 'letters')}</p>`
                : `<p class="hidden-line">Say your line… <span class="muted small">(${plural(words, 'word')} · tap for one word at a time)</span></p>
                   ${hasInlineDirection(entry.text) ? `<p class="line blanked">${renderLine(entry.text, 'blank')}</p>` : ''}`}
        </div>
        ${stage === 'revealed' ? `<p class="grade-q muted small">How did it go?${session.hinted ? ' You used a hint, so “Got it” counts as a partial.' : ''}</p>` : ''}
        <div class="drill-actions">
          ${stage === 'revealed'
            ? `<button class="btn big miss" id="missed">Missed</button>
               <button class="btn big close" id="close">Close<small>a few words off</small></button>
               <button class="btn big got" id="got">Got it${session.hinted ? '<small>with hint</small>' : ''}</button>`
            : `${stage === 'hidden' && !session.words ? '<button class="btn big" id="hint">First letters</button>' : ''}
               <button class="btn big" id="next-word">Next word</button>
               <button class="btn big primary" id="reveal">Show line</button>`}
        </div>
      </main>`;

    const setStage = (s) => {
      if (s === 'letters') session.hinted = true;
      session.stage = s;
      renderDrillCard(sceneKey);
    };
    const hint = document.getElementById('hint');
    if (hint) hint.onclick = () => setStage('letters');
    const reveal = document.getElementById('reveal');
    if (reveal) reveal.onclick = () => setStage('revealed');
    const nextWord = () => {
      session.hinted = true;
      session.words++;
      if (session.words >= words) return setStage('revealed');
      renderDrillCard(sceneKey);
    };
    const nw = document.getElementById('next-word');
    if (nw) nw.onclick = nextWord;
    if (stage !== 'revealed') document.getElementById('yours').onclick = nextWord;
    const mark = (grade) => {
      const result = grade === 'got' && session.hinted ? 'hint' : grade;
      const wasSolid = lineStatus(entry.id) === 'solid';
      const p = state.progress[entry.id] || {};
      for (const k of ['got', 'hint', 'close', 'missed', 'streak']) p[k] = p[k] || 0;
      p[result]++;
      p.streak = result === 'got' ? p.streak + 1 : 0; // only clean runs build toward "solid"
      p.last = result;
      p.at = Date.now();
      state.progress[entry.id] = p;
      // points
      const before = state.points.total;
      dailyBonus(session.log);
      award(POINTS[result]);
      if (!wasSolid && lineStatus(entry.id) === 'solid') {
        award(POINTS.newlySolid, 'A line went solid', session.log);
        const sc = item.scene, mine = myEntries(sc);
        if (mine.every((x) => lineStatus(x.id) === 'solid') && !state.points.solidScenes.includes(sc.id)) {
          state.points.solidScenes.push(sc.id);
          award(POINTS.sceneSolid, `${sc.name}: every line solid`, session.log);
        }
      }
      session.earned += state.points.total - before;
      save();
      session.newRewards.push(...checkRewards());
      session.results.push({ item, result });
      session.i++;
      session.stage = state.settings.startWith;
      session.hinted = state.settings.startWith === 'letters';
      session.words = 0;
      renderDrill(sceneKey);
      window.scrollTo(0, 0);
    };
    const got = document.getElementById('got');
    if (got) got.onclick = () => mark('got');
    const missed = document.getElementById('missed');
    if (missed) missed.onclick = () => mark('missed');
    const close = document.getElementById('close');
    if (close) close.onclick = () => mark('close');
  }

  function renderDrillDone(sceneKey) {
    const count = (r) => session.results.filter((x) => x.result === r).length;
    const clean = count('got');
    const redo = session.results.filter((x) => x.result !== 'got').map((x) => x.item);
    const breakdown = [[clean, 'clean', 'got'], [count('hint'), 'with hint', 'hint'],
      [count('close'), 'close', 'close'], [count('missed'), 'missed', 'missed']]
      .filter(([n]) => n).map(([n, label, cls]) => `<span class="pill ${cls}">${n} ${label}</span>`).join('');
    const startWith = state.settings.startWith;
    // Combine repeated bonuses ("A line went solid" ×3) for the summary.
    const bonuses = [];
    for (const b of session.log) {
      const same = bonuses.find((x) => x.why === b.why);
      if (same) { same.n += b.n; same.times++; } else bonuses.push({ ...b, times: 1 });
    }
    app.innerHTML = `
      <header class="bar">
        <a class="icon-btn" href="#/" aria-label="Home">‹</a>
        <h1>Done</h1><span class="icon-btn"></span>
      </header>
      <main class="page">
        ${session.newRewards.map((r) => `<div class="celebrate">
          <div class="burst">🎉</div>
          <p class="small muted">Reward earned</p>
          <h2>${esc(r.name)}</h2>
          <p class="small">${esc(rewardLabel(r))}. Go treat yourself!</p>
        </div>`).join('')}
        <div class="score">
          <div class="big-num">${clean} / ${session.results.length}</div>
          <p class="muted">clean</p>
          <div class="pills">${breakdown}</div>
          <p class="muted">${redo.length ? `${plural(redo.length, 'line')} to work on` : 'Clean run. Nice.'}</p>
          <p class="earned">+${fmt(session.earned)} points <span class="muted small">· ${fmt(state.points.total)} total</span></p>
          ${bonuses.length ? `<ul class="bonuses small">${bonuses.map((b) =>
            `<li>${esc(b.why)}${b.times > 1 ? ` ×${b.times}` : ''} <strong>+${fmt(b.n)}</strong></li>`).join('')}</ul>` : ''}
        </div>
        ${redo.length ? `<button class="btn primary block" id="again-redo">Drill the ${redo.length === 1 ? 'one' : redo.length} that ${redo.length === 1 ? "wasn't" : "weren't"} clean</button>` : ''}
        <button class="btn block" id="again-all">Run it again</button>
        <a class="btn block" href="#/">Back to scenes</a>
      </main>`;
    const ar = document.getElementById('again-redo');
    if (ar) ar.onclick = () => {
      Object.assign(session, { items: redo, i: 0, stage: startWith, hinted: startWith === 'letters', words: 0, results: [], earned: 0, log: [], newRewards: [] });
      renderDrill(sceneKey);
    };
    document.getElementById('again-all').onclick = () => startSession(sceneKey, buildItems(sceneKey));
  }

  // ---------- run lines (learning mode, no scoring) ----------
  function renderRun(sceneId) {
    const scene = sceneById(sceneId);
    const opened = new Map(); // entry id -> 'letters' | 'shown', for lines tapped open
    const cover = () => state.settings.runCover;
    const next = { hidden: 'letters', letters: 'shown', shown: null };

    app.innerHTML = `
      <header class="bar">
        <a class="icon-btn" href="#/" aria-label="Back">‹</a>
        <h1>Run: ${esc(scene.name)}</h1>
        <a class="icon-btn" href="#/drill/${scene.id}" aria-label="Drill this scene" title="Drill this scene">✓</a>
      </header>
      <div class="run-controls">
        <div class="seg" id="cover">
          <button type="button" data-val="hidden">Hide mine</button>
          <button type="button" data-val="letters">First letters</button>
          <button type="button" data-val="shown">Show all</button>
        </div>
        <div class="run-sub">
          <p class="muted small" id="run-tip"></p>
          <button type="button" class="toggle" id="run-block">✎ Blocking</button>
        </div>
      </div>
      <main class="page run">
        <ol class="script" id="run-script"></ol>
        <button class="btn block" id="recover" hidden>Cover my lines again</button>
      </main>`;

    const listEl = document.getElementById('run-script');
    function draw() {
      const mode = cover();
      app.querySelectorAll('#cover button').forEach((b) => b.classList.toggle('on', b.dataset.val === mode));
      document.getElementById('run-tip').textContent = mode === 'shown'
        ? 'Read it through, out loud if you can.'
        : 'Say each of your lines, then tap it to check. Tap again for more.';
      const showBlock = state.settings.runBlocking;
      document.getElementById('run-block').classList.toggle('on', showBlock);
      const pencil = (e) => (showBlock
        ? `${blockingHtml(e)}<button type="button" class="pencil-btn" data-block="${e.id}" aria-label="${e.blocking ? 'Edit' : 'Add'} blocking">${e.blocking ? '✎' : '+ ✎'}</button>`
        : '');
      listEl.innerHTML = scene.entries.map((e) => {
        if (!e.speaker) return `<li class="entry dir"><em>${esc(e.text)}</em>${pencil(e)}</li>`;
        const mine = isMine(e);
        let view = 'full';
        if (mine && mode !== 'shown') view = opened.get(e.id) || mode;
        if (view === 'shown') view = 'full';
        const body = view === 'hidden'
          ? `<span class="covered">${renderLine(e.text, 'blank')}</span>`
          : `<span class="what ${view === 'letters' ? 'letters' : ''}">${renderLine(e.text, view === 'letters' ? 'letters' : 'full')}</span>`;
        return `<li class="entry ${mine ? 'mine tappable' : ''}" ${mine ? `data-id="${e.id}"` : ''}>
          <span class="who ${speakerClass(e.speaker)}">${esc(e.speaker)}</span>${body}${pencil(e)}</li>`;
      }).join('');
      document.getElementById('recover').hidden = mode === 'shown' || opened.size === 0;
    }

    document.getElementById('cover').onclick = (ev) => {
      const b = ev.target.closest('[data-val]');
      if (!b) return;
      state.settings.runCover = b.dataset.val;
      save();
      opened.clear();
      draw();
    };
    document.getElementById('run-block').onclick = () => {
      state.settings.runBlocking = !state.settings.runBlocking;
      save();
      draw();
    };
    listEl.addEventListener('click', (ev) => {
      const pb = ev.target.closest('[data-block]');
      if (pb) {
        const e = scene.entries.find((x) => x.id === pb.dataset.block);
        if (e) editBlocking(e, draw);
        return;
      }
      const li = ev.target.closest('[data-id]');
      if (!li || cover() === 'shown') return;
      const id = li.dataset.id;
      const now = opened.get(id) || cover();
      const to = next[now];
      if (to) opened.set(id, to); else opened.delete(id); // fully shown -> covered again
      draw();
    });
    document.getElementById('recover').onclick = () => { opened.clear(); draw(); window.scrollTo(0, 0); };
    draw();
  }

  // ---------- rewards ----------
  function renderRewards() {
    checkRewards();
    const pts = state.points;
    const streak = currentStreak();
    const earned = state.rewards.filter((r) => r.earnedAt && !r.claimedAt);
    const upcoming = state.rewards.filter((r) => !r.earnedAt);
    const claimed = state.rewards.filter((r) => r.claimedAt);
    const nextRound = Math.max(500, Math.ceil((pts.total + 250) / 250) * 250);
    const card = (r) => {
      const { have, need, unit } = rewardProgress(r);
      const pct = need ? Math.min(100, (have / need) * 100) : 0;
      const status = r.claimedAt
        ? `<span class="muted small">Claimed ${new Date(r.claimedAt).toLocaleDateString()}</span>`
        : r.earnedAt
          ? `<button class="btn small primary" data-claim="${r.id}">I got it! Mark claimed</button>`
          : `<span class="muted small">${unit === 'points' ? `${fmt(have)} / ${fmt(need)}` : `${have} / ${need}`} ${unit}</span>`;
      return `<li class="reward ${r.earnedAt && !r.claimedAt ? 'ready' : ''} ${r.claimedAt ? 'claimed' : ''}">
        <div class="card-head"><strong>${r.earnedAt && !r.claimedAt ? '🎉 ' : ''}${esc(r.name)}</strong>
          <button class="icon-btn small-x" data-del="${r.id}" aria-label="Delete reward">✕</button></div>
        <p class="muted small">${esc(rewardLabel(r))}</p>
        ${r.earnedAt ? '' : `<div class="meter"><span class="solid" style="width:${pct}%"></span></div>`}
        ${status}
      </li>`;
    };
    app.innerHTML = `
      <header class="bar">
        <a class="icon-btn" href="#/" aria-label="Back">‹</a>
        <h1>Points & rewards</h1><span class="icon-btn"></span>
      </header>
      <main class="page">
        <div class="score">
          <div class="big-num">★ ${fmt(pts.total)}</div>
          <p class="muted">${streak ? `${streak}-day streak` : 'No streak yet'} · ${fmt(pts.days[today()] || 0)} today</p>
        </div>
        ${earned.length ? `<h2 class="section">Earned</h2><ul class="rewards">${earned.map(card).join('')}</ul>` : ''}
        <h2 class="section">Working toward</h2>
        ${upcoming.length ? `<ul class="rewards">${upcoming.map(card).join('')}</ul>`
          : '<p class="muted small">Nothing yet. Add a treat below: a record, a book, a night out.</p>'}
        <section class="card">
          <h2>Add a reward</h2>
          <label class="field">What's the treat? <input id="r-name" placeholder="e.g. A new record" autocomplete="off"></label>
          <label class="field">Earn it when…
            <select id="r-kind">
              <option value="points">I reach a points total</option>
              <option value="scene">A scene is fully solid</option>
              <option value="offbook">I'm off book (every line solid)</option>
            </select>
          </label>
          <label class="field" id="r-points-f">Points <input id="r-points" type="number" inputmode="numeric" min="1" step="50" value="${nextRound}"></label>
          <label class="field" id="r-scene-f" hidden>Scene
            <select id="r-scene">${state.scenes.map((sc) => `<option value="${sc.id}">${esc(sc.name)}</option>`).join('')}</select>
          </label>
          <button class="btn primary block" id="r-add">Add reward</button>
        </section>
        ${claimed.length ? `<h2 class="section">Claimed</h2><ul class="rewards">${claimed.map(card).join('')}</ul>` : ''}
        <section class="card how">
          <h2>How points work</h2>
          <ul class="small">
            <li>Clean line: <strong>${POINTS.got}</strong> · with hint: <strong>${POINTS.hint}</strong> · close: <strong>${POINTS.close}</strong> · missed: <strong>${POINTS.missed}</strong> (for showing up)</li>
            <li>A line goes solid (two clean runs in a row): <strong>+${POINTS.newlySolid}</strong></li>
            <li>A whole scene goes solid, first time: <strong>+${POINTS.sceneSolid}</strong></li>
            <li>First drill of the day: <strong>+${POINTS.daily}</strong>, plus <strong>${POINTS.streakStep}</strong> more for each day in a row (up to +${POINTS.streakMax} extra)</li>
          </ul>
        </section>
      </main>`;
    const kind = document.getElementById('r-kind');
    kind.onchange = () => {
      document.getElementById('r-points-f').hidden = kind.value !== 'points';
      document.getElementById('r-scene-f').hidden = kind.value !== 'scene';
    };
    document.getElementById('r-add').onclick = () => {
      const name = document.getElementById('r-name').value.trim();
      if (!name) return toast('Name your reward first.');
      const r = { id: uid(), name, kind: kind.value, createdAt: Date.now() };
      if (r.kind === 'points') {
        r.points = Math.round(Number(document.getElementById('r-points').value));
        if (!(r.points > 0)) return toast('Enter a points total.');
      }
      if (r.kind === 'scene') {
        r.sceneId = document.getElementById('r-scene').value;
        if (!r.sceneId) return toast('Add a scene first.');
      }
      state.rewards.push(r);
      save();
      const fresh = checkRewards();
      toast(fresh.includes(r) ? 'Already earned! Go treat yourself.' : 'Reward added');
      renderRewards();
    };
    app.querySelectorAll('[data-claim]').forEach((b) => b.onclick = () => {
      const r = state.rewards.find((x) => x.id === b.dataset.claim);
      if (r) { r.claimedAt = Date.now(); save(); toast('Enjoy it!'); renderRewards(); }
    });
    app.querySelectorAll('[data-del]').forEach((b) => b.onclick = () => {
      const r = state.rewards.find((x) => x.id === b.dataset.del);
      if (!r || !confirm(`Delete the reward "${r.name}"?`)) return;
      state.rewards = state.rewards.filter((x) => x !== r);
      save();
      renderRewards();
    });
  }

  // ---------- settings ----------
  function renderSettings() {
    const used = (c) => state.scenes.some((s) => s.entries.some((e) => e.speaker === c));
    app.innerHTML = `
      <header class="bar">
        <a class="icon-btn" href="#/" aria-label="Back">‹</a>
        <h1>Settings</h1><span class="icon-btn"></span>
      </header>
      <main class="page">
        <section class="card">
          <h2>Play</h2>
          <label class="field">Title <input id="title" value="${esc(state.title)}"></label>
          <label class="field">You're playing
            <select id="me">${state.characters.map((c) => `<option ${c === state.me ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>
          </label>
          <div class="field">Font
            <div class="seg" id="font-seg">
              <button type="button" data-val="typewriter" class="${state.settings.font !== 'clean' ? 'on' : ''}">Typewriter</button>
              <button type="button" data-val="clean" class="${state.settings.font === 'clean' ? 'on' : ''}" style="font-family:var(--font-clean)">Clean</button>
            </div>
          </div>
          <label class="check"><input type="checkbox" id="dirs" ${state.settings.showDirections ? 'checked' : ''}>
            Show stage directions while drilling</label>
        </section>
        <section class="card">
          <h2>Characters</h2>
          <ul class="chars">${state.characters.map((c) => `
            <li><span class="who ${speakerClass(c)}">${esc(c)}</span>
              <span class="spacer"></span>
              <button class="btn small" data-rename="${esc(c)}">Rename</button>
              ${used(c) || c === state.me ? '' : `<button class="btn small danger" data-remove="${esc(c)}">Remove</button>`}
            </li>`).join('')}</ul>
          <div class="row"><input id="new-char" placeholder="New character"><button class="btn" id="add-char">Add</button></div>
        </section>
        <section class="card">
          <h2>Backup</h2>
          <p class="muted small">Your lines live only in this browser. Export a backup file now and then,
            and keep it somewhere private, like Files or iCloud Drive, not a public link.</p>
          <div class="row">
            <button class="btn" id="export">Export backup</button>
            <label class="btn">Import backup<input type="file" id="import" accept="application/json,.json" hidden></label>
          </div>
        </section>
        <section class="card">
          <h2>Reset</h2>
          <div class="row">
            <button class="btn danger" id="reset-progress">Reset drill progress</button>
            <button class="btn danger" id="erase">Erase everything</button>
          </div>
        </section>
        <p class="muted small center">Line Drill · stored on this device only</p>
      </main>`;

    document.getElementById('title').onchange = (e) => { state.title = e.target.value.trim() || 'My play'; save(); };
    document.getElementById('me').onchange = (e) => { state.me = e.target.value; save(); renderSettings(); };
    document.getElementById('font-seg').onclick = (e) => {
      const b = e.target.closest('[data-val]');
      if (!b) return;
      state.settings.font = b.dataset.val;
      save();
      applyFont();
      renderSettings();
    };
    document.getElementById('dirs').onchange = (e) => { state.settings.showDirections = e.target.checked; save(); };

    app.querySelectorAll('[data-rename]').forEach((b) => b.onclick = () => {
      const old = b.dataset.rename;
      const name = (prompt('New name', old) || '').trim().toUpperCase();
      if (!name || name === old) return;
      if (state.characters.includes(name)) return toast('That name is already taken.');
      state.characters = state.characters.map((c) => (c === old ? name : c));
      for (const s of state.scenes) for (const e of s.entries) if (e.speaker === old) e.speaker = name;
      if (state.me === old) state.me = name;
      save();
      renderSettings();
    });
    app.querySelectorAll('[data-remove]').forEach((b) => b.onclick = () => {
      state.characters = state.characters.filter((c) => c !== b.dataset.remove);
      save();
      renderSettings();
    });
    document.getElementById('add-char').onclick = () => {
      const el = document.getElementById('new-char');
      const name = el.value.trim().toUpperCase();
      if (!name) return;
      if (!state.characters.includes(name)) state.characters.push(name);
      save();
      renderSettings();
    };

    document.getElementById('export').onclick = () => {
      const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      const slug = (state.title || 'lines').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
      a.href = URL.createObjectURL(blob);
      a.download = `line-drill-${slug}-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    };
    document.getElementById('import').onchange = (e) => importBackup(e.target.files[0]);
    document.getElementById('reset-progress').onclick = () => {
      if (!confirm('Clear all drill history (got it, close, missed)? Your lines, points and rewards stay.')) return;
      state.progress = {};
      save();
      toast('Progress reset');
    };
    document.getElementById('erase').onclick = () => {
      if (!confirm('Erase all scenes, lines and progress from this device?')) return;
      if (!confirm('Really? Export a backup first if you might want it.')) return;
      state = blank();
      save();
      go('#/setup');
    };
  }

  // ---------- boot ----------
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
  route();
})();
