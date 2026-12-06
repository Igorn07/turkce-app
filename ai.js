/**
 * Türkçe LEGO — Безкоштовний клієнт Google AI Studio (Gemini Interactions REST API)
 * Моделі Free Tier: gemini-3.8-flash (основна) + gemini-3.5-flash-lite (резерв) + gemini-3.8-flash-tts (голос)
 */
(function (global) {
  'use strict';

  const ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/interactions';
  const API_REVISION = '2026-05-20';
  const DEFAULT_MODEL = 'gemini-3.8-flash';
  const FALLBACK_MODEL = 'gemini-3.5-flash-lite';
  const TTS_MODEL = 'gemini-3.8-flash-tts';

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

  async function postInteraction(apiKey, payload, timeoutMs = 25000) {
    if (!apiKey || !apiKey.trim()) {
      throw new Error('Не задано ключ Google AI Studio.');
    }
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);

    try {
      const resp = await fetch(ENDPOINT, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey.trim(),
          'Api-Revision': API_REVISION,
        },
        body: JSON.stringify(payload),
        signal: ctrl.signal,
      });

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
    } finally {
      clearTimeout(timer);
    }
  }

  async function requestWithFallback({ apiKey, preferredModel, buildBody }) {
    const primary = preferredModel || DEFAULT_MODEL;
    const secondary = primary === FALLBACK_MODEL ? DEFAULT_MODEL : FALLBACK_MODEL;

    try {
      const json = await postInteraction(apiKey, buildBody(primary));
      return { json, modelUsed: primary };
    } catch (err) {
      const shouldRetry =
        err &&
        (err.status === 429 ||
          err.status === 503 ||
          err.status === 404 ||
          /quota|rate|overload|unavailable|not found/i.test(err.message || ''));

      if (shouldRetry && secondary !== primary) {
        const json = await postInteraction(apiKey, buildBody(secondary));
        return { json, modelUsed: secondary };
      }
      throw err;
    }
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

    const inputItems = [];
    const textLines = [];
    if (recentHistory) {
      textLines.push('Контекст діалогу:\n' + recentHistory);
    }
    if (userText && userText.trim()) {
      textLines.push('Повідомлення Ігоря: ' + userText.trim());
    } else if (audioPayload) {
      textLines.push('Прослухай голосове повідомлення Ігоря турецькою, розпізнай його та продовж діалог.');
    }

    inputItems.push({ type: 'text', text: textLines.join('\n\n') });
    if (audioPayload && audioPayload.base64) {
      inputItems.push({
        type: 'audio',
        data: audioPayload.base64,
        mime_type: audioPayload.mimeType || 'audio/mp4',
      });
    }

    const schema = {
      type: 'object',
      properties: {
        user_transcript_tr: { type: 'string' },
        reply_tr: { type: 'string' },
        reply_uk: { type: 'string' },
        correction_uk: { type: 'string' },
        better_tr: { type: 'string' },
        hint_tr: { type: 'string' },
        hint_uk: { type: 'string' },
        new_words: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              tr: { type: 'string' },
              uk: { type: 'string' },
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
      buildBody: (m) => ({
        model: m,
        system_instruction: systemInstruction,
        input: inputItems,
        generation_config: {
          max_output_tokens: 700,
        },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema,
        },
      }),
    });

    const parsed = parseJsonSafe(extractTextFromInteraction(json));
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

    const inputItems = [
      {
        type: 'text',
        text: [
          `Завдання українською: "${targetUk}"`,
          `Орієнтовний еталон: "${expectedTr}"`,
          userText ? `Відповідь текстом: "${userText}"` : 'Відповідь записана голосом в аудіо нижче.',
        ].join('\n'),
      },
    ];

    if (audioPayload && audioPayload.base64) {
      inputItems.push({
        type: 'audio',
        data: audioPayload.base64,
        mime_type: audioPayload.mimeType || 'audio/mp4',
      });
    }

    const schema = {
      type: 'object',
      properties: {
        transcript_tr: { type: 'string' },
        is_correct: { type: 'boolean' },
        feedback_uk: { type: 'string' },
        corrected_tr: { type: 'string' },
      },
      required: ['transcript_tr', 'is_correct', 'feedback_uk', 'corrected_tr'],
    };

    const { json, modelUsed } = await requestWithFallback({
      apiKey,
      preferredModel: model,
      buildBody: (m) => ({
        model: m,
        system_instruction: systemInstruction,
        input: inputItems,
        generation_config: {
          max_output_tokens: 450,
        },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema,
        },
      }),
    });

    const parsed = parseJsonSafe(extractTextFromInteraction(json));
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
    if (!cleanText || !apiKey) {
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

    const json = await postInteraction(apiKey, payload, 20000);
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

  async function testConnection(apiKey, model) {
    try {
      const { json, modelUsed } = await requestWithFallback({
        apiKey,
        preferredModel: model,
        buildBody: (m) => ({
          model: m,
          input: 'Say strictly one Turkish word: Merhaba',
          generation_config: { max_output_tokens: 30 },
        }),
      });
      const out = extractTextFromInteraction(json);
      return { ok: true, modelUsed, reply: out || 'Merhaba' };
    } catch (err) {
      return {
        ok: false,
        modelUsed: model || DEFAULT_MODEL,
        errorMessage: err ? err.message : 'Помилка з’єднання',
      };
    }
  }

  global.TurkishAI = {
    DEFAULT_MODEL,
    FALLBACK_MODEL,
    TTS_MODEL,
    extractTextFromInteraction,
    extractAudioBase64FromInteraction,
    sendDialogueTurn,
    checkSpokenSentence,
    synthesizeSpeech,
    testConnection,
  };
})(window);
