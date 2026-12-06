/**
 * Türkçe LEGO — Головна логіка PWA: 5 вкладок, Петров + LEGO, AI-діалоги, Тренажер із підказками, Ігрова арена слів та Налаштування
 */
(function () {
  'use strict';

  const STORAGE_KEY = 'turkce_lego_state_v1';
  const API_KEY_STORAGE = 'turkce_lego_api_key';
  const TR_SPECIAL_CHARS = ['ç', 'ğ', 'ı', 'İ', 'ö', 'ş', 'ü'];
  const LEITNER_DAYS = [0, 1, 3, 7, 14, 30];

  const SVG_SOUND_ON =
    '<svg class="svg-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M11 5L6 9H2v6h4l5 4V5z"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg>';
  const SVG_SOUND_OFF =
    '<svg class="svg-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M11 5L6 9H2v6h4l5 4V5z"/><line x1="23" y1="9" x2="17" y2="15"/><line x1="17" y1="9" x2="23" y2="15"/></svg>';
  const SVG_VOL_SM =
    '<svg class="svg-ico" style="width:16px;height:16px" viewBox="0 0 24 24" aria-hidden="true"><path d="M11 5L6 9H2v6h4l5 4V5z"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/></svg>';

  const Data = window.TURKCE_DATA;
  const Engine = window.TurkishEngine;
  const Game = window.VocabGame;
  const AI = window.TurkishAI;
  const Audio = window.TurkishAudio;

  function todayKey() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function defaultState() {
    return {
      dailyGoalMin: 10,
      todayDate: todayKey(),
      todaySeconds: 0,
      todayPhrases: 0,
      todayXp: 0,
      xp: 0,
      blitzBest: 0,
      streak: 0,
      lastActiveDate: '',
      totalPhrases: 0,
      soundMuted: false,
      theme: 'dark', // 'dark' | 'light'
      ttsEngine: 'native', // 'native' | 'gemini'
      aiModel: AI.DEFAULT_MODEL,
      aiVerified: false,
      dialogueSpeed: 1.0,
      completedLessons: {},
      completedMissions: {},
      srs: {},
      customWords: [],
    };
  }

  function loadState() {
    let st = defaultState();
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        st = { ...st, ...JSON.parse(raw) };
      }
    } catch (_) {}

    const today = todayKey();
    if (st.todayDate !== today) {
      st.todayDate = today;
      st.todaySeconds = 0;
      st.todayPhrases = 0;
      st.todayXp = 0;
    }
    return st;
  }

  let state = loadState();
  let apiKey = localStorage.getItem(API_KEY_STORAGE) || '';

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (_) {}
  }

  function applyTheme() {
    const theme = state.theme === 'light' ? 'light' : 'dark';
    document.documentElement.dataset.theme = theme;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      meta.setAttribute('content', theme === 'light' ? '#F6F7F9' : '#090A0D');
    }
  }

  function getApiKey() {
    return (apiKey || '').trim();
  }

  function setApiKey(val) {
    apiKey = (val || '').trim();
    state.aiVerified = false;
    try {
      if (apiKey) localStorage.setItem(API_KEY_STORAGE, apiKey);
      else localStorage.removeItem(API_KEY_STORAGE);
    } catch (_) {}
    saveState();
    updateTopbar();
  }

  function bumpActivity(secondsAdd = 20, phraseAdd = 0, xpAdd = 0) {
    const today = todayKey();
    if (state.todayDate !== today) {
      state.todayDate = today;
      state.todaySeconds = 0;
      state.todayPhrases = 0;
      state.todayXp = 0;
    }
    state.todaySeconds += secondsAdd;
    if (phraseAdd > 0) {
      state.todayPhrases += phraseAdd;
      state.totalPhrases += phraseAdd;
    }
    if (xpAdd > 0) {
      state.todayXp = (state.todayXp || 0) + xpAdd;
      state.xp = (state.xp || 0) + xpAdd;
    }

    if (state.lastActiveDate !== today) {
      const yesterday = new Date();
      yesterday.setDate(yesterday.getDate() - 1);
      const yKey = `${yesterday.getFullYear()}-${String(yesterday.getMonth() + 1).padStart(2, '0')}-${String(yesterday.getDate()).padStart(2, '0')}`;
      if (state.lastActiveDate === yKey) {
        state.streak = (state.streak || 0) + 1;
      } else {
        state.streak = 1;
      }
      state.lastActiveDate = today;
    }

    saveState();
    updateTopbar();
  }

  // Runtime UI state
  const ui = {
    tab: 'today',
    lego: {
      verbId: 'gitmek',
      pronoun: 'ben',
      tense: 'present',
      polarity: 'pos',
      spatialIdx: 0,
      spatialCase: 'loc',
    },
    lessonRunner: null,
    dialogue: {
      activeScenarioId: null,
      history: [],
      sending: false,
      recording: false,
      recorder: null,
      lastHint: null,
      showHints: false,
      offlineStep: 0,
      openTranslations: {},
    },
    drill: {
      mode: 'translate', // 'translate' | 'listen' | 'spell'
      level: 'Усі',
      idx: 0,
      input: '',
      useBlocks: true,
      puzzleKey: '',
      sentencePuzzle: null,
      assembledIdx: [],
      showHints: true,
      verdict: null,
      recording: false,
      recorder: null,
      listenRevealed: false,
      spellPool: [],
      spellIdx: 0,
      spellVerdict: null,
    },
    vocab: {
      category: 'Усі',
      search: '',
      game: null,
    },
  };

  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  let toastTimer = null;
  function showToast(msg) {
    const el = document.getElementById('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.add('hidden'), 2600);
  }

  function speakTr(text, rate = 1.0) {
    Audio.speak(text, {
      rate,
      useGeminiTts: state.ttsEngine === 'gemini',
      apiKey: getApiKey(),
    });
  }

  function getAllVocab() {
    const custom = Array.isArray(state.customWords) ? state.customWords : [];
    return [...custom, ...Data.VOCAB];
  }

  function getDueVocab(pool = null) {
    const now = Date.now();
    const list = pool || getAllVocab();
    return list.filter((w) => {
      const rec = state.srs[w.id];
      if (!rec) return true;
      return !rec.nextReview || rec.nextReview <= now;
    });
  }

  function addCustomWord(tr, uk, exTr = '') {
    const cleanTr = String(tr || '').trim();
    const cleanUk = String(uk || '').trim();
    if (!cleanTr || !cleanUk) return false;
    const exists = getAllVocab().some(
      (w) => Engine.normalizeTurkish(w.tr) === Engine.normalizeTurkish(cleanTr)
    );
    if (exists) {
      showToast(`«${cleanTr}» вже є у словнику`);
      return false;
    }
    const word = {
      id: 'c_' + Date.now() + '_' + Math.floor(Math.random() * 1000),
      tr: cleanTr,
      uk: cleanUk,
      cat: 'Мої з діалогів',
      exTr: exTr || '',
      exUk: '',
    };
    state.customWords = [word, ...(state.customWords || [])];
    saveState();
    showToast(`Додано до словника: ${cleanTr}`);
    return true;
  }

  function insertTrChar(inputEl, ch) {
    if (!inputEl) return;
    const start = inputEl.selectionStart ?? inputEl.value.length;
    const end = inputEl.selectionEnd ?? inputEl.value.length;
    const val = inputEl.value;
    inputEl.value = val.slice(0, start) + ch + val.slice(end);
    const pos = start + ch.length;
    inputEl.focus();
    try {
      inputEl.setSelectionRange(pos, pos);
    } catch (_) {}
    inputEl.dispatchEvent(new Event('input', { bubbles: true }));
  }

  function renderTurkishKeyboard(targetInputId) {
    return `
      <div class="tr-keyboard" data-kb-target="${esc(targetInputId)}">
        ${TR_SPECIAL_CHARS.map(
          (ch) => `<button type="button" class="tr-key" data-tr-char="${esc(ch)}">${esc(ch)}</button>`
        ).join('')}
      </div>
    `;
  }

  function renderMasteryDots(box = 1) {
    const filled = Math.max(1, Math.min(5, Number(box) || 1));
    let html = '<span class="mastery-dots" title="Рівень засвоєння">';
    for (let i = 1; i <= 5; i++) {
      html += `<span class="m-dot ${i <= filled ? 'filled' : ''}"></span>`;
    }
    html += '</span>';
    return html;
  }

  function renderPhraseHintStrip(expectedTr) {
    const hints = Game.getPhraseHints(expectedTr, getAllVocab(), Data.LEGO_VERBS);
    if (!hints.length) return '';
    return `
      <div class="hint-strip">
        <div class="muted" style="font-size:11.5px;margin-bottom:6px">📖 Слова-підказки (натисни, щоб почути):</div>
        <div class="chip-row">
          ${hints
            .map(
              (h) =>
                `<button type="button" class="hint-chip" data-speak-msg="${esc(h.tr)}"><strong>${esc(h.tr)}</strong> — ${esc(h.uk)}</button>`
            )
            .join('')}
        </div>
      </div>
    `;
  }

  function updateTopbar() {
    const aiBtn = document.getElementById('btn-ai-status');
    const aiLbl = document.getElementById('ai-status-label');
    const streakEl = document.getElementById('streak-pill');
    const soundBtn = document.getElementById('btn-sound-global');

    if (aiBtn && aiLbl) {
      const hasKey = Boolean(getApiKey());
      aiBtn.classList.toggle('ai-on', hasKey && Boolean(state.aiVerified));
      aiBtn.classList.toggle('ai-warn', hasKey && !state.aiVerified);
      aiLbl.textContent = !hasKey ? 'AI ключ' : state.aiVerified ? 'AI ✓' : 'AI ?';
    }
    if (streakEl) {
      streakEl.textContent = `${state.streak || 0}д`;
    }
    if (soundBtn) {
      soundBtn.innerHTML = state.soundMuted ? SVG_SOUND_OFF : SVG_SOUND_ON;
    }
    Audio.setMuted(state.soundMuted);
  }

  function stopArenaTimers() {
    if (ui.vocab.game && ui.vocab.game.timerId) {
      clearInterval(ui.vocab.game.timerId);
      ui.vocab.game.timerId = null;
    }
  }

  function switchTab(tabName) {
    if (ui.tab === 'vocab' && tabName !== 'vocab') {
      stopArenaTimers();
      ui.vocab.game = null;
    }
    ui.tab = tabName;
    document.querySelectorAll('.tab-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.tab === tabName);
    });
    render();
    window.scrollTo({ top: 0, behavior: 'instant' });
  }

  // ===================== TAB 1: СЬОГОДНІ =====================
  function renderToday() {
    const todayMin = Math.floor((state.todaySeconds || 0) / 60);
    const goalMin = state.dailyGoalMin || 10;
    const pct = Math.min(100, Math.round(((state.todaySeconds || 0) / (goalMin * 60)) * 100));

    const completedLessonCount = Object.keys(state.completedLessons || {}).length;
    const nextLesson = Data.LESSONS.find((l) => !state.completedLessons[l.id]) || Data.LESSONS[0];
    const dueCount = getDueVocab().length;
    const completedMissionsCount = Object.values(state.completedMissions || {}).filter(Boolean).length;
    const hasKey = Boolean(getApiKey());

    return `
      <section class="card card-accent">
        <div class="section-head">
          <div>
            <h2 class="section-title">Привіт, Ігоре! Ціль на сьогодні</h2>
            <div class="muted">${todayMin} з ${goalMin} хв · +${state.todayXp || 0} XP</div>
          </div>
          <span class="badge badge-turq">${pct}%</span>
        </div>
        <div class="progress-track"><div class="progress-fill" style="width:${pct}%"></div></div>
        <div class="stats-grid-3">
          <div class="stat-box">
            <div class="stat-val">${state.xp || 0}</div>
            <div class="stat-lbl">Всього XP</div>
          </div>
          <div class="stat-box">
            <div class="stat-val">${completedLessonCount}/10</div>
            <div class="stat-lbl">Уроків Петрова</div>
          </div>
          <div class="stat-box">
            <div class="stat-val">${dueCount}</div>
            <div class="stat-lbl">Слів у грі</div>
          </div>
        </div>
      </section>

      <section class="card">
        <div class="section-head">
          <h3 class="section-title">Швидкий старт</h3>
          <span class="badge badge-amber">Зараз</span>
        </div>
        <div class="muted" style="margin-bottom:10px">
          Наступний урок: <strong>${nextLesson.num}. ${esc(nextLesson.title)}</strong>
        </div>
        <div class="btn-row">
          <button class="btn btn-primary" style="flex:1" id="btn-today-vocab">▶ Грати в слова (${dueCount})</button>
          <button class="btn" id="btn-today-lesson" data-lesson-id="${esc(nextLesson.id)}">Урок ${nextLesson.num}</button>
        </div>
        <div class="btn-row" style="margin-top:8px">
          <button class="btn btn-sm" style="flex:1" id="btn-today-lego">LEGO-схема</button>
          <button class="btn btn-sm" style="flex:1" id="btn-today-dialogue">Діалог Аланія</button>
        </div>
      </section>

      <section class="card">
        <div class="section-head">
          <h3 class="section-title">AI-співрозмовник (Google AI Studio)</h3>
          <span class="badge ${!hasKey ? 'badge-amber' : state.aiVerified ? 'badge-emerald' : 'badge-amber'}">${!hasKey ? 'Не підключено' : state.aiVerified ? 'Підключено' : 'Не перевірено'}</span>
        </div>
        <p class="muted" style="margin:0 0 10px">
          ${
            !hasKey
              ? 'Додай безкоштовний ключ з Google AI Studio, щоб говорити голосом. Усі ігри слів, уроки, LEGO та демо-діалоги вже працюють без нього.'
              : state.aiVerified
                ? `Модель <code>${esc(state.aiModel)}</code> активна і готова до голосових діалогів.`
                : 'Ключ збережено, але з’єднання ще не підтверджено.'
          }
        </p>
        <button class="btn ${hasKey && state.aiVerified ? 'btn-ghost' : 'btn-amber'} btn-block" id="btn-today-ai-setup">
          ${!hasKey ? 'Підключити безкоштовний ключ' : state.aiVerified ? 'Керувати ключем і голосом' : 'Перевірити ключ'}
        </button>
      </section>

      <section class="card">
        <div class="section-head">
          <h3 class="section-title">Місії в Аланії</h3>
          <span class="badge badge-emerald">${completedMissionsCount}/${Data.MISSIONS.length}</span>
        </div>
        <p class="muted" style="margin:0 0 10px">Відмічай, що вже застосував у реальному житті:</p>
        ${Data.MISSIONS.map((m) => {
          const isDone = Boolean(state.completedMissions[m.id]);
          return `
            <div class="mission-item ${isDone ? 'done' : ''}" data-mission-id="${esc(m.id)}">
              <div class="mission-check">${isDone ? '✓' : ''}</div>
              <div style="flex:1">
                <div style="font-size:13.5px;font-weight:700">${esc(m.title)}</div>
                <span class="badge" style="margin-top:4px">${esc(m.tag)}</span>
              </div>
            </div>
          `;
        }).join('')}
      </section>
    `;
  }

  // ===================== TAB 2: ПЕТРОВ + LEGO =====================
  function renderPetrov() {
    const verbObj = Data.LEGO_VERBS.find((v) => v.id === ui.lego.verbId) || Data.LEGO_VERBS[0];
    const conj = Engine.conjugateVerb(verbObj, ui.lego.pronoun, ui.lego.tense, ui.lego.polarity);
    const spatialNoun = Data.SPATIAL_NOUNS[ui.lego.spatialIdx] || Data.SPATIAL_NOUNS[0];
    const spatialRes = Engine.buildSpatialCase(spatialNoun, ui.lego.spatialCase);

    return `
      <section class="card card-accent">
        <div class="section-head">
          <div>
            <h2 class="section-title">LEGO-конструктор Петрова</h2>
            <div class="muted">Обери дієслово, особу й час — бач логіку афіксів</div>
          </div>
          <button class="btn btn-sm" id="btn-lego-random">Випадково</button>
        </div>

        <label class="muted" style="display:block;margin-bottom:4px">1. Дієслово:</label>
        <select id="lego-verb-select" class="select-input" style="margin-bottom:10px">
          ${Data.LEGO_VERBS.map(
            (v) =>
              `<option value="${esc(v.id)}" ${v.id === ui.lego.verbId ? 'selected' : ''}>${esc(v.inf)} — ${esc(v.uk)}</option>`
          ).join('')}
        </select>

        <label class="muted" style="display:block;margin-bottom:4px">2. Особа (хто?):</label>
        <div class="chip-row" style="margin-bottom:10px">
          ${Data.PRONOUNS.map(
            (p) =>
              `<button type="button" class="chip ${p.key === ui.lego.pronoun ? 'active' : ''}" data-lego-pronoun="${esc(p.key)}">${esc(p.tr)} (${esc(p.uk)})</button>`
          ).join('')}
        </div>

        <label class="muted" style="display:block;margin-bottom:4px">3. Час і форма:</label>
        <div class="chip-row" style="margin-bottom:6px">
          ${[
            ['present', 'Зараз (-iyor)'],
            ['past', 'Минуле (-dı)'],
            ['future', 'Майбутнє (-acak)'],
          ]
            .map(
              ([k, lbl]) =>
                `<button type="button" class="chip amber ${ui.lego.tense === k ? 'active' : ''}" data-lego-tense="${k}">${lbl}</button>`
            )
            .join('')}
        </div>
        <div class="chip-row">
          ${[
            ['pos', '+ Так'],
            ['neg', '− Не'],
            ['q_pos', '? Питання'],
            ['q_neg', '−? Хіба не'],
          ]
            .map(
              ([k, lbl]) =>
                `<button type="button" class="chip ${ui.lego.polarity === k ? 'active' : ''}" data-lego-pol="${k}">${lbl}</button>`
            )
            .join('')}
        </div>

        <div class="lego-output-box">
          <div class="lego-phrase-tr">${esc(conj.fullPhrase)}</div>
          <div class="lego-phrase-uk">${esc(conj.ukTranslationHint)} · приклад: <em>${esc(verbObj.exampleObj)}</em></div>

          <div class="lego-segments">
            ${conj.segments
              .map(
                (s) => `
                <div class="seg-pill seg-${esc(s.role)}">
                  <span class="seg-txt">${esc(s.text)}</span>
                  <span class="seg-lbl">${esc(s.labelUk)}</span>
                </div>`
              )
              .join('')}
          </div>

          <div class="rule-box">${esc(conj.ruleUk)}</div>

          <div class="btn-row" style="margin-top:10px">
            <button class="btn btn-primary btn-sm" style="flex:1" id="btn-lego-speak" data-text="${esc(conj.fullPhrase)}">Озвучити</button>
            <button class="btn btn-sm" id="btn-lego-slow" data-text="${esc(conj.fullPhrase)}">Повільно 0.75×</button>
          </div>
        </div>

        <div style="border-top:1px solid var(--border);padding-top:12px;margin-top:8px">
          <div class="section-head" style="margin-bottom:6px">
            <span style="font-size:13.5px;font-weight:700">Відмінки: Де? Куди? Звідки?</span>
            <button class="btn btn-sm" id="btn-spatial-speak" data-text="${esc(spatialRes.text)}">${SVG_VOL_SM} ${esc(spatialRes.text)}</button>
          </div>
          <div class="chip-row" style="margin-bottom:6px">
            ${Data.SPATIAL_NOUNS.map(
              (n, i) =>
                `<button type="button" class="chip ${i === ui.lego.spatialIdx ? 'active' : ''}" data-spatial-idx="${i}">${esc(n.tr)}</button>`
            ).join('')}
          </div>
          <div class="chip-row" style="margin-bottom:8px">
            ${[
              ['loc', 'Де? (-da/-ta)'],
              ['dat', 'Куди? (-a/-e)'],
              ['abl', 'Звідки? (-dan/-tan)'],
            ]
              .map(
                ([k, lbl]) =>
                  `<button type="button" class="chip amber ${ui.lego.spatialCase === k ? 'active' : ''}" data-spatial-case="${k}">${lbl}</button>`
              )
              .join('')}
          </div>
          <div class="rule-box"><strong>${esc(spatialRes.text)}</strong> (${esc(spatialNoun.uk)}) — ${esc(spatialRes.ruleUk)}</div>
        </div>
      </section>

      <section>
        <div class="section-head">
          <h3 class="section-title">10 уроків за методом Петрова</h3>
          <span class="badge badge-turq">${Object.keys(state.completedLessons || {}).length}/10</span>
        </div>
        ${Data.LESSONS.map((l) => {
          const done = Boolean(state.completedLessons[l.id]);
          return `
            <div class="lesson-card ${done ? 'done' : ''}" data-open-lesson="${esc(l.id)}">
              <div class="lesson-num">${done ? '✓' : l.num}</div>
              <div style="flex:1;min-width:0">
                <div style="font-size:14.5px;font-weight:700">${esc(l.title)}</div>
                <div class="muted" style="font-size:12.5px">${esc(l.subtitle)}</div>
              </div>
              <span class="badge">${esc(l.badge)}</span>
            </div>
          `;
        }).join('')}
      </section>
    `;
  }

  function ensureLessonTypePuzzle(lr, drill) {
    const key = `${lr.lesson.id}_${lr.drillIdx}`;
    if (lr.typePuzzleKey !== key && drill.type === 'type') {
      lr.typePuzzleKey = key;
      lr.typePuzzle = Game.buildSentencePuzzle(drill.expected, getAllVocab());
      lr.typeAssembledIdx = [];
      lr.typeUseBlocks = true;
    }
  }

  function openLesson(lessonId) {
    const lesson = Data.LESSONS.find((l) => l.id === lessonId);
    if (!lesson) return;
    ui.lessonRunner = {
      lesson,
      stage: 'theory',
      drillIdx: 0,
      selectedOption: null,
      assembledBlocks: [],
      typedInput: '',
      typeUseBlocks: true,
      typePuzzleKey: '',
      typePuzzle: null,
      typeAssembledIdx: [],
      checked: false,
      isCorrect: false,
      score: 0,
    };
    renderLessonOverlay();
  }

  function closeLesson() {
    ui.lessonRunner = null;
    const ov = document.getElementById('lesson-overlay');
    if (ov) {
      ov.classList.add('hidden');
      ov.setAttribute('aria-hidden', 'true');
      ov.innerHTML = '';
    }
    render();
  }

  function renderLessonOverlay() {
    const ov = document.getElementById('lesson-overlay');
    const lr = ui.lessonRunner;
    if (!ov || !lr) return;

    ov.classList.remove('hidden');
    ov.setAttribute('aria-hidden', 'false');
    const l = lr.lesson;

    if (lr.stage === 'theory') {
      ov.innerHTML = `
        <div class="section-head">
          <button class="btn btn-sm" id="btn-lr-close">← Назад</button>
          <span class="badge badge-turq">Урок ${l.num} із 10</span>
        </div>
        <h2 style="margin:6px 0 4px;font-size:20px">${esc(l.title)}</h2>
        <p class="muted" style="margin:0 0 12px">${esc(l.subtitle)}</p>

        <div class="card" style="margin-bottom:14px">
          <div style="font-size:14.5px;line-height:1.55">${esc(l.summaryUk)}</div>
          <table class="lesson-table">
            ${l.table
              .map(
                (row) => `
                <tr>
                  <td>${esc(row[0])}</td>
                  <td>${esc(row[1])}</td>
                  <td class="muted">${esc(row[2])}</td>
                </tr>`
              )
              .join('')}
          </table>
          <div class="rule-box">💡 <strong>Фішка:</strong> ${esc(l.tipsUk)}</div>
        </div>

        <div class="btn-row">
          <button class="btn btn-primary btn-block" id="btn-lr-start-drill">▶ Почати практику (${l.drills.length} вправ)</button>
          <button class="btn btn-block" id="btn-lr-try-lego">Покрутити в LEGO-конструкторі</button>
        </div>
      `;
      return;
    }

    if (lr.stage === 'done') {
      ov.innerHTML = `
        <div class="card card-accent" style="margin-top:24px;text-align:center">
          <div style="font-size:44px;margin-bottom:6px">🏆</div>
          <h2 style="margin:0 0 6px">Урок ${l.num} пройдено!</h2>
          <p class="muted" style="margin:0 0 14px">
            Твій результат: <strong>${lr.score} з ${l.drills.length}</strong> (+25 XP)
          </p>
          <div class="btn-row">
            <button class="btn btn-primary btn-block" id="btn-lr-go-dialogue" data-scenario="${esc(l.scenarioId)}">
              Закріпити в AI-діалозі
            </button>
            <button class="btn btn-block" id="btn-lr-finish">Повернутися до уроків</button>
          </div>
        </div>
      `;
      return;
    }

    const d = l.drills[lr.drillIdx];
    const pct = Math.round(((lr.drillIdx + (lr.checked ? 1 : 0)) / l.drills.length) * 100);

    let bodyHtml = '';
    if (d.type === 'choice') {
      bodyHtml = d.options
        .map((opt) => {
          let cls = 'quiz-opt';
          if (lr.checked) {
            if (opt === d.correct) cls += ' correct';
            else if (opt === lr.selectedOption) cls += ' wrong';
          } else if (opt === lr.selectedOption) {
            cls += ' selected';
          }
          return `<button type="button" class="${cls}" data-lr-opt="${esc(opt)}">${esc(opt)}</button>`;
        })
        .join('');
    } else if (d.type === 'blocks') {
      bodyHtml = `
        <div class="muted" style="margin-bottom:6px">Збери фразу (натисни на слово, щоб прибрати):</div>
        <div class="assembly-zone">
          ${
            lr.assembledBlocks.length
              ? lr.assembledBlocks
                  .map(
                    (bIdx, pos) =>
                      `<button type="button" class="word-token placed" data-lr-remove-pos="${pos}">${esc(d.blocks[bIdx])}</button>`
                  )
                  .join('')
              : '<span class="muted">Натискай слова нижче по порядку…</span>'
          }
        </div>
        <div class="chip-row" style="margin-bottom:10px">
          ${d.blocks
            .map((word, idx) =>
              lr.assembledBlocks.includes(idx)
                ? ''
                : `<button type="button" class="word-token" data-lr-add-idx="${idx}">${esc(word)}</button>`
            )
            .join('')}
        </div>
      `;
    } else {
      ensureLessonTypePuzzle(lr, d);
      const hintHtml = renderPhraseHintStrip(d.expected);
      const toggleHtml = `
        <div class="segmented" style="margin-bottom:10px">
          <button type="button" class="seg-btn ${lr.typeUseBlocks ? 'active' : ''}" data-lr-type-mode="blocks">🧩 Зібрати з блоків</button>
          <button type="button" class="seg-btn ${!lr.typeUseBlocks ? 'active' : ''}" data-lr-type-mode="text">⌨️ Написати самому</button>
        </div>
      `;

      if (lr.typeUseBlocks && lr.typePuzzle) {
        bodyHtml = `
          ${toggleHtml}
          ${hintHtml}
          <div class="assembly-zone">
            ${
              lr.typeAssembledIdx.length
                ? lr.typeAssembledIdx
                    .map(
                      (bIdx, pos) =>
                        `<button type="button" class="word-token placed" data-lr-tremove="${pos}" ${lr.checked ? 'disabled' : ''}>${esc(lr.typePuzzle.bankTokens[bIdx].text)}</button>`
                    )
                    .join('')
                : '<span class="muted">Збери речення зі слів нижче…</span>'
            }
          </div>
          <div class="chip-row" style="margin-bottom:10px">
            ${lr.typePuzzle.bankTokens
              .map((tok, idx) =>
                lr.typeAssembledIdx.includes(idx)
                  ? ''
                  : `<button type="button" class="word-token" data-lr-tadd="${idx}" ${lr.checked ? 'disabled' : ''}>${esc(tok.text)}</button>`
              )
              .join('')}
          </div>
          ${!lr.checked ? `<button type="button" class="btn btn-sm btn-ghost" id="btn-lr-hint-word">💡 Підказати наступне слово</button>` : ''}
        `;
      } else {
        bodyHtml = `
          ${toggleHtml}
          ${hintHtml}
          <input id="lr-type-input" class="text-input" type="text" placeholder="Введи фразу турецькою…" value="${esc(lr.typedInput)}" ${lr.checked ? 'disabled' : ''}>
          ${renderTurkishKeyboard('lr-type-input')}
          ${!lr.checked ? `<button type="button" class="btn btn-sm btn-ghost" id="btn-lr-hint-word" style="margin-top:4px">💡 Підказати слово</button>` : ''}
        `;
      }
    }

    const correctDisplay =
      d.type === 'choice'
        ? d.correct
        : d.type === 'blocks'
          ? d.answerBlocks.join(' ')
          : d.expected;

    ov.innerHTML = `
      <div class="section-head">
        <button class="btn btn-sm" id="btn-lr-back-theory">← Теорія</button>
        <span class="badge badge-turq">Вправа ${lr.drillIdx + 1}/${l.drills.length}</span>
      </div>
      <div class="progress-track"><div class="progress-fill" style="width:${pct}%"></div></div>

      <div class="card" style="margin-top:8px">
        <h3 style="margin:0 0 12px;font-size:17px">${esc(d.promptUk)}</h3>
        ${bodyHtml}

        ${
          lr.checked
            ? `
          <div class="verdict-box ${lr.isCorrect ? 'verdict-ok' : 'verdict-err'}">
            <strong>${lr.isCorrect ? '✓ Правильно!' : '✗ Потрібна увага'}</strong><br>
            Еталон: <strong>${esc(correctDisplay)}</strong><br>
            <span style="opacity:0.95">${esc(d.explainUk)}</span>
            <div style="margin-top:8px">
              <button type="button" class="btn btn-sm" id="btn-lr-speak" data-text="${esc(correctDisplay)}">${SVG_VOL_SM} Послухати</button>
            </div>
          </div>`
            : ''
        }
      </div>

      <div style="margin-top:14px">
        ${
          lr.checked
            ? `<button class="btn btn-primary btn-block" id="btn-lr-next">${lr.drillIdx + 1 < l.drills.length ? 'Далі →' : 'Завершити урок ✓'}</button>`
            : `<button class="btn btn-primary btn-block" id="btn-lr-check">Перевірити</button>`
        }
      </div>
    `;
  }

  // ===================== TAB 3: ДІАЛОГИ =====================
  function openScenario(scenarioId) {
    const sc = Data.SCENARIOS.find((s) => s.id === scenarioId);
    if (!sc) return;
    ui.dialogue.activeScenarioId = sc.id;
    ui.dialogue.history = [
      {
        id: 'm0',
        role: 'ai',
        textTr: sc.openerTr,
        textUk: sc.openerUk,
        correctionUk: '',
        betterTr: '',
        newWords: [],
      },
    ];
    ui.dialogue.lastHint = null;
    ui.dialogue.showHints = false;
    ui.dialogue.offlineStep = 0;
    ui.dialogue.openTranslations = {};
    switchTab('dialogue');
    speakTr(sc.openerTr, state.dialogueSpeed);
  }

  function renderDialogue() {
    const hasKey = Boolean(getApiKey());
    if (!ui.dialogue.activeScenarioId) {
      return `
        <section class="card card-accent">
          <div class="section-head">
            <div>
              <h2 class="section-title">Діалоги «Вулиці Аланії»</h2>
              <div class="muted">Обери ситуацію та практикуйся голосом або текстом</div>
            </div>
            <span class="badge ${!hasKey ? 'badge-amber' : state.aiVerified ? 'badge-emerald' : 'badge-amber'}">${!hasKey ? 'Демо-режим' : state.aiVerified ? 'Gemini AI' : 'Не перевірено'}</span>
          </div>
          ${
            !hasKey
              ? `<button class="btn btn-amber btn-sm btn-block" id="btn-dlg-connect-key">Підключити безкоштовний AI-ключ (або спробуй демо)</button>`
              : state.aiVerified
                ? `<div class="muted">Модель <code>${esc(state.aiModel)}</code> готова слухати твій голос і підправляти граматику.</div>`
                : `<button class="btn btn-amber btn-sm btn-block" id="btn-dlg-connect-key">Ключ збережено, але не перевірено — натисни для тесту</button>`
          }
        </section>

        <div class="scenario-grid">
          ${Data.SCENARIOS.map(
            (s) => `
            <div class="scenario-card" data-open-scenario="${esc(s.id)}">
              <div class="section-head" style="margin:0">
                <span class="scenario-ico">${s.icon}</span>
                <span class="badge">${esc(s.level)}</span>
              </div>
              <div style="font-size:14.5px;font-weight:700">${esc(s.title)}</div>
              <div class="muted" style="font-size:12px">${esc(s.trTitle)}</div>
            </div>`
          ).join('')}
        </div>
      `;
    }

    const sc = Data.SCENARIOS.find((s) => s.id === ui.dialogue.activeScenarioId) || Data.SCENARIOS[0];
    const hintList = ui.dialogue.lastHint ? [ui.dialogue.lastHint] : sc.starterHints;

    return `
      <div class="section-head" style="margin-bottom:4px">
        <button class="btn btn-sm" id="btn-dlg-back">← Сценарії</button>
        <div style="display:flex;gap:6px">
          <button class="btn btn-sm" id="btn-dlg-speed">${state.dialogueSpeed < 1 ? '0.75×' : '1.0×'}</button>
          <button class="btn btn-sm" id="btn-dlg-reset">Спочатку</button>
        </div>
      </div>

      <section class="card" style="padding:12px">
        <div style="font-size:14.5px;font-weight:700">${sc.icon} ${esc(sc.title)} <span class="badge">${hasKey ? 'AI Live' : 'Демо'}</span></div>
        <div class="muted" style="font-size:12.5px">${esc(sc.goalUk)}</div>
      </section>

      <div class="chat-box">
        ${ui.dialogue.history
          .map((m) => {
            if (m.role === 'user') {
              return `
                <div class="msg msg-user">
                  <div class="msg-tr">${esc(m.textTr)}</div>
                </div>
              `;
            }
            const trOpen = Boolean(ui.dialogue.openTranslations[m.id]);
            return `
              <div class="msg msg-ai">
                <div class="msg-tr">${esc(m.textTr)}</div>
                <div class="btn-row" style="margin-top:8px">
                  <button type="button" class="btn btn-sm" data-speak-msg="${esc(m.textTr)}">${SVG_VOL_SM} Слухати</button>
                  <button type="button" class="btn btn-sm" data-toggle-tr="${esc(m.id)}">${trOpen ? 'Сховати переклад' : 'Переклад'}</button>
                </div>
                ${trOpen ? `<div class="msg-uk">${esc(m.textUk)}</div>` : ''}
                ${
                  m.correctionUk || m.betterTr
                    ? `
                  <div class="msg-correction">
                    ${m.correctionUk ? `<div>💡 <strong>Розбір:</strong> ${esc(m.correctionUk)}</div>` : ''}
                    ${m.betterTr ? `<div style="margin-top:4px">✨ Краще: <strong>«${esc(m.betterTr)}»</strong></div>` : ''}
                  </div>`
                    : ''
                }
                ${
                  Array.isArray(m.newWords) && m.newWords.length
                    ? `
                  <div class="chip-row" style="margin-top:8px">
                    ${m.newWords
                      .map(
                        (nw) =>
                          `<button type="button" class="chip" data-save-word-tr="${esc(nw.tr)}" data-save-word-uk="${esc(nw.uk)}" data-save-word-ex="${esc(m.textTr)}">+ ${esc(nw.tr)} (${esc(nw.uk)})</button>`
                      )
                      .join('')}
                  </div>`
                    : ''
                }
              </div>
            `;
          })
          .join('')}
        ${ui.dialogue.sending ? `<div class="msg msg-ai"><span class="muted">Співрозмовник готує відповідь…</span></div>` : ''}
      </div>

      <section class="card" style="padding:10px 12px">
        <button type="button" class="btn btn-sm btn-ghost btn-block" id="btn-dlg-toggle-hints" style="justify-content:space-between">
          <span>Підказка, що можна відповісти</span>
          <span>${ui.dialogue.showHints ? '▲' : '▼'}</span>
        </button>
        ${
          ui.dialogue.showHints
            ? `
          <div style="display:flex;flex-direction:column;gap:7px;margin-top:8px">
            ${hintList
              .map(
                (h) => `
              <div style="background:var(--surface-2);border:1px solid var(--border);border-radius:12px;padding:9px 11px">
                <div style="font-weight:700;font-size:13.5px">${esc(h.tr)}</div>
                <div class="muted" style="font-size:12px">${esc(h.uk)}</div>
                <div class="btn-row" style="margin-top:6px">
                  <button type="button" class="btn btn-sm" data-use-hint="${esc(h.tr)}">Вставити</button>
                  <button type="button" class="btn btn-sm" data-speak-msg="${esc(h.tr)}">${SVG_VOL_SM}</button>
                </div>
              </div>`
              )
              .join('')}
          </div>`
            : ''
        }
      </section>

      <section class="card">
        <button type="button" class="mic-btn ${ui.dialogue.recording ? 'recording' : ''}" id="btn-dlg-mic" ${ui.dialogue.sending ? 'disabled' : ''}>
          ${ui.dialogue.recording ? '⏹️ Стоп — надіслати голос' : '🎙️ Натисни і говори турецькою'}
        </button>
        ${renderTurkishKeyboard('dlg-text-input')}
        <div style="display:flex;gap:8px;margin-top:6px">
          <input id="dlg-text-input" class="text-input" type="text" placeholder="Або напиши відповідь турецькою…" ${ui.dialogue.sending ? 'disabled' : ''}>
          <button type="button" class="btn btn-primary" id="btn-dlg-send" ${ui.dialogue.sending ? 'disabled' : ''}>➤</button>
        </div>
      </section>
    `;
  }

  async function processDialogueTurn({ userText = '', audioPayload = null }) {
    const sc = Data.SCENARIOS.find((s) => s.id === ui.dialogue.activeScenarioId);
    if (!sc || ui.dialogue.sending) return;

    const cleanText = String(userText || '').trim();
    if (!cleanText && !audioPayload) return;

    const hasKey = Boolean(getApiKey());
    ui.dialogue.sending = true;
    render();

    if (!hasKey) {
      const shownText = cleanText || '🎙️ (Голосова фраза без AI-ключа)';
      ui.dialogue.history.push({ id: 'u_' + Date.now(), role: 'user', textTr: shownText });

      const turn = sc.offlineTurns[ui.dialogue.offlineStep % sc.offlineTurns.length];
      ui.dialogue.offlineStep += 1;

      setTimeout(() => {
        ui.dialogue.history.push({
          id: 'a_' + Date.now(),
          role: 'ai',
          textTr: turn.reply_tr,
          textUk: turn.reply_uk,
          correctionUk:
            'Демо-режим офлайн: щоб AI слухав голос і розбирав помилки, додай безкоштовний ключ у ⚙️.',
          betterTr: '',
          newWords: [],
        });
        ui.dialogue.lastHint = { tr: turn.hint_tr, uk: turn.hint_uk };
        ui.dialogue.sending = false;
        bumpActivity(30, 1, 10);
        render();
        speakTr(turn.reply_tr, state.dialogueSpeed);
      }, 350);
      return;
    }

    try {
      const res = await AI.sendDialogueTurn({
        apiKey: getApiKey(),
        model: state.aiModel,
        scenario: sc,
        history: ui.dialogue.history,
        userText: cleanText,
        audioPayload,
        difficulty: 'A1',
      });

      const userShown = res.user_transcript_tr || cleanText || '🎙️ Голосове повідомлення';
      ui.dialogue.history.push({ id: 'u_' + Date.now(), role: 'user', textTr: userShown });
      ui.dialogue.history.push({
        id: 'a_' + Date.now(),
        role: 'ai',
        textTr: res.reply_tr,
        textUk: res.reply_uk,
        correctionUk: res.correction_uk,
        betterTr: res.better_tr,
        newWords: res.new_words,
      });

      if (res.hint_tr) {
        ui.dialogue.lastHint = { tr: res.hint_tr, uk: res.hint_uk || '' };
      }
      if (!state.aiVerified) {
        state.aiVerified = true;
      }
      Audio.playUiTone('ok');
      bumpActivity(40, 1, 15);
      ui.dialogue.sending = false;
      render();
      speakTr(res.reply_tr, state.dialogueSpeed);
    } catch (err) {
      ui.dialogue.sending = false;
      Audio.playUiTone('err');
      showToast('Помилка AI: ' + (err?.message || 'перевір ключ або інтернет'));
      render();
    }
  }

  // ===================== TAB 4: ТРЕНАЖЕР =====================
  function buildSpellPool() {
    const items = [];
    const targetRegex = /[çğıöşü]/;
    for (const w of Data.VOCAB) {
      const clean = w.tr.split('/')[0].trim();
      if (clean.includes(' ')) continue;
      for (let i = 0; i < clean.length; i++) {
        const ch = clean[i];
        if (targetRegex.test(ch)) {
          const masked = clean.slice(0, i) + '_' + clean.slice(i + 1);
          const pairMap = {
            ç: ['ç', 'c'],
            ğ: ['ğ', 'g'],
            ı: ['ı', 'i'],
            ö: ['ö', 'o'],
            ş: ['ş', 's'],
            ü: ['ü', 'u'],
          };
          items.push({
            id: w.id + '_' + i,
            word: clean,
            masked,
            uk: w.uk,
            correctChar: ch,
            choices: pairMap[ch] || [ch, 'a'],
          });
          break;
        }
      }
    }
    return items;
  }

  function getFilteredDrills() {
    if (ui.drill.level === 'Усі') return Data.SPEAKING_DRILLS;
    return Data.SPEAKING_DRILLS.filter((d) => d.level === ui.drill.level);
  }

  function ensureDrillSentencePuzzle(curDrill) {
    const key = `${ui.drill.mode}_${curDrill.id}`;
    if (ui.drill.puzzleKey !== key) {
      ui.drill.puzzleKey = key;
      ui.drill.sentencePuzzle = Game.buildSentencePuzzle(curDrill.tr, getAllVocab());
      ui.drill.assembledIdx = [];
    }
  }

  function renderDrill() {
    if (!ui.drill.spellPool.length) {
      ui.drill.spellPool = buildSpellPool();
    }

    const drills = getFilteredDrills();
    const curDrill = drills[ui.drill.idx % drills.length] || Data.SPEAKING_DRILLS[0];
    if (ui.drill.mode !== 'spell') {
      ensureDrillSentencePuzzle(curDrill);
    }

    const modeTabs = `
      <div class="segmented">
        ${[
          ['translate', 'Переклад'],
          ['listen', 'На слух'],
          ['spell', 'Правопис'],
        ]
          .map(
            ([k, lbl]) =>
              `<button type="button" class="seg-btn ${ui.drill.mode === k ? 'active' : ''}" data-drill-mode="${k}">${lbl}</button>`
          )
          .join('')}
      </div>
    `;

    if (ui.drill.mode === 'spell') {
      return `${modeTabs}${renderSpellDrill()}`;
    }

    const toggleInputMode = `
      <div class="segmented" style="margin:10px 0">
        <button type="button" class="seg-btn ${ui.drill.useBlocks ? 'active' : ''}" data-drill-input-mode="blocks">🧩 Зібрати з блоків</button>
        <button type="button" class="seg-btn ${!ui.drill.useBlocks ? 'active' : ''}" data-drill-input-mode="text">⌨️ Написати самому</button>
      </div>
    `;

    const builderOrInput = ui.drill.useBlocks
      ? `
        <div class="assembly-zone">
          ${
            ui.drill.assembledIdx.length
              ? ui.drill.assembledIdx
                  .map(
                    (bIdx, pos) =>
                      `<button type="button" class="word-token placed" data-drill-tremove="${pos}">${esc(ui.drill.sentencePuzzle.bankTokens[bIdx].text)}</button>`
                  )
                  .join('')
              : '<span class="muted">Збери фразу зі слів нижче…</span>'
          }
        </div>
        <div class="chip-row" style="margin-bottom:10px">
          ${ui.drill.sentencePuzzle.bankTokens
            .map((tok, idx) =>
              ui.drill.assembledIdx.includes(idx)
                ? ''
                : `<button type="button" class="word-token" data-drill-tadd="${idx}">${esc(tok.text)}</button>`
            )
            .join('')}
        </div>
        <button type="button" class="btn btn-sm btn-ghost" id="btn-drill-hint-word" style="margin-bottom:6px">💡 Підказати слово</button>
      `
      : `
        <input id="drill-text-input" class="text-input" type="text" placeholder="Введи фразу турецькою…" value="${esc(ui.drill.input)}">
        ${renderTurkishKeyboard('drill-text-input')}
        <button type="button" class="btn btn-sm btn-ghost" id="btn-drill-hint-word" style="margin-top:4px;margin-bottom:4px">💡 Підказати слово</button>
      `;

    return `
      ${modeTabs}

      <div class="chip-row">
        ${['Усі', 'A0 Старт', 'A1 Аланія', 'A1+ Впевнений']
          .map(
            (lv) =>
              `<button type="button" class="chip amber ${ui.drill.level === lv ? 'active' : ''}" data-drill-level="${esc(lv)}">${esc(lv)}</button>`
          )
          .join('')}
      </div>

      <section class="card card-accent">
        <div class="section-head">
          <span class="badge badge-turq">${esc(curDrill.level)}</span>
          <span class="muted">Фраза ${(ui.drill.idx % drills.length) + 1} з ${drills.length}</span>
        </div>

        ${
          ui.drill.mode === 'translate'
            ? `
          <div class="muted">Скажи або збери турецькою:</div>
          <h2 style="margin:6px 0 12px;font-size:20px">${esc(curDrill.uk)}</h2>
          <button type="button" class="mic-btn ${ui.drill.recording ? 'recording' : ''}" id="btn-drill-mic" style="margin-bottom:10px">
            ${ui.drill.recording ? '⏹️ Зупинити і перевірити голос' : '🎙️ Проговорити турецькою'}
          </button>`
            : `
          <div class="muted">Послухай фразу й збери те, що почув:</div>
          <div class="btn-row" style="margin:10px 0">
            <button type="button" class="btn btn-primary" style="flex:1" id="btn-drill-listen-1x" data-text="${esc(curDrill.tr)}">${SVG_VOL_SM} Слухати (1.0×)</button>
            <button type="button" class="btn" id="btn-drill-listen-slow" data-text="${esc(curDrill.tr)}">0.75×</button>
          </div>
          ${
            ui.drill.listenRevealed
              ? `<div class="rule-box" style="margin-bottom:10px"><strong>${esc(curDrill.tr)}</strong><br><span class="muted">${esc(curDrill.uk)}</span></div>`
              : `<button type="button" class="btn btn-sm btn-ghost" id="btn-drill-reveal" style="margin-bottom:8px">Показати текст</button>`
          }`
        }

        ${ui.drill.mode === 'translate' ? renderPhraseHintStrip(curDrill.tr) : ''}
        ${toggleInputMode}
        ${builderOrInput}

        <div class="btn-row" style="margin-top:8px">
          <button type="button" class="btn btn-primary" style="flex:1" id="btn-drill-check">Перевірити</button>
          <button type="button" class="btn" id="btn-drill-play-ans" data-text="${esc(curDrill.tr)}">${SVG_VOL_SM} Зразок</button>
          <button type="button" class="btn" id="btn-drill-next">Далі →</button>
        </div>

        ${
          ui.drill.verdict
            ? `
          <div class="verdict-box ${ui.drill.verdict.boxClass}">
            <div><strong>${esc(ui.drill.verdict.title)}</strong></div>
            ${ui.drill.verdict.transcript ? `<div style="margin-top:4px">Розпізнано: <em>«${esc(ui.drill.verdict.transcript)}»</em></div>` : ''}
            <div style="margin-top:4px">${esc(ui.drill.verdict.message)}</div>
            <div style="margin-top:6px;padding-top:6px;border-top:1px solid var(--border);font-size:12.5px">
              Еталон: <strong>${esc(curDrill.tr)}</strong><br>
              Дослівно: ${esc(curDrill.literalUk)}<br>
              Граматика: ${esc(curDrill.grammarNoteUk)}
            </div>
          </div>`
            : ''
        }
      </section>
    `;
  }

  function renderSpellDrill() {
    const item = ui.drill.spellPool[ui.drill.spellIdx % ui.drill.spellPool.length];
    return `
      <section class="card card-accent" style="text-align:center">
        <div class="section-head">
          <span class="badge badge-amber">Правопис ç ğ ı ö ş ü</span>
          <span class="muted">${(ui.drill.spellIdx % ui.drill.spellPool.length) + 1}/${ui.drill.spellPool.length}</span>
        </div>
        <div class="muted" style="margin-bottom:6px">Обери правильну турецьку літеру:</div>
        <div style="font-size:30px;font-weight:800;letter-spacing:1px;margin:8px 0">${esc(item.masked)}</div>
        <div style="font-size:15px;color:var(--turq);font-weight:700;margin-bottom:14px">${esc(item.uk)}</div>

        <div class="btn-row" style="justify-content:center">
          ${item.choices
            .map(
              (c) =>
                `<button type="button" class="btn" style="min-width:92px;font-size:20px" data-spell-pick="${esc(c)}">${esc(c)}</button>`
            )
            .join('')}
        </div>

        ${
          ui.drill.spellVerdict
            ? `
          <div class="verdict-box ${ui.drill.spellVerdict.ok ? 'verdict-ok' : 'verdict-err'}" style="text-align:left">
            <strong>${ui.drill.spellVerdict.ok ? '✓ Правильно!' : '✗ Не зовсім'}</strong> —
            слово пишеться <strong>${esc(item.word)}</strong>.
            <div class="btn-row" style="margin-top:8px">
              <button type="button" class="btn btn-sm" data-speak-msg="${esc(item.word)}">${SVG_VOL_SM} Послухати</button>
              <button type="button" class="btn btn-primary btn-sm" id="btn-spell-next">Наступне слово →</button>
            </div>
          </div>`
            : ''
        }
      </section>
    `;
  }

  // ===================== TAB 5: СЛОВА (ІГРОВА АРЕНА DUOLINGO) =====================
  function getScopedVocabPool() {
    const all = getAllVocab();
    if (ui.vocab.category === 'Усі') return all;
    const filtered = all.filter((w) => w.cat === ui.vocab.category);
    return filtered.length ? filtered : all;
  }

  function updateSrsFromGame(wordId, isCorrect) {
    if (!wordId) return;
    const curBox = state.srs[wordId]?.box || 1;
    const nextBox = isCorrect ? Math.min(5, curBox + 1) : 1;
    const days = LEITNER_DAYS[nextBox] || 1;
    const nextReview = isCorrect
      ? Date.now() + days * 24 * 60 * 60 * 1000
      : Date.now() + 60 * 1000;
    state.srs[wordId] = { box: nextBox, nextReview };
  }

  function nextBlitzStep() {
    const all = getAllVocab();
    const pool = getScopedVocabPool();
    const w = pool[Math.floor(Math.random() * pool.length)];
    const modes = ['tr_to_uk', 'uk_to_tr', 'listen_to_uk'];
    const mode = modes[Math.floor(Math.random() * modes.length)];
    return Game.buildQuizQuestion(w, all, mode);
  }

  function initMatchStepState(step) {
    if (!step || step.kind !== 'match') return;
    const g = ui.vocab.game;
    g.matchLeftId = null;
    g.matchRightId = null;
    g.matchedIds = [];
    g.wrongPair = null;
  }

  function initBuilderStepState() {
    const g = ui.vocab.game;
    g.builderPicked = [];
    g.builderVerdict = null;
  }

  function startArena(mode) {
    stopArenaTimers();
    const all = getAllVocab();
    const pool = getScopedVocabPool();
    if (!pool.length) {
      showToast('У цій категорії ще немає слів');
      return;
    }

    let steps = [];
    if (mode === 'mix') {
      steps = Game.buildAdaptiveRound(pool, state.srs, all, 10);
    } else if (mode === 'quiz') {
      const chosen = Game.shuffle(pool).slice(0, Math.min(10, pool.length));
      const qModes = ['tr_to_uk', 'uk_to_tr', 'listen_to_uk', 'listen_to_tr'];
      steps = chosen.map((w, i) => Game.buildQuizQuestion(w, all, qModes[i % qModes.length]));
    } else if (mode === 'match') {
      const waves = pool.length >= 10 ? 3 : 2;
      for (let i = 0; i < waves; i++) {
        steps.push(Game.buildMatchBoard(pool, Math.min(5, pool.length)));
      }
    } else if (mode === 'builder') {
      let singlePool = pool.filter((w) => Game.isSingleBuilderWord(w));
      if (singlePool.length < 3) {
        singlePool = all.filter((w) => Game.isSingleBuilderWord(w));
      }
      steps = Game.shuffle(singlePool)
        .slice(0, Math.min(8, singlePool.length))
        .map((w) => Game.buildLetterPuzzle(w));
    } else if (mode === 'blitz') {
      steps = [nextBlitzStep()];
    }

    const g = {
      mode,
      steps,
      idx: 0,
      roundXp: 0,
      combo: 0,
      bestCombo: 0,
      correctCount: 0,
      totalAnswered: 0,
      retriedIds: new Set(),
      selectedOptionIdx: null,
      quizChecked: false,
      matchLeftId: null,
      matchRightId: null,
      matchedIds: [],
      wrongPair: null,
      builderPicked: [],
      builderVerdict: null,
      timeLeft: mode === 'blitz' ? 60 : 0,
      newBlitzRecord: false,
      timerId: null,
      finished: false,
    };

    ui.vocab.game = g;
    const first = g.steps[0];
    if (first?.kind === 'match') initMatchStepState(first);
    if (first?.kind === 'builder') initBuilderStepState();

    if (mode === 'blitz') {
      g.timerId = setInterval(() => {
        if (!ui.vocab.game || ui.vocab.game.finished) {
          stopArenaTimers();
          return;
        }
        g.timeLeft -= 1;
        const txt = document.getElementById('blitz-timer-text');
        const bar = document.getElementById('blitz-bar-fill');
        if (txt) txt.textContent = `${Math.max(0, g.timeLeft)}с`;
        if (bar) bar.style.width = `${Math.max(0, Math.round((g.timeLeft / 60) * 100))}%`;

        if (g.timeLeft <= 0) {
          finishArena();
        }
      }, 1000);
    }

    render();
    if (first && first.audioText && (first.isListen || first.mode === 'tr_to_uk')) {
      speakTr(first.audioText, 1.0);
    }
  }

  function finishArena() {
    stopArenaTimers();
    const g = ui.vocab.game;
    if (!g || g.finished) return;
    g.finished = true;
    if (g.mode === 'blitz' && g.roundXp > (state.blitzBest || 0)) {
      state.blitzBest = g.roundXp;
      g.newBlitzRecord = true;
      saveState();
    }
    Audio.playUiTone('fanfare');
    render();
  }

  function advanceArenaStep() {
    const g = ui.vocab.game;
    if (!g || g.finished) return;

    if (g.mode === 'blitz') {
      g.steps.push(nextBlitzStep());
      g.idx += 1;
      g.selectedOptionIdx = null;
      g.quizChecked = false;
      render();
      const cur = g.steps[g.idx];
      if (cur && cur.audioText && (cur.isListen || cur.mode === 'tr_to_uk')) {
        speakTr(cur.audioText, 1.0);
      }
      return;
    }

    if (g.idx + 1 < g.steps.length) {
      g.idx += 1;
      g.selectedOptionIdx = null;
      g.quizChecked = false;
      const cur = g.steps[g.idx];
      if (cur.kind === 'match') initMatchStepState(cur);
      if (cur.kind === 'builder') initBuilderStepState();
      render();
      if (cur && cur.audioText && (cur.isListen || cur.mode === 'tr_to_uk')) {
        speakTr(cur.audioText, 1.0);
      }
    } else {
      finishArena();
    }
  }

  function renderArenaActive() {
    const g = ui.vocab.game;
    if (g.finished) {
      const acc = g.totalAnswered ? Math.round((g.correctCount / g.totalAnswered) * 100) : 100;
      return `
        <section class="card card-accent" style="text-align:center;padding:26px 16px">
          <div style="font-size:44px;margin-bottom:6px">${g.newBlitzRecord ? '🏅' : '🔥'}</div>
          <h2 style="margin:0 0 6px">${g.newBlitzRecord ? 'Новий рекорд Бліцу!' : 'Раунд завершено!'}</h2>
          <p class="muted" style="margin:0 0 16px">Чудова робота з лексикою</p>
          <div class="stats-grid-3" style="margin-bottom:18px">
            <div class="stat-box">
              <div class="stat-val" style="color:var(--turq)">+${g.roundXp}</div>
              <div class="stat-lbl">XP за раунд</div>
            </div>
            <div class="stat-box">
              <div class="stat-val">${acc}%</div>
              <div class="stat-lbl">Точність</div>
            </div>
            <div class="stat-box">
              <div class="stat-val">×${g.bestCombo}</div>
              <div class="stat-lbl">Макс. комбо</div>
            </div>
          </div>
          <div class="btn-row">
            <button type="button" class="btn btn-primary btn-block" data-arena-start="${esc(g.mode)}">▶ Грати ще раз</button>
            <button type="button" class="btn btn-block" id="btn-arena-exit">Повернутися до слів</button>
          </div>
        </section>
      `;
    }

    const step = g.steps[g.idx];
    const isBlitz = g.mode === 'blitz';
    const pct = isBlitz
      ? Math.max(0, Math.round((g.timeLeft / 60) * 100))
      : Math.round(((g.idx + (g.quizChecked ? 1 : 0)) / g.steps.length) * 100);

    const hudHtml = `
      <div class="game-hud">
        <button type="button" class="btn btn-sm" id="btn-arena-exit">✕</button>
        <div class="progress-track" style="flex:1;margin:0">
          <div id="blitz-bar-fill" class="progress-fill" style="width:${pct}%"></div>
        </div>
        ${isBlitz ? `<span id="blitz-timer-text" class="badge badge-amber">${g.timeLeft}с</span>` : `<span class="muted" style="font-size:12px">${g.idx + 1}/${g.steps.length}</span>`}
        <span class="combo-pill ${g.combo >= 2 ? 'pop' : ''}">🔥 ×${g.combo}</span>
        <span class="badge badge-turq">+${g.roundXp}</span>
      </div>
    `;

    if (step.kind === 'quiz') {
      const selectedOpt = g.selectedOptionIdx !== null ? step.options[g.selectedOptionIdx] : null;
      return `
        ${hudHtml}
        <section class="card card-accent">
          <div class="arena-prompt">
            <span class="badge">${esc(step.word.cat)}</span>
            <div class="muted" style="margin-top:8px">${esc(step.promptSub)}</div>
            ${
              step.isListen
                ? `<div style="margin:12px 0"><button type="button" class="btn btn-primary" data-speak-msg="${esc(step.audioText)}">${SVG_VOL_SM} Послухати ще раз</button></div>`
                : `<div class="arena-word">${esc(step.prompt)}</div>`
            }
            ${
              !step.isListen && step.mode === 'tr_to_uk'
                ? `<button type="button" class="btn btn-sm btn-ghost" data-speak-msg="${esc(step.audioText)}">${SVG_VOL_SM} Озвучити</button>`
                : ''
            }
          </div>

          <div>
            ${step.options
              .map((opt, oIdx) => {
                let cls = 'quiz-opt';
                if (g.quizChecked) {
                  if (opt.isCorrect) cls += ' correct';
                  else if (oIdx === g.selectedOptionIdx) cls += ' wrong';
                }
                return `<button type="button" class="${cls}" data-quiz-pick="${oIdx}" ${g.quizChecked ? 'disabled' : ''}><span>${esc(opt.label)}</span></button>`;
              })
              .join('')}
          </div>

          ${
            g.quizChecked
              ? `
            <div class="verdict-box ${selectedOpt?.isCorrect ? 'verdict-ok' : 'verdict-err'}">
              <strong>${selectedOpt?.isCorrect ? '✓ Точно!' : '✗ Запам’ятаємо це слово'}</strong><br>
              <strong>${esc(step.word.tr)}</strong> — ${esc(step.word.uk)}
              ${step.word.exTr ? `<div class="muted" style="margin-top:4px;font-size:12px">${esc(step.word.exTr)} (${esc(step.word.exUk || '')})</div>` : ''}
            </div>
            <button type="button" class="btn btn-primary btn-block" id="btn-arena-next" style="margin-top:10px">Далі →</button>
          `
              : ''
          }
        </section>
      `;
    }

    if (step.kind === 'match') {
      const matchedCount = g.matchedIds.length;
      const totalPairs = step.pairs.length;
      return `
        ${hudHtml}
        <section class="card card-accent">
          <div class="section-head">
            <h3 class="section-title">З’єднай пари слів</h3>
            <span class="badge badge-emerald">${matchedCount}/${totalPairs}</span>
          </div>
          <div class="muted">Натисни турецьке слово зліва, а потім його переклад справа:</div>

          <div class="match-grid">
            <div class="match-col">
              ${step.left
                .map((item) => {
                  const isMatched = g.matchedIds.includes(item.id);
                  const isSel = g.matchLeftId === item.id;
                  const isWrong = g.wrongPair && g.wrongPair.leftId === item.id;
                  return `<button type="button" class="match-tile ${isMatched ? 'matched' : ''} ${isSel ? 'selected' : ''} ${isWrong ? 'wrong' : ''}" data-match-left="${esc(item.id)}">${esc(item.text)}</button>`;
                })
                .join('')}
            </div>
            <div class="match-col">
              ${step.right
                .map((item) => {
                  const isMatched = g.matchedIds.includes(item.id);
                  const isSel = g.matchRightId === item.id;
                  const isWrong = g.wrongPair && g.wrongPair.rightId === item.id;
                  return `<button type="button" class="match-tile ${isMatched ? 'matched' : ''} ${isSel ? 'selected' : ''} ${isWrong ? 'wrong' : ''}" data-match-right="${esc(item.id)}">${esc(item.text)}</button>`;
                })
                .join('')}
            </div>
          </div>

          ${
            matchedCount >= totalPairs
              ? `<button type="button" class="btn btn-primary btn-block" id="btn-arena-next" style="margin-top:14px">Чудово! Далі →</button>`
              : ''
          }
        </section>
      `;
    }

    // Letter Builder step
    const placedStr = g.builderPicked.map((tIdx) => step.tiles[tIdx].char).join('');
    return `
      ${hudHtml}
      <section class="card card-accent">
        <div class="section-head">
          <span class="badge">${esc(step.word.cat)}</span>
          <button type="button" class="btn btn-sm" data-speak-msg="${esc(step.audioText)}">${SVG_VOL_SM} Послухати</button>
        </div>
        <div style="text-align:center;margin:8px 0">
          <div class="muted">Збери турецьке слово по літерах:</div>
          <div style="font-size:22px;font-weight:800;margin-top:4px">${esc(step.word.uk)}</div>
        </div>

        <div class="letter-tray">
          ${
            g.builderPicked.length
              ? g.builderPicked
                  .map(
                    (tIdx, pos) =>
                      `<button type="button" class="letter-tile placed" data-builder-remove="${pos}" ${g.builderVerdict ? 'disabled' : ''}>${esc(step.tiles[tIdx].char)}</button>`
                  )
                  .join('')
              : `<span class="muted">Слово з ${step.targetChars.length} літер…</span>`
          }
        </div>

        <div class="chip-row" style="justify-content:center;margin-bottom:12px">
          ${step.tiles
            .map((t, tIdx) =>
              g.builderPicked.includes(tIdx)
                ? ''
                : `<button type="button" class="letter-tile" data-builder-add="${tIdx}" ${g.builderVerdict ? 'disabled' : ''}>${esc(t.char)}</button>`
            )
            .join('')}
        </div>

        ${
          !g.builderVerdict
            ? `
          <div class="btn-row">
            <button type="button" class="btn btn-sm" id="btn-builder-hint">💡 Літера</button>
            <button type="button" class="btn btn-primary" style="flex:1" id="btn-builder-check" ${!placedStr ? 'disabled' : ''}>Перевірити</button>
          </div>`
            : `
          <div class="verdict-box ${g.builderVerdict.ok ? 'verdict-ok' : 'verdict-err'}">
            <strong>${g.builderVerdict.ok ? '✓ Правильно!' : '✗ Правильне написання:'}</strong> <strong>${esc(step.target)}</strong>
          </div>
          <button type="button" class="btn btn-primary btn-block" id="btn-arena-next" style="margin-top:10px">Далі →</button>
        `
        }
      </section>
    `;
  }

  function renderVocab() {
    if (ui.vocab.game) {
      return renderArenaActive();
    }

    const all = getAllVocab();
    const scopedPool = getScopedVocabPool();
    const due = getDueVocab(scopedPool);
    const categories = ['Усі', 'Мої з діалогів', ...new Set(Data.VOCAB.map((w) => w.cat))];
    const q = Engine.toTrLower(ui.vocab.search.trim());
    const filtered = all.filter((w) => {
      if (ui.vocab.category !== 'Усі' && w.cat !== ui.vocab.category) return false;
      if (q) {
        return (
          Engine.toTrLower(w.tr).includes(q) ||
          String(w.uk).toLowerCase().includes(q)
        );
      }
      return true;
    });

    return `
      <section class="card card-accent">
        <div class="section-head">
          <div>
            <h2 class="section-title">Ігрова арена слів</h2>
            <div class="muted">Вибір: <strong>${esc(ui.vocab.category)}</strong> · ${due.length} до повторення</div>
          </div>
          <button type="button" class="btn btn-sm" id="btn-vocab-add">+ Своє</button>
        </div>
        <div class="stats-grid-3" style="margin:10px 0 12px">
          <div class="stat-box">
            <div class="stat-val" style="color:var(--turq)">+${state.todayXp || 0}</div>
            <div class="stat-lbl">XP сьогодні</div>
          </div>
          <div class="stat-box">
            <div class="stat-val">${state.xp || 0}</div>
            <div class="stat-lbl">Усього XP</div>
          </div>
          <div class="stat-box">
            <div class="stat-val">${state.blitzBest || 0}</div>
            <div class="stat-lbl">Рекорд бліцу</div>
          </div>
        </div>
        <button type="button" class="btn btn-primary btn-block" id="btn-arena-mix">
          ▶ Грати Мікс-раунд (10 кроків)
        </button>
      </section>

      <div class="mode-grid">
        <button type="button" class="mode-card" data-arena-start="quiz">
          <span class="mode-ico">🎯</span>
          <span class="mode-title">Вікторина</span>
          <span class="mode-sub">Підступні варіанти TR ↔ UK</span>
        </button>
        <button type="button" class="mode-card" data-arena-start="match">
          <span class="mode-ico">🧩</span>
          <span class="mode-title">Пари (Match)</span>
          <span class="mode-sub">З’єднай 5 пар слів</span>
        </button>
        <button type="button" class="mode-card" data-arena-start="blitz">
          <span class="mode-ico">⚡</span>
          <span class="mode-title">Бліц 60 сек</span>
          <span class="mode-sub">На швидкість та комбо</span>
        </button>
        <button type="button" class="mode-card" data-arena-start="builder">
          <span class="mode-ico">✍️</span>
          <span class="mode-title">Збери слово</span>
          <span class="mode-sub">Конструктор по літерах</span>
        </button>
      </div>

      <input id="vocab-search-input" class="text-input" type="search" placeholder="Пошук слова турецькою або українською…" value="${esc(ui.vocab.search)}">

      <div class="chip-row">
        ${categories
          .map(
            (c) =>
              `<button type="button" class="chip ${ui.vocab.category === c ? 'active' : ''}" data-vocab-cat="${esc(c)}">${esc(c)}</button>`
          )
          .join('')}
      </div>

      <div>
        ${
          filtered.length
            ? filtered
                .map((w) => {
                  const box = state.srs[w.id]?.box || 1;
                  return `
                    <div class="vocab-row">
                      <div style="flex:1;min-width:0">
                        <div style="font-size:15px;font-weight:700;display:flex;align-items:center;flex-wrap:wrap">
                          <span>${esc(w.tr)}</span>
                          ${renderMasteryDots(box)}
                        </div>
                        <div style="font-size:13.5px;color:var(--turq)">${esc(w.uk)}</div>
                        ${w.exTr ? `<div class="muted" style="font-size:12px">${esc(w.exTr)}</div>` : ''}
                      </div>
                      <button type="button" class="icon-btn" data-speak-msg="${esc(w.tr)}" title="Озвучити">${SVG_VOL_SM}</button>
                    </div>
                  `;
                })
                .join('')
            : '<div class="muted" style="text-align:center;padding:20px">Слів за таким фільтром не знайдено.</div>'
        }
      </div>
    `;
  }

  // ===================== SETTINGS & MODALS =====================
  function openModal(html) {
    const ov = document.getElementById('modal-overlay');
    const content = document.getElementById('modal-content');
    if (!ov || !content) return;
    content.innerHTML = html;
    ov.classList.remove('hidden');
    ov.setAttribute('aria-hidden', 'false');
  }

  function closeModal() {
    const ov = document.getElementById('modal-overlay');
    if (!ov) return;
    ov.classList.add('hidden');
    ov.setAttribute('aria-hidden', 'true');
  }

  function openAddWordModal() {
    openModal(`
      <div class="section-head">
        <h3 class="section-title">Додати власне слово</h3>
        <button type="button" class="btn btn-sm" id="btn-modal-close">✕</button>
      </div>
      <div style="display:flex;flex-direction:column;gap:10px">
        <input id="add-word-tr" class="text-input" type="text" placeholder="Турецьке слово або фраза">
        ${renderTurkishKeyboard('add-word-tr')}
        <input id="add-word-uk" class="text-input" type="text" placeholder="Переклад українською">
        <input id="add-word-ex" class="text-input" type="text" placeholder="Приклад речення (необов’язково)">
        <button type="button" class="btn btn-primary btn-block" id="btn-save-custom-word">Зберегти в словник</button>
      </div>
    `);
  }

  function openSettingsModal() {
    const currentKey = getApiKey();
    openModal(`
      <div class="section-head">
        <h3 class="section-title">Налаштування та Google AI</h3>
        <button type="button" class="btn btn-sm" id="btn-modal-close">✕</button>
      </div>

      <div class="card" style="margin-bottom:12px">
        <div style="font-size:14px;font-weight:700;margin-bottom:6px">Безкоштовний ключ Google AI Studio</div>
        <p class="muted" style="margin:0 0 8px">
          1. Відкрий <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener" style="color:var(--turq)">aistudio.google.com/apikey</a> → <strong>Create API key</strong>.<br>
          2. Ключ зберігається <strong>тільки на твоєму iPhone</strong> і не потрапляє на GitHub.
        </p>
        <div style="display:flex;gap:6px;margin-bottom:8px">
          <input id="set-api-key" class="text-input" type="password" placeholder="Встав ключ (AQ.... або AIza...)" value="${esc(currentKey)}">
          <button type="button" class="btn btn-sm" id="btn-toggle-key-vis">👁️</button>
        </div>
        <div class="btn-row">
          <button type="button" class="btn btn-primary btn-sm" style="flex:1" id="btn-save-test-key">Зберегти й перевірити</button>
          <button type="button" class="btn btn-sm" id="btn-clear-key">Очистити</button>
        </div>
        <div id="key-test-status" class="muted" style="margin-top:8px"></div>
      </div>

      <div class="card" style="margin-bottom:12px">
        <label class="muted" style="display:block;margin-bottom:4px">Тема інтерфейсу:</label>
        <select id="set-theme" class="select-input" style="margin-bottom:10px">
          <option value="dark" ${state.theme !== 'light' ? 'selected' : ''}>Темна (мінімал)</option>
          <option value="light" ${state.theme === 'light' ? 'selected' : ''}>Світла (мінімал)</option>
        </select>

        <label class="muted" style="display:block;margin-bottom:4px">Модель AI (Free Tier):</label>
        <select id="set-ai-model" class="select-input" style="margin-bottom:10px">
          <option value="auto" ${state.aiModel === 'auto' ? 'selected' : ''}>Автовибір найкращої Flash-моделі (рекомендовано)</option>
          <option value="gemini-2.5-flash-lite" ${state.aiModel === 'gemini-2.5-flash-lite' ? 'selected' : ''}>gemini-2.5-flash-lite</option>
          <option value="gemini-3.5-flash-lite" ${state.aiModel === 'gemini-3.5-flash-lite' ? 'selected' : ''}>gemini-3.5-flash-lite</option>
          <option value="gemini-2.5-flash" ${state.aiModel === 'gemini-2.5-flash' ? 'selected' : ''}>gemini-2.5-flash</option>
          <option value="gemini-3.8-flash" ${state.aiModel === 'gemini-3.8-flash' ? 'selected' : ''}>gemini-3.8-flash</option>
        </select>

        <label class="muted" style="display:block;margin-bottom:4px">Озвучка турецької:</label>
        <select id="set-tts-engine" class="select-input" style="margin-bottom:10px">
          <option value="native" ${state.ttsEngine === 'native' ? 'selected' : ''}>Голос iPhone (офлайн, миттєво)</option>
          <option value="gemini" ${state.ttsEngine === 'gemini' ? 'selected' : ''}>Gemini 3.8 Flash TTS (студійний, з ключем)</option>
        </select>

        <label class="muted" style="display:block;margin-bottom:4px">Щоденна ціль:</label>
        <select id="set-daily-goal" class="select-input">
          <option value="5" ${state.dailyGoalMin === 5 ? 'selected' : ''}>5 хв на день</option>
          <option value="10" ${state.dailyGoalMin === 10 ? 'selected' : ''}>10 хв на день</option>
          <option value="15" ${state.dailyGoalMin === 15 ? 'selected' : ''}>15 хв на день</option>
        </select>
      </div>

      <div class="card" style="margin-bottom:12px">
        <div style="font-size:14px;font-weight:700;margin-bottom:6px">Нагадування для Календаря iPhone</div>
        <div style="display:flex;gap:8px;align-items:center">
          <input id="set-ics-time" class="text-input" type="time" value="19:30" style="width:auto">
          <button type="button" class="btn btn-sm" style="flex:1" id="btn-download-ics">Додати в Календар (.ics)</button>
        </div>
      </div>

      <div class="card">
        <div style="font-size:14px;font-weight:700;margin-bottom:8px">Резервна копія прогресу (без API-ключа)</div>
        <div class="btn-row">
          <button type="button" class="btn btn-sm" style="flex:1" id="btn-export-json">Експорт JSON</button>
          <label class="btn btn-sm" style="flex:1;cursor:pointer">
            Імпорт JSON
            <input id="input-import-json" type="file" accept="application/json" style="display:none">
          </label>
        </div>
      </div>
    `);
  }

  function downloadIcsReminder(timeStr) {
    const [hh, mm] = (timeStr || '19:30').split(':').map((x) => parseInt(x, 10) || 0);
    const pad = (n) => String(n).padStart(2, '0');
    const now = new Date();
    const dtStart = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}T${pad(hh)}${pad(mm)}00`;
    const ics = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//Turkce LEGO//Alanya PWA//UK',
      'BEGIN:VEVENT',
      `UID:turkce-lego-daily-${Date.now()}@alanya`,
      `DTSTAMP:${dtStart}`,
      `DTSTART:${dtStart}`,
      'DURATION:PT10M',
      'RRULE:FREQ=DAILY',
      'SUMMARY:🇹🇷 Турецька 10 хв — Türkçe LEGO',
      'DESCRIPTION:1 раунд слів або 1 живий діалог Аланії вголос!',
      'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n');

    const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'turkce-lego-reminder.ics';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast('Файл .ics завантажено — відкрий на iPhone!');
  }

  // ===================== MAIN RENDER =====================
  function render() {
    const main = document.getElementById('main-view');
    if (!main) return;

    if (ui.tab === 'today') main.innerHTML = renderToday();
    else if (ui.tab === 'petrov') main.innerHTML = renderPetrov();
    else if (ui.tab === 'dialogue') main.innerHTML = renderDialogue();
    else if (ui.tab === 'drill') main.innerHTML = renderDrill();
    else if (ui.tab === 'vocab') main.innerHTML = renderVocab();
  }

  // ===================== EVENT DELEGATION =====================
  document.addEventListener('click', async (e) => {
    const target = e.target.closest('button, [data-mission-id], [data-open-lesson], [data-open-scenario]');
    if (!target) {
      if (e.target.id === 'modal-overlay') closeModal();
      return;
    }

    if (target.dataset.trChar !== undefined) {
      const kb = target.closest('[data-kb-target]');
      const inputEl = kb ? document.getElementById(kb.dataset.kbTarget) : null;
      insertTrChar(inputEl, target.dataset.trChar);
      Audio.playUiTone('tap');
      return;
    }

    if (target.classList.contains('tab-btn')) {
      Audio.playUiTone('tap');
      switchTab(target.dataset.tab);
      return;
    }

    if (target.id === 'btn-sound-global') {
      state.soundMuted = !state.soundMuted;
      saveState();
      updateTopbar();
      return;
    }
    if (target.id === 'btn-open-settings' || target.id === 'btn-ai-status' || target.id === 'btn-today-ai-setup' || target.id === 'btn-dlg-connect-key') {
      openSettingsModal();
      return;
    }
    if (target.id === 'btn-modal-close') {
      closeModal();
      return;
    }

    // Today tab buttons
    if (target.id === 'btn-today-lesson') {
      openLesson(target.dataset.lessonId);
      return;
    }
    if (target.id === 'btn-today-lego') {
      switchTab('petrov');
      return;
    }
    if (target.id === 'btn-today-dialogue') {
      switchTab('dialogue');
      return;
    }
    if (target.id === 'btn-today-vocab') {
      switchTab('vocab');
      return;
    }
    if (target.dataset.missionId) {
      const id = target.dataset.missionId;
      state.completedMissions[id] = !state.completedMissions[id];
      if (state.completedMissions[id]) {
        Audio.playUiTone('ok');
        bumpActivity(15, 1, 15);
      } else {
        saveState();
      }
      render();
      return;
    }

    // Petrov & LEGO
    if (target.dataset.legoPronoun) {
      ui.lego.pronoun = target.dataset.legoPronoun;
      Audio.playUiTone('tap');
      render();
      return;
    }
    if (target.dataset.legoTense) {
      ui.lego.tense = target.dataset.legoTense;
      Audio.playUiTone('tap');
      render();
      return;
    }
    if (target.dataset.legoPol) {
      ui.lego.polarity = target.dataset.legoPol;
      Audio.playUiTone('tap');
      render();
      return;
    }
    if (target.id === 'btn-lego-random') {
      const verbs = Data.LEGO_VERBS;
      const pros = Data.PRONOUNS;
      const tenses = ['present', 'past', 'future'];
      const pols = ['pos', 'neg', 'q_pos', 'q_neg'];
      ui.lego.verbId = verbs[Math.floor(Math.random() * verbs.length)].id;
      ui.lego.pronoun = pros[Math.floor(Math.random() * pros.length)].key;
      ui.lego.tense = tenses[Math.floor(Math.random() * tenses.length)];
      ui.lego.polarity = pols[Math.floor(Math.random() * pols.length)];
      Audio.playUiTone('tap');
      bumpActivity(10, 1, 5);
      render();
      return;
    }
    if (target.id === 'btn-lego-speak' || target.id === 'btn-spatial-speak') {
      bumpActivity(10, 1, 2);
      speakTr(target.dataset.text, 1.0);
      return;
    }
    if (target.id === 'btn-lego-slow') {
      bumpActivity(10, 1, 2);
      speakTr(target.dataset.text, 0.75);
      return;
    }
    if (target.dataset.spatialIdx !== undefined) {
      ui.lego.spatialIdx = Number(target.dataset.spatialIdx) || 0;
      Audio.playUiTone('tap');
      render();
      return;
    }
    if (target.dataset.spatialCase) {
      ui.lego.spatialCase = target.dataset.spatialCase;
      Audio.playUiTone('tap');
      render();
      return;
    }
    if (target.dataset.openLesson) {
      openLesson(target.dataset.openLesson);
      return;
    }

    // Lesson Runner
    if (ui.lessonRunner) {
      const lr = ui.lessonRunner;
      if (target.id === 'btn-lr-close' || target.id === 'btn-lr-finish') {
        closeLesson();
        return;
      }
      if (target.id === 'btn-lr-try-lego') {
        const preset = lr.lesson.legoPreset;
        if (preset) {
          ui.lego = { ...ui.lego, ...preset };
        }
        closeLesson();
        switchTab('petrov');
        return;
      }
      if (target.id === 'btn-lr-start-drill') {
        lr.stage = 'drill';
        renderLessonOverlay();
        return;
      }
      if (target.id === 'btn-lr-back-theory') {
        lr.stage = 'theory';
        renderLessonOverlay();
        return;
      }
      if (target.dataset.lrOpt && !lr.checked) {
        lr.selectedOption = target.dataset.lrOpt;
        Audio.playUiTone('tap');
        renderLessonOverlay();
        return;
      }
      if (target.dataset.lrAddIdx !== undefined && !lr.checked) {
        const idx = Number(target.dataset.lrAddIdx);
        if (!lr.assembledBlocks.includes(idx)) {
          lr.assembledBlocks.push(idx);
          Audio.playUiTone('tap');
          renderLessonOverlay();
        }
        return;
      }
      if (target.dataset.lrRemovePos !== undefined && !lr.checked) {
        lr.assembledBlocks.splice(Number(target.dataset.lrRemovePos), 1);
        Audio.playUiTone('tap');
        renderLessonOverlay();
        return;
      }
      if (target.dataset.lrTypeMode && !lr.checked) {
        lr.typeUseBlocks = target.dataset.lrTypeMode === 'blocks';
        renderLessonOverlay();
        return;
      }
      if (target.dataset.lrTadd !== undefined && !lr.checked) {
        const idx = Number(target.dataset.lrTadd);
        if (!lr.typeAssembledIdx.includes(idx)) {
          lr.typeAssembledIdx.push(idx);
          Audio.playUiTone('tap');
          renderLessonOverlay();
        }
        return;
      }
      if (target.dataset.lrTremove !== undefined && !lr.checked) {
        lr.typeAssembledIdx.splice(Number(target.dataset.lrTremove), 1);
        Audio.playUiTone('tap');
        renderLessonOverlay();
        return;
      }
      if (target.id === 'btn-lr-hint-word' && !lr.checked) {
        const d = lr.lesson.drills[lr.drillIdx];
        ensureLessonTypePuzzle(lr, d);
        if (lr.typeUseBlocks && lr.typePuzzle) {
          const nextPos = lr.typeAssembledIdx.length;
          const expectedTok = lr.typePuzzle.answerTokens[nextPos];
          if (expectedTok) {
            const foundIdx = lr.typePuzzle.bankTokens.findIndex(
              (tok, idx) => !lr.typeAssembledIdx.includes(idx) && tok.text === expectedTok
            );
            if (foundIdx >= 0) {
              lr.typeAssembledIdx.push(foundIdx);
              Audio.playUiTone('tap');
              renderLessonOverlay();
            }
          }
        } else {
          const ansWords = d.expected.split(/\s+/).filter(Boolean);
          const curWords = (lr.typedInput || '').trim().split(/\s+/).filter(Boolean);
          if (curWords.length < ansWords.length) {
            lr.typedInput = [...curWords, ansWords[curWords.length]].join(' ');
            Audio.playUiTone('tap');
            renderLessonOverlay();
          }
        }
        return;
      }
      if (target.id === 'btn-lr-speak') {
        speakTr(target.dataset.text, 1.0);
        return;
      }
      if (target.id === 'btn-lr-check') {
        const d = lr.lesson.drills[lr.drillIdx];
        let ok = false;
        if (d.type === 'choice') {
          if (!lr.selectedOption) {
            showToast('Обери один з варіантів');
            return;
          }
          ok = lr.selectedOption === d.correct;
        } else if (d.type === 'blocks') {
          const userSentence = lr.assembledBlocks.map((i) => d.blocks[i]).join(' ');
          if (!userSentence) {
            showToast('Збери речення з блоків');
            return;
          }
          ok = Engine.normalizeTurkish(userSentence) === Engine.normalizeTurkish(d.answerBlocks.join(' '));
        } else {
          let val = '';
          if (lr.typeUseBlocks && lr.typePuzzle) {
            val = lr.typeAssembledIdx.map((i) => lr.typePuzzle.bankTokens[i].text).join(' ');
            if (!val) {
              showToast('Збери речення зі слів');
              return;
            }
          } else {
            val = document.getElementById('lr-type-input')?.value || lr.typedInput;
            lr.typedInput = val;
          }
          const cmp = Engine.compareTurkishAnswer(val, d.expected, d.acceptAlts);
          ok = cmp.status === 'exact' || cmp.status === 'diacritics';
        }
        lr.checked = true;
        lr.isCorrect = ok;
        if (ok) {
          lr.score += 1;
          Audio.playUiTone('ok');
        } else {
          Audio.playUiTone('err');
        }
        bumpActivity(25, 1, ok ? 10 : 3);
        renderLessonOverlay();
        return;
      }
      if (target.id === 'btn-lr-next') {
        if (lr.drillIdx + 1 < lr.lesson.drills.length) {
          lr.drillIdx += 1;
          lr.selectedOption = null;
          lr.assembledBlocks = [];
          lr.typedInput = '';
          lr.typePuzzleKey = '';
          lr.typeAssembledIdx = [];
          lr.checked = false;
          renderLessonOverlay();
        } else {
          state.completedLessons[lr.lesson.id] = true;
          bumpActivity(30, 0, 25);
          Audio.playUiTone('fanfare');
          lr.stage = 'done';
          renderLessonOverlay();
        }
        return;
      }
      if (target.id === 'btn-lr-go-dialogue') {
        const scId = target.dataset.scenario;
        closeLesson();
        openScenario(scId);
        return;
      }
    }

    // Dialogue tab
    if (target.dataset.openScenario) {
      openScenario(target.dataset.openScenario);
      return;
    }
    if (target.id === 'btn-dlg-back') {
      if (ui.dialogue.recorder) ui.dialogue.recorder.cancel();
      ui.dialogue.recording = false;
      ui.dialogue.activeScenarioId = null;
      render();
      return;
    }
    if (target.id === 'btn-dlg-speed') {
      state.dialogueSpeed = state.dialogueSpeed < 1 ? 1.0 : 0.75;
      saveState();
      render();
      return;
    }
    if (target.id === 'btn-dlg-reset') {
      openScenario(ui.dialogue.activeScenarioId);
      return;
    }
    if (target.dataset.speakMsg) {
      speakTr(target.dataset.speakMsg, state.dialogueSpeed);
      return;
    }
    if (target.dataset.toggleTr) {
      const id = target.dataset.toggleTr;
      ui.dialogue.openTranslations[id] = !ui.dialogue.openTranslations[id];
      render();
      return;
    }
    if (target.dataset.saveWordTr) {
      addCustomWord(target.dataset.saveWordTr, target.dataset.saveWordUk, target.dataset.saveWordEx || '');
      return;
    }
    if (target.id === 'btn-dlg-toggle-hints') {
      ui.dialogue.showHints = !ui.dialogue.showHints;
      render();
      return;
    }
    if (target.dataset.useHint) {
      const inp = document.getElementById('dlg-text-input');
      if (inp) {
        inp.value = target.dataset.useHint;
        inp.focus();
      }
      return;
    }
    if (target.id === 'btn-dlg-send') {
      const inp = document.getElementById('dlg-text-input');
      const val = inp ? inp.value.trim() : '';
      if (!val) {
        showToast('Напиши фразу або натисни мікрофон');
        return;
      }
      if (inp) inp.value = '';
      processDialogueTurn({ userText: val });
      return;
    }
    if (target.id === 'btn-dlg-mic') {
      if (!getApiKey()) {
        if (Audio.hasSpeechRecognition()) {
          try {
            ui.dialogue.recording = true;
            render();
            const spoken = await Audio.recognizeTurkishOnce();
            ui.dialogue.recording = false;
            if (spoken) processDialogueTurn({ userText: spoken });
            else render();
          } catch (err) {
            ui.dialogue.recording = false;
            showToast(err?.message || 'Мікрофон не розпізнав фразу');
            render();
          }
        } else {
          showToast('Для живого голосу встав безкоштовний ключ у ⚙️ або пиши текстом нижче');
        }
        return;
      }

      if (!ui.dialogue.recording) {
        if (!ui.dialogue.recorder) {
          ui.dialogue.recorder = Audio.createVoiceRecorder(() => {
            document.getElementById('btn-dlg-mic')?.click();
          });
        }
        try {
          await ui.dialogue.recorder.start();
          ui.dialogue.recording = true;
          Audio.stopSpeaking();
          render();
        } catch (err) {
          showToast('Немає доступу до мікрофона: ' + (err?.message || ''));
        }
      } else {
        try {
          const payload = await ui.dialogue.recorder.stop();
          ui.dialogue.recording = false;
          if (!payload) {
            showToast('Запис занадто короткий — спробуй ще раз');
            render();
            return;
          }
          processDialogueTurn({ audioPayload: payload });
        } catch (err) {
          ui.dialogue.recording = false;
          showToast('Помилка запису: ' + (err?.message || ''));
          render();
        }
      }
      return;
    }

    // Drill tab
    if (target.dataset.drillMode) {
      ui.drill.mode = target.dataset.drillMode;
      ui.drill.verdict = null;
      ui.drill.listenRevealed = false;
      ui.drill.spellVerdict = null;
      ui.drill.puzzleKey = '';
      ui.drill.assembledIdx = [];
      Audio.playUiTone('tap');
      render();
      return;
    }
    if (target.dataset.drillInputMode) {
      ui.drill.useBlocks = target.dataset.drillInputMode === 'blocks';
      render();
      return;
    }
    if (target.dataset.drillTadd !== undefined) {
      const idx = Number(target.dataset.drillTadd);
      if (!ui.drill.assembledIdx.includes(idx)) {
        ui.drill.assembledIdx.push(idx);
        Audio.playUiTone('tap');
        render();
      }
      return;
    }
    if (target.dataset.drillTremove !== undefined) {
      ui.drill.assembledIdx.splice(Number(target.dataset.drillTremove), 1);
      Audio.playUiTone('tap');
      render();
      return;
    }
    if (target.id === 'btn-drill-hint-word') {
      const list = getFilteredDrills();
      const cur = list[ui.drill.idx % list.length];
      ensureDrillSentencePuzzle(cur);
      if (ui.drill.useBlocks && ui.drill.sentencePuzzle) {
        const nextPos = ui.drill.assembledIdx.length;
        const expectedTok = ui.drill.sentencePuzzle.answerTokens[nextPos];
        if (expectedTok) {
          const foundIdx = ui.drill.sentencePuzzle.bankTokens.findIndex(
            (tok, idx) => !ui.drill.assembledIdx.includes(idx) && tok.text === expectedTok
          );
          if (foundIdx >= 0) {
            ui.drill.assembledIdx.push(foundIdx);
            Audio.playUiTone('tap');
            render();
          }
        }
      } else {
        const ansWords = cur.tr.split(/\s+/).filter(Boolean);
        const curWords = (ui.drill.input || '').trim().split(/\s+/).filter(Boolean);
        if (curWords.length < ansWords.length) {
          ui.drill.input = [...curWords, ansWords[curWords.length]].join(' ');
          Audio.playUiTone('tap');
          render();
        }
      }
      return;
    }
    if (target.dataset.drillLevel) {
      ui.drill.level = target.dataset.drillLevel;
      ui.drill.idx = 0;
      ui.drill.input = '';
      ui.drill.puzzleKey = '';
      ui.drill.assembledIdx = [];
      ui.drill.verdict = null;
      ui.drill.listenRevealed = false;
      render();
      return;
    }
    if (target.id === 'btn-drill-listen-1x' || target.id === 'btn-drill-play-ans') {
      speakTr(target.dataset.text, 1.0);
      return;
    }
    if (target.id === 'btn-drill-listen-slow') {
      speakTr(target.dataset.text, 0.75);
      return;
    }
    if (target.id === 'btn-drill-reveal') {
      ui.drill.listenRevealed = true;
      render();
      return;
    }
    if (target.id === 'btn-drill-next') {
      const list = getFilteredDrills();
      ui.drill.idx = (ui.drill.idx + 1) % list.length;
      ui.drill.input = '';
      ui.drill.puzzleKey = '';
      ui.drill.assembledIdx = [];
      ui.drill.verdict = null;
      ui.drill.listenRevealed = false;
      render();
      return;
    }
    if (target.id === 'btn-drill-check') {
      const list = getFilteredDrills();
      const cur = list[ui.drill.idx % list.length];
      let userAnswer = '';
      if (ui.drill.useBlocks && ui.drill.sentencePuzzle) {
        userAnswer = ui.drill.assembledIdx
          .map((i) => ui.drill.sentencePuzzle.bankTokens[i].text)
          .join(' ');
      } else {
        userAnswer = document.getElementById('drill-text-input')?.value || ui.drill.input;
        ui.drill.input = userAnswer;
      }

      const cmp = Engine.compareTurkishAnswer(userAnswer, cur.tr, cur.acceptAlts);
      const mapBox = {
        exact: { cls: 'verdict-ok', title: '✓ Супер! Точно!' },
        diacritics: { cls: 'verdict-warn', title: '⚠️ Майже ідеально (турецькі літери)' },
        close: { cls: 'verdict-warn', title: '💡 Дуже близько!' },
        wrong: { cls: 'verdict-err', title: '✗ Є неточності' },
      }[cmp.status];
      ui.drill.verdict = {
        boxClass: mapBox.cls,
        title: mapBox.title,
        message: cmp.hintUk,
      };
      const isGood = cmp.status === 'exact' || cmp.status === 'diacritics';
      Audio.playUiTone(isGood ? 'ok' : 'err');
      bumpActivity(20, 1, isGood ? 10 : 2);
      render();
      return;
    }
    if (target.id === 'btn-drill-mic') {
      const list = getFilteredDrills();
      const cur = list[ui.drill.idx % list.length];

      if (!getApiKey()) {
        if (Audio.hasSpeechRecognition()) {
          try {
            ui.drill.recording = true;
            render();
            const spoken = await Audio.recognizeTurkishOnce();
            ui.drill.recording = false;
            ui.drill.input = spoken;
            const cmp = Engine.compareTurkishAnswer(spoken, cur.tr, cur.acceptAlts);
            ui.drill.verdict = {
              boxClass: cmp.status === 'exact' || cmp.status === 'diacritics' ? 'verdict-ok' : 'verdict-warn',
              title: cmp.status === 'exact' ? '✓ Вимова розпізнана точно!' : '🎙️ Розпізнано мовлення',
              transcript: spoken,
              message: cmp.hintUk,
            };
            bumpActivity(20, 1, 10);
            render();
          } catch (err) {
            ui.drill.recording = false;
            showToast(err?.message || 'Помилка мікрофона');
            render();
          }
        } else {
          showToast('Для перевірки голосу встав безкоштовний AI-ключ у ⚙️ або збирай з блоків');
        }
        return;
      }

      if (!ui.drill.recording) {
        if (!ui.drill.recorder) {
          ui.drill.recorder = Audio.createVoiceRecorder(() => {
            document.getElementById('btn-drill-mic')?.click();
          });
        }
        try {
          await ui.drill.recorder.start();
          ui.drill.recording = true;
          Audio.stopSpeaking();
          render();
        } catch (err) {
          showToast('Немає доступу до мікрофона: ' + (err?.message || ''));
        }
      } else {
        try {
          const payload = await ui.drill.recorder.stop();
          ui.drill.recording = false;
          if (!payload) {
            showToast('Запис занадто короткий');
            render();
            return;
          }
          showToast('Перевіряю твою вимову й граматику…');
          const res = await AI.checkSpokenSentence({
            apiKey: getApiKey(),
            model: state.aiModel,
            targetUk: cur.uk,
            expectedTr: cur.tr,
            audioPayload: payload,
          });
          ui.drill.input = res.transcript_tr;
          ui.drill.verdict = {
            boxClass: res.is_correct ? 'verdict-ok' : 'verdict-warn',
            title: res.is_correct ? '✓ Класно сказано!' : '💡 Можна краще',
            transcript: res.transcript_tr,
            message: res.feedback_uk,
          };
          if (!state.aiVerified) state.aiVerified = true;
          Audio.playUiTone(res.is_correct ? 'ok' : 'err');
          bumpActivity(25, 1, res.is_correct ? 15 : 5);
          render();
        } catch (err) {
          ui.drill.recording = false;
          showToast('Помилка перевірки: ' + (err?.message || ''));
          render();
        }
      }
      return;
    }
    if (target.dataset.spellPick && !ui.drill.spellVerdict) {
      const item = ui.drill.spellPool[ui.drill.spellIdx % ui.drill.spellPool.length];
      const ok = target.dataset.spellPick === item.correctChar;
      ui.drill.spellVerdict = { ok };
      Audio.playUiTone(ok ? 'ok' : 'err');
      bumpActivity(10, 1, ok ? 8 : 2);
      render();
      return;
    }
    if (target.id === 'btn-spell-next') {
      ui.drill.spellIdx = (ui.drill.spellIdx + 1) % ui.drill.spellPool.length;
      ui.drill.spellVerdict = null;
      render();
      return;
    }

    // Vocab Word Arena
    if (target.id === 'btn-arena-mix') {
      Audio.playUiTone('tap');
      startArena('mix');
      return;
    }
    if (target.dataset.arenaStart) {
      Audio.playUiTone('tap');
      startArena(target.dataset.arenaStart);
      return;
    }
    if (target.id === 'btn-arena-exit') {
      stopArenaTimers();
      ui.vocab.game = null;
      render();
      return;
    }
    if (target.id === 'btn-arena-next') {
      advanceArenaStep();
      return;
    }
    if (target.dataset.quizPick !== undefined && ui.vocab.game && !ui.vocab.game.quizChecked) {
      const g = ui.vocab.game;
      const step = g.steps[g.idx];
      const oIdx = Number(target.dataset.quizPick);
      const picked = step.options[oIdx];
      if (!picked) return;

      g.selectedOptionIdx = oIdx;
      g.quizChecked = true;
      g.totalAnswered += 1;

      if (picked.isCorrect) {
        g.correctCount += 1;
        g.combo += 1;
        if (g.combo > g.bestCombo) g.bestCombo = g.combo;
        const gained = 10 + (g.combo >= 3 ? 5 : 0);
        g.roundXp += gained;
        updateSrsFromGame(step.word.id, true);
        bumpActivity(12, 1, gained);
        Audio.playUiTone('ok');
        if (g.mode === 'blitz') {
          setTimeout(() => {
            if (ui.vocab.game === g && !g.finished) advanceArenaStep();
          }, 420);
        }
      } else {
        g.combo = 0;
        updateSrsFromGame(step.word.id, false);
        bumpActivity(10, 1, 0);
        Audio.playUiTone('err');
        // Додаємо повтор цього слова в кінець раунду (один раз за раунд)
        if ((g.mode === 'mix' || g.mode === 'quiz') && !g.retriedIds.has(step.word.id)) {
          g.retriedIds.add(step.word.id);
          g.steps.push(Game.buildQuizQuestion(step.word, getAllVocab(), 'tr_to_uk'));
        }
      }
      render();
      if (g.mode !== 'blitz') {
        speakTr(step.audioText, 1.0);
      }
      return;
    }

    // Match Pairs click handlers
    if ((target.dataset.matchLeft || target.dataset.matchRight) && ui.vocab.game) {
      const g = ui.vocab.game;
      const step = g.steps[g.idx];
      if (!step || step.kind !== 'match') return;

      if (target.dataset.matchLeft) {
        if (g.matchedIds.includes(target.dataset.matchLeft)) return;
        g.matchLeftId = g.matchLeftId === target.dataset.matchLeft ? null : target.dataset.matchLeft;
        Audio.playUiTone('tap');
      }
      if (target.dataset.matchRight) {
        if (g.matchedIds.includes(target.dataset.matchRight)) return;
        g.matchRightId = g.matchRightId === target.dataset.matchRight ? null : target.dataset.matchRight;
        Audio.playUiTone('tap');
      }

      if (g.matchLeftId && g.matchRightId) {
        g.totalAnswered += 1;
        if (g.matchLeftId === g.matchRightId) {
          const matchedId = g.matchLeftId;
          g.matchedIds.push(matchedId);
          g.matchLeftId = null;
          g.matchRightId = null;
          g.correctCount += 1;
          g.combo += 1;
          if (g.combo > g.bestCombo) g.bestCombo = g.combo;
          const gained = 8 + (g.combo >= 3 ? 4 : 0);
          g.roundXp += gained;
          updateSrsFromGame(matchedId, true);
          bumpActivity(8, 1, gained);
          Audio.playUiTone('ok');
          const matchedPair = step.pairs.find((p) => p.id === matchedId);
          if (matchedPair) speakTr(matchedPair.tr.split('/')[0].trim(), 1.0);
        } else {
          const lId = g.matchLeftId;
          const rId = g.matchRightId;
          g.combo = 0;
          g.wrongPair = { leftId: lId, rightId: rId };
          g.matchLeftId = null;
          g.matchRightId = null;
          updateSrsFromGame(lId, false);
          Audio.playUiTone('err');
          render();
          setTimeout(() => {
            if (ui.vocab.game === g) {
              g.wrongPair = null;
              render();
            }
          }, 420);
          return;
        }
      }
      render();
      return;
    }

    // Letter Builder handlers
    if (ui.vocab.game && ui.vocab.game.steps[ui.vocab.game.idx]?.kind === 'builder') {
      const g = ui.vocab.game;
      const step = g.steps[g.idx];

      if (target.dataset.builderAdd !== undefined && !g.builderVerdict) {
        const idx = Number(target.dataset.builderAdd);
        if (!g.builderPicked.includes(idx)) {
          g.builderPicked.push(idx);
          Audio.playUiTone('tap');
          render();
        }
        return;
      }
      if (target.dataset.builderRemove !== undefined && !g.builderVerdict) {
        g.builderPicked.splice(Number(target.dataset.builderRemove), 1);
        Audio.playUiTone('tap');
        render();
        return;
      }
      if (target.id === 'btn-builder-hint' && !g.builderVerdict) {
        const nextPos = g.builderPicked.length;
        const expectedChar = step.targetChars[nextPos];
        if (expectedChar) {
          const foundIdx = step.tiles.findIndex(
            (t, idx) => !g.builderPicked.includes(idx) && t.char === expectedChar
          );
          if (foundIdx >= 0) {
            g.builderPicked.push(foundIdx);
            Audio.playUiTone('tap');
            render();
          }
        }
        return;
      }
      if (target.id === 'btn-builder-check' && !g.builderVerdict) {
        const userWord = g.builderPicked.map((idx) => step.tiles[idx].char).join('');
        const ok = Engine.toTrLower(userWord) === Engine.toTrLower(step.target);
        g.builderVerdict = { ok };
        g.totalAnswered += 1;
        if (ok) {
          g.correctCount += 1;
          g.combo += 1;
          if (g.combo > g.bestCombo) g.bestCombo = g.combo;
          const gained = 14 + (g.combo >= 3 ? 6 : 0);
          g.roundXp += gained;
          updateSrsFromGame(step.word.id, true);
          bumpActivity(15, 1, gained);
          Audio.playUiTone('ok');
        } else {
          g.combo = 0;
          updateSrsFromGame(step.word.id, false);
          bumpActivity(10, 1, 0);
          Audio.playUiTone('err');
          if ((g.mode === 'mix' || g.mode === 'builder') && !g.retriedIds.has(step.word.id)) {
            g.retriedIds.add(step.word.id);
            g.steps.push(Game.buildLetterPuzzle(step.word));
          }
        }
        render();
        speakTr(step.audioText, 1.0);
        return;
      }
    }

    if (target.dataset.vocabCat) {
      ui.vocab.category = target.dataset.vocabCat;
      render();
      return;
    }
    if (target.id === 'btn-vocab-add') {
      openAddWordModal();
      return;
    }
    if (target.id === 'btn-save-custom-word') {
      const tr = document.getElementById('add-word-tr')?.value;
      const uk = document.getElementById('add-word-uk')?.value;
      const ex = document.getElementById('add-word-ex')?.value;
      if (addCustomWord(tr, uk, ex)) {
        closeModal();
        render();
      } else {
        showToast('Введи слово турецькою та переклад українською');
      }
      return;
    }

    // Settings Modal Actions
    if (target.id === 'btn-toggle-key-vis') {
      const inp = document.getElementById('set-api-key');
      if (inp) inp.type = inp.type === 'password' ? 'text' : 'password';
      return;
    }
    if (target.id === 'btn-clear-key') {
      setApiKey('');
      const inp = document.getElementById('set-api-key');
      if (inp) inp.value = '';
      showToast('Ключ видалено з пам’яті пристрою');
      render();
      return;
    }
    if (target.id === 'btn-save-test-key') {
      const val = document.getElementById('set-api-key')?.value || '';
      const statusEl = document.getElementById('key-test-status');
      setApiKey(val);
      if (!val.trim()) {
        if (statusEl) statusEl.textContent = 'Поле ключа порожнє.';
        return;
      }
      if (statusEl) statusEl.textContent = '⏳ Перевіряю з’єднання з Google AI Studio…';
      const check = await AI.testConnection(val.trim(), state.aiModel, (stepText) => {
        if (statusEl) statusEl.textContent = `⏳ ${stepText}`;
      });
      if (check.ok) {
        state.aiVerified = true;
        if (check.modelUsed && state.aiModel !== 'auto' && state.aiModel !== check.modelUsed) {
          state.aiModel = check.modelUsed;
          const sel = document.getElementById('set-ai-model');
          if (sel) sel.value = check.modelUsed;
        }
        saveState();
        updateTopbar();
        Audio.playUiTone('ok');
        const sec = ((check.elapsedMs || 0) / 1000).toFixed(1);
        if (statusEl) {
          statusEl.innerHTML = `<span style="color:var(--emerald)">✓ Працює! Модель <code>${esc(check.modelUsed)}</code> відповіла за ${sec} с: «${esc(check.reply)}»</span>`;
        }
        render();
      } else {
        state.aiVerified = false;
        saveState();
        updateTopbar();
        Audio.playUiTone('err');
        const triedInfo = check.modelUsed ? ` (модель <code>${esc(check.modelUsed)}</code>)` : '';
        const timeoutHint = check.isTimeout
          ? '<div style="margin-top:6px;color:var(--amber)">💡 Запит не вклався у 15 с. Спробуй вимкнути VPN/Private Relay або змінити Wi-Fi/мобільну мережу.</div>'
          : '';
        if (statusEl) {
          statusEl.innerHTML = `<span style="color:var(--coral)">✗ Помилка${triedInfo}: ${esc(check.errorMessage)}</span>${timeoutHint}`;
        }
        render();
      }
      return;
    }
    if (target.id === 'btn-download-ics') {
      const timeVal = document.getElementById('set-ics-time')?.value || '19:30';
      downloadIcsReminder(timeVal);
      return;
    }
    if (target.id === 'btn-export-json') {
      const exportObj = { ...state };
      const blob = new Blob([JSON.stringify(exportObj, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `turkce-lego-backup-${todayKey()}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      showToast('Прогрес експортовано (без API-ключа)');
      return;
    }
  });

  document.addEventListener('change', (e) => {
    const t = e.target;
    if (t.id === 'lego-verb-select') {
      ui.lego.verbId = t.value;
      Audio.playUiTone('tap');
      render();
      return;
    }
    if (t.id === 'set-theme') {
      state.theme = t.value === 'light' ? 'light' : 'dark';
      saveState();
      applyTheme();
      return;
    }
    if (t.id === 'set-ai-model') {
      state.aiModel = t.value;
      saveState();
      return;
    }
    if (t.id === 'set-tts-engine') {
      state.ttsEngine = t.value;
      saveState();
      return;
    }
    if (t.id === 'set-daily-goal') {
      state.dailyGoalMin = Number(t.value) || 10;
      saveState();
      render();
      return;
    }
    if (t.id === 'input-import-json' && t.files && t.files[0]) {
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsed = JSON.parse(String(reader.result || '{}'));
          state = { ...defaultState(), ...parsed };
          saveState();
          applyTheme();
          updateTopbar();
          closeModal();
          render();
          showToast('Прогрес успішно відновлено!');
        } catch (_) {
          showToast('Неправильний формат JSON-файлу');
        }
      };
      reader.readAsText(t.files[0]);
    }
  });

  document.addEventListener('input', (e) => {
    const t = e.target;
    if (t.id === 'vocab-search-input') {
      const pos = t.selectionStart;
      ui.vocab.search = t.value;
      render();
      const el = document.getElementById('vocab-search-input');
      if (el) {
        el.focus();
        try {
          el.setSelectionRange(pos, pos);
        } catch (_) {}
      }
    } else if (t.id === 'drill-text-input') {
      ui.drill.input = t.value;
    } else if (t.id === 'lr-type-input' && ui.lessonRunner) {
      ui.lessonRunner.typedInput = t.value;
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.id === 'dlg-text-input') {
      e.preventDefault();
      document.getElementById('btn-dlg-send')?.click();
    }
  });

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    });
  }

  applyTheme();
  updateTopbar();
  render();
})();
