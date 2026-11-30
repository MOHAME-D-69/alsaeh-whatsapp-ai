const assert = require('assert');
const vm = require('vm');

const normalizeTurnInputCode = `const item = { ...($json || {}) };
const toAsciiDigits = (s) => String(s || '').replace(/[٠-٩۰-۹]/g, ch => String(ch.charCodeAt(0) - (ch.charCodeAt(0) >= 1776 ? 1776 : 1632)));
const normalizeArabicTime = (s) => String(s || '')
  .replace(/مسا[ءئ][ًٌٍَُِ]?[اأآ]?/gu, 'مساء')
  .replace(/المسا[ءئ]/gu, 'المساء')
  .replace(/صبا+ح[ًٌٍَُِ]?[اأآ]/gu, 'صباحا')
  .replace(/عصر[ًٌٍَُِ]?[اأآ]/gu, 'عصرا')
  .replace(/ظهر[ًٌٍَُِ]?[اأآ]/gu, 'ظهرا')
  .replace(/فجر[ًٌٍَُِ]?[اأآ]/gu, 'فجرا')
  .replace(/ليل[ًٌٍَُِ]?[اأآ]/gu, 'ليلا')
  .replace(/(^|[\\s،,])(?:بليل|باليل|بالييل)(?=$|[\\s،,.!؟?])/gu, '$1ليلا')
  .replace(/([0-9٠-٩]+(?:(?::[0-9٠-٩]{2})|\\s+(?:ونص|ونصف|وربع))?)\\s*(?:مسا|المغرب|مغرب|العشاء|عشاء|العشا)(?=$|[\\s،,.!؟?])/gu, '$1 مساء')
  .replace(/([0-9٠-٩]+(?:(?::[0-9٠-٩]{2})|\\s+(?:ونص|ونصف|وربع))?)\\s*(?:عصر)(?=$|[\\s،,.!؟?])/gu, '$1 عصرا')
  .replace(/([0-9٠-٩]+(?:(?::[0-9٠-٩]{2})|\\s+(?:ونص|ونصف|وربع))?)\\s*(?:ظهر)(?=$|[\\s،,.!؟?])/gu, '$1 ظهرا')
  .replace(/([0-9٠-٩]+(?:(?::[0-9٠-٩]{2})|\\s+(?:ونص|ونصف|وربع))?)\\s*(?:فجر)(?=$|[\\s،,.!؟?])/gu, '$1 فجرا');

if (item.inputType !== 'ticket' && item.inputType !== 'image' && typeof item.userMessage === 'string' && item.userMessage.trim()) {
  let msg = item.userMessage;
  let waEvent = {};
  try { waEvent = $('WhatsApp Event').first().json || {}; } catch {}

  // 0. Expand quoted-reply short pointers / confirmations
  let rawQuoted = waEvent.quoted_reply || waEvent.message?.reply_to_message || null;
  if (rawQuoted && (rawQuoted.text || rawQuoted.stanza_id)) {
    let histRows = [];
    try { histRows = $('Get Chat History').all().map(i => i.json || {}).filter(r => Object.keys(r).length); } catch {}
    const matched = rawQuoted.stanza_id
      ? histRows.find(r => String(r.provider_message_id || '') === String(rawQuoted.stanza_id))
      : null;
    const quotedText = String(rawQuoted.text || matched?.content || '')
      .replace(/\\s*\\[TICKET_FILE_ID:[A-Za-z0-9_\\-]+\\]/g, '')
      .trim();
    const quotedIsCustomer = matched ? matched.role === 'user' : false;
    const trimmedOrig = msg.trim();
    const isSymbolOrPointer =
      /^[^\\p{L}\\p{N}]+$/u.test(trimmedOrig) ||
      /^(?:اهو|أهو|اهوه|أهوه|فوق|مكتوب فوق|ارسلت|أرسلت|ارسلته|أرسلته|بعت|بعته|قلته|قلتها|ذكرته|ذكرتها|نفسه|نفسها|نفس هذا|نفس ده|نفس دي|هذا|هذه|هذي|ده|دي|هنا|اهي|أهي|اللي فوق|الي فوق)[.!؟?\\s]*$/u.test(trimmedOrig);
    const isShortChoice =
      /^(?:ابي|أبي|ابغي|أبغي|ابغى|أبغى|عايز|عاوز|اريد|أريد|احتاج|أحتاج|احجز|اعتمد|اختار|أختار|موافق(?: على)?|تمام(?: على)?|نعم|ايوه|أيوه|ايه|أيه|صح)(?:\\s+(?:هذا|هذه|هذي|ده|دي|هاذي|السيارة|السياره|العربية|العربيه|هذي السيارة|هذا الخيار|هالخيار|ها|ه))?[.!؟?\\s]*$/u.test(trimmedOrig);

    if (quotedText) {
      const priceMatches = (quotedText.match(/ريال|sar/gi) || []).length;
      const safeToInject = quotedIsCustomer || (quotedText.length <= 220 && priceMatches <= 1);
      if (safeToInject) {
        if (isSymbolOrPointer) msg = quotedText;
        else if (isShortChoice) msg = trimmedOrig + ' ' + quotedText;
      }
    }
  }

  // 1. Normalize Arabic-Indic digits & Arabic time typos
  msg = toAsciiDigits(normalizeArabicTime(msg));

  // 2. Prevent price questions like "سعر التوصيل 175 ؟" from being misparsed as drop-off destination "التوصيل 175"
  msg = msg
    .replace(/(?:سعر|أسعار|اسعار|تكلفة|تكلفه|قيمة|قيمه|رسوم|بكم|كم)\\s+التوصيل/gu, 'سعر المشوار')
    .replace(/(^|[\\s،,])التوصيل(?=\\s*\\d+\\s*(?:ريال|ر\\.?س|sar|؟|\\?|$))/gu, '$1المشوار');

  const hist = Array.isArray(item.history_records) ? item.history_records : [];
  const lastBot = hist.filter(r => r && r.role === 'assistant' && String(r.content || '').trim()).at(-1);
  let asksBags = false, asksAdults = false, asksCars = false, asksTime = false, asksPhone = false;
  if (lastBot) {
    const clauses = String(lastBot.content).split(/[.!\\n]+/).map(s => s.trim()).filter(Boolean);
    const qClause = clauses.slice().reverse().find(c => /[؟?]$/.test(c)) || clauses.at(-1) || '';
    const fullBot = String(lastBot.content);
    asksBags = /شنط|حقائب|حقيب[ةه]|شنط[ةه]/.test(qClause);
    asksAdults = /ركاب|راكب|أشخاص|اشخاص|أفراد|افراد|مسافر/.test(qClause);
    asksCars = /عدد\\s*(?:ال)?(?:سيار|عربي)/.test(qClause);
    asksTime = /(?:متى|الساع[ةه]|موعد|وقت).{0,25}(?:السيار|الاستلام|التحرك|صباح|مساء)|تستقبل/.test(fullBot) && !/موعد وصول الطائر/.test(qClause);
    asksPhone = /رقم\\s*(?:الجوال|الهاتف|التواصل|التلفون)|رمز\\s*الدول/.test(fullBot);
  }

  // 3. Disambiguate bare numbers AND natural Arabic phrases for bags / passengers / cars
  const trimmed = msg.trim();
  const wordNums = {
    'صفر': 0, 'لايوجد': 0, 'مافي': 0, 'بدون': 0, 'مفيش': 0,
    'واحد': 1, 'واحدة': 1, 'واحده': 1, 'وحدة': 1, 'وحده': 1,
    'اثنين': 2, 'اثنان': 2, 'اتنين': 2, 'تنين': 2, 'ثنتين': 2, 'اثنتين': 2, 'اثنتان': 2,
    'ثلاثة': 3, 'ثلاثه': 3, 'ثلاث': 3, 'تلاتة': 3, 'تلاته': 3,
    'أربعة': 4, 'اربعة': 4, 'اربعه': 4, 'أربع': 4, 'اربع': 4,
    'خمسة': 5, 'خمسه': 5, 'خمس': 5,
    'ستة': 6, 'سته': 6, 'ست': 6,
    'سبعة': 7, 'سبعه': 7, 'سبع': 7,
    'ثمانية': 8, 'ثمانيه': 8, 'تمانية': 8, 'تمانيه': 8, 'ثمان': 8,
    'تسعة': 9, 'تسعه': 9, 'تسع': 9,
    'عشرة': 10, 'عشره': 10, 'عشر': 10
  };
  let bareNum = null;
  if (/^\\d{1,2}$/.test(trimmed)) {
    bareNum = Number(trimmed);
  } else {
    const cleanWord = trimmed.replace(/[\\u064b-\\u065f\\u0640.!؟?،,]/g, '').replace(/\\s+/g, '');
    if (Object.prototype.hasOwnProperty.call(wordNums, cleanWord)) bareNum = wordNums[cleanWord];
  }

  if (bareNum !== null && lastBot) {
    if (asksBags && !asksAdults && !asksTime) {
      msg = bareNum === 0 ? 'بدون شنط' : (bareNum + ' شنط');
    } else if (asksAdults && !asksBags && !asksTime && bareNum >= 1) {
      msg = bareNum + ' ركاب';
    } else if (asksCars && !asksBags && !asksAdults && !asksTime && bareNum >= 1) {
      msg = bareNum + ' سيارات';
    }
  } else if (asksBags && !asksAdults && !asksTime && !/\\d+\\s*(?:شنط|حقيب|حقائب)/.test(msg)) {
    // Handle multi-word natural Arabic bag replies: "واحدة او اثنان بالكثير", "واحد صغيرة", "1 فقط", "شنطة وحدة", "شنطتين"
    const cleanB = trimmed.replace(/[\\u064b-\\u065f\\u0640.!؟?،,]/g, ' ').replace(/\\s+/g, ' ').trim();
    if (/^(?:ما\\s*عندي|ما\\s*في|مافي|بدون|لا\\s*يوجد|مفيش)\\s*(?:شنط|حقائب)?$/u.test(cleanB)) {
      msg = msg + '\\nبدون شنط';
    } else if (/(?:شنطتين|حقيبتين|شنطتان|حقيبتان)/u.test(cleanB)) {
      msg = msg + '\\n2 شنط';
    } else if (/(?:شنط[ةه]\\s*(?:واحد[ةه]|وحد[ةه]|صغير[ةه]|كبير[ةه]|فقط)|حقيب[ةه]\\s*(?:واحد[ةه]|وحد[ةه]|صغير[ةه]|كبير[ةه]|فقط))/u.test(cleanB)) {
      msg = msg + '\\n1 شنط';
    } else {
      const numsFound = [];
      for (const tok of cleanB.split(' ')) {
        if (/^\\d{1,2}$/.test(tok)) numsFound.push(Number(tok));
        else if (Object.prototype.hasOwnProperty.call(wordNums, tok)) numsFound.push(wordNums[tok]);
      }
      if (numsFound.length > 0 && cleanB.split(' ').length <= 7) {
        const picked = Math.max(...numsFound);
        msg = msg + '\\n' + (picked === 0 ? 'بدون شنط' : (picked + ' شنط'));
      }
    }
  }

  // Natural couple / passenger phrasing ("ازواج", "أنا وزوجتي", "شخصين") when no explicit ركاب count
  if (!/\\d+\\s*(?:ركاب|راكب|اشخاص|أشخاص|افراد|أفراد)/.test(msg)) {
    if (/(?:^|\\s)(?:ازواج|أزواج|انا\\s*وزوجتي|أنا\\s*وزوجتي|شخصين|شخصان|فردين|راكبين)(?=$|\\s|[،,.!؟?])/u.test(msg)) {
      msg = msg + '\\n2 ركاب';
    } else if (asksAdults && !asksBags && !asksTime) {
      const mPax = /^(?:فقط\\s*)?(\\d{1,2})\\s*(?:فقط|بس|اشخاص|أشخاص|افراد|أفراد)?$/u.exec(trimmed);
      if (mPax && Number(mPax[1]) >= 1) msg = msg + '\\n' + Number(mPax[1]) + ' ركاب';
    }
  }

  // 4. Smart international phone resolution (match WhatsApp JID suffix or named country!)
  const waJid = String(waEvent.remote_jid || waEvent.message?.chat?.id || '');
  const waDigitsMatch = waJid.match(/(\\d{10,15})@s\\.whatsapp\\.net/);
  const waDigits = waDigitsMatch ? waDigitsMatch[1] : '';
  const hasIntlPhone = /(?:\\+|00)[1-9]\\d{7,14}/.test(msg.replace(/[\\s().-]/g, ''));
  if (!hasIntlPhone) {
    const localMatch = msg.match(/(?:^|[^\\d+])(0?\\d{7,10})(?=$|[^\\d])/);
    if (localMatch && waDigits) {
      const localCore = localMatch[1].replace(/^0+/, '');
      if (localCore.length >= 7 && waDigits.endsWith(localCore) && waDigits.length - localCore.length >= 1 && waDigits.length - localCore.length <= 4) {
        msg = msg + '\\n+' + waDigits;
      }
    } else if (asksPhone || /رمز\\s*الدول|الرقم\\s*الدول/u.test(msg)) {
      const countryCodes = [
        ['965', /كويت|الكويت/u],
        ['966', /سعود|السعود/u],
        ['971', /امارات|إمارات|الامارات|الإمارات/u],
        ['968', /عمان|عُمان/u],
        ['973', /بحرين|البحرين/u],
        ['974', /قطر/u],
        ['20', /مصر/u],
        ['962', /اردن|أردن|الاردن|الأردن/u]
      ];
      const matchedCountry = countryCodes.find(([, rx]) => rx.test(msg));
      if (matchedCountry) {
        const cc = matchedCountry[0];
        const prevUserTexts = hist.filter(r => r && r.role === 'user').slice(-3).map(r => toAsciiDigits(String(r.content || ''))).reverse();
        let resolvedPhone = '';
        for (const t of prevUserTexts) {
          const lm = t.match(/(?:^|[^\\d+])(0?\\d{7,10})(?=$|[^\\d])/);
          if (lm) {
            const core = lm[1].replace(/^0+/, '');
            if (core.length >= 7 && !core.startsWith(cc)) { resolvedPhone = '+' + cc + core; break; }
          }
        }
        if (!resolvedPhone && waDigits && waDigits.startsWith(cc)) resolvedPhone = '+' + waDigits;
        if (resolvedPhone) msg = msg + '\\n' + resolvedPhone;
      }
    }
  }

  // 5. Disambiguate "الوصل 11 صباحا" / "الوصول 11 صباحا" when answering a car pickup time question
  if (asksTime && !/(?:طائر|طيار|الرحلة الجوية|flight)/i.test(msg) && !/(?:السيار|العربي|الاستقبال|التحرك)/.test(msg)) {
    const clockMatch = msg.match(/(?:الوصل|الوصول)\\s*(?:الساع[ةه]\\s*)?(\\d{1,2}(?::\\d{2})?\\s*(?:صباحا|صباح|مساء|عصرا|ظهرا|فجرا|ليلا|am|pm))/iu);
    if (clockMatch) {
      msg = msg + '\\nموعد السيارة الساعة ' + clockMatch[1];
    }
  }

  item.rawUserMessage = item.userMessage;
  item.userMessage = msg;
}
return [{ json: item }];`;

