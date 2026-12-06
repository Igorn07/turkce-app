/**
 * Türkçe LEGO — Безкоштовний клієнт Google AI Studio (v1beta generateContent + автопідбір швидких Flash-моделей)
 * Підтримує ключі авторизації (AQ....) та класичні ключі (AIza...), без CORS-конфліктів у Safari / GitHub Pages.
 */
(function (global) {
  'use strict';

  const BASE_URL = 'https://generativelanguage.googleapis.com/v1beta';
  const INTERACTIONS_URL = `${BASE_URL}/interactions`;
  const DEFAULT_MODEL = 'auto';
  const FALLBACK_MODEL = 'gemini-2.5-flash-lite';
  const TTS_MODEL = 'gemini-3.8-flash-tts';

  const PREFERRED_ORDER = [
    'gemini-2.5-flash-lite',
    'gemini-3.5-flash-lite',
    'gemini-2.0-flash',
    'gemini-2.5-flash',
    'gemini-3.6-flash',
    'gemini-3.8-flash',
    'gemini-flash-latest',
  ];

  const STATIC_FALLBACKS = [
    'gemini-2.5-flash-lite',
    'gemini-3.5-flash-lite',
    'gemini-2.0-flash',
    'gemini-2.5-flash',
    'gemini-3.6-flash',
    'gemini-3.8-flash',
  ];

  const discoveredModelsCache = new Map();

  function extractTextFromGenerateContent(json) {
    if (!json || typeof json !== 'object') return '';
    const parts = json.candidates?.[0]?.content?.parts;
    if (Array.isArray(parts)) {
      const texts = parts
        .filter((p) => p && typeof p.text === 'string')
        .map((p) => p.text);
      if (texts.length) return texts.join('\n').trim();
    }
    return extractTextFromInteraction(json);
  }

  function extractTextFromInteraction(json) {
    if (!json || typeof json !== 'object') return '';

    if (Array.isArray(json.steps)) {
      for (let i = json.steps.length - 1; i >= 0; i--) {
        const step = json.steps[i];
        if (step && step.type === 'model_output' && Array.isArray(step.content)) {
          const texts = step.content
            .filter((item) => item && item.type === 'text' && typeof item.text === 'string')
            .map((item) => item.text);
          if (texts.length) return texts.join('\n').trim();
        }
      }
    }

    if (Array.isArray(json.outputs)) {
      const texts = json.outputs
        .filter((item) => item && item.type === 'text' && typeof item.text === 'string')
        .map((item) => item.text);
      if (texts.length) return texts.join('\n').trim();
    }

    if (typeof json.output_text === 'string') {
      return json.output_text.trim();
    }

    return '';
  }

  function extractAudioBase64FromInteraction(json) {
    if (!json || typeof json !== 'object') return null;

    if (Array.isArray(json.steps)) {
      for (let i = json.steps.length - 1; i >= 0; i--) {
        const step = json.steps[i];
        if (step && step.type === 'model_output' && Array.isArray(step.content)) {
          const audioItem = step.content.find((item) => item && item.type === 'audio' && item.data);
          if (audioItem) {
            return { data: audioItem.data, mimeType: audioItem.mime_type || 'audio/wav' };
          }
        }
      }
    }

    if (Array.isArray(json.outputs)) {
      const audioItem = json.outputs.find((item) => item && item.type === 'audio' && item.data);
      if (audioItem) {
        return { data: audioItem.data, mimeType: audioItem.mime_type || 'audio/wav' };
      }
    }

    if (json.output_audio && json.output_audio.data) {
      return {
        data: json.output_audio.data,
        mimeType: json.output_audio.mime_type || 'audio/wav',
      };
    }

    return null;
  }

  function parseJsonSafe(rawText) {
    if (!rawText) throw new Error('Порожня відповідь від AI');
    let clean = rawText.trim();
    if (clean.startsWith('```')) {
      clean = clean.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
    }
    return JSON.parse(clean);
  }

  async function fetchJsonWithTimeout(url, options, timeoutMs = 35000) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const resp = await fetch(url, { ...options, signal: ctrl.signal });
      const data = await resp.json().catch(() => null);
      if (!resp.ok) {
        const msg =
          (data && data.error && (data.error.message || data.error.status)) ||
          `HTTP ${resp.status}`;
        const err = new Error(msg);
        err.status = resp.status;
        throw err;
      }
      return data;
    } catch (err) {
      if (err && (err.name === 'AbortError' || /aborted/i.test(err.message || ''))) {
        const timeoutErr = new Error('Таймаут з’єднання (сервер Google AI не відповів вчасно)');
        timeoutErr.isTimeout = true;
        throw timeoutErr;
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }

  function isNetworkOrCorsError(err) {
    return Boolean(
      err &&
        !err.isTimeout &&
        (err.name === 'TypeError' || /failed to fetch|load failed|network/i.test(err.message || ''))
    );
  }

  async function postGenerateContent(apiKey, model, payload, timeoutMs = 35000) {
    const cleanKey = (apiKey || '').trim();
    if (!cleanKey) {
      throw new Error('Не задано ключ Google AI Studio.');
    }
    const cleanModel = String(model || '').replace(/^models\//, '');
    const url = `${BASE_URL}/models/${encodeURIComponent(cleanModel)}:generateContent`;
    const bodyStr = JSON.stringify(payload);

    // 1. Спроба через заголовок x-goog-api-key (рекомендовано для ключів AQ. і AIza.)
    try {
      return await fetchJsonWithTimeout(
        url,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': cleanKey,
          },
          body: bodyStr,
        },
        timeoutMs
      );
    } catch (err) {
      if (!isNetworkOrCorsError(err)) throw err;

      // 2. Якщо Safari/Chrome заблокував CORS preflight, повторюємо через ?key= без кастомних заголовків
      return await fetchJsonWithTimeout(
        `${url}?key=${encodeURIComponent(cleanKey)}`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: bodyStr,
        },
        timeoutMs
      );
    }
  }

  async function discoverBestModels(apiKey, onProgress) {
    const cleanKey = (apiKey || '').trim();
    if (!cleanKey) {
      return {
        models: [...STATIC_FALLBACKS],
        discoveredCount: 0,
        discoveryError: '',
        discoveryMs: 0,
      };
    }

    if (discoveredModelsCache.has(cleanKey)) {
      const cached = discoveredModelsCache.get(cleanKey);
      return {
        models: cached,
        discoveredCount: cached.length,
        discoveryError: '',
        discoveryMs: 0,
      };
    }

    if (typeof onProgress === 'function') {
      onProgress('Перевіряю доступність Google AI Studio…');
    }

    const t0 = Date.now();
    const isAuthKey = cleanKey.startsWith('AQ.');
    let data = null;
    let discoveryError = '';

    const tryHeader = () =>
      fetchJsonWithTimeout(
        `${BASE_URL}/models?pageSize=100`,
        {
          method: 'GET',
          headers: { 'x-goog-api-key': cleanKey },
        },
        8000
      );

    const tryQuery = () =>
      fetchJsonWithTimeout(
        `${BASE_URL}/models?key=${encodeURIComponent(cleanKey)}&pageSize=100`,
        { method: 'GET' },
        8000
      );

    try {
      data = await (isAuthKey ? tryHeader() : tryQuery());
    } catch (err1) {
      try {
        data = await (isAuthKey ? tryQuery() : tryHeader());
      } catch (err2) {
        discoveryError = err2?.message || err1?.message || 'Помилка списку моделей';
        data = null;
      }
    }

    const discoveryMs = Date.now() - t0;
    const rawModels = Array.isArray(data?.models) ? data.models : [];
    const usable = rawModels
      .filter((m) => Array.isArray(m.supportedGenerationMethods) && m.supportedGenerationMethods.includes('generateContent'))
      .map((m) => String(m.name || '').replace(/^models\//, ''))
      .filter((name) => name && !/(tts|image|live|embedding|thinking|vision)/i.test(name));

    if (!usable.length) {
      return {
        models: [...STATIC_FALLBACKS],
        discoveredCount: 0,
        discoveryError,
        discoveryMs,
      };
    }

    const ranked = [];
    for (const pref of PREFERRED_ORDER) {
      if (usable.includes(pref) && !ranked.includes(pref)) {
        ranked.push(pref);
      }
    }
    for (const m of usable) {
      if (/^gemini-.*flash/i.test(m) && !ranked.includes(m)) {
        ranked.push(m);
      }
    }
    for (const m of usable) {
      if (!ranked.includes(m)) {
        ranked.push(m);
      }
    }

    discoveredModelsCache.set(cleanKey, ranked);
    return {
      models: ranked,
      discoveredCount: ranked.length,
      discoveryError: '',
      discoveryMs,
    };
  }

  async function requestWithFallback({
    apiKey,
    preferredModel,
    buildBody,
    onProgress,
    timeoutMs = 35000,
    maxTries = 5,
  }) {
    const cleanKey = (apiKey || '').trim();
    const disc = await discoverBestModels(cleanKey, onProgress);
    const candidates = [];

    if (preferredModel && preferredModel !== 'auto') {
      candidates.push(preferredModel);
    }
    for (const m of disc.models) {
      if (!candidates.includes(m)) candidates.push(m);
    }
    for (const m of STATIC_FALLBACKS) {
      if (!candidates.includes(m)) candidates.push(m);
    }

    let lastErr = null;
    let lastTriedModel = candidates[0] || FALLBACK_MODEL;
    const triesLimit = Math.min(candidates.length, maxTries);

    for (let i = 0; i < triesLimit; i++) {
      const model = candidates[i];
      lastTriedModel = model;
      if (typeof onProgress === 'function') {
        onProgress(`Тестую модель ${model}…`);
      }
      try {
        const json = await postGenerateContent(cleanKey, model, buildBody(), timeoutMs);
        return {
          json,
          modelUsed: model,
          discoveredCount: disc.discoveredCount,
          discoveryError: disc.discoveryError,
        };
      } catch (err) {
        lastErr = err;
        const canRetry =
          err &&
          (err.isTimeout ||
            err.status === 404 ||
            err.status === 429 ||
            err.status === 503 ||
            err.status === 400 ||
            /quota|rate|overload|unavailable|not found|not supported|deprecated/i.test(err.message || ''));
        if (!canRetry) {
          err.lastTriedModel = lastTriedModel;
          err.discoveredCount = disc.discoveredCount;
          throw err;
        }
      }
    }

    const finalErr = lastErr || new Error('Жодна модель Gemini не відповіла.');
    finalErr.lastTriedModel = lastTriedModel;
    finalErr.discoveredCount = disc.discoveredCount;
    throw finalErr;
  }

  async function sendDialogueTurn({
    apiKey,
    model,
    scenario,
    history,
    userText,
    audioPayload,
    difficulty = 'A1',
  }) {
    const recentHistory = (history || [])
      .slice(-8)
      .map((m) => `${m.role === 'user' ? 'Ігор' : 'Співрозмовник'}: ${m.textTr}`)
      .join('\n');

    const systemInstruction = [
      scenario.personaPrompt,
      `Рівень учня: ${difficulty} (базовий початківець, вчиться за методом Петрова — порядок слів і афікси).`,
      'Правила відповіді:',
      '1) Якщо передано аудіо, спочатку точно розпізнай турецьку вимову Ігоря і запиши її в user_transcript_tr.',
      '2) Відповідай природно в ролі турецькою (reply_tr) — 1–2 короткі живі речення, без зайвих складних зворотів.',
      '3) У reply_uk дай точний переклад твоєї відповіді українською.',
      '4) У correction_uk м’яко й коротко українською поясни максимум 1–2 помилки в граматиці/афіксах/гармонії голосних (якщо все ок — поверни порожній рядок "").',
      '5) У better_tr дай природніший варіант фрази Ігоря турецькою (або порожній рядок, якщо вже ідеально).',
      '6) У hint_tr та hint_uk дай 1 коротку ідею, що Ігор може відповісти далі.',
      '7) У new_words дай 1–2 корисні слова з твоєї репліки у форматі {tr, uk}.',
    ].join('\n');

    const parts = [];
    const textLines = [];
    if (recentHistory) {
      textLines.push('Контекст діалогу:\n' + recentHistory);
    }
    if (userText && userText.trim()) {
      textLines.push('Повідомлення Ігоря: ' + userText.trim());
    } else if (audioPayload) {
      textLines.push('Прослухай голосове повідомлення Ігоря турецькою, розпізнай його та продовж діалог.');
    }

    parts.push({ text: textLines.join('\n\n') });
    if (audioPayload && audioPayload.base64) {
      parts.push({
        inlineData: {
          mimeType: audioPayload.mimeType || 'audio/mp4',
          data: audioPayload.base64,
        },
      });
    }

    const schema = {
      type: 'OBJECT',
      properties: {
        user_transcript_tr: { type: 'STRING' },
        reply_tr: { type: 'STRING' },
        reply_uk: { type: 'STRING' },
        correction_uk: { type: 'STRING' },
        better_tr: { type: 'STRING' },
        hint_tr: { type: 'STRING' },
        hint_uk: { type: 'STRING' },
        new_words: {
          type: 'ARRAY',
          items: {
            type: 'OBJECT',
            properties: {
              tr: { type: 'STRING' },
              uk: { type: 'STRING' },
            },
            required: ['tr', 'uk'],
          },
        },
      },
      required: [
        'user_transcript_tr',
        'reply_tr',
        'reply_uk',
        'correction_uk',
        'better_tr',
        'hint_tr',
        'hint_uk',
        'new_words',
      ],
    };

    const { json, modelUsed } = await requestWithFallback({
      apiKey,
      preferredModel: model,
      buildBody: () => ({
        systemInstruction: { parts: [{ text: systemInstruction }] },
        contents: [{ role: 'user', parts }],
        generationConfig: {
          maxOutputTokens: 700,
          responseMimeType: 'application/json',
          responseSchema: schema,
        },
      }),
    });

    const parsed = parseJsonSafe(extractTextFromGenerateContent(json));
    return {
      modelUsed,
      user_transcript_tr: parsed.user_transcript_tr || userText || '',
      reply_tr: parsed.reply_tr || 'Anladım, devam edelim!',
      reply_uk: parsed.reply_uk || 'Зрозумів, продовжуймо!',
      correction_uk: parsed.correction_uk || '',
      better_tr: parsed.better_tr || '',
      hint_tr: parsed.hint_tr || '',
      hint_uk: parsed.hint_uk || '',
      new_words: Array.isArray(parsed.new_words) ? parsed.new_words.slice(0, 3) : [],
    };
  }

  async function checkSpokenSentence({
    apiKey,
    model,
    targetUk,
    expectedTr,
    userText,
    audioPayload,
  }) {
    const systemInstruction = [
      'Ти доброзичливий тренер турецької мови для Ігоря (правопис 2019, звертання на «ти»).',
      'Оціни, чи правильно Ігор переклав і сказав фразу турецькою (аудіо чи текст).',
      'Не прискіпуйся до дрібних синонімів, якщо граматика правильна — зараховуй is_correct: true.',
      'У feedback_uk поясни коротко (1–2 речення), що вийшло добре або який афікс варто поправити.',
    ].join('\n');

    const parts = [
      {
        text: [
          `Завдання українською: "${targetUk}"`,
          `Орієнтовний еталон: "${expectedTr}"`,
          userText ? `Відповідь текстом: "${userText}"` : 'Відповідь записана голосом в аудіо нижче.',
        ].join('\n'),
      },
    ];

    if (audioPayload && audioPayload.base64) {
      parts.push({
        inlineData: {
          mimeType: audioPayload.mimeType || 'audio/mp4',
          data: audioPayload.base64,
        },
      });
    }

    const schema = {
      type: 'OBJECT',
      properties: {
        transcript_tr: { type: 'STRING' },
        is_correct: { type: 'BOOLEAN' },
        feedback_uk: { type: 'STRING' },
        corrected_tr: { type: 'STRING' },
      },
      required: ['transcript_tr', 'is_correct', 'feedback_uk', 'corrected_tr'],
    };

    const { json, modelUsed } = await requestWithFallback({
      apiKey,
      preferredModel: model,
      buildBody: () => ({
        systemInstruction: { parts: [{ text: systemInstruction }] },
        contents: [{ role: 'user', parts }],
        generationConfig: {
          maxOutputTokens: 450,
          responseMimeType: 'application/json',
          responseSchema: schema,
        },
      }),
    });

    const parsed = parseJsonSafe(extractTextFromGenerateContent(json));
    return {
      modelUsed,
      transcript_tr: parsed.transcript_tr || userText || '',
      is_correct: Boolean(parsed.is_correct),
      feedback_uk: parsed.feedback_uk || '',
      corrected_tr: parsed.corrected_tr || expectedTr,
    };
  }

  async function synthesizeSpeech(text, apiKey) {
    const cleanText = String(text || '').trim();
    const cleanKey = String(apiKey || '').trim();
    if (!cleanText || !cleanKey) {
      throw new Error('Відсутній текст або API-ключ');
    }

    const payload = {
      model: TTS_MODEL,
      input: [
        {
          type: 'user_input',
          content: [
            {
              type: 'text',
              text: cleanText,
              annotations: [
                {
                  type: 'speech_metadata',
                  style: 'clear, natural native Turkish pronunciation',
                },
              ],
            },
          ],
        },
      ],
      response_format: {
        type: 'audio',
        mime_type: 'audio/wav',
        sample_rate: 24000,
      },
      generation_config: {
        speech_config: [{ voice: 'Kore' }],
      },
    };

    const json = await fetchJsonWithTimeout(
      INTERACTIONS_URL,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': cleanKey,
        },
        body: JSON.stringify(payload),
      },
      20000
    );

    const audioObj = extractAudioBase64FromInteraction(json);
    if (!audioObj || !audioObj.data) {
      throw new Error('Модель не повернула аудіо');
    }

    const binStr = atob(audioObj.data);
    const bytes = new Uint8Array(binStr.length);
    for (let i = 0; i < binStr.length; i++) {
      bytes[i] = binStr.charCodeAt(i);
    }
    const blob = new Blob([bytes], { type: audioObj.mimeType || 'audio/wav' });
    return URL.createObjectURL(blob);
  }

  async function testConnection(apiKey, model, onProgress) {
    const cleanKey = (apiKey || '').trim();
    discoveredModelsCache.delete(cleanKey);
    const t0 = Date.now();
    try {
      const { json, modelUsed, discoveredCount } = await requestWithFallback({
        apiKey: cleanKey,
        preferredModel: model,
        onProgress,
        timeoutMs: 15000,
        maxTries: 3,
        buildBody: () => ({
          contents: [{ role: 'user', parts: [{ text: 'Say strictly one Turkish word: Merhaba' }] }],
          generationConfig: { maxOutputTokens: 30 },
        }),
      });
      const out = extractTextFromGenerateContent(json);
      return {
        ok: true,
        modelUsed,
        reply: out || 'Merhaba',
        elapsedMs: Date.now() - t0,
        discoveredCount: discoveredCount || 0,
        isTimeout: false,
      };
    } catch (err) {
      return {
        ok: false,
        modelUsed: (err && err.lastTriedModel) || model || DEFAULT_MODEL,
        elapsedMs: Date.now() - t0,
        discoveredCount: (err && err.discoveredCount) || 0,
        isTimeout: Boolean(err && err.isTimeout),
        errorMessage: err ? err.message : 'Помилка з’єднання',
      };
    }
  }

  global.TurkishAI = {
    DEFAULT_MODEL,
    FALLBACK_MODEL,
    TTS_MODEL,
    PREFERRED_ORDER,
    discoverBestModels,
    extractTextFromGenerateContent,
    extractTextFromInteraction,
    extractAudioBase64FromInteraction,
    sendDialogueTurn,
    checkSpokenSentence,
    synthesizeSpeech,
    testConnection,
  };
})(window);
