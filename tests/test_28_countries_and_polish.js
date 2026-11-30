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
    asksPhone = /رقم\\s*(?:الجوال|الهاتف|التواصل|التلفون)|رمز\\s*الدول|مفتاح\\s*الدول|اي\\s*دول[ةه]|أي\\s*دول[ةه]/.test(fullBot);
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

  // Natural couple / passenger phrasing ("ازواج", "أنا وزوجتي", "شخصين")
  if (!/\\d+\\s*(?:ركاب|راكب|اشخاص|أشخاص|افراد|أفراد)/.test(msg)) {
    if (/(?:^|\\s)(?:ازواج|أزواج|انا\\s*وزوجتي|أنا\\s*وزوجتي|شخصين|شخصان|فردين|راكبين)(?=$|\\s|[،,.!؟?])/u.test(msg)) {
      msg = msg + '\\n2 ركاب';
    } else if (asksAdults && !asksBags && !asksTime) {
      const mPax = /^(?:فقط\\s*)?(\\d{1,2})\\s*(?:فقط|بس|اشخاص|أشخاص|افراد|أفراد)?$/u.exec(trimmed);
      if (mPax && Number(mPax[1]) >= 1) msg = msg + '\\n' + Number(mPax[1]) + ' ركاب';
    }
  }

  // 4. Smart 28-Country Phone Resolution:
  //    Rule A: Local number matches WhatsApp chat JID suffix -> auto-use '+' + waDigits immediately.
  //    Rule B: Different number (in current msg or recent msg) + country name -> look up 28-country dial code & build '+' + cc + number.
  //    Rule C: Different number WITHOUT country code and WITHOUT country name -> do NOT guess!
  const waJid = String(waEvent.remote_jid || waEvent.message?.chat?.id || '');
  const waDigitsMatch = waJid.match(/(\\d{10,15})@s\\.whatsapp\\.net/);
  const waDigits = waDigitsMatch ? waDigitsMatch[1] : '';
  const compactPhoneCheck = msg.replace(/[\\s().-]/g, '');
  const hasIntlPhone = /(?:\\+|00)[1-9]\\d{7,14}/.test(compactPhoneCheck);

  if (!hasIntlPhone) {
    const countryCodes = [
      ['966', /(?:السعودي[ةه]|سعودي[ةه]?|\\bsaudi\\b|\\bksa\\b)/iu],
      ['965', /(?:الكويت|كويتي[ةه]?|\\bkuwaiti?\\b)/iu],
      ['971', /(?:الإمارات|الامارات|إماراتي[ةه]?|اماراتي[ةه]?|دبي|أبوظبي|ابوظبي|\\buae\\b|\\bemirat(?:es|i)\\b|\\bdubai\\b)/iu],
      ['974', /(?:قطري?[ةه]?|الدوح[ةه]|\\bqatari?\\b|\\bdoha\\b)/iu],
      ['973', /(?:البحرين|بحريني[ةه]?|\\bbahraini?\\b)/iu],
      ['962', /(?:الأردن|الاردن|أردني[ةه]?|اردني[ةه]?|\\bjordan(?:ian)?\\b)/iu],
      ['968', /(?:سلطن[ةه]\\s*عمان|عماني[ةه]?|عُمان|(?:^|[\\s،,])عمان(?=$|[\\s،,.!؟?])|\\bomani?\\b)/iu],
      ['20', /(?:مصري?[ةه]?|(?:^|[\\s،,])مصر(?=$|[\\s،,.!؟?])|\\begypt(?:ian)?\\b)/iu],
      ['964', /(?:العراق|عراقي[ةه]?|\\biraqi?\\b)/iu],
      ['967', /(?:اليمن|يمني[ةه]?|\\byemeni?\\b)/iu],
      ['212', /(?:المغرب|مغربي[ةه]?|\\bmorocc(?:o|an)\\b)/iu],
      ['213', /(?:الجزائر|جزائري[ةه]?|\\balgeri(?:a|an)\\b)/iu],
      ['216', /(?:تونسي?[ةه]?|\\btunisi(?:a|an)\\b)/iu],
      ['218', /(?:ليبيا|ليبي[ةه]?|\\bliby(?:a|an)\\b)/iu],
      ['249', /(?:السودان|سوداني[ةه]?|\\bsudan(?:ese)?\\b)/iu],
      ['961', /(?:لبنان|لبناني[ةه]?|\\bleban(?:on|ese)\\b)/iu],
      ['963', /(?:سوريا|سوري[ةه]?|\\bsyri(?:a|an)\\b)/iu],
      ['970', /(?:فلسطين|فلسطيني[ةه]?|\\bpalestin(?:e|ian)\\b)/iu],
      ['92', /(?:باكستان|باكستاني[ةه]?|\\bpakistani?\\b)/iu],
      ['91', /(?:الهند|هندي[ةه]?|\\bindia(?:n)?\\b)/iu],
      ['62', /(?:إندونيسيا|اندونيسيا|إندونيسي|اندونيسي|\\bindonesi(?:a|an)\\b)/iu],
      ['60', /(?:ماليزيا|ماليزي[ةه]?|\\bmalaysi(?:a|an)\\b)/iu],
      ['90', /(?:تركيا|تركي[ةه]?|\\bturk(?:ey|ish)|\\btürkiye\\b)/iu],
      ['44', /(?:بريطانيا|بريطاني[ةه]?|إنجلترا|انجلترا|لندن|\\buk\\b|\\bbrit(?:ain|ish)\\b|\\bengland\\b)/iu],
      ['1', /(?:أمريكا|امريكا|أمريكي|امريكي|كندا|كندي|\\busa\\b|\\bamerican?\\b|\\bcanad(?:a|ian)\\b)/iu],
      ['33', /(?:فرنسا|فرنسي[ةه]?|\\bfrance\\b|\\bfrench\\b)/iu],
      ['49', /(?:ألمانيا|المانيا|ألماني|الماني|\\bgerman(?:y)?\\b)/iu],
      ['880', /(?:بنغلاديش|بنجلاديش|بنغالي|بنجالي|\\bbangladesh(?:i)?\\b)/iu]
    ];

    const localMatch = msg.match(/(?:^|[^\\d+])(0?\\d{7,12})(?=$|[^\\d])/);
    const localRaw = localMatch ? localMatch[1] : '';
    const localCore = localRaw ? localRaw.replace(/^0+/, '') : '';

    // Rule A: Same as WhatsApp JID!
    const matchesWaSuffix = Boolean(
      localCore &&
      localCore.length >= 7 &&
      waDigits &&
      (waDigits === localCore || (waDigits.endsWith(localCore) && waDigits.length - localCore.length >= 1 && waDigits.length - localCore.length <= 4))
    );

    if (matchesWaSuffix) {
      msg = msg + '\\n+' + waDigits;
    } else if (localCore || asksPhone || /(?:رقم|جوال|هاتف|دولي|رمز|مفتاح|كود|number|code)/iu.test(msg)) {
      // Rule B: Country name mentioned (with different number in current msg OR previous msg, or matching waDigits)
      const matchedCountry = countryCodes.find(([, rx]) => rx.test(msg));
      if (matchedCountry) {
        const cc = matchedCountry[0];
        let resolvedPhone = '';
        if (localCore && localCore.length >= 7) {
          resolvedPhone = localCore.startsWith(cc) && localCore.length >= cc.length + 7
            ? ('+' + localCore)
            : ('+' + cc + localCore);
        } else {
          const prevUserTexts = hist.filter(r => r && r.role === 'user').slice(-3).map(r => toAsciiDigits(String(r.content || ''))).reverse();
          for (const t of prevUserTexts) {
            const lm = t.match(/(?:^|[^\\d+])(0?\\d{7,12})(?=$|[^\\d])/);
            if (lm) {
              const core = lm[1].replace(/^0+/, '');
              if (core.length >= 7) {
                resolvedPhone = core.startsWith(cc) && core.length >= cc.length + 7 ? ('+' + core) : ('+' + cc + core);
                break;
              }
            }
          }
          if (!resolvedPhone && waDigits && waDigits.startsWith(cc)) {
            resolvedPhone = '+' + waDigits;
          }
        }
        if (resolvedPhone) msg = msg + '\\n' + resolvedPhone;
      }
      // Rule C: Different number without country name -> leave untouched so AI politely asks which country!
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
  const history_records = [...hist, ...(lastBot ? [{ role: 'assistant', content: lastBot }] : [])];
  const fn = new Function('$json', '$', normalizeTurnInputCode);
  return fn({ inputType: 'text', userMessage, history_records }, (name) => {
    if (name === 'WhatsApp Event') return { first: () => ({ json: { remote_jid, message: { chat: { id: 'wa|n8n|' + remote_jid } } } }) };
    if (name === 'Get Chat History') return { all: () => [] };
    throw new Error('Unexpected node: ' + name);
  })[0].json;
}

// 1. Same number as WhatsApp JID (60400776 on 96560400776) -> +96560400776 immediately!
assert.ok(runNorm({ userMessage: '60400776', lastBot: 'أرسل اسمك ورقم جوالك' }).userMessage.includes('+96560400776'));
console.log('PASS 1: Same number as WhatsApp JID -> +96560400776');

// 2. DIFFERENT number + country name in SAME message (Kuwaiti user booking for Egyptian relative: "01012345678 رقم مصري")
const diffSameMsg = runNorm({ userMessage: 'احمد علي 01012345678 رقم مصري', lastBot: 'أرسل اسمك ورقم جوالك' });
assert.ok(diffSameMsg.userMessage.includes('+201012345678'), 'Expected +201012345678, got: ' + diffSameMsg.userMessage);
console.log('PASS 2: Different number + country in same msg -> +201012345678');

// 3. DIFFERENT number in msg 1 ("0501234567"), NO country -> MUST NOT GUESS!
const diffNoCountry = runNorm({ userMessage: '0501234567', lastBot: 'أرسل اسمك ورقم جوالك', remote_jid: '96560400776@s.whatsapp.net' });
assert.ok(!diffNoCountry.userMessage.includes('+'), 'Must NOT guess country when different from WhatsApp JID and no country named!');
console.log('PASS 3: Different number WITHOUT country -> does NOT guess!');

// 4. THEN customer replies in msg 2: "سعودي" -> resolves previous "0501234567" to "+966501234567"!
const diffNextMsg = runNorm({
  userMessage: 'سعودي',
  hist: [{ role: 'user', content: '0501234567' }],
  lastBot: 'فضلاً الرقم مع رمز الدولة؟',
  remote_jid: '96560400776@s.whatsapp.net'
});
assert.ok(diffNextMsg.userMessage.includes('+966501234567'), 'Expected +966501234567, got: ' + diffNextMsg.userMessage);
console.log('PASS 4: Different number + country in follow-up msg -> +966501234567');

// 5. Pilgrim countries: Pakistani ("03001234567 باكستاني"), Turkish ("05321234567 Turkish"), UK ("07911123456 بريطانيا")
assert.ok(runNorm({ userMessage: '03001234567 باكستاني' }).userMessage.includes('+923001234567'));
assert.ok(runNorm({ userMessage: '05321234567 Turkish' }).userMessage.includes('+905321234567'));
assert.ok(runNorm({ userMessage: '07911123456 بريطانيا' }).userMessage.includes('+447911123456'));
console.log('PASS 5: International pilgrim countries (Pakistan +92, Turkey +90, UK +44)');

// 6. Route mention ("جاي من مصر إلى مطار جدة") without phone context MUST NOT inject any phone!
const routeMention = runNorm({ userMessage: 'مسافر من مصر إلى مطار جدة يوم 5 ديسمبر', lastBot: 'من وين الاستلام ووين التوصيل؟' });
assert.ok(!routeMention.userMessage.includes('+20'), 'Route mention must not inject phone');
console.log('PASS 6: Route country mention does not falsely trigger phone logic');

console.log('ALL 6 PHONE & COUNTRY DICTIONARY TESTS PASSED!');
