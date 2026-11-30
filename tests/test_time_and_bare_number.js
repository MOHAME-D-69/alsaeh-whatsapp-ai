const fs = require('fs');
const assert = require('assert');
const vm = require('vm');

const LIVE_WF_PATH = 'C:/Users/Core zone/.gemini/antigravity/brain/c2373e93-584b-4f69-a840-7bcfc320880d/.system_generated/steps/5888/output.txt';
const raw = fs.readFileSync(LIVE_WF_PATH, 'utf8');
let wf = JSON.parse(raw);
if (wf.workflow) wf = wf.workflow;
if (wf.data) wf = wf.data;
const byName = Object.fromEntries(wf.nodes.map(n => [n.name, n]));

const normalizeTurnInputCode = `const item = { ...($json || {}) };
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

if (item.inputType !== 'ticket' && typeof item.userMessage === 'string' && item.userMessage.trim()) {
  let msg = item.userMessage;

  // 0. If customer replied with a quoted message and only sent a pointer/symbol/short confirmation
  // (e.g., quoting their own "20 ديسمبر 9 مسائا" and replying "-" or "اهو" or "فوق" or "أبي هذي"),
  // expand msg with the quoted text BEFORE Build Context Base so deterministic extractors capture it!
  let rawQuoted = null;
  try {
    const ev = $('WhatsApp Event').first().json || {};
    rawQuoted = ev.quoted_reply || ev.message?.reply_to_message || null;
  } catch {}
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
        if (isSymbolOrPointer) {
          msg = quotedText;
        } else if (isShortChoice) {
          msg = trimmedOrig + ' ' + quotedText;
        }
      }
    }
  }

  // 1. Normalize common Arabic time-period typos
  msg = normalizeArabicTime(msg);

  // 2. Disambiguate bare-number answers (e.g., "4", "٤", "أربعة") using the last assistant question clause
  const trimmed = msg.trim();
  const asciiDigits = trimmed.replace(/[٠-٩۰-۹]/g, ch => String(ch.charCodeAt(0) - (ch.charCodeAt(0) >= 1776 ? 1776 : 1632)));
  const wordNums = {
    'صفر': 0, 'لايوجد': 0, 'مافي': 0, 'بدون': 0,
    'واحد': 1, 'واحدة': 1, 'واحده': 1, '١': 1,
    'اثنين': 2, 'اثنان': 2, 'اتنين': 2, 'تنين': 2,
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
  if (/^\\d{1,2}$/.test(asciiDigits)) {
    bareNum = Number(asciiDigits);
  } else {
    const cleanWord = trimmed.replace(/[\\u064b-\\u065f\\u0640.!؟?،,]/g, '').replace(/\\s+/g, '');
    if (Object.prototype.hasOwnProperty.call(wordNums, cleanWord)) {
      bareNum = wordNums[cleanWord];
    }
  }

  if (bareNum !== null) {
    const hist = Array.isArray(item.history_records) ? item.history_records : [];
    const lastBot = hist.filter(r => r && r.role === 'assistant' && String(r.content || '').trim()).at(-1);
    if (lastBot) {
      const clauses = String(lastBot.content).split(/[.!\\n]+/).map(s => s.trim()).filter(Boolean);
      const qClause = clauses.slice().reverse().find(c => /[؟?]$/.test(c)) || clauses.at(-1) || '';
      const asksBags = /شنط|حقائب|حقيب[ةه]|شنط[ةه]/.test(qClause);
      const asksAdults = /ركاب|راكب|أشخاص|اشخاص|أفراد|افراد|مسافر/.test(qClause);
      const asksCars = /عدد\\s*(?:ال)?(?:سيار|عربي)/.test(qClause);
      const asksTime = /ساع[ةه]|موعد|وقت|صباح|مساء/.test(qClause);

      if (asksBags && !asksAdults && !asksTime) {
        msg = bareNum === 0 ? 'بدون شنط' : (bareNum + ' شنط');
      } else if (asksAdults && !asksBags && !asksTime && bareNum >= 1) {
        msg = bareNum + ' ركاب';
      } else if (asksCars && !asksBags && !asksAdults && !asksTime && bareNum >= 1) {
        msg = bareNum + ' سيارات';
      }
    }
  }

  item.rawUserMessage = item.userMessage;
  item.userMessage = msg;
}
return [{ json: item }];`;

