/**
 * Türkçe LEGO — Головна логіка PWA: 5 вкладок, Петров + LEGO, AI-діалоги, Тренажер, SRS-словник та Налаштування
 */
(function () {
  'use strict';

  const STORAGE_KEY = 'turkce_lego_state_v1';
  const API_KEY_STORAGE = 'turkce_lego_api_key';
  const TR_SPECIAL_CHARS = ['ç', 'ğ', 'ı', 'İ', 'ö', 'ş', 'ü'];
  const LEITNER_DAYS = [0, 1, 3, 7, 14, 30];

  const Data = window.TURKCE_DATA;
  const Engine = window.TurkishEngine;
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
      streak: 0,
      lastActiveDate: '',
      totalPhrases: 0,
      soundMuted: false,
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

  function bumpActivity(secondsAdd = 20, phraseAdd = 0) {
    const today = todayKey();
    if (state.todayDate !== today) {
      state.todayDate = today;
      state.todaySeconds = 0;
      state.todayPhrases = 0;
    }
    state.todaySeconds += secondsAdd;
    if (phraseAdd > 0) {
      state.todayPhrases += phraseAdd;
      state.totalPhrases += phraseAdd;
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
      reviewActive: false,
      reviewQueue: [],
      reviewIdx: 0,
      flipped: false,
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

  function getDueVocab() {
    const now = Date.now();
    return getAllVocab().filter((w) => {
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
      streakEl.textContent = `🔥 ${state.streak || 0}`;
    }
    if (soundBtn) {
      soundBtn.textContent = state.soundMuted ? '🔇' : '🔊';
    }
    Audio.setMuted(state.soundMuted);
  }

  function switchTab(tabName) {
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
            <h2 class="section-title">Привіт, Ігоре! Сьогоднішня ціль</h2>
            <div class="muted">${todayMin} з ${goalMin} хв активної практики</div>
          </div>
          <span class="badge badge-turq">${pct}%</span>
        </div>
        <div class="progress-track"><div class="progress-fill" style="width:${pct}%"></div></div>
        <div class="stats-grid-3">
          <div class="stat-box">
            <div class="stat-val">${state.todayPhrases || 0}</div>
            <div class="stat-lbl">Фраз сьогодні</div>
          </div>
          <div class="stat-box">
            <div class="stat-val">${completedLessonCount}/10</div>
            <div class="stat-lbl">Уроків Петрова</div>
          </div>
          <div class="stat-box">
            <div class="stat-val">${dueCount}</div>
            <div class="stat-lbl">Слів на повтор</div>
          </div>
        </div>
      </section>

      <section class="card">
        <div class="section-head">
          <h3 class="section-title">Швидкий старт</h3>
          <span class="badge badge-amber">Рекомендовано</span>
        </div>
        <div class="muted" style="margin-bottom:10px">
          Наступний крок: <strong>Урок ${nextLesson.num}. ${esc(nextLesson.title)}</strong>
        </div>
        <div class="btn-row">
          <button class="btn btn-primary" style="flex:1" id="btn-today-lesson" data-lesson-id="${esc(nextLesson.id)}">
            🧱 Відкрити урок ${nextLesson.num}
          </button>
          <button class="btn" id="btn-today-lego">⚡ LEGO-схема</button>
        </div>
        <div class="btn-row" style="margin-top:8px">
          <button class="btn" style="flex:1" id="btn-today-dialogue">💬 Діалог Аланія</button>
          <button class="btn" style="flex:1" id="btn-today-vocab">🗂️ Слова (${dueCount})</button>
        </div>
      </section>

      <section class="card">
        <div class="section-head">
          <h3 class="section-title">Безкоштовний AI-співрозмовник</h3>
          <span class="badge ${!hasKey ? 'badge-amber' : state.aiVerified ? 'badge-emerald' : 'badge-amber'}">${!hasKey ? 'Не підключено' : state.aiVerified ? 'Підключено' : 'Не перевірено'}</span>
        </div>
        <p class="muted" style="margin:0 0 10px">
          ${
            !hasKey
              ? 'Додай безкоштовний ключ з Google AI Studio за 1 хвилину, щоб тренувати живе мовлення голосом. Уроки, LEGO, словник і демо-діалоги вже працюють офлайн!'
              : state.aiVerified
                ? `Активна модель <code>${esc(state.aiModel)}</code> (Google AI Studio Free Tier). Можеш говорити голосом у вкладках «Діалоги» та «Тренажер».`
                : 'Ключ збережено, але з’єднання ще не підтверджено. Натисни нижче й перевір ключ.'
          }
        </p>
        <button class="btn ${hasKey && state.aiVerified ? 'btn-ghost' : 'btn-amber'} btn-block" id="btn-today-ai-setup">
          ${!hasKey ? '🔑 Підключити безкоштовний Google AI Studio' : state.aiVerified ? '⚙️ Керувати ключем та голосом TTS' : '🔑 Перевірити ключ Google AI Studio'}
        </button>
      </section>

      <section class="card">
        <div class="section-head">
          <h3 class="section-title">Місії виживання в Аланії</h3>
          <span class="badge badge-emerald">${completedMissionsCount}/${Data.MISSIONS.length}</span>
        </div>
        <p class="muted" style="margin:0 0 10px">Відмічай те, що реально сказав або зробив у житті в Аланії:</p>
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
            <div class="muted">Збирай будь-яке речення й бач гармонію голосних</div>
          </div>
          <button class="btn btn-sm" id="btn-lego-random">🎲 Випадково</button>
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
            <button class="btn btn-primary btn-sm" style="flex:1" id="btn-lego-speak" data-text="${esc(conj.fullPhrase)}">🔊 Озвучити</button>
            <button class="btn btn-sm" id="btn-lego-slow" data-text="${esc(conj.fullPhrase)}">🐢 0.75×</button>
          </div>
        </div>

        <div style="border-top:1px solid var(--border);padding-top:10px;margin-top:8px">
          <div class="section-head" style="margin-bottom:6px">
            <span style="font-size:13.5px;font-weight:800">📍 Міні-конструктор: Де? Куди? Звідки?</span>
            <button class="btn btn-sm" id="btn-spatial-speak" data-text="${esc(spatialRes.text)}">🔊 ${esc(spatialRes.text)}</button>
          </div>
          <div class="chip-row" style="margin-bottom:6px">
            ${Data.SPATIAL_NOUNS.map(
              (n, i) =>
                `<button type="button" class="chip ${i === ui.lego.spatialIdx ? 'active' : ''}" data-spatial-idx="${i}">${esc(n.tr)}</button>`
            ).join('')}
          </div>
          <div class="chip-row" style="margin-bottom:6px">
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
                <div style="font-size:14.5px;font-weight:800">${esc(l.title)}</div>
                <div class="muted" style="font-size:12.5px">${esc(l.subtitle)}</div>
              </div>
              <span class="badge">${esc(l.badge)}</span>
            </div>
          `;
        }).join('')}
      </section>
    `;
  }

  function openLesson(lessonId) {
    const lesson = Data.LESSONS.find((l) => l.id === lessonId);
    if (!lesson) return;
    ui.lessonRunner = {
      lesson,
      stage: 'theory', // 'theory' | 'drill' | 'done'
      drillIdx: 0,
      selectedOption: null,
      assembledBlocks: [],
      typedInput: '',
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

        <div class="card" style="margin-bottom:12px">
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
          <button class="btn btn-block" id="btn-lr-try-lego">🧱 Покрутити в LEGO-конструкторі</button>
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
            Твій результат: <strong>${lr.score} з ${l.drills.length}</strong> правильних відповідей.
          </p>
          <div class="btn-row">
            <button class="btn btn-primary btn-block" id="btn-lr-go-dialogue" data-scenario="${esc(l.scenarioId)}">
              💬 Закріпити в AI-діалозі
            </button>
            <button class="btn btn-block" id="btn-lr-finish">✓ Повернутися до уроків</button>
          </div>
        </div>
      `;
      return;
    }

    // Drill stage
    const d = l.drills[lr.drillIdx];
    const pct = Math.round(((lr.drillIdx + (lr.checked ? 1 : 0)) / l.drills.length) * 100);

    let bodyHtml = '';
    if (d.type === 'choice') {
      bodyHtml = d.options
        .map((opt) => {
          let cls = 'option-btn';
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
      const available = d.blocks.filter((_, idx) => !lr.assembledBlocks.includes(idx));
      bodyHtml = `
        <div class="muted" style="margin-bottom:6px">Твоє речення (натисни на слово, щоб прибрати):</div>
        <div class="assembly-zone">
          ${
            lr.assembledBlocks.length
              ? lr.assembledBlocks
                  .map(
                    (bIdx, pos) =>
                      `<button type="button" class="word-token placed" data-lr-remove-pos="${pos}">${esc(d.blocks[bIdx])}</button>`
                  )
                  .join('')
              : '<span class="muted">Натискай блоки нижче по порядку…</span>'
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
        ${available.length === d.blocks.length ? '' : ''}
      `;
    } else {
      bodyHtml = `
        <input id="lr-type-input" class="text-input" type="text" placeholder="Введи фразу турецькою…" value="${esc(lr.typedInput)}" ${lr.checked ? 'disabled' : ''}>
        ${renderTurkishKeyboard('lr-type-input')}
      `;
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
              <button type="button" class="btn btn-sm" id="btn-lr-speak" data-text="${esc(correctDisplay)}">🔊 Послухати</button>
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
              <h2 class="section-title">Живі діалоги «Вулиці Аланії»</h2>
              <div class="muted">Обери життєву ситуацію та говори вголос або пиши</div>
            </div>
            <span class="badge ${!hasKey ? 'badge-amber' : state.aiVerified ? 'badge-emerald' : 'badge-amber'}">${!hasKey ? 'Демо-режим' : state.aiVerified ? 'Gemini AI' : 'Не перевірено'}</span>
          </div>
          ${
            !hasKey
              ? `<button class="btn btn-amber btn-sm btn-block" id="btn-dlg-connect-key">🔑 Підключити безкоштовний AI-ключ (або спробувати демо нижче)</button>`
              : state.aiVerified
                ? `<div class="muted">Модель <code>${esc(state.aiModel)}</code> готова слухати твій голос і м’яко підправляти граматику.</div>`
                : `<button class="btn btn-amber btn-sm btn-block" id="btn-dlg-connect-key">⚠️ Ключ збережено, але ще не перевірено — натисни для тесту</button>`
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
              <div style="font-size:14.5px;font-weight:800">${esc(s.title)}</div>
              <div class="muted" style="font-size:12px">${esc(s.trTitle)}</div>
            </div>`
          ).join('')}
        </div>
      `;
    }

    const sc = Data.SCENARIOS.find((s) => s.id === ui.dialogue.activeScenarioId) || Data.SCENARIOS[0];
    const hintList = ui.dialogue.lastHint
      ? [ui.dialogue.lastHint]
      : sc.starterHints;

    return `
      <div class="section-head" style="margin-bottom:4px">
        <button class="btn btn-sm" id="btn-dlg-back">← Сценарії</button>
        <div style="display:flex;gap:6px">
          <button class="btn btn-sm" id="btn-dlg-speed">${state.dialogueSpeed < 1 ? '🐢 0.75×' : '⚡ 1.0×'}</button>
          <button class="btn btn-sm" id="btn-dlg-reset">🔄</button>
        </div>
      </div>

      <section class="card" style="padding:10px 12px">
        <div style="font-size:14.5px;font-weight:800">${sc.icon} ${esc(sc.title)} <span class="badge">${hasKey ? 'AI Live' : 'Демо'}</span></div>
        <div class="muted" style="font-size:12.5px">🎯 ${esc(sc.goalUk)}</div>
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
                  <button type="button" class="btn btn-sm" data-speak-msg="${esc(m.textTr)}">🔊 Слухати</button>
                  <button type="button" class="btn btn-sm" data-toggle-tr="${esc(m.id)}">🇺🇦 ${trOpen ? 'Сховати' : 'Переклад'}</button>
                </div>
                ${trOpen ? `<div class="msg-uk">${esc(m.textUk)}</div>` : ''}
                ${
                  m.correctionUk || m.betterTr
                    ? `
                  <div class="msg-correction">
                    ${m.correctionUk ? `<div>💡 <strong>Розбір:</strong> ${esc(m.correctionUk)}</div>` : ''}
                    ${m.betterTr ? `<div style="margin-top:4px">✨ Краще сказати: <strong>«${esc(m.betterTr)}»</strong></div>` : ''}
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
        ${ui.dialogue.sending ? `<div class="msg msg-ai"><span class="muted">⏳ Співрозмовник слухає й готує відповідь…</span></div>` : ''}
      </div>

      <section class="card" style="padding:10px 12px">
        <button type="button" class="btn btn-sm btn-ghost btn-block" id="btn-dlg-toggle-hints" style="justify-content:space-between">
          <span>💡 Підказка, що можна відповісти</span>
          <span>${ui.dialogue.showHints ? '▲' : '▼'}</span>
        </button>
        ${
          ui.dialogue.showHints
            ? `
          <div style="display:flex;flex-direction:column;gap:7px;margin-top:8px">
            ${hintList
              .map(
                (h) => `
              <div style="background:var(--surface-2);border:1px solid var(--border);border-radius:10px;padding:8px 10px">
                <div style="font-weight:700;font-size:13.5px">${esc(h.tr)}</div>
                <div class="muted" style="font-size:12px">${esc(h.uk)}</div>
                <div class="btn-row" style="margin-top:6px">
                  <button type="button" class="btn btn-sm" data-use-hint="${esc(h.tr)}">Вставити</button>
                  <button type="button" class="btn btn-sm" data-speak-msg="${esc(h.tr)}">🔊</button>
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
      // Offline scripted fallback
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
            'Демо-режим офлайн: щоб AI слухав твій голос і розбирав помилки, встав безкоштовний ключ Google AI Studio в ⚙️.',
          betterTr: '',
          newWords: [],
        });
        ui.dialogue.lastHint = { tr: turn.hint_tr, uk: turn.hint_uk };
        ui.dialogue.sending = false;
        bumpActivity(30, 1);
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
      bumpActivity(40, 1);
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

  function renderDrill() {
    if (!ui.drill.spellPool.length) {
      ui.drill.spellPool = buildSpellPool();
    }

    const drills = getFilteredDrills();
    const curDrill = drills[ui.drill.idx % drills.length] || Data.SPEAKING_DRILLS[0];

    return `
      <div class="chip-row">
        ${[
          ['translate', '🗣️ Переклад вголос'],
          ['listen', '👂 На слух'],
          ['spell', '✍️ Правопис літер'],
        ]
          .map(
            ([k, lbl]) =>
              `<button type="button" class="chip ${ui.drill.mode === k ? 'active' : ''}" data-drill-mode="${k}">${lbl}</button>`
          )
          .join('')}
      </div>

      ${
        ui.drill.mode === 'spell'
          ? renderSpellDrill()
          : `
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
            <div class="muted">Скажи або напиши турецькою:</div>
            <h2 style="margin:6px 0 12px;font-size:20px">${esc(curDrill.uk)}</h2>
            <button type="button" class="mic-btn ${ui.drill.recording ? 'recording' : ''}" id="btn-drill-mic" style="margin-bottom:8px">
              ${ui.drill.recording ? '⏹️ Зупинити і перевірити голос' : '🎙️ Проговорити турецькою'}
            </button>`
              : `
            <div class="muted">Послухай фразу й напиши, що почув (або перевір себе):</div>
            <div class="btn-row" style="margin:10px 0">
              <button type="button" class="btn btn-primary" style="flex:1" id="btn-drill-listen-1x" data-text="${esc(curDrill.tr)}">🔊 Слухати (1.0×)</button>
              <button type="button" class="btn" id="btn-drill-listen-slow" data-text="${esc(curDrill.tr)}">🐢 0.75×</button>
            </div>
            ${
              ui.drill.listenRevealed
                ? `<div class="rule-box" style="margin-bottom:10px"><strong>${esc(curDrill.tr)}</strong><br><span class="muted">${esc(curDrill.uk)}</span></div>`
                : `<button type="button" class="btn btn-sm btn-ghost" id="btn-drill-reveal" style="margin-bottom:8px">👁️ Показати підказку</button>`
            }`
          }

          <input id="drill-text-input" class="text-input" type="text" placeholder="Введи фразу турецькою…" value="${esc(ui.drill.input)}">
          ${renderTurkishKeyboard('drill-text-input')}

          <div class="btn-row" style="margin-top:8px">
            <button type="button" class="btn btn-primary" style="flex:1" id="btn-drill-check">Перевірити</button>
            <button type="button" class="btn" id="btn-drill-play-ans" data-text="${esc(curDrill.tr)}">🔊 Зразок</button>
            <button type="button" class="btn" id="btn-drill-next">Далі →</button>
          </div>

          ${
            ui.drill.verdict
              ? `
            <div class="verdict-box ${ui.drill.verdict.boxClass}">
              <div><strong>${esc(ui.drill.verdict.title)}</strong></div>
              ${ui.drill.verdict.transcript ? `<div style="margin-top:4px">Розпізнано: <em>«${esc(ui.drill.verdict.transcript)}»</em></div>` : ''}
              <div style="margin-top:4px">${esc(ui.drill.verdict.message)}</div>
              <div style="margin-top:6px;padding-top:6px;border-top:1px solid rgba(255,255,255,0.14);font-size:12.5px">
                Еталон: <strong>${esc(curDrill.tr)}</strong><br>
                Дослівно: ${esc(curDrill.literalUk)}<br>
                Граматика: ${esc(curDrill.grammarNoteUk)}
              </div>
            </div>`
              : ''
          }
        </section>
      `
      }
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
        <div style="font-size:15px;color:#99F6E4;font-weight:700;margin-bottom:14px">${esc(item.uk)}</div>

        <div class="btn-row" style="justify-content:center">
          ${item.choices
            .map(
              (c) =>
                `<button type="button" class="btn" style="min-width:86px;font-size:20px" data-spell-pick="${esc(c)}">${esc(c)}</button>`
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
              <button type="button" class="btn btn-sm" data-speak-msg="${esc(item.word)}">🔊 Послухати</button>
              <button type="button" class="btn btn-primary btn-sm" id="btn-spell-next">Наступне слово →</button>
            </div>
          </div>`
            : ''
        }
      </section>
    `;
  }

  // ===================== TAB 5: СЛОВНИК =====================
  function renderVocab() {
    const all = getAllVocab();
    const due = getDueVocab();

    if (ui.vocab.reviewActive) {
      const item = ui.vocab.reviewQueue[ui.vocab.reviewIdx];
      if (!item) {
        ui.vocab.reviewActive = false;
        return renderVocab();
      }
      return `
        <div class="section-head">
          <button type="button" class="btn btn-sm" id="btn-srs-exit">← До словника</button>
          <span class="badge badge-turq">Картка ${ui.vocab.reviewIdx + 1} з ${ui.vocab.reviewQueue.length}</span>
        </div>

        <div class="flashcard" id="flashcard-box">
          <span class="badge">${esc(item.cat)}</span>
          <div class="flashcard-tr">${esc(item.tr)}</div>
          ${
            ui.vocab.flipped
              ? `
            <div class="flashcard-uk">${esc(item.uk)}</div>
            ${item.exTr ? `<div class="muted" style="font-size:13px">${esc(item.exTr)}<br>${esc(item.exUk || '')}</div>` : ''}
            `
              : `<div class="muted">Натисни на картку, щоб побачити переклад</div>`
          }
        </div>

        <div class="btn-row" style="margin-top:10px">
          <button type="button" class="btn btn-sm" style="flex:1" data-speak-msg="${esc(item.tr)}">🔊 Слово</button>
          ${item.exTr ? `<button type="button" class="btn btn-sm" style="flex:1" data-speak-msg="${esc(item.exTr)}">🔊 Приклад</button>` : ''}
        </div>

        <div class="btn-row" style="margin-top:10px">
          <button type="button" class="btn" style="flex:1;border-color:var(--coral)" data-srs-grade="again">Не знаю</button>
          <button type="button" class="btn" style="flex:1;border-color:var(--amber)" data-srs-grade="hard">Сумніваюсь</button>
          <button type="button" class="btn btn-primary" style="flex:1" data-srs-grade="good">Знаю ✓</button>
        </div>
      `;
    }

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
            <h2 class="section-title">Повторення слів (SRS)</h2>
            <div class="muted">На сьогодні до повторення: <strong>${due.length}</strong> із ${all.length}</div>
          </div>
          <button type="button" class="btn btn-sm" id="btn-vocab-add">+ Своє</button>
        </div>
        <button type="button" class="btn btn-primary btn-block" id="btn-srs-start" ${due.length ? '' : 'disabled'}>
          ${due.length ? `🃏 Повторити зараз (${Math.min(10, due.length)} слів)` : '✓ Усі слова на сьогодні повторено!'}
        </button>
      </section>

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
                        <div style="font-size:15px;font-weight:800">${esc(w.tr)} <span class="badge" style="margin-left:4px">📦${box}</span></div>
                        <div style="font-size:13.5px;color:#5EEAD4">${esc(w.uk)}</div>
                        ${w.exTr ? `<div class="muted" style="font-size:12px">${esc(w.exTr)}</div>` : ''}
                      </div>
                      <button type="button" class="icon-btn" data-speak-msg="${esc(w.tr)}" title="Озвучити">🔊</button>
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
        <h3 class="section-title">⚙️ Налаштування та Google AI</h3>
        <button type="button" class="btn btn-sm" id="btn-modal-close">✕</button>
      </div>

      <div class="card" style="margin-bottom:12px">
        <div style="font-size:14px;font-weight:800;margin-bottom:6px">🔑 Безкоштовний ключ Google AI Studio</div>
        <p class="muted" style="margin:0 0 8px">
          1. Відкрий <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener" style="color:#5EEAD4">aistudio.google.com/apikey</a> → <strong>Create API key</strong> (безкоштовно, без картки).<br>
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
        <label class="muted" style="display:block;margin-bottom:4px">Модель AI (Free Tier):</label>
        <select id="set-ai-model" class="select-input" style="margin-bottom:10px">
          <option value="auto" ${state.aiModel === 'auto' ? 'selected' : ''}>Автовибір найкращої Flash-моделі (рекомендовано)</option>
          <option value="gemini-2.5-flash" ${state.aiModel === 'gemini-2.5-flash' ? 'selected' : ''}>gemini-2.5-flash</option>
          <option value="gemini-2.5-flash-lite" ${state.aiModel === 'gemini-2.5-flash-lite' ? 'selected' : ''}>gemini-2.5-flash-lite</option>
          <option value="gemini-3.5-flash-lite" ${state.aiModel === 'gemini-3.5-flash-lite' ? 'selected' : ''}>gemini-3.5-flash-lite</option>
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
        <div style="font-size:14px;font-weight:800;margin-bottom:6px">📅 Нагадування для Календаря iPhone</div>
        <div style="display:flex;gap:8px;align-items:center">
          <input id="set-ics-time" class="text-input" type="time" value="19:30" style="width:auto">
          <button type="button" class="btn btn-sm" style="flex:1" id="btn-download-ics">Додати в Календар (.ics)</button>
        </div>
      </div>

      <div class="card">
        <div style="font-size:14px;font-weight:800;margin-bottom:8px">💾 Резервна копія прогресу (без API-ключа)</div>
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
      'DESCRIPTION:1 урок Петрова або 1 живий діалог Аланії вголос!',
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
    const target = e.target.closest('button, [data-mission-id], [data-open-lesson], [data-open-scenario], #flashcard-box');
    if (!target) {
      if (e.target.id === 'modal-overlay') closeModal();
      return;
    }

    // Special keyboard key click
    if (target.dataset.trChar !== undefined) {
      const kb = target.closest('[data-kb-target]');
      const inputEl = kb ? document.getElementById(kb.dataset.kbTarget) : null;
      insertTrChar(inputEl, target.dataset.trChar);
      Audio.playUiTone('tap');
      return;
    }

    // Bottom tabs
    if (target.classList.contains('tab-btn')) {
      Audio.playUiTone('tap');
      switchTab(target.dataset.tab);
      return;
    }

    // Topbar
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
        bumpActivity(15, 1);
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
      bumpActivity(10, 1);
      render();
      return;
    }
    if (target.id === 'btn-lego-speak' || target.id === 'btn-spatial-speak') {
      bumpActivity(10, 1);
      speakTr(target.dataset.text, 1.0);
      return;
    }
    if (target.id === 'btn-lego-slow') {
      bumpActivity(10, 1);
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
          const val = document.getElementById('lr-type-input')?.value || lr.typedInput;
          lr.typedInput = val;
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
        bumpActivity(25, 1);
        renderLessonOverlay();
        return;
      }
      if (target.id === 'btn-lr-next') {
        if (lr.drillIdx + 1 < lr.lesson.drills.length) {
          lr.drillIdx += 1;
          lr.selectedOption = null;
          lr.assembledBlocks = [];
          lr.typedInput = '';
          lr.checked = false;
          renderLessonOverlay();
        } else {
          state.completedLessons[lr.lesson.id] = true;
          saveState();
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
      Audio.playUiTone('tap');
      render();
      return;
    }
    if (target.dataset.drillLevel) {
      ui.drill.level = target.dataset.drillLevel;
      ui.drill.idx = 0;
      ui.drill.input = '';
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
      ui.drill.verdict = null;
      ui.drill.listenRevealed = false;
      render();
      return;
    }
    if (target.id === 'btn-drill-check') {
      const list = getFilteredDrills();
      const cur = list[ui.drill.idx % list.length];
      const inpVal = document.getElementById('drill-text-input')?.value || ui.drill.input;
      ui.drill.input = inpVal;
      const cmp = Engine.compareTurkishAnswer(inpVal, cur.tr, cur.acceptAlts);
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
      Audio.playUiTone(cmp.status === 'exact' || cmp.status === 'diacritics' ? 'ok' : 'err');
      bumpActivity(20, 1);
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
            bumpActivity(20, 1);
            render();
          } catch (err) {
            ui.drill.recording = false;
            showToast(err?.message || 'Помилка мікрофона');
            render();
          }
        } else {
          showToast('Для перевірки голосу встав безкоштовний AI-ключ у ⚙️ або вводь текст');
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
          if (!state.aiVerified) {
            state.aiVerified = true;
          }
          Audio.playUiTone(res.is_correct ? 'ok' : 'err');
          bumpActivity(25, 1);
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
      bumpActivity(10, 1);
      render();
      return;
    }
    if (target.id === 'btn-spell-next') {
      ui.drill.spellIdx = (ui.drill.spellIdx + 1) % ui.drill.spellPool.length;
      ui.drill.spellVerdict = null;
      render();
      return;
    }

    // Vocab tab
    if (target.id === 'btn-srs-start') {
      const due = getDueVocab().slice(0, 10);
      if (!due.length) return;
      ui.vocab.reviewQueue = due;
      ui.vocab.reviewIdx = 0;
      ui.vocab.flipped = false;
      ui.vocab.reviewActive = true;
      render();
      speakTr(due[0].tr, 1.0);
      return;
    }
    if (target.id === 'btn-srs-exit') {
      ui.vocab.reviewActive = false;
      render();
      return;
    }
    if (target.id === 'flashcard-box') {
      ui.vocab.flipped = !ui.vocab.flipped;
      Audio.playUiTone('tap');
      render();
      return;
    }
    if (target.dataset.srsGrade) {
      const item = ui.vocab.reviewQueue[ui.vocab.reviewIdx];
      if (item) {
        const curBox = state.srs[item.id]?.box || 1;
        let nextBox = curBox;
        if (target.dataset.srsGrade === 'again') nextBox = 1;
        else if (target.dataset.srsGrade === 'hard') nextBox = Math.max(1, curBox);
        else nextBox = Math.min(5, curBox + 1);

        const days = LEITNER_DAYS[nextBox] || 1;
        const nextReview =
          target.dataset.srsGrade === 'again'
            ? Date.now() + 60 * 1000
            : Date.now() + days * 24 * 60 * 60 * 1000;
        state.srs[item.id] = { box: nextBox, nextReview };
        bumpActivity(12, 1);
      }

      if (ui.vocab.reviewIdx + 1 < ui.vocab.reviewQueue.length) {
        ui.vocab.reviewIdx += 1;
        ui.vocab.flipped = false;
        render();
        speakTr(ui.vocab.reviewQueue[ui.vocab.reviewIdx].tr, 1.0);
      } else {
        ui.vocab.reviewActive = false;
        Audio.playUiTone('fanfare');
        showToast('Сесію повторення завершено!');
        render();
      }
      return;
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
          statusEl.innerHTML = `<span style="color:#6EE7B7">✓ Працює! Модель <code>${esc(check.modelUsed)}</code> відповіла за ${sec} с: «${esc(check.reply)}»</span>`;
        }
        render();
      } else {
        state.aiVerified = false;
        saveState();
        updateTopbar();
        Audio.playUiTone('err');
        const triedInfo = check.modelUsed ? ` (перевірялась модель <code>${esc(check.modelUsed)}</code>)` : '';
        const timeoutHint = check.isTimeout
          ? '<div style="margin-top:6px;color:#FDE68A">💡 Запит не вклався у 15 с. Спробуй вимкнути VPN/Private Relay або переключитися між Wi-Fi та мобільним інтернетом, і натисни перевірку ще раз.</div>'
          : '';
        if (statusEl) {
          statusEl.innerHTML = `<span style="color:#FDA4AF">✗ Помилка${triedInfo}: ${esc(check.errorMessage)}</span>${timeoutHint}`;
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

  // Register Service Worker for offline PWA support
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    });
  }

  // Initial boot
  updateTopbar();
  render();
})();