new vm.Script('(function(){\n' + normalizeTurnInputCode + '\n})');
console.log('Syntax OK! len=', normalizeTurnInputCode.length);

function runNorm({ userMessage, lastBot = '', hist = [], remote_jid = '96560400776@s.whatsapp.net' }) {
  const history_records = [...hist];
  if (lastBot) history_records.push({ role: 'assistant', content: lastBot });
  const fn = new Function('$json', '$', normalizeTurnInputCode);
  const $ = (name) => {
    if (name === 'WhatsApp Event') return { first: () => ({ json: { remote_jid, message: { chat: { id: 'wa|n8n|' + remote_jid } } } }) };
    if (name === 'Get Chat History') return { all: () => [] };
    throw new Error('Unexpected node: ' + name);
  };
  return fn({ inputType: 'text', userMessage, history_records }, $)[0].json;
}

// Test 1: "سعر التوصيل ١٧٥ ؟" must NOT remain "التوصيل 175"
const t1 = runNorm({ userMessage: 'سعر التوصيل ١٧٥ ؟' });
assert.ok(!/التوصيل\s*175/.test(t1.userMessage), 'Must neutralize التوصيل before price: ' + t1.userMessage);
assert.strictEqual(t1.rawUserMessage, 'سعر التوصيل ١٧٥ ؟');
console.log('Test 1 PASS: Price question neutralized ->', JSON.stringify(t1.userMessage));