new vm.Script('(function(){\n' + normalizeTurnInputCode + '\n})');
console.log('Syntax OK: Normalize Turn Input v2, len =', normalizeTurnInputCode.length);

const bcb = byName['Build Context Base'].parameters.jsCode;
const convEnd = bcb.indexOf('function alsaehVehicleDialogueIntent', bcb.indexOf('const Conversation=(()=>'));
const Conversation = new Function(bcb.slice(0, convEnd) + '\nreturn Conversation;')();

function runNormalizeTurn(userMessage, history_records = [], quoted_reply = null, chatRows = []) {
  const fn = new Function('$json', '$', normalizeTurnInputCode);
  const $ = (name) => ({
    first: () => ({ json: name === 'WhatsApp Event' ? { quoted_reply } : {} }),
    all: () => name === 'Get Chat History' ? chatRows.map(r => ({ json: r })) : []
  });
  return fn({ userMessage, inputType: 'text', history_records }, $)[0].json;
}

// Test 8 (EXACT screenshot 7:15 PM!): user quotes own "20 ديسمبر 9 مسائا" and sends "-"
const t8 = runNormalizeTurn(
  '-',
  [{ role: 'assistant', content: 'تم، الدفع كاش عند السائق. باقي تحديد موعد السيارة بالساعة، صباح أو مساء؟' }],
  { stanza_id: 'MSG_OLD', text: '20 ديسمبر 9 مسائا', message_type: 'text' },
  [{ id: 1080, role: 'user', content: '20 ديسمبر 9 مسائا', provider_message_id: 'MSG_OLD' }]
);
assert.strictEqual(t8.userMessage, '20 ديسمبر 9 مساء');
let st = Conversation.restore([], 'wa|alsaeh|test', 'alsaeh', 1, Date.now());
st = Conversation.consume(st, t8.userMessage, 10, [], Date.now());
assert.strictEqual(st.fields.start_date, '2026-12-20');
assert.strictEqual(st.fields.arrival_time, '21:00');
console.log('Test 8 PASS: Quoting own "20 ديسمبر 9 مسائا" with "-" -> start_date=2026-12-20, arrival_time=21:00!');

// Test 9: Quoting own message with "اهو" or "👆"
const t9 = runNormalizeTurn(
  '👆',
  [],
  { stanza_id: 'MSG_OLD', text: '20 ديسمبر 9 مسائا', message_type: 'text' },
  [{ id: 1080, role: 'user', content: '20 ديسمبر 9 مسائا', provider_message_id: 'MSG_OLD' }]
);
assert.strictEqual(t9.userMessage, '20 ديسمبر 9 مساء');
console.log('Test 9 PASS: Quoting own message with 👆 expands and normalizes!');

// Test 10: Quoting single-option assistant message "سيارة جمس بـ 300 ريال" with "أبي هذي"
const t10 = runNormalizeTurn(
  'أبي هذي',
  [],
  { stanza_id: 'BOT_1', text: 'سيارة جمس بـ 300 ريال', message_type: 'text' },
  [{ id: 1081, role: 'assistant', content: 'سيارة جمس بـ 300 ريال', provider_message_id: 'BOT_1' }]
);
assert.strictEqual(t10.userMessage, 'أبي هذي سيارة جمس بـ 300 ريال');
console.log('Test 10 PASS: Quoting single-option assistant message with "أبي هذي" injects choice!');

// Test 11: Quoting multi-price assistant menu with "تمام" must NOT blindly inject all vehicles
const t11 = runNormalizeTurn(
  'تمام',
  [],
  { stanza_id: 'BOT_2', text: 'سيدان 450 ريال، ستاريا 550 ريال، جمس 900 ريال', message_type: 'text' },
  [{ id: 1082, role: 'assistant', content: 'سيدان 450 ريال، ستاريا 550 ريال، جمس 900 ريال', provider_message_id: 'BOT_2' }]
);
assert.strictEqual(t11.userMessage, 'تمام');
console.log('Test 11 PASS: Multi-price menu guard keeps userMessage untouched!');

console.log('\nALL QUOTED-REPLY EXTRACTION TESTS PASSED 100%!');
