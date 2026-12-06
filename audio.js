/**
 * Türkçe LEGO — Озвучка турецької (iOS Safari SpeechSynthesis + Gemini 3.8 Flash TTS) та запис мікрофона
 */
(function (global) {
  'use strict';

  const ttsCache = new Map();
  const MAX_TTS_CACHE = 40;
  let currentAudioEl = null;
  let audioCtx = null;
  let muted = false;

  function setMuted(val) {
    muted = Boolean(val);
    if (muted) stopSpeaking();
  }

  function isMuted() {
    return muted;
  }

  function getAudioContext() {
    if (!audioCtx) {
      const Ctx = global.AudioContext || global.webkitAudioContext;
      if (Ctx) audioCtx = new Ctx();
    }
    if (audioCtx && audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  }

  function playUiTone(type) {
    if (muted) return;
    try {
      const ctx = getAudioContext();
      if (!ctx) return;
      const now = ctx.currentTime;

      const beep = (freq, startOffset, dur, gainVal = 0.05, wave = 'sine') => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = wave;
        osc.frequency.setValueAtTime(freq, now + startOffset);
        gain.gain.setValueAtTime(0.0001, now + startOffset);
        gain.gain.exponentialRampToValueAtTime(gainVal, now + startOffset + 0.012);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + startOffset + dur);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + startOffset);
        osc.stop(now + startOffset + dur + 0.02);
      };

      if (type === 'tap') {
        beep(520, 0, 0.045, 0.03, 'triangle');
      } else if (type === 'ok') {
        beep(587.33, 0, 0.09, 0.05, 'sine');
        beep(880, 0.075, 0.14, 0.06, 'sine');
      } else if (type === 'err') {
        beep(240, 0, 0.14, 0.05, 'sawtooth');
        beep(190, 0.09, 0.16, 0.04, 'sawtooth');
      } else if (type === 'fanfare') {
        beep(523.25, 0, 0.1, 0.055, 'triangle');
        beep(659.25, 0.09, 0.1, 0.055, 'triangle');
        beep(783.99, 0.18, 0.12, 0.06, 'triangle');
        beep(1046.5, 0.28, 0.24, 0.065, 'triangle');
      }
    } catch (_) {
      // Ignore Web Audio errors on restricted devices
    }
  }

  function stopSpeaking() {
    try {
      if (currentAudioEl) {
        currentAudioEl.pause();
        currentAudioEl.currentTime = 0;
        currentAudioEl = null;
      }
    } catch (_) {}

    try {
      if (global.speechSynthesis) {
        global.speechSynthesis.cancel();
      }
    } catch (_) {}
  }

  function findBestTurkishVoice() {
    if (!global.speechSynthesis) return null;
    const voices = global.speechSynthesis.getVoices() || [];
    const trVoices = voices.filter((v) => v.lang && v.lang.toLowerCase().startsWith('tr'));
    if (!trVoices.length) return null;

    const preferred =
      trVoices.find((v) => /yelda/i.test(v.name) && v.localService) ||
      trVoices.find((v) => /yelda/i.test(v.name)) ||
      trVoices.find((v) => v.localService) ||
      trVoices[0];
    return preferred;
  }

  function speakNative(text, rate = 1.0) {
    return new Promise((resolve) => {
      if (!global.speechSynthesis || !text) {
        resolve(false);
        return;
      }
      try {
        global.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(text);
        utter.lang = 'tr-TR';
        utter.rate = Math.max(0.55, Math.min(1.25, Number(rate) || 1.0));
        const voice = findBestTurkishVoice();
        if (voice) utter.voice = voice;

        let settled = false;
        const done = (ok) => {
          if (!settled) {
            settled = true;
            resolve(ok);
          }
        };
        utter.onend = () => done(true);
        utter.onerror = () => done(false);
        setTimeout(() => done(true), Math.min(15000, Math.max(3000, text.length * 140)));

        global.speechSynthesis.speak(utter);
      } catch (_) {
        resolve(false);
      }
    });
  }

  function playAudioUrl(url, rate = 1.0) {
    return new Promise((resolve, reject) => {
      const audio = new Audio(url);
      audio.playbackRate = Math.max(0.65, Math.min(1.25, Number(rate) || 1.0));
      currentAudioEl = audio;
      audio.onended = () => {
        if (currentAudioEl === audio) currentAudioEl = null;
        resolve(true);
      };
      audio.onerror = () => {
        if (currentAudioEl === audio) currentAudioEl = null;
        reject(new Error('Audio playback failed'));
      };
      const p = audio.play();
      if (p && typeof p.catch === 'function') {
        p.catch(reject);
      }
    });
  }

  async function speak(text, opts = {}) {
    const clean = String(text || '').trim();
    if (!clean) return false;
    if (muted && !opts.force) return false;

    const rate = opts.rate || 1.0;
    const useGeminiTts = Boolean(opts.useGeminiTts && opts.apiKey && global.TurkishAI);

    stopSpeaking();

    if (useGeminiTts) {
      try {
        let url = ttsCache.get(clean);
        if (!url) {
          url = await global.TurkishAI.synthesizeSpeech(clean, opts.apiKey);
          if (ttsCache.size >= MAX_TTS_CACHE) {
            const oldestKey = ttsCache.keys().next().value;
            const oldestUrl = ttsCache.get(oldestKey);
            ttsCache.delete(oldestKey);
            if (oldestUrl) URL.revokeObjectURL(oldestUrl);
          }
          ttsCache.set(clean, url);
        }
        await playAudioUrl(url, rate);
        return true;
      } catch (_) {
        // Fallback smoothly to native iOS Turkish TTS
      }
    }

    return speakNative(clean, rate);
  }

  // Trigger voice loading early on iOS/Chrome
  if (global.speechSynthesis && typeof global.speechSynthesis.getVoices === 'function') {
    global.speechSynthesis.getVoices();
    if ('onvoiceschanged' in global.speechSynthesis) {
      global.speechSynthesis.onvoiceschanged = () => {
        global.speechSynthesis.getVoices();
      };
    }
  }

  function pickRecorderMimeType() {
    if (typeof global.MediaRecorder === 'undefined') return '';
    const candidates = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm', 'audio/ogg'];
    for (const mime of candidates) {
      try {
        if (typeof global.MediaRecorder.isTypeSupported === 'function' && global.MediaRecorder.isTypeSupported(mime)) {
          return mime;
        }
      } catch (_) {}
    }
    return '';
  }

  function blobToBase64(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        const res = String(reader.result || '');
        const idx = res.indexOf(',');
        resolve(idx >= 0 ? res.slice(idx + 1) : res);
      };
      reader.onerror = () => reject(new Error('Не вдалося прочитати аудіо'));
      reader.readAsDataURL(blob);
    });
  }

  function createVoiceRecorder(onAutoStop) {
    let mediaRecorder = null;
    let stream = null;
    let chunks = [];
    let startTime = 0;
    let safetyTimer = null;
    let activeMime = '';

    function isSupported() {
      return Boolean(
        global.navigator &&
          global.navigator.mediaDevices &&
          global.navigator.mediaDevices.getUserMedia &&
          typeof global.MediaRecorder !== 'undefined'
      );
    }

    async function start() {
      if (!isSupported()) {
        throw new Error('Браузер не підтримує запис мікрофона.');
      }
      stream = await global.navigator.mediaDevices.getUserMedia({ audio: true });
      const chosen = pickRecorderMimeType();
      activeMime = chosen || 'audio/mp4';
      chunks = [];
      startTime = Date.now();

      mediaRecorder = chosen
        ? new global.MediaRecorder(stream, { mimeType: chosen })
        : new global.MediaRecorder(stream);

      mediaRecorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunks.push(e.data);
      };

      mediaRecorder.start();

      clearTimeout(safetyTimer);
      safetyTimer = setTimeout(() => {
        if (mediaRecorder && mediaRecorder.state === 'recording' && typeof onAutoStop === 'function') {
          onAutoStop();
        }
      }, 20000);
    }

    function stop() {
      clearTimeout(safetyTimer);
      return new Promise((resolve, reject) => {
        if (!mediaRecorder) {
          resolve(null);
          return;
        }

        const mr = mediaRecorder;
        const localStream = stream;
        mediaRecorder = null;
        stream = null;

        const cleanupStream = () => {
          if (localStream) {
            localStream.getTracks().forEach((t) => {
              try {
                t.stop();
              } catch (_) {}
            });
          }
        };

        if (mr.state === 'inactive') {
          cleanupStream();
          resolve(null);
          return;
        }

        mr.onstop = async () => {
          cleanupStream();
          try {
            const rawMime = mr.mimeType || activeMime || 'audio/mp4';
            const cleanMime = rawMime.split(';')[0].trim() || 'audio/mp4';
            const blob = new Blob(chunks, { type: cleanMime });
            const durationMs = Date.now() - startTime;
            if (!blob.size || durationMs < 250) {
              resolve(null);
              return;
            }
            const base64 = await blobToBase64(blob);
            resolve({ base64, mimeType: cleanMime, durationMs });
          } catch (err) {
            reject(err);
          }
        };

        mr.onerror = () => {
          cleanupStream();
          reject(new Error('Помилка запису з мікрофона'));
        };

        mr.stop();
      });
    }

    function cancel() {
      clearTimeout(safetyTimer);
      if (mediaRecorder && mediaRecorder.state !== 'inactive') {
        try {
          mediaRecorder.stop();
        } catch (_) {}
      }
      if (stream) {
        stream.getTracks().forEach((t) => {
          try {
            t.stop();
          } catch (_) {}
        });
      }
      mediaRecorder = null;
      stream = null;
      chunks = [];
    }

    return {
      isSupported,
      start,
      stop,
      cancel,
    };
  }

  function hasSpeechRecognition() {
    return Boolean(global.SpeechRecognition || global.webkitSpeechRecognition);
  }

  function recognizeTurkishOnce() {
    return new Promise((resolve, reject) => {
      const SR = global.SpeechRecognition || global.webkitSpeechRecognition;
      if (!SR) {
        reject(new Error('Офлайн-розпізнавання мовлення недоступне в цьому браузері.'));
        return;
      }
      const rec = new SR();
      rec.lang = 'tr-TR';
      rec.interimResults = false;
      rec.maxAlternatives = 1;

      let settled = false;
      rec.onresult = (event) => {
        if (settled) return;
        settled = true;
        const transcript = event.results?.[0]?.[0]?.transcript || '';
        resolve(transcript);
      };
      rec.onerror = (event) => {
        if (settled) return;
        settled = true;
        reject(new Error(event.error || 'Не вдалося розпізнати мову'));
      };
      rec.onend = () => {
        if (!settled) {
          settled = true;
          resolve('');
        }
      };
      rec.start();
    });
  }

  global.TurkishAudio = {
    setMuted,
    isMuted,
    playUiTone,
    speak,
    stopSpeaking,
    createVoiceRecorder,
    hasSpeechRecognition,
    recognizeTurkishOnce,
  };
})(window);