// Test 2: "واحدة او اثنان بالكثير" when asked about bags -> appends "2 شنط"
const t2 = runNorm({ userMessage: 'واحدة او اثنان بالكثير', lastBot: 'كم عدد الشنط؟' });
assert.ok(t2.userMessage.includes('2 شنط'), 'Expected 2 شنط, got: ' + t2.userMessage);
console.log('Test 2 PASS: Natural Arabic bag range ->', JSON.stringify(t2.userMessage));

// Test 3: "واحد صغيرة" when asked about bags -> appends "1 شنط"
const t3 = runNorm({ userMessage: 'واحد صغيرة', lastBot: 'عشان أرشّح لك سيارة مناسبة، كم شنطة معكم؟' });
assert.ok(t3.userMessage.includes('1 شنط'), 'Expected 1 شنط, got: ' + t3.userMessage);
console.log('Test 3 PASS: "واحد صغيرة" ->', JSON.stringify(t3.userMessage));

// Test 4: "باسم احمد السلطان \n60400776" matching WhatsApp JID 96560400776 -> appends "+96560400776"!
const t4 = runNorm({ userMessage: 'باسم احمد السلطان \n60400776', lastBot: 'أرسل اسمك الكامل ورقم جوالك.' });
assert.ok(t4.userMessage.includes('+96560400776'), 'Expected +96560400776, got: ' + t4.userMessage);
console.log('Test 4 PASS: Local phone auto-completed from WhatsApp JID ->', JSON.stringify(t4.userMessage));

