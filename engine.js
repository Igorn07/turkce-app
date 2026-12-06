/**
 * Türkçe LEGO — Движок турецької граматики, гармонії голосних та перевірки відповідей
 * Метод Петрова: аглютинація, 2- та 4-варіантна гармонія голосних, Fıstıkçı Şahap, пом'якшення t→d / k→ğ.
 */
(function (global) {
  'use strict';

  const VOWELS = new Set(['a', 'e', 'ı', 'i', 'o', 'ö', 'u', 'ü']);
  const WIDE_VOWELS = new Set(['a', 'e']);
  const VOICELESS = new Set(['f', 's', 't', 'k', 'ç', 'ş', 'h', 'p']);

  const PRONOUN_MAP = {
    ben: { key: 'ben', tr: 'Ben', uk: 'Я' },
    sen: { key: 'sen', tr: 'Sen', uk: 'Ти' },
    o: { key: 'o', tr: 'O', uk: 'Він / Вона' },
    biz: { key: 'biz', tr: 'Biz', uk: 'Ми' },
    siz: { key: 'siz', tr: 'Siz', uk: 'Ви' },
    onlar: { key: 'onlar', tr: 'Onlar', uk: 'Вони' },
  };

  function toTrLower(str) {
    return String(str || '').toLocaleLowerCase('tr-TR');
  }

  function normalizeTurkish(str) {
    return toTrLower(str)
      .replace(/['’`]/g, '')
      .replace(/[.,!?;:"«»()\-—–…]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function stripDiacritics(str) {
    return normalizeTurkish(str)
      .replace(/ç/g, 'c')
      .replace(/ğ/g, 'g')
      .replace(/ı/g, 'i')
      .replace(/ö/g, 'o')
      .replace(/ş/g, 's')
      .replace(/ü/g, 'u')
      .replace(/â/g, 'a')
      .replace(/î/g, 'i')
      .replace(/û/g, 'u');
  }

  function getLastChar(word) {
    const w = toTrLower(word).trim();
    return w ? w.charAt(w.length - 1) : '';
  }

  function endsWithVowel(word) {
    return VOWELS.has(getLastChar(word));
  }

  function endsWithVoiceless(word) {
    return VOICELESS.has(getLastChar(word));
  }

  function getLastVowel(word) {
    const w = toTrLower(word);
    for (let i = w.length - 1; i >= 0; i--) {
      if (VOWELS.has(w[i])) return w[i];
    }
    return 'e';
  }

  function harmony2(vowel) {
    const v = toTrLower(vowel);
    return ['a', 'ı', 'o', 'u'].includes(v) ? 'a' : 'e';
  }

  function harmony4(vowel) {
    const v = toTrLower(vowel);
    if (v === 'a' || v === 'ı') return 'ı';
    if (v === 'e' || v === 'i') return 'i';
    if (v === 'o' || v === 'u') return 'u';
    return 'ü';
  }

  function applySofteningT(stem, verbObj) {
    if (verbObj && verbObj.softenT && stem.endsWith('t')) {
      return {
        value: stem.slice(0, -1) + 'd',
        softened: true,
      };
    }
    return { value: stem, softened: false };
  }

  function conjugatePresent(verbObj, pronounKey, polarity) {
    const isNeg = polarity === 'neg' || polarity === 'q_neg';
    const isQ = polarity === 'q_pos' || polarity === 'q_neg';
    const stem = verbObj.stem;
    const segments = [];
    const rules = [];

    let bodyBeforePerson = '';

    if (isNeg) {
      const h4 = harmony4(getLastVowel(stem));
      segments.push({ text: stem, role: 'root', labelUk: 'основа' });
      segments.push({ text: 'm' + h4, role: 'neg', labelUk: 'заперечення' });
      segments.push({ text: 'yor', role: 'tense', labelUk: 'тепер. час' });
      bodyBeforePerson = stem + 'm' + h4 + 'yor';
      rules.push(`Заперечення: до основи «${stem}» додаємо -m + «${h4}» (4-гармонія від «${getLastVowel(stem)}») + -yor.`);
    } else if (verbObj.presentStem) {
      segments.push({ text: verbObj.presentStem, role: 'root', labelUk: 'основа (вузька)' });
      segments.push({ text: 'yor', role: 'tense', labelUk: 'тепер. час' });
      bodyBeforePerson = verbObj.presentStem + 'yor';
      rules.push(`Виняток Петрова: у «${verbObj.inf}» перед -yor голосна звужується («${stem}» → «${verbObj.presentStem}»).`);
    } else {
      const lastChar = getLastChar(stem);
      if (WIDE_VOWELS.has(lastChar)) {
        const cut = stem.slice(0, -1);
        const h4 = harmony4(getLastVowel(cut));
        segments.push({ text: cut, role: 'root', labelUk: 'основа (без ' + lastChar + ')' });
        segments.push({ text: h4, role: 'harmony', labelUk: 'гармонія ×4' });
        segments.push({ text: 'yor', role: 'tense', labelUk: 'тепер. час' });
        bodyBeforePerson = cut + h4 + 'yor';
        rules.push(`Основа «${stem}» закінчується на широку «${lastChar}» — відкидаємо її і ставимо «${h4}» (4-гармонія від «${getLastVowel(cut)}»).`);
      } else if (VOWELS.has(lastChar)) {
        segments.push({ text: stem, role: 'root', labelUk: 'основа' });
        segments.push({ text: 'yor', role: 'tense', labelUk: 'тепер. час' });
        bodyBeforePerson = stem + 'yor';
        rules.push(`Основа «${stem}» вже закінчується на вузьку «${lastChar}» — просто додаємо -yor.`);
      } else {
        const soft = applySofteningT(stem, verbObj);
        const h4 = harmony4(getLastVowel(stem));
        segments.push({ text: soft.value, role: 'root', labelUk: soft.softened ? 'основа (t→d)' : 'основа' });
        segments.push({ text: h4, role: 'harmony', labelUk: 'гармонія ×4' });
        segments.push({ text: 'yor', role: 'tense', labelUk: 'тепер. час' });
        bodyBeforePerson = soft.value + h4 + 'yor';
        if (soft.softened) {
          rules.push(`Пом'якшення: «${stem}» перед голосною змінює t → d («${soft.value}»), далі «${h4}» + -yor.`);
        } else {
          rules.push(`Після приголосної в «${stem}» підбираємо «${h4}» (4-гармонія від «${getLastVowel(stem)}») + -yor.`);
        }
      }
    }

    const personSuffixes = {
      ben: 'um',
      sen: 'sun',
      o: '',
      biz: 'uz',
      siz: 'sunuz',
      onlar: 'lar',
    };

    if (!isQ) {
      const p = personSuffixes[pronounKey];
      if (p) {
        segments.push({ text: p, role: 'person', labelUk: 'особа' });
      }
      if (p) {
        rules.push(`Особовий афікс після -yor для «${PRONOUN_MAP[pronounKey].tr}»: -${p}.`);
      } else {
        rules.push(`Для «O» особовий афікс не додається.`);
      }
      return {
        text: bodyBeforePerson + p,
        segments,
        ruleUk: rules.join(' '),
      };
    }

    // Question form in present continuous (-yor mu + person, except onlar: -yorlar mı?)
    if (pronounKey === 'onlar') {
      segments.push({ text: 'lar', role: 'person', labelUk: 'особа' });
      segments.push({ text: ' mı?', role: 'question', labelUk: 'питання' });
      rules.push(`У питанні для «Onlar» спочатку йде -lar, потім окрема частка «mı?».`);
      return {
        text: bodyBeforePerson + 'lar mı?',
        segments,
        ruleUk: rules.join(' '),
      };
    }

    const qPerson = {
      ben: ' muyum?',
      sen: ' musun?',
      o: ' mu?',
      biz: ' muyuz?',
      siz: ' musunuz?',
    }[pronounKey];

    segments.push({ text: qPerson, role: 'question', labelUk: 'питання + особа' });
    rules.push(`Після -yor (остання голосна «o») питальна частка — завжди «mu» + особове закінчення («${qPerson.trim()}»).`);
    return {
      text: bodyBeforePerson + qPerson,
      segments,
      ruleUk: rules.join(' '),
    };
  }

  function conjugatePast(verbObj, pronounKey, polarity) {
    const isNeg = polarity === 'neg' || polarity === 'q_neg';
    const isQ = polarity === 'q_pos' || polarity === 'q_neg';
    const stem = verbObj.stem;
    const segments = [];
    const rules = [];

    let baseAfterTense = '';
    let lastV = '';

    if (isNeg) {
      const h2 = harmony2(getLastVowel(stem));
      const h4 = harmony4(h2); // ı or i
      segments.push({ text: stem, role: 'root', labelUk: 'основа' });
      segments.push({ text: 'm' + h2, role: 'neg', labelUk: 'заперечення' });
      segments.push({ text: 'd' + h4, role: 'tense', labelUk: 'минулий час' });
      baseAfterTense = stem + 'm' + h2 + 'd' + h4;
      lastV = h4;
      rules.push(`Заперечення в минулому: «${stem}» + -m${h2} (2-гармонія) + -d${h4}.`);
    } else {
      const lv = getLastVowel(stem);
      const h4 = harmony4(lv);
      const tCons = endsWithVoiceless(stem) ? 't' : 'd';
      segments.push({ text: stem, role: 'root', labelUk: 'основа' });
      segments.push({ text: tCons + h4, role: 'tense', labelUk: tCons === 't' ? 'минулий (Fıstıkçı)' : 'минулий час' });
      baseAfterTense = stem + tCons + h4;
      lastV = h4;
      if (tCons === 't') {
        rules.push(`«${stem}» закінчується на глуху приголосну (правило Fıstıkçı Şahap) → -${tCons}${h4}.`);
      } else {
        rules.push(`До «${stem}» додаємо дзвінкий суфікс -d${h4} (4-гармонія від «${lv}»).`);
      }
    }

    const h2End = harmony2(lastV);
    const personPast = {
      ben: 'm',
      sen: 'n',
      o: '',
      biz: 'k',
      siz: 'n' + lastV + 'z',
      onlar: 'l' + h2End + 'r',
    }[pronounKey];

    if (personPast) {
      segments.push({ text: personPast, role: 'person', labelUk: 'особа' });
      rules.push(`Особовий афікс минулого часу для «${PRONOUN_MAP[pronounKey].tr}»: -${personPast}.`);
    }

    const fullVerb = baseAfterTense + personPast;
    if (!isQ) {
      return {
        text: fullVerb,
        segments,
        ruleUk: rules.join(' '),
      };
    }

    const qVowel = harmony4(getLastVowel(fullVerb));
    const qPart = ' m' + qVowel + '?';
    segments.push({ text: qPart, role: 'question', labelUk: 'питання' });
    rules.push(`Питання в минулому будується просто: до готового дієслова додаємо частку «${qPart.trim()}».`);
    return {
      text: fullVerb + qPart,
      segments,
      ruleUk: rules.join(' '),
    };
  }

  function conjugateFuture(verbObj, pronounKey, polarity) {
    const isNeg = polarity === 'neg' || polarity === 'q_neg';
    const isQ = polarity === 'q_pos' || polarity === 'q_neg';
    const stem = verbObj.stem;
    const segments = [];
    const rules = [];

    let prefix = '';
    let h2 = '';

    if (isNeg) {
      h2 = harmony2(getLastVowel(stem));
      prefix = stem + 'm' + h2 + 'y';
      segments.push({ text: stem, role: 'root', labelUk: 'основа' });
      segments.push({ text: 'm' + h2, role: 'neg', labelUk: 'заперечення' });
      segments.push({ text: 'y', role: 'buffer', labelUk: 'буфер y' });
      rules.push(`Заперечення майбутнього часу: «${stem}» + -m${h2} + буфер -y-.`);
    } else if (verbObj.presentStem) {
      // yemek -> yiyecek, demek -> diyecek
      const narrow = verbObj.presentStem;
      h2 = harmony2(getLastVowel(narrow));
      prefix = narrow + 'y';
      segments.push({ text: narrow, role: 'root', labelUk: 'основа (звужена)' });
      segments.push({ text: 'y', role: 'buffer', labelUk: 'буфер y' });
      rules.push(`У «${verbObj.inf}» основа звужується до «${narrow}», між голосними ставимо буфер -y-.`);
    } else {
      const soft = applySofteningT(stem, verbObj);
      h2 = harmony2(getLastVowel(stem));
      const needsY = endsWithVowel(soft.value);
      prefix = soft.value + (needsY ? 'y' : '');
      segments.push({ text: soft.value, role: 'root', labelUk: soft.softened ? 'основа (t→d)' : 'основа' });
      if (needsY) {
        segments.push({ text: 'y', role: 'buffer', labelUk: 'буфер y' });
        rules.push(`«${stem}» закінчується на голосну — перед афіксом майбутнього часу додаємо буфер «y».`);
      } else if (soft.softened) {
        rules.push(`Пом'якшення «${stem}» → «${soft.value}» перед голосною майбутнього часу.`);
      } else {
        rules.push(`2-гармонія від останньої голосної «${getLastVowel(stem)}» дає «${h2 === 'a' ? '-acak' : '-ecek'}».`);
      }
    }

    const futSuffixBase = h2 === 'a' ? 'acak' : 'ecek';
    const lastFutVowel = h2 === 'a' ? 'a' : 'e';
    const h4End = harmony4(lastFutVowel); // ı or i

    if (isQ) {
      if (pronounKey === 'onlar') {
        const lar = 'l' + h2 + 'r';
        const qPart = ' m' + h4End + '?';
        segments.push({ text: futSuffixBase, role: 'tense', labelUk: 'майб. час' });
        segments.push({ text: lar, role: 'person', labelUk: 'особа' });
        segments.push({ text: qPart, role: 'question', labelUk: 'питання' });
        rules.push(`Для «Onlar» у питанні: -${futSuffixBase} + -${lar} + «${qPart.trim()}».`);
        return {
          text: prefix + futSuffixBase + lar + qPart,
          segments,
          ruleUk: rules.join(' '),
        };
      }

      const qPerson = {
        ben: ' m' + h4End + 'y' + h4End + 'm?',
        sen: ' m' + h4End + 's' + h4End + 'n?',
        o: ' m' + h4End + '?',
        biz: ' m' + h4End + 'y' + h4End + 'z?',
        siz: ' m' + h4End + 's' + h4End + 'n' + h4End + 'z?',
      }[pronounKey];

      segments.push({ text: futSuffixBase, role: 'tense', labelUk: 'майб. час' });
      segments.push({ text: qPerson, role: 'question', labelUk: 'питання + особа' });
      rules.push(`У питанні суфікс -${futSuffixBase} не пом'якшується, а особа переходить у частку «${qPerson.trim()}».`);
      return {
        text: prefix + futSuffixBase + qPerson,
        segments,
        ruleUk: rules.join(' '),
      };
    }

    // Affirmative / Negative statement in future
    if (pronounKey === 'ben' || pronounKey === 'biz') {
      const softenedFut = h2 === 'a' ? 'acağ' : 'eceğ';
      const person = pronounKey === 'ben' ? h4End + 'm' : h4End + 'z';
      segments.push({ text: softenedFut, role: 'tense', labelUk: 'майб. час (k→ğ)' });
      segments.push({ text: person, role: 'person', labelUk: 'особа' });
      rules.push(`Перед голосною особового афікса (-${person}) літера k м'якшає на ğ (-${softenedFut}${person}).`);
      return {
        text: prefix + softenedFut + person,
        segments,
        ruleUk: rules.join(' '),
      };
    }

    const personOther = {
      sen: 's' + h4End + 'n',
      o: '',
      siz: 's' + h4End + 'n' + h4End + 'z',
      onlar: 'l' + h2 + 'r',
    }[pronounKey];

    segments.push({ text: futSuffixBase, role: 'tense', labelUk: 'майб. час' });
    if (personOther) {
      segments.push({ text: personOther, role: 'person', labelUk: 'особа' });
      rules.push(`Додаємо -${futSuffixBase} та особовий афікс -${personOther}.`);
    } else {
      rules.push(`Для «O» достатньо самого суфікса -${futSuffixBase}.`);
    }

    return {
      text: prefix + futSuffixBase + personOther,
      segments,
      ruleUk: rules.join(' '),
    };
  }

  function conjugateVerb(verbObj, pronounKey, tense, polarity) {
    if (!verbObj || !PRONOUN_MAP[pronounKey]) {
      return { text: '', pronoun: '', segments: [], ruleUk: '', ukTranslationHint: '' };
    }
    let res;
    if (tense === 'past') {
      res = conjugatePast(verbObj, pronounKey, polarity);
    } else if (tense === 'future') {
      res = conjugateFuture(verbObj, pronounKey, polarity);
    } else {
      res = conjugatePresent(verbObj, pronounKey, polarity);
    }

    const pInfo = PRONOUN_MAP[pronounKey];
    const tenseHint = tense === 'past' ? 'минуле' : tense === 'future' ? 'майбутнє' : 'зараз';
    const polHint = polarity === 'neg' ? 'заперечення' : polarity === 'q_pos' ? 'питання' : polarity === 'q_neg' ? 'питання з «не»' : 'ствердження';

    return {
      text: res.text,
      fullPhrase: `${pInfo.tr} ${res.text}`,
      pronoun: pInfo.tr,
      segments: res.segments,
      ruleUk: res.ruleUk,
      ukTranslationHint: `${pInfo.uk} · ${verbObj.uk} (${tenseHint}, ${polHint})`,
    };
  }

  function buildSpatialCase(nounObj, caseType) {
    const base = typeof nounObj === 'string' ? nounObj : nounObj.tr;
    const isProper = Boolean(nounObj && nounObj.proper);
    const softenedStem = nounObj && nounObj.softenedStem ? nounObj.softenedStem : null;
    const sep = isProper ? "'" : '';
    const lv = getLastVowel(base);
    const h2 = harmony2(lv);
    const voiceless = endsWithVoiceless(base);

    if (caseType === 'loc') {
      const cons = voiceless ? 't' : 'd';
      const suffix = cons + h2;
      return {
        text: `${base}${sep}${suffix}`,
        ruleUk: `Де? (${base} → +${suffix}): 2-гармонія дає «${h2}»${voiceless ? ', глуха основа перетворює d→t (Fıstıkçı Şahap)' : ''}.`,
      };
    }

    if (caseType === 'abl') {
      const cons = voiceless ? 't' : 'd';
      const suffix = cons + h2 + 'n';
      return {
        text: `${base}${sep}${suffix}`,
        ruleUk: `Звідки? (${base} → +${suffix}): 2-гармонія дає «${h2}»${voiceless ? ', глуха основа → t' : ''}.`,
      };
    }

    // Dative ('dat'): -a/-e / -ya/-ye
    const stemForDat = softenedStem || base;
    const hasVowelEnd = endsWithVowel(stemForDat);
    const suffix = (hasVowelEnd ? 'y' : '') + h2;
    return {
      text: `${stemForDat}${sep}${suffix}`,
      ruleUk: `Куди? (${base} → ${stemForDat}${sep}${suffix}): 2-гармонія «${h2}»${softenedStem ? ", пом'якшення k→ğ" : ''}${hasVowelEnd ? ', буфер «y» після голосної' : ''}.`,
    };
  }

  function levenshtein(a, b) {
    const m = a.length;
    const n = b.length;
    const dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
    for (let i = 0; i <= m; i++) dp[i][0] = i;
    for (let j = 0; j <= n; j++) dp[0][j] = j;
    for (let i = 1; i <= m; i++) {
      for (let j = 1; j <= n; j++) {
        const cost = a[i - 1] === b[j - 1] ? 0 : 1;
        dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
      }
    }
    return dp[m][n];
  }

  function compareTurkishAnswer(userInput, expected, acceptAlts = []) {
    const candidates = [expected, ...(Array.isArray(acceptAlts) ? acceptAlts : [])].filter(Boolean);
    const normUser = normalizeTurkish(userInput);
    const strippedUser = stripDiacritics(userInput);

    if (!normUser) {
      return { status: 'wrong', hintUk: 'Спочатку напиши або проговори фразу турецькою.' };
    }

    for (const c of candidates) {
      if (normUser === normalizeTurkish(c)) {
        return { status: 'exact', matched: c, hintUk: 'Точно в ціль! Граматика й правопис бездоганні.' };
      }
    }

    for (const c of candidates) {
      if (strippedUser === stripDiacritics(c)) {
        return {
          status: 'diacritics',
          matched: c,
          hintUk: `Майже ідеально! Зміст і афікси правильні, зверни увагу лише на турецькі літери (ç, ğ, ı, ö, ş, ü): «${c}».`,
        };
      }
    }

    let bestDist = Infinity;
    let bestTarget = expected;
    for (const c of candidates) {
      const targetStripped = stripDiacritics(c);
      const dist = levenshtein(strippedUser, targetStripped);
      if (dist < bestDist) {
        bestDist = dist;
        bestTarget = c;
      }
    }

    const threshold = Math.max(2, Math.floor(stripDiacritics(bestTarget).length * 0.2));
    if (bestDist <= threshold) {
      return {
        status: 'close',
        matched: bestTarget,
        hintUk: `Дуже близько! Перевір закінчення або 1–2 літери. Правильно: «${bestTarget}».`,
      };
    }

    return {
      status: 'wrong',
      matched: expected,
      hintUk: `Порівняй зі зразком: «${expected}». Зверни увагу на порядок слів та афікси.`,
    };
  }

  global.TurkishEngine = {
    PRONOUN_MAP,
    toTrLower,
    normalizeTurkish,
    stripDiacritics,
    getLastVowel,
    harmony2,
    harmony4,
    endsWithVowel,
    endsWithVoiceless,
    conjugateVerb,
    buildSpatialCase,
    compareTurkishAnswer,
  };
})(window);
