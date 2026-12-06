/**
 * Türkçe LEGO — Ігровий рушій слів у стилі Duolingo:
 * розумні дистрактори з однієї категорії, Match Pairs, літерний конструктор, бліц-раунди та словникові підказки для речень.
 */
(function (global) {
  'use strict';

  const PHRASE_GLOSSARY = {
    ben: 'я',
    sen: 'ти',
    o: 'він / вона',
    biz: 'ми',
    siz: 'ви',
    onlar: 'вони',
    benim: 'мій / моє',
    bir: 'один / якийсь',
    iki: 'два',
    üç: 'три',
    beş: 'п’ять',
    on: 'десять',
    var: 'є (в наявності)',
    yok: 'немає',
    değil: 'не є',
    mı: 'чи? (питання)',
    mi: 'чи? (питання)',
    mu: 'чи? (питання)',
    mü: 'чи? (питання)',
    lütfen: 'будь ласка',
    bugün: 'сьогодні',
    yarın: 'завтра',
    dün: 'вчора',
    şimdi: 'зараз',
    burada: 'тут',
    ev: 'дім',
    eve: 'додому',
    evde: 'вдома',
    evimde: 'у моєму домі',
    su: 'вода',
    çay: 'чай',
    kahve: 'кава',
    soğuk: 'холодний',
    sıcak: 'гарячий / спекотно',
    kartla: 'карткою',
    kart: 'картка',
    nakit: 'готівка',
    geçerli: 'діє / приймається',
    hesap: 'рахунок',
    pardon: 'вибачте',
    afedersiniz: 'перепрошую',
    günaydın: 'доброго ранку',
    nasılsınız: 'як ви?',
    teşekkürler: 'дякую',
    görüşürüz: 'побачимось',
    adım: 'моє ім’я',
    klima: 'кондиціонер',
    eczane: 'аптека',
    en: 'най-',
    yakın: 'близько / найближчий',
    nerede: 'де?',
    otobüs: 'автобус',
    merkeze: 'у центр',
    sahile: 'на пляж',
    sahilde: 'на набережній',
    domates: 'помідори',
    çilek: 'полуниця',
    zeytin: 'оливки',
    meyve: 'фрукти',
    indirim: 'знижка',
    anahtar: 'ключ',
    anahtarımı: 'мій ключ',
    mutfakta: 'на кухні',
    usta: 'майстер',
    daire: 'квартира',
    daireye: 'на квартиру',
    saat: 'година',
    kaçta: 'о котрій?',
    onda: 'о десятій',
    yavaş: 'повільно',
    sorun: 'проблема',
    çok: 'дуже',
    biraz: 'трохи',
    çünkü: 'тому що',
    ama: 'але',
    ve: 'і',
    bu: 'це / цей',
    ne: 'що?',
    kadar: 'скільки?',
    kilo: 'кілограм',
    yarım: 'пів / половина',
    boş: 'вільний',
    masa: 'стіл',
    kolay: 'легкий',
    gelsin: 'хай буде легко',
    elinize: 'вашій руці',
    sağlık: 'здоров’я',
    lezzetliydi: 'було смачно',
    türkçe: 'турецька',
    türkçeyi: 'турецьку',
    alanya: 'Аланія',
    antalya: 'Анталія',
    pazara: 'на базар',
    dakika: 'хвилина',
    hâlâ: 'досі',
    zor: 'складно',
    merak: 'хвилювання',
    etmeyin: 'не хвилюйтеся',
    olur: 'буде / можна',
    tekrar: 'знову / повторно',
    lazım: 'треба',
  };

  const CONFUSABLE_MAP = {
    ç: 'c',
    c: 'ç',
    ğ: 'g',
    g: 'ğ',
    ı: 'i',
    i: 'ı',
    ö: 'o',
    o: 'ö',
    ş: 's',
    s: 'ş',
    ü: 'u',
    u: 'ü',
  };

  const COMMON_TR_LETTERS = ['a', 'e', 'i', 'ı', 'k', 'l', 'm', 'n', 'r', 's', 'ş', 't', 'y'];

  const DECOY_SENTENCE_TOKENS = [
    'değil',
    'yok',
    'var',
    'mı?',
    'mi?',
    'ama',
    'çünkü',
    'evde',
    'yarın',
    'bugün',
    'şimdi',
    'istiyorum',
    'gitmiyorum',
    'anlamıyorum',
    'lütfen',
    'ben',
    'biz',
  ];

  function toLowerTr(str) {
    return String(str || '').toLocaleLowerCase('tr-TR');
  }

  function normSimple(str) {
    return toLowerTr(str)
      .replace(/['’`]/g, '')
      .replace(/[.,!?;:"«»()\-—–…]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function shuffle(arr) {
    const out = Array.isArray(arr) ? arr.slice() : [];
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = out[i];
      out[i] = out[j];
      out[j] = tmp;
    }
    return out;
  }

  function pickSmartDistractors(targetWord, allWords, count = 3) {
    if (!targetWord || !Array.isArray(allWords)) return [];
    const targetTr = normSimple(targetWord.tr);
    const targetUk = String(targetWord.uk || '').toLowerCase().trim();
    const targetFirst = toLowerTr(targetWord.tr).charAt(0);
    const targetIsVerb = /(?:mek|mak)$/i.test(String(targetWord.tr || '').trim());

    const scored = [];
    for (const cand of allWords) {
      if (!cand || cand.id === targetWord.id) continue;
      const cTr = normSimple(cand.tr);
      const cUk = String(cand.uk || '').toLowerCase().trim();
      if (!cTr || !cUk || cTr === targetTr || cUk === targetUk) continue;

      let score = Math.random() * 14;
      if (cand.cat && targetWord.cat && cand.cat === targetWord.cat) {
        score += 50;
      }
      if (toLowerTr(cand.tr).charAt(0) === targetFirst) {
        score += 15;
      }
      const candIsVerb = /(?:mek|mak)$/i.test(String(cand.tr || '').trim());
      if (targetIsVerb && candIsVerb) {
        score += 15;
      }
      if (Math.abs(String(cand.tr).length - String(targetWord.tr).length) <= 3) {
        score += 10;
      }

      scored.push({ cand, score });
    }

    scored.sort((a, b) => b.score - a.score);

    const picked = [];
    const seenTr = new Set([targetTr]);
    const seenUk = new Set([targetUk]);
    for (const item of scored) {
      const cTr = normSimple(item.cand.tr);
      const cUk = String(item.cand.uk || '').toLowerCase().trim();
      if (seenTr.has(cTr) || seenUk.has(cUk)) continue;
      seenTr.add(cTr);
      seenUk.add(cUk);
      picked.push(item.cand);
      if (picked.length >= count) break;
    }
    return picked;
  }

  function buildQuizQuestion(word, allWords, mode = 'tr_to_uk') {
    const distractors = pickSmartDistractors(word, allWords, 3);
    const isTargetUk = mode === 'tr_to_uk' || mode === 'listen_to_uk';
    const isListen = mode === 'listen_to_uk' || mode === 'listen_to_tr';

    const rawOptions = [
      { id: word.id, label: isTargetUk ? word.uk : word.tr, isCorrect: true },
      ...distractors.map((d) => ({
        id: d.id,
        label: isTargetUk ? d.uk : d.tr,
        isCorrect: false,
      })),
    ];

    let promptTitle = word.tr;
    let promptSub = 'Обери точний переклад';
    if (mode === 'uk_to_tr') {
      promptTitle = word.uk;
      promptSub = 'Як це буде турецькою?';
    } else if (mode === 'listen_to_uk') {
      promptTitle = 'Послухай слово';
      promptSub = 'Що це означає українською?';
    } else if (mode === 'listen_to_tr') {
      promptTitle = 'Послухай вимову';
      promptSub = 'Яке турецьке слово прозвучало?';
    }

    return {
      kind: 'quiz',
      mode,
      isListen,
      word,
      prompt: promptTitle,
      promptSub,
      audioText: word.tr.split('/')[0].trim(),
      options: shuffle(rawOptions),
    };
  }

  function isSingleBuilderWord(word) {
    if (!word || !word.tr) return false;
    const primary = String(word.tr).split('/')[0].trim();
    return primary.length >= 2 && primary.length <= 12 && !primary.includes(' ');
  }

  function buildLetterPuzzle(word) {
    const primary = String(word?.tr || '')
      .split('/')[0]
      .trim()
      .replace(/\s+/g, '');
    const chars = Array.from(primary);

    const decoys = [];
    for (const ch of chars) {
      const low = toLowerTr(ch);
      if (CONFUSABLE_MAP[low] && decoys.length < 3) {
        decoys.push(CONFUSABLE_MAP[low]);
      }
    }
    const shuffledCommon = shuffle(COMMON_TR_LETTERS);
    for (const ch of shuffledCommon) {
      if (decoys.length >= 3) break;
      decoys.push(ch);
    }

    const tileObjs = shuffle([...chars, ...decoys.slice(0, 3)]).map((ch, i) => ({
      idx: i,
      char: ch,
    }));

    return {
      kind: 'builder',
      word,
      target: primary,
      targetChars: chars,
      audioText: word.tr.split('/')[0].trim(),
      tiles: tileObjs,
    };
  }

  function buildMatchBoard(wordsPool, pairCount = 5) {
    const pool = Array.isArray(wordsPool) ? wordsPool : [];
    const seenTr = new Set();
    const seenUk = new Set();

    // Надаємо перевагу словам з однієї категорії, якщо їх достатньо, щоб пари справді змушували думати
    let candidateList = shuffle(pool);
    const byCat = new Map();
    for (const w of pool) {
      if (!w.cat) continue;
      if (!byCat.has(w.cat)) byCat.set(w.cat, []);
      byCat.get(w.cat).push(w);
    }
    const richCats = Array.from(byCat.values()).filter((arr) => arr.length >= pairCount);
    if (richCats.length && Math.random() < 0.65) {
      const chosenCat = richCats[Math.floor(Math.random() * richCats.length)];
      candidateList = shuffle(chosenCat);
    }

    const selected = [];
    for (const w of candidateList) {
      const tr = normSimple(w.tr);
      const uk = String(w.uk || '').toLowerCase().trim();
      if (!tr || !uk || seenTr.has(tr) || seenUk.has(uk)) continue;
      seenTr.add(tr);
      seenUk.add(uk);
      selected.push(w);
      if (selected.length >= pairCount) break;
    }

    // Якщо з однієї категорії забракло — добираємо з усього пулу
    if (selected.length < pairCount) {
      for (const w of shuffle(pool)) {
        const tr = normSimple(w.tr);
        const uk = String(w.uk || '').toLowerCase().trim();
        if (!tr || !uk || seenTr.has(tr) || seenUk.has(uk)) continue;
        seenTr.add(tr);
        seenUk.add(uk);
        selected.push(w);
        if (selected.length >= pairCount) break;
      }
    }

    return {
      kind: 'match',
      pairs: selected,
      left: shuffle(selected.map((w) => ({ id: w.id, text: w.tr.split('/')[0].trim(), word: w }))),
      right: shuffle(selected.map((w) => ({ id: w.id, text: w.uk, word: w }))),
    };
  }

  function buildAdaptiveRound(pool, srsMap = {}, allWords = [], totalSteps = 10) {
    const sourcePool = Array.isArray(pool) && pool.length ? pool : allWords;
    if (!sourcePool.length) return [];

    const now = Date.now();
    // Сортуємо за пріоритетом SRS (спочатку прострочені й нижчі коробки, з легким перемішуванням)
    const prioritized = sourcePool
      .map((w) => {
        const rec = srsMap[w.id];
        const box = rec?.box || 1;
        const due = !rec || !rec.nextReview || rec.nextReview <= now;
        const prio = (due ? 0 : 10) + box + Math.random() * 1.8;
        return { w, box, prio };
      })
      .sort((a, b) => a.prio - b.prio);

    const hasMatchBoard = sourcePool.length >= 5;
    const quizCount = hasMatchBoard ? Math.max(4, totalSteps - 1) : totalSteps;
    const chosenWords = prioritized.slice(0, Math.min(quizCount, prioritized.length));

    const steps = chosenWords.map((entry, idx) => {
      const box = entry.box;
      let mode = 'tr_to_uk';
      if (box === 1) {
        mode = idx % 3 === 2 ? 'uk_to_tr' : 'tr_to_uk';
      } else if (box === 2) {
        mode = idx % 2 === 0 ? 'uk_to_tr' : 'listen_to_uk';
      } else if (box === 3) {
        mode = idx % 2 === 0 ? 'listen_to_uk' : 'listen_to_tr';
      } else {
        if (isSingleBuilderWord(entry.w)) {
          return buildLetterPuzzle(entry.w);
        }
        mode = 'listen_to_tr';
      }
      return buildQuizQuestion(entry.w, allWords, mode);
    });

    if (hasMatchBoard) {
      const midIdx = Math.min(steps.length, Math.floor(steps.length / 2));
      steps.splice(midIdx, 0, buildMatchBoard(sourcePool, 5));
    }

    return steps;
  }

  function buildSentencePuzzle(expectedTr, allWords = []) {
    const raw = String(expectedTr || '').trim();
    if (!raw) return { answerTokens: [], bankTokens: [] };

    const answerTokens = raw.split(/\s+/).filter(Boolean);
    const normUsed = new Set(answerTokens.map((t) => normSimple(t)));
    const decoys = [];

    for (const d of shuffle(DECOY_SENTENCE_TOKENS)) {
      if (decoys.length >= 3) break;
      const nd = normSimple(d);
      if (nd && !normUsed.has(nd)) {
        normUsed.add(nd);
        decoys.push(d);
      }
    }

    if (decoys.length < 3 && Array.isArray(allWords)) {
      for (const w of shuffle(allWords)) {
        if (decoys.length >= 3) break;
        const primary = String(w.tr || '').split('/')[0].trim();
        if (!primary || primary.includes(' ')) continue;
        const np = normSimple(primary);
        if (np && !normUsed.has(np)) {
          normUsed.add(np);
          decoys.push(primary);
        }
      }
    }

    const bankTokens = shuffle([...answerTokens, ...decoys]).map((text, idx) => ({
      idx,
      text,
    }));

    return {
      answerTokens,
      bankTokens,
    };
  }

  function getPhraseHints(expectedTr, allWords = [], verbs = []) {
    const tokens = String(expectedTr || '')
      .trim()
      .split(/\s+/)
      .filter(Boolean);

    const hints = [];
    const seen = new Set();

    const addHint = (tr, uk) => {
      const k = normSimple(tr);
      if (!k || seen.has(k) || !uk) return;
      seen.add(k);
      hints.push({ tr, uk });
    };

    for (const rawTok of tokens) {
      const clean = rawTok.replace(/[.,!?;:"«»()]/g, '').trim();
      if (!clean) continue;
      const low = toLowerTr(clean);
      const baseProper = low.split("'")[0];

      if (PHRASE_GLOSSARY[low]) {
        addHint(clean, PHRASE_GLOSSARY[low]);
        continue;
      }
      if (PHRASE_GLOSSARY[baseProper]) {
        addHint(baseProper, PHRASE_GLOSSARY[baseProper]);
        continue;
      }

      // Пошук у словнику слів
      const exactVocab = allWords.find(
        (w) => normSimple(w.tr.split('/')[0]) === normSimple(clean)
      );
      if (exactVocab) {
        addHint(exactVocab.tr.split('/')[0].trim(), exactVocab.uk);
        continue;
      }

      // Пошук кореня дієслова (включаючи пом'якшене gid- для git-)
      const matchedVerb = verbs.find((v) => {
        if (low.startsWith(v.stem)) return true;
        if (v.softenT && v.stem.endsWith('t')) {
          const soft = v.stem.slice(0, -1) + 'd';
          if (low.startsWith(soft)) return true;
        }
        if (v.presentStem && low.startsWith(v.presentStem)) return true;
        return false;
      });
      if (matchedVerb) {
        addHint(matchedVerb.inf, matchedVerb.uk);
        continue;
      }

      // Частковий збіг із іменником зі словника (наприклад відмінки)
      if (low.length >= 4) {
        const stemVocab = allWords.find((w) => {
          const wLow = toLowerTr(w.tr.split('/')[0].trim());
          return wLow.length >= 3 && !wLow.includes(' ') && low.startsWith(wLow);
        });
        if (stemVocab) {
          addHint(stemVocab.tr.split('/')[0].trim(), stemVocab.uk);
        }
      }
    }

    return hints.slice(0, 5);
  }

  global.VocabGame = {
    shuffle,
    pickSmartDistractors,
    buildQuizQuestion,
    buildLetterPuzzle,
    buildMatchBoard,
    buildAdaptiveRound,
    buildSentencePuzzle,
    getPhraseHints,
    isSingleBuilderWord,
  };
})(window);