// Test 5: "الرقم الدولي الكويتي" after previous local "60400776" -> appends "+96560400776"!
const t5 = runNorm({
  userMessage: 'الرقم الدولي الكويتي',
  hist: [{ role: 'user', content: '60400776' }],
  lastBot: 'أرسل رقم التواصل كاملًا مع رمز الدولة، لو سمحت.'
});
assert.ok(t5.userMessage.includes('+96560400776'), 'Expected +96560400776, got: ' + t5.userMessage);
console.log('Test 5 PASS: Country name resolves international phone ->', JSON.stringify(t5.userMessage));

// Test 6: "الوصل ١١ صباحا مطار جدة" when asked for car time -> appends "موعد السيارة الساعة 11 صباحا"
const t6 = runNorm({
  userMessage: 'الوصل ١١ صباحا مطار جدة',
  lastBot: 'كم عدد الركاب؟ ومتى تبغون السيارة بالساعة، صباح أو مساء؟'
});
assert.ok(t6.userMessage.includes('موعد السيارة الساعة 11 صباحا'), 'Expected car time cue, got: ' + t6.userMessage);
console.log('Test 6 PASS: "الوصل ١١ صباحا" disambiguated as car pickup time ->', JSON.stringify(t6.userMessage));

// Test 7: "ازواج" -> appends "2 ركاب"
const t7 = runNorm({ userMessage: 'ازواج' });
assert.ok(t7.userMessage.includes('2 ركاب'), 'Expected 2 ركاب, got: ' + t7.userMessage);
console.log('Test 7 PASS: "ازواج" ->', JSON.stringify(t7.userMessage));

console.log('ALL 7 SULTAN ROOT-CAUSE TESTS PASSED!');
