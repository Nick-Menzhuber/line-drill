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
  });
  const blank = () => ({
    version: 1, title: '', characters: [], me: '', scenes: [], progress: {},
    settings: defaultSettings(),
  });

  function load() {
    try {
      const s = JSON.parse(localStorage.getItem(KEY));
      if (s && s.version === 1) {
        return { ...blank(), ...s, settings: { ...defaultSettings(), ...(s.settings || {}) } };
      }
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

  function stats(entries) {
    let solid = 0, missed = 0, unseen = 0;
    for (const e of entries) {
      const p = state.progress[e.id];
      if (!p) unseen++;
      else if (p.last === 'missed') missed++;
      else if (p.streak >= 2) solid++;
    }
    return { total: entries.length, solid, missed, unseen };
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
  const firstLetters = (s) => s.replace(/[\p{L}\p{N}][\p{L}\p{N}'’]*/gu, (w) => w[0]);
  function renderLine(text, mode) {
    return segments(text).map((seg) => {
      if (seg.paren) return `<em class="paren">${esc(seg.text)}</em>`;
      if (mode === 'letters') return esc(firstLetters(seg.text));
      return esc(seg.text);
    }).join('');
  }
  const wordCount = (text) => segments(text)
    .filter((s) => !s.paren).map((s) => s.text).join(' ')
    .split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;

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
      state = { ...blank(), ...data, settings: { ...defaultSettings(), ...(data.settings || {}) } };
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
        ${standalone ? '' : `<div class="tip">Tip: add this page to your Home Screen
          (Share → Add to Home Screen). It then works offline, and your phone won't clear
          your lines after a few days without use.</div>`}
        <ul class="scenes">
          ${state.scenes.map((s) => {
            const st = stats(myEntries(s));
            const pct = st.total ? Math.round((st.solid / st.total) * 100) : 0;
            return `<li class="card">
              <div class="card-head">
                <h2>${esc(s.name)}</h2>
                <span class="muted">${plural(st.total, 'line')}</span>
              </div>
              <div class="meter" title="${pct}% solid"><span style="width:${pct}%"></span></div>
              <p class="muted small">${st.solid} solid · ${st.missed} missed last time · ${st.unseen} not drilled</p>
              <div class="row">
                <a class="btn" href="#/scene/${s.id}/edit">Edit</a>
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
        <div class="composer-row">
          <textarea id="text" rows="2" placeholder="Type a line…" enterkeyhint="done"></textarea>
          <button class="btn primary" id="add" type="submit">Add</button>
        </div>
        <div class="composer-actions" id="edit-actions" hidden>
          <button type="button" class="btn small" id="insert-above">Insert new line above</button>
          <button type="button" class="btn small danger" id="delete">Delete</button>
          <button type="button" class="btn small" id="cancel">Cancel</button>
        </div>
      </form>
      <dialog id="paste-dlg">
        <form method="dialog" class="dlg">
          <h2>Paste lines</h2>
          <p class="muted small">One line per row, starting with the character name, like
            <code>${esc(state.me)}. Your line here.</code> Rows in parentheses become stage
            directions. Any other row is joined onto the line before it.</p>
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
            <em>${esc(e.text)}</em></li>`;
        }
        return `<li class="entry ${isMine(e) ? 'mine' : ''} ${sel ? 'selected' : ''} ${composer.mode === 'insert' && composer.beforeId === e.id ? 'insert-before' : ''}" data-id="${e.id}">
          <span class="who ${speakerClass(e.speaker)}">${esc(e.speaker)}</span>
          <span class="what">${renderLine(e.text)}</span></li>`;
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
      const score = (it) => {
        const p = state.progress[it.scene.entries[it.idx].id];
        if (!p) return 1;            // never drilled
        if (p.last === 'missed') return 0; // missed last time: first
        return 2 + p.streak;         // the more solid, the later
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
      results: [],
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
                 ${renderLine(e.text)}</p>`
            : `<p class="ctx dir"><em>${esc(e.text)}</em></p>`).join('')
          : `<p class="ctx muted"><em>You open the scene.</em></p>`}
        </div>
        <div class="yours ${stage}" id="yours">
          <span class="who me">${esc(state.me)}</span>
          ${stage === 'hidden'
            ? `<p class="hidden-line">Say your line… <span class="muted small">(${plural(words, 'word')})</span></p>`
            : `<p class="line ${stage}">${renderLine(entry.text, stage === 'letters' ? 'letters' : 'full')}</p>`}
        </div>
        <div class="drill-actions">
          ${stage === 'revealed'
            ? `<button class="btn big miss" id="missed">Missed it</button>
               <button class="btn big got" id="got">Got it</button>`
            : `${stage === 'hidden' ? '<button class="btn big" id="hint">First letters</button>' : ''}
               <button class="btn big primary" id="reveal">Show line</button>`}
        </div>
      </main>`;

    const setStage = (s) => { session.stage = s; renderDrillCard(sceneKey); };
    const hint = document.getElementById('hint');
    if (hint) hint.onclick = () => setStage('letters');
    const reveal = document.getElementById('reveal');
    if (reveal) reveal.onclick = () => setStage('revealed');
    if (stage !== 'revealed') {
      document.getElementById('yours').onclick = () => setStage(stage === 'hidden' ? 'letters' : 'revealed');
    }
    const mark = (result) => {
      const p = state.progress[entry.id] || { got: 0, missed: 0, streak: 0 };
      if (result === 'got') { p.got++; p.streak++; } else { p.missed++; p.streak = 0; }
      p.last = result;
      p.at = Date.now();
      state.progress[entry.id] = p;
      save();
      session.results.push({ item, result });
      session.i++;
      session.stage = state.settings.startWith;
      renderDrill(sceneKey);
      window.scrollTo(0, 0);
    };
    const got = document.getElementById('got');
    if (got) got.onclick = () => mark('got');
    const missed = document.getElementById('missed');
    if (missed) missed.onclick = () => mark('missed');
  }

  function renderDrillDone(sceneKey) {
    const got = session.results.filter((r) => r.result === 'got').length;
    const missedItems = session.results.filter((r) => r.result === 'missed').map((r) => r.item);
    app.innerHTML = `
      <header class="bar">
        <a class="icon-btn" href="#/" aria-label="Home">‹</a>
        <h1>Done</h1><span class="icon-btn"></span>
      </header>
      <main class="page">
        <div class="score">
          <div class="big-num">${got} / ${session.results.length}</div>
          <p class="muted">${missedItems.length ? `${plural(missedItems.length, 'line')} to work on` : 'Clean run. Nice.'}</p>
        </div>
        ${missedItems.length ? '<button class="btn primary block" id="again-missed">Drill the missed lines again</button>' : ''}
        <button class="btn block" id="again-all">Run it again</button>
        <a class="btn block" href="#/">Back to scenes</a>
      </main>`;
    const am = document.getElementById('again-missed');
    if (am) am.onclick = () => {
      Object.assign(session, { items: missedItems, i: 0, stage: state.settings.startWith, results: [] });
      renderDrill(sceneKey);
    };
    document.getElementById('again-all').onclick = () => startSession(sceneKey, buildItems(sceneKey));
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
      if (!confirm('Clear all got-it/missed history? Your lines stay.')) return;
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
