(() => {
  'use strict';

  // ---------- Piano geometry (88 keys: A0 = MIDI 21 ... C8 = MIDI 108) ----------
  const FIRST = 21, LAST = 108;
  const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  const isBlack = (m) => [1, 3, 6, 8, 10].includes(m % 12);
  const noteName = (m) => NAMES[m % 12] + (Math.floor(m / 12) - 1);
  const parseNote = (s) => {
    const [, n, sharp, oct] = /^([A-G])(#?)(\d)$/.exec(s);
    return NAMES.indexOf(n + sharp) + (Number(oct) + 1) * 12;
  };

  // ---------- Laptop keyboard -> semitone offset from the window's base C ----------
  // Uses event.code (physical position) so it works on AZERTY/QWERTZ too.
  const KEYMAP = [
    { code: 'KeyA', off: 0, label: 'A' }, { code: 'KeyW', off: 1, label: 'W' },
    { code: 'KeyS', off: 2, label: 'S' }, { code: 'KeyE', off: 3, label: 'E' },
    { code: 'KeyD', off: 4, label: 'D' }, { code: 'KeyF', off: 5, label: 'F' },
    { code: 'KeyT', off: 6, label: 'T' }, { code: 'KeyG', off: 7, label: 'G' },
    { code: 'KeyY', off: 8, label: 'Y' }, { code: 'KeyH', off: 9, label: 'H' },
    { code: 'KeyU', off: 10, label: 'U' }, { code: 'KeyJ', off: 11, label: 'J' },
    { code: 'KeyK', off: 12, label: 'K' }, { code: 'KeyO', off: 13, label: 'O' },
    { code: 'KeyL', off: 14, label: 'L' }, { code: 'KeyP', off: 15, label: 'P' },
    { code: 'Semicolon', off: 16, label: ';' }, { code: 'Quote', off: 17, label: "'" },
  ];
  const BY_CODE = Object.fromEntries(KEYMAP.map((k) => [k.code, k]));
  const WINDOW_SPAN = 17; // base C .. F one octave and a fourth up
  const BASE_MIN = 24, BASE_MAX = 84; // C1 .. C6
  let base = 60; // C4

  // ---------- Build the piano ----------
  const piano = document.getElementById('piano');
  const keyEls = {};
  const whiteIndex = {};
  const WHITE_COUNT = 52;
  const W = 100 / WHITE_COUNT;
  const BW = W * 0.62;

  (function build() {
    let wi = 0;
    for (let m = FIRST; m <= LAST; m++) {
      const el = document.createElement('div');
      el.dataset.midi = m;
      if (!isBlack(m)) {
        el.className = 'key white';
        el.style.left = wi * W + '%';
        el.style.width = W + '%';
        whiteIndex[m] = wi;
        if (m % 12 === 0) { el.classList.add('c-label'); el.dataset.label = noteName(m); }
        wi++;
      } else {
        el.className = 'key black';
        el.style.left = wi * W - BW / 2 + '%';
        el.style.width = BW + '%';
      }
      piano.appendChild(el);
      keyEls[m] = el;
    }
    const win = document.createElement('div');
    win.id = 'window';
    piano.appendChild(win);
  })();
  const winEl = document.getElementById('window');
  const whiteKeys = Object.keys(keyEls).filter((m) => !isBlack(+m)).length;
  const blackKeys = Object.keys(keyEls).length - whiteKeys;
  console.log(`Piano built: ${whiteKeys} white + ${blackKeys} black keys`);

  // ---------- Audio ----------
  let ctx, master;
  function ensureAudio() {
    if (!ctx) {
      ctx = new (window.AudioContext || window.webkitAudioContext)();
      master = ctx.createGain();
      master.gain.value = 0.6;
      const comp = ctx.createDynamicsCompressor();
      master.connect(comp);
      comp.connect(ctx.destination);
    }
    if (ctx.state === 'suspended') ctx.resume();
  }

  // Real piano samples (Salamander Grand Piano, CC-BY 3.0): one recording every
  // minor third; other notes are pitch-shifted from the nearest sample.
  const SAMPLE_NAMES = ['A0', 'C1', 'Ds1', 'Fs1', 'A1', 'C2', 'Ds2', 'Fs2', 'A2', 'C3', 'Ds3', 'Fs3', 'A3',
    'C4', 'Ds4', 'Fs4', 'A4', 'C5', 'Ds5', 'Fs5', 'A5', 'C6', 'Ds6', 'Fs6', 'A6', 'C7', 'Ds7', 'Fs7', 'A7', 'C8'];
  const buffers = {}; // midi -> AudioBuffer
  const loadStatus = document.getElementById('load-status');
  let loadStarted = false;

  async function loadSamples() {
    if (loadStarted) return;
    loadStarted = true;
    ensureAudio();
    let done = 0;
    loadStatus.textContent = 'Loading piano sounds… 0%';
    try {
      await Promise.all(SAMPLE_NAMES.map(async (name) => {
        const res = await fetch(`samples/${name}.mp3`);
        if (!res.ok) throw new Error(name + ' ' + res.status);
        const buf = await ctx.decodeAudioData(await res.arrayBuffer());
        buffers[parseNote(name.replace('s', '#'))] = buf;
        loadStatus.textContent = `Loading piano sounds… ${Math.round((++done / SAMPLE_NAMES.length) * 100)}%`;
      }));
      loadStatus.textContent = '🎹 Real piano sounds loaded';
    } catch (err) {
      console.warn('Sample load failed, using synth fallback:', err);
      loadStatus.textContent = 'Using built-in synth (run via a web server to load real piano sounds)';
    }
  }

  function startSample(midi) {
    const keys = Object.keys(buffers).map(Number);
    if (keys.length < SAMPLE_NAMES.length) return null; // not fully loaded -> synth
    const src = keys.reduce((a, b) => (Math.abs(b - midi) < Math.abs(a - midi) ? b : a));
    const t = ctx.currentTime;
    const o = ctx.createBufferSource();
    o.buffer = buffers[src];
    o.playbackRate.value = Math.pow(2, (midi - src) / 12);
    const g = ctx.createGain();
    g.gain.value = 1;
    o.connect(g).connect(master);
    o.start(t);
    return {
      release() {
        const now = ctx.currentTime;
        g.gain.cancelScheduledValues(now);
        if (g.gain.cancelAndHoldAtTime) g.gain.cancelAndHoldAtTime(now);
        else g.gain.setValueAtTime(g.gain.value, now);
        g.gain.setTargetAtTime(0, now, 0.12);
        try { o.stop(now + 1); } catch (e) { /* already stopped */ }
      },
    };
  }

  function startVoice(midi) {
    ensureAudio();
    loadSamples();
    const sample = startSample(midi);
    if (sample) return sample;
    const t = ctx.currentTime;
    const f = 440 * Math.pow(2, (midi - 69) / 12);
    const g = ctx.createGain();
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = Math.min(9000, f * 6 + 900);
    const oscs = [['triangle', 1, 1], ['sine', 2, 0.35], ['sine', 3, 0.12], ['sine', 4, 0.05]].map(([type, mult, amp]) => {
      const o = ctx.createOscillator();
      const og = ctx.createGain();
      o.type = type;
      o.frequency.value = f * mult;
      og.gain.value = amp;
      o.connect(og).connect(lp);
      o.start(t);
      o.stop(t + 10);
      return o;
    });
    lp.connect(g).connect(master);
    const tau = 0.5 + ((108 - midi) / 87) * 1.5; // low notes ring longer, like a real piano
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.3, t + 0.006);
    g.gain.setTargetAtTime(0, t + 0.006, tau);
    return {
      release() {
        const now = ctx.currentTime;
        g.gain.cancelScheduledValues(now);
        if (g.gain.cancelAndHoldAtTime) g.gain.cancelAndHoldAtTime(now);
        else g.gain.setValueAtTime(g.gain.value, now);
        g.gain.setTargetAtTime(0, now, 0.07);
        oscs.forEach((o) => { try { o.stop(now + 0.5); } catch (e) { /* already stopped */ } });
      },
    };
  }

  // ---------- Note on/off (shared by keyboard, mouse, touch, demo) ----------
  const sources = new Map(); // source id -> { midi, voice }
  const pressCount = {};
  const nowEl = document.getElementById('now');

  function setDown(midi, delta) {
    pressCount[midi] = (pressCount[midi] || 0) + delta;
    keyEls[midi].classList.toggle('down', pressCount[midi] > 0);
  }

  function noteOn(midi, src) {
    if (midi < FIRST || midi > LAST || sources.has(src)) return;
    sources.set(src, { midi, voice: startVoice(midi) });
    setDown(midi, 1);
    nowEl.textContent = noteName(midi);
    lessonNoteOn(midi);
  }
  function noteOff(src) {
    const s = sources.get(src);
    if (!s) return;
    s.voice.release();
    setDown(s.midi, -1);
    sources.delete(src);
  }
  function allOff() { [...sources.keys()].forEach(noteOff); }

  // ---------- Window (octave shift) ----------
  const rangeEl = document.getElementById('range');
  const wrap = document.getElementById('piano-wrap');

  function drawWindow() {
    document.querySelectorAll('.keycap').forEach((n) => n.remove());
    const top = base + WINDOW_SPAN;
    winEl.style.left = whiteIndex[base] * W + '%';
    winEl.style.width = (whiteIndex[top] - whiteIndex[base] + 1) * W + '%';
    KEYMAP.forEach((k) => {
      const el = keyEls[base + k.off];
      if (!el) return;
      const cap = document.createElement('span');
      cap.className = 'keycap';
      cap.textContent = k.label;
      el.appendChild(cap);
    });
    rangeEl.textContent = `${noteName(base)} – ${noteName(top)}`;
    const target = (whiteIndex[base] / WHITE_COUNT) * piano.scrollWidth;
    wrap.scrollTo({ left: Math.max(0, target - 80), behavior: 'smooth' });
  }
  function setBase(b) {
    base = Math.min(BASE_MAX, Math.max(BASE_MIN, b));
    drawWindow();
    renderTargets();
  }
  document.getElementById('oct-down').onclick = () => setBase(base - 12);
  document.getElementById('oct-up').onclick = () => setBase(base + 12);

  // ---------- Laptop keyboard input ----------
  window.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.target && /^(SELECT|INPUT|TEXTAREA)$/.test(e.target.tagName)) return;
    const k = BY_CODE[e.code];
    if (k) {
      e.preventDefault();
      if (!e.repeat) noteOn(base + k.off, 'k:' + e.code);
    } else if (e.code === 'KeyZ' || e.code === 'ArrowLeft') {
      e.preventDefault();
      if (!e.repeat) setBase(base - 12);
    } else if (e.code === 'KeyX' || e.code === 'ArrowRight') {
      e.preventDefault();
      if (!e.repeat) setBase(base + 12);
    }
  });
  window.addEventListener('keyup', (e) => noteOff('k:' + e.code));
  window.addEventListener('blur', allOff);

  // ---------- Mouse / touch input ----------
  const midiOf = (el) => (el && el.dataset && el.dataset.midi ? +el.dataset.midi : null);
  piano.addEventListener('pointerdown', (e) => {
    const m = midiOf(e.target.closest('.key'));
    if (m === null) return;
    if (e.target.releasePointerCapture) { try { e.target.releasePointerCapture(e.pointerId); } catch (_) { /* none */ } }
    noteOn(m, 'p:' + e.pointerId);
  });
  piano.addEventListener('pointermove', (e) => {
    if (!(e.buttons & 1) && e.pointerType === 'mouse') return;
    if (!sources.has('p:' + e.pointerId)) return;
    const el = document.elementFromPoint(e.clientX, e.clientY);
    const m = midiOf(el && el.closest && el.closest('.key'));
    const cur = sources.get('p:' + e.pointerId);
    if (m !== null && cur && cur.midi !== m) {
      noteOff('p:' + e.pointerId);
      noteOn(m, 'p:' + e.pointerId);
    }
  });
  ['pointerup', 'pointercancel'].forEach((ev) => window.addEventListener(ev, (e) => noteOff('p:' + e.pointerId)));

  // ---------- Lessons ----------
  const N = (s) => parseNote(s);
  const seq = (str) => str.split(' ').map((n) => [N(n)]);
  const LESSONS = [
    { id: 'free', title: 'Free play', steps: null },
    { id: 'black', title: '1. Meet the black keys', base: 60, steps: seq('C4 C#4 D4 D#4 E4 F4 F#4 G4') },
    { id: 'twinkle', title: '2. Twinkle, Twinkle, Little Star', base: 60,
      steps: seq('C4 C4 G4 G4 A4 A4 G4 F4 F4 E4 E4 D4 D4 C4 G4 G4 F4 F4 E4 E4 D4 G4 G4 F4 F4 E4 E4 D4 C4 C4 G4 G4 A4 A4 G4 F4 F4 E4 E4 D4 D4 C4') },
    { id: 'mary', title: '3. Mary Had a Little Lamb', base: 60,
      steps: seq('E4 D4 C4 D4 E4 E4 E4 D4 D4 D4 E4 G4 G4 E4 D4 C4 D4 E4 E4 E4 E4 D4 D4 E4 D4 C4') },
    { id: 'jingle', title: '4. Jingle Bells (chorus)', base: 60,
      steps: seq('E4 E4 E4 E4 E4 E4 E4 G4 C4 D4 E4') },
    { id: 'ode', title: '5. Ode to Joy', base: 60,
      steps: seq('E4 E4 F4 G4 G4 F4 E4 D4 C4 C4 D4 E4 E4 D4 D4 E4 E4 F4 G4 G4 F4 E4 D4 C4 C4 D4 E4 D4 C4 C4') },
    { id: 'chords', title: '6. Your first chords (C – F – G – C)', base: 60,
      steps: [['C4', 'E4', 'G4'], ['F4', 'A4', 'C5'], ['G4', 'B4', 'D5'], ['C4', 'E4', 'G4']].map((c) => c.map(N)) },
  ];

  const songSel = document.getElementById('song');
  LESSONS.forEach((l, i) => songSel.add(new Option(l.title, i)));
  const promptEl = document.getElementById('prompt');
  const progressEl = document.getElementById('progress');
  const barEl = document.getElementById('bar');

  let lesson = LESSONS[0], step = 0, got = new Set(), firstHit = 0, mistakes = 0, demoTimers = [];

  const capFor = (midi) => {
    const k = KEYMAP.find((x) => x.off === midi - base);
    return k ? k.label : null;
  };

  // For imported songs the playable window follows the music: shift by whole octaves
  // (the smallest move) until the next notes fit under the laptop keys.
  function fitWindow(notes) {
    const lo = Math.min(...notes), hi = Math.max(...notes);
    if (lo >= base && hi <= base + WINDOW_SPAN) return;
    let best = null;
    for (let b = BASE_MIN; b <= BASE_MAX; b += 12) {
      if (lo >= b && hi <= b + WINDOW_SPAN && (best === null || Math.abs(b - base) < Math.abs(best - base))) best = b;
    }
    if (best === null) best = Math.min(BASE_MAX, Math.max(BASE_MIN, BASE_MIN + Math.floor((lo - BASE_MIN) / 12) * 12));
    base = best;
    drawWindow();
  }

  function renderTargets() {
    Object.values(keyEls).forEach((el) => el.classList.remove('target'));
    if (!lesson.steps) return;
    if (step >= lesson.steps.length) return;
    const notes = lesson.steps[step];
    if (lesson.follow) fitWindow(notes);
    notes.forEach((m) => keyEls[m].classList.add('target'));
    const parts = notes.map((m) => {
      const cap = capFor(m);
      return `<span class="cap-inline">${cap ? cap : '?'}</span><span class="note-inline">${noteName(m)}</span>`;
    });
    const missing = notes.some((m) => capFor(m) === null);
    promptEl.className = 'prompt';
    promptEl.innerHTML = `Press ${parts.join(' + ')}` + (missing ? ' <span class="note-inline">(shift octaves with Z / X)</span>' : '');
    barEl.style.width = (step / lesson.steps.length) * 100 + '%';
  }

  function startLesson(i) {
    stopDemo();
    lesson = LESSONS[i];
    step = 0; got = new Set(); mistakes = 0;
    if (!lesson.steps) {
      progressEl.hidden = true;
      promptEl.className = 'prompt';
      promptEl.textContent = 'Free play: press any key on your keyboard!';
      Object.values(keyEls).forEach((el) => el.classList.remove('target'));
      return;
    }
    progressEl.hidden = false;
    setBase(lesson.base);
    renderTargets();
  }
  songSel.onchange = () => { songSel.blur(); startLesson(+songSel.value); };
  document.getElementById('restart').onclick = () => startLesson(+songSel.value);

  function lessonNoteOn(midi) {
    if (!lesson.steps || step >= lesson.steps.length || demo.state === 'playing') return;
    const target = lesson.steps[step];
    const now = performance.now();
    if (target.includes(midi)) {
      if (got.size && now - firstHit > 1500) got.clear();
      if (!got.size) firstHit = now;
      got.add(midi);
      if (got.size === target.length) {
        target.forEach((m) => {
          keyEls[m].classList.add('ok');
          setTimeout(() => keyEls[m].classList.remove('ok'), 180);
        });
        got = new Set();
        step++;
        if (step >= lesson.steps.length) finishLesson();
        else renderTargets();
      }
    } else {
      mistakes++;
      promptEl.classList.remove('wrong');
      void promptEl.offsetWidth;
      promptEl.classList.add('wrong');
      setTimeout(renderTargets, 450);
    }
  }

  function finishLesson() {
    Object.values(keyEls).forEach((el) => el.classList.remove('target'));
    barEl.style.width = '100%';
    const stars = mistakes === 0 ? '⭐⭐⭐' : mistakes <= 3 ? '⭐⭐' : '⭐';
    promptEl.className = 'prompt done';
    promptEl.textContent = `🎉 Lesson complete! ${stars} (${mistakes} wrong ${mistakes === 1 ? 'note' : 'notes'})`;
  }

  // "Listen": the game plays the lesson for you (▶ Listen -> ⏸ Pause -> ▶ Resume)
  const listenBtn = document.getElementById('listen');
  const demo = { state: 'idle', events: [], startedAt: 0, resumeFrom: 0 };

  function setListenLabel() {
    listenBtn.textContent = demo.state === 'playing' ? '⏸ Pause' : demo.state === 'paused' ? '▶ Resume' : '▶ Listen';
  }
  function clearDemoTimers() {
    demoTimers.forEach(clearTimeout);
    demoTimers = [];
    [...sources.keys()].filter((k) => k.startsWith('demo:')).forEach(noteOff);
  }
  function stopDemo() {
    clearDemoTimers();
    demo.state = 'idle';
    demo.resumeFrom = 0;
    setListenLabel();
  }
  function buildEvents() {
    if (lesson.playback) return lesson.playback; // imported songs: every detected note, real timing
    const GAP = lesson.id === 'chords' ? 1100 : 480;
    return lesson.steps.map((notes, i) => ({
      notes,
      at: lesson.timing ? lesson.timing[i].t * 1000 : i * GAP,
      hold: lesson.timing ? Math.max(120, lesson.timing[i].d * 1000) : GAP * 0.85,
    }));
  }
  function playFrom(offsetMs) {
    demo.state = 'playing';
    demo.startedAt = performance.now() - offsetMs;
    setListenLabel();
    let endAt = 0;
    demo.events.forEach((ev) => {
      endAt = Math.max(endAt, ev.at + ev.hold);
      if (ev.at < offsetMs) return;
      demoTimers.push(setTimeout(() => {
        if (lesson.follow && !lesson.playback) fitWindow(ev.notes);
        ev.notes.forEach((m) => { noteOff('demo:' + m); noteOn(m, 'demo:' + m); });
        demoTimers.push(setTimeout(() => ev.notes.forEach((m) => noteOff('demo:' + m)), ev.hold));
      }, ev.at - offsetMs));
    });
    demoTimers.push(setTimeout(stopDemo, Math.max(0, endAt - offsetMs) + 300));
  }
  listenBtn.onclick = () => {
    if (!lesson.steps) return;
    if (demo.state === 'playing') {
      // pause: remember the start of the step we are in, so resuming replays that step cleanly
      const pos = performance.now() - demo.startedAt;
      demo.resumeFrom = demo.events.reduce((acc, ev) => (ev.at <= pos ? ev.at : acc), 0);
      clearDemoTimers();
      demo.state = 'paused';
      setListenLabel();
    } else if (demo.state === 'paused') {
      playFrom(demo.resumeFrom);
    } else {
      allOff();
      demo.events = buildEvents();
      playFrom(0);
    }
  };

  // ---------- Import a song: audio file -> notes -> piano lesson ----------
  const fileEl = document.getElementById('audio-file');
  const convertBtn = document.getElementById('convert');
  const modeEl = document.getElementById('import-mode');
  const impStatus = document.getElementById('import-status');
  const impProgress = document.getElementById('import-progress');
  const impBar = document.getElementById('import-bar');
  const MAX_SECONDS = 360; // longest stretch converted in one go (6 minutes)
  const MAX_STEPS = 2000;
  const startEl = document.getElementById('import-start');
  const lenEl = document.getElementById('import-length');
  const durEl = document.getElementById('import-duration');
  const fmtTime = (sec) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;
  // accepts "1:30", "90" or "1:05:10"-style input; returns seconds (or 0 if unreadable)
  const parseTime = (str) => {
    const parts = String(str).trim().split(':').map(Number);
    if (!parts.length || parts.some((n) => !Number.isFinite(n) || n < 0)) return 0;
    return parts.reduce((acc, n) => acc * 60 + n, 0);
  };
  let basicPitch = null; // { engine, lib } created on first use (the model is ~2 MB)

  fileEl.onchange = () => {
    convertBtn.disabled = !fileEl.files.length;
    durEl.textContent = '';
    if (!fileEl.files.length) return;
    // read just the length of the song so we can show it and keep the start time valid
    const url = URL.createObjectURL(fileEl.files[0]);
    const probe = new Audio();
    probe.preload = 'metadata';
    probe.onloadedmetadata = () => {
      if (Number.isFinite(probe.duration)) durEl.textContent = `Song length ${fmtTime(probe.duration)}`;
      URL.revokeObjectURL(url);
    };
    probe.onerror = () => URL.revokeObjectURL(url);
    probe.src = url;
  };

  // Keep every note playable: fold into the range the laptop-key window can reach.
  const fold = (m) => { while (m > BASE_MAX + WINDOW_SPAN) m -= 12; while (m < BASE_MIN) m += 12; return m; };

  // Raw detected notes -> piano steps (grouped by onset), with timing for playback.
  function pianoize(raw, mode) {
    const notes = raw
      .filter((n) => n.durationSeconds >= 0.08)
      .map((n) => ({ m: fold(n.pitchMidi), t: n.startTimeSeconds, d: Math.min(n.durationSeconds, 2.5), a: n.amplitude }))
      .sort((a, b) => a.t - b.t);
    const groups = [];
    notes.forEach((n) => {
      const g = groups[groups.length - 1];
      if (g && n.t - g.t < 0.07) g.items.push(n); else groups.push({ t: n.t, items: [n] });
    });
    const steps = [], timing = [];
    const t0 = groups.length ? groups[0].t : 0;
    groups.slice(0, MAX_STEPS).forEach((g) => {
      let picked;
      if (mode === 'melody') {
        picked = [g.items.reduce((a, b) => (b.m > a.m ? b : a))]; // highest note carries the tune
      } else {
        picked = [...g.items].sort((a, b) => b.a - a.a).slice(0, 3);
      }
      const midis = [...new Set(picked.map((n) => n.m))].sort((a, b) => a - b);
      steps.push(midis);
      timing.push({ t: g.t - t0, d: Math.max(...picked.map((n) => n.d)) });
    });
    return { steps, timing };
  }

  // Decode, mix down to mono at 22.05 kHz and cut out the requested section.
  // Everything the model heard, kept polyphonic and with real overlaps. Each note rings a little
  // past its detected end (like a sustain pedal) so the music flows instead of sounding chopped.
  function buildPlayback(raw) {
    const notes = raw
      .filter((n) => n.durationSeconds >= 0.05)
      .map((n) => ({ m: fold(n.pitchMidi), t: n.startTimeSeconds, d: n.durationSeconds }))
      .sort((a, b) => a.t - b.t)
      .slice(0, 8000);
    if (!notes.length) return [];
    const t0 = notes[0].t;
    return notes.map((n) => ({
      notes: [n.m],
      at: (n.t - t0) * 1000,
      hold: Math.min(4000, Math.max(350, n.d * 1000 + 450)),
    }));
  }

  async function toMono22k(file, startSec, lenSec) {
    const ac = new OfflineAudioContext(1, 1, 22050); // decodeAudioData resamples to 22.05 kHz
    const buf = await ac.decodeAudioData(await file.arrayBuffer());
    if (startSec >= buf.duration) throw new Error(`The start time is past the end of the song (${fmtTime(buf.duration)}).`);
    const from = Math.floor(startSec * 22050);
    const to = Math.min(buf.length, from + Math.floor(Math.min(lenSec, MAX_SECONDS) * 22050));
    const mono = new Float32Array(to - from);
    for (let c = 0; c < buf.numberOfChannels; c++) {
      const data = buf.getChannelData(c);
      for (let i = 0; i < mono.length; i++) mono[i] += data[from + i] / buf.numberOfChannels;
    }
    return { mono, seconds: buf.duration, startSec, endSec: to / 22050 };
  }

  async function importAudioFile(file, mode, startSec = 0, lenSec = MAX_SECONDS) {
    convertBtn.disabled = true;
    impProgress.hidden = false;
    impBar.style.width = '0%';
    try {
      impStatus.textContent = 'Reading audio…';
      const { mono, seconds, endSec } = await toMono22k(file, startSec, lenSec);

      impStatus.textContent = 'Loading note-detection model…';
      if (!basicPitch) {
        const lib = await import('./vendor/basic-pitch.js');
        basicPitch = { lib, engine: new lib.BasicPitch('model/model.json') };
      }
      const { lib, engine } = basicPitch;

      const frames = [], onsets = [], contours = [];
      await engine.evaluateModel(
        mono,
        (f, o, c) => { frames.push(...f); onsets.push(...o); contours.push(...c); },
        (p) => {
          impBar.style.width = Math.round(p * 100) + '%';
          impStatus.textContent = `Listening for notes… ${Math.round(p * 100)}%`;
        },
      );

      const more = document.getElementById('import-detail').value === 'more';
      // lower thresholds = the model keeps quieter and shorter notes (fewer gaps, a few extra wrong notes)
      const raw = lib.noteFramesToTime(lib.outputToNotesPoly(frames, onsets, more ? 0.3 : 0.5, more ? 0.15 : 0.3, more ? 3 : 5));
      const { steps, timing } = pianoize(raw, mode);
      if (steps.length < 2) throw new Error('No clear notes were found in this audio.');

      const name = file.name.replace(/\.[^.]+$/, '');
      const partial = startSec > 0 || endSec < seconds - 0.5;
      const clipped = partial ? ` (${fmtTime(startSec)}–${fmtTime(endSec)})` : '';
      const lessonDef = {
        id: 'import-' + Date.now(), follow: true, base: 60, steps, timing, playback: buildPlayback(raw),
        title: `🎵 ${name}${clipped} – ${mode === 'melody' ? 'melody' : 'chords'}`,
      };
      LESSONS.push(lessonDef);
      songSel.add(new Option(lessonDef.title, LESSONS.length - 1));
      songSel.value = LESSONS.length - 1;
      startLesson(LESSONS.length - 1);
      impBar.style.width = '100%';
      impStatus.textContent = `✅ Done: ${steps.length} steps. Press ▶ Listen to hear it as piano, or play along.`;
      return lessonDef;
    } catch (err) {
      console.error(err);
      impStatus.textContent = '⚠️ ' + (err && err.message ? err.message : 'Could not convert this file.');
      return null;
    } finally {
      convertBtn.disabled = !fileEl.files.length;
    }
  }
  convertBtn.onclick = () => {
    ensureAudio();
    const len = lenEl.value === 'all' ? MAX_SECONDS : Number(lenEl.value);
    importAudioFile(fileEl.files[0], modeEl.value, parseTime(startEl.value), len);
  };

  drawWindow();
  loadSamples(); // start fetching right away; playback needs a key press to unlock audio
  window.__pianoing = { noteOn, noteOff, getBase: () => base, importAudioFile }; // handy for testing
})();
