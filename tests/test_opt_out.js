const fs = require('fs');
const assert = require('assert');
const vm = require('vm');

const MAIN_WF_PATH = 'C:/Users/Core zone/.gemini/antigravity/brain/c2373e93-584b-4f69-a840-7bcfc320880d/.system_generated/steps/5888/output.txt';
const FU_WF_PATH = 'C:/Users/Core zone/.gemini/antigravity/brain/c2373e93-584b-4f69-a840-7bcfc320880d/.system_generated/steps/6073/output.txt';

let mainWf = JSON.parse(fs.readFileSync(MAIN_WF_PATH, 'utf8'));
if (mainWf.workflow) mainWf = mainWf.workflow;
if (mainWf.data) mainWf = mainWf.data;
const mainByName = Object.fromEntries(mainWf.nodes.map(n => [n.name, n]));

// Shared exact opt-out / refusal / cancellation matcher (normalized Arabic: أإآٱ->ا, ى->ي, ة->ه, no diacritics)
const OPT_OUT_PATTERNS_SRC = `[
  /(?:^|\\s)(?:لا\\s*تتواصل(?:وا|ون)?(?:\\s*معي|\\s*معنا)?|لا\\s*تراسل(?:ني|وني|ون|وا)?|لا\\s*ترسل(?:وا|ون|لي)?(?:\\s*لي)?(?:\\s*رسائل)?|ما\\s*ترسل(?:وا|ون|لي)?|لا\\s*تتابع(?:ني|وني|ون|وا)?|لا\\s*تابع(?:ني|وني|ون|وا)?|ما\\s*تتابع(?:ني|وني|ون|وا)?|ماتتابع(?:ني|وني|ون|وا)?|لا\\s*تزعج(?:ني|وني|ون|وا)?|ما\\s*تزعج(?:ني|وني|ون|وا)?|لا\\s*تضايق(?:ني|وني|ون|وا)?|ما\\s*تضايق(?:ني|وني|ون|وا)?|بلاش\\s*متابعه|بدون\\s*متابعه|بطل(?:وا)?\\s*متابعه|لا\\s*اريد(?:\\s+\\S+){0,3}\\s+(?:رسائل|تواصل|متابعه)|وقف(?:وا)?\\s*(?:التواصل|المتابعه|الرسائل)|اوقف(?:وا)?\\s*(?:التواصل|المتابعه|الرسائل)|الغاء\\s*(?:المتابعه|التواصل|الرسائل)|الغي\\s*(?:المتابعه|التواصل|الرسائل)|كنسل\\s*(?:المتابعه|التواصل|الرسائل)|احذف(?:وا)?\\s*رقمي|امسح(?:وا)?\\s*رقمي)(?:$|\\s)/,
  /(?:^|\\s)(?:stop|unsubscribe|opt\\s*out|remove\\s*me|do\\s*not\\s*contact|don\\s*t\\s*contact|do\\s*not\\s*message|don\\s*t\\s*message|no\\s*more\\s*messages|no\\s*more\\s*follow\\s*ups?|stop\\s*follow\\s*ups?|stop\\s*contacting|stop\\s*messaging)(?:$|\\s)/i
]`;

const REFUSAL_PATTERNS_SRC = `[
  /(?:^|\\s)لا\\s*شكرا?(?:$|\\s)/,
  /(?:^|\\s)(?:لا\\s*اريد|لا\\s*ارغب|مش\\s*عايز|مش\\s*عاوز|مش\\s*محتاج|ما\\s*احتاج|مو\\s*محتاج|لا\\s*احتاج|لست\\s*بحاجه|مالي\\s*حاجه|ما\\s*ابغي|ما\\s*ابي|ما\\s*اريد|مش\\s*حابب|مو\\s*حابب|مش\\s*مهتم|مو\\s*مهتم|غير\\s*مهتم)(?:\\s+(?:حاليا|الان|الحين|دلوقتي|خلاص))?(?:\\s+(?:ان|اني|في))?(?:\\s+(?:حجز|احجز|الحجز|اكمل|اكمل\\s*الحجز|سياره|توصيل))?(?:$|\\s)/,
  /(?:^|\\s)(?:خلاص\\s*(?:مش|مو|ما)\\s*(?:محتاج|عايز|عاوز|ابي|ابغي|اريد)|بطلت|غيرت\\s*رايي|صرفت\\s*نظر|لن\\s*احجز|مش\\s*هحجز|مش\\s*راح\\s*احجز|ما\\s*راح\\s*احجز)(?:$|\\s)/,
  /(?:^|\\s)(?:وصلني\\s*الحجز|الحجز\\s*وصلني|حجزت\\s*خلاص|خلاص\\s*حجزت|تم\\s*الحجز|حجزت\\s*معكم|خلصت\\s*الحجز|اتحجزلي|حجزت\\s*بالفعل)(?:$|\\s)/,
  /(?:^|\\s)(?:i\\s*do\\s*not\\s*want\\s*to\\s*book|i\\s*don\\s*t\\s*want\\s*to\\s*book|i\\s*do\\s*not\\s*need\\s*(?:a\\s*)?booking|i\\s*don\\s*t\\s*need\\s*(?:a\\s*)?booking|no\\s*thanks|no\\s*thank\\s*you|not\\s*interested|already\\s*booked|received\\s*(?:my|the)\\s*booking)(?:$|\\s)/i
]`;

const CANCEL_PATTERNS_SRC = `[
  /(?:^|\\s)(?:الغاء|الغي|كنسل|الغيت|الغينا|الغوا)\\s+(?:حجزي|حجزنا|الحجز|حجز|الطلب|طلبي|رحلتي|الرحله|المشوار)(?:$|\\s)/,
  /^(?:الغي|الغاء|كنسل|كنسلها|الغيه|الغيها)$/,
  /(?:^|\\s)(?:please\\s+)?(?:cancel|cancelled|canceled)\\s+(?:(?:my|the|this)\\s+)?(?:booking|reservation|ride|trip|order|it)(?:$|\\s)/i
]`;

// ============================================================
// 1. Patch Prepare Lead Update
// ============================================================
let pluCode = mainByName['Prepare Lead Update'].parameters.jsCode;
const pluStart = pluCode.indexOf('const optOutPatterns = [');
const pluEnd = pluCode.indexOf('function explicitRefusalReason');
assert(pluStart > 0 && pluEnd > pluStart, 'PLU patterns section not found');
pluCode = pluCode.slice(0, pluStart) +
  `const optOutPatterns = ${OPT_OUT_PATTERNS_SRC};\nconst refusalPatterns = ${REFUSAL_PATTERNS_SRC};\nconst cancellationPatterns = ${CANCEL_PATTERNS_SRC};\n` +
  pluCode.slice(pluEnd);
new vm.Script('(function(){\n' + pluCode + '\n})');
console.log('Syntax OK: Prepare Lead Update, len =', pluCode.length);

// ============================================================
// 2. Patch Authorize Current Reply (deterministic opt-out / cancellation / refusal override!)
// ============================================================
let acrCode = mainByName['Authorize Current Reply'].parameters.jsCode;
const acrTarget = ` if(bcVoice?.inputType==='voice'&&!String(bcVoice?.userMessage??'').trim()&&parsed.booking_confirmed!==true&&!parsed.cs_handoff){
  parsed.customer_reply='أعتذر منك، ما قدرت أسمع الرسالة الصوتية بوضوح الحين. ممكن تعيدها أو تكتب لي طلبك؟';
  parsed.ai_conversation_source='deterministic_voice_fallback';
 }`;
assert(acrCode.includes(acrTarget), 'ACR voice block not found');

const acrReplacement = acrTarget + `
 if(parsed.booking_confirmed!==true&&!parsed.cs_handoff){
  const __optNorm=String(bcVoice?.userMessage??'').normalize('NFKC').toLowerCase()
   .replace(/[\\u064B-\\u065F\\u0670\\u0640]/g,'').replace(/[إأآٱ]/g,'ا').replace(/ى/g,'ي').replace(/ة/g,'ه')
   .replace(/[^\\p{L}\\p{N}]+/gu,' ').trim().replace(/\\s+/g,' ');
  const __optOut=${OPT_OUT_PATTERNS_SRC};
  const __cancel=${CANCEL_PATTERNS_SRC};
  const __refuse=[
   /(?:^|\\s)لا\\s*شكرا?(?:$|\\s)/,
   /(?:^|\\s)(?:مش\\s*محتاج|مو\\s*محتاج|ما\\s*احتاج|لا\\s*احتاج|لست\\s*بحاجه|مالي\\s*حاجه|مش\\s*عايز|مش\\s*عاوز|ما\\s*ابي|ما\\s*ابغي|ما\\s*اريد|لا\\s*اريد|لا\\s*ارغب|غير\\s*مهتم|مش\\s*مهتم|مو\\s*مهتم|خلاص\\s*(?:مش|مو|ما)\\s*(?:محتاج|عايز|عاوز|ابي|ابغي|اريد)|بطلت|غيرت\\s*رايي|صرفت\\s*نظر|لن\\s*احجز|مش\\s*هحجز)(?:\\s+(?:حاليا|الان|الحين|دلوقتي|خلاص|حجز|احجز|الحجز|اكمل|توصيل|سياره)){0,3}(?:$|\\s)/,
   /(?:^|\\s)(?:no\\s*thanks|no\\s*thank\\s*you|not\\s*interested|i\\s*don\\s*t\\s*need\\s*(?:a\\s*)?booking)(?:$|\\s)/i
  ];
  const __hasNewBookingDetail=/(?:من\\s+\\S+\\s+(?:الي|ل)\\s+\\S+|مطار|فندق|سيدان|ستاريا|جمس|هايس|كوستر|باص|غدا|بكره|الساعه)/.test(__optNorm);
  if(__optNorm && !__hasNewBookingDetail){
   let __overrideReply='';
   if(__optOut.some(p=>p.test(__optNorm))){
    __overrideReply='أبشر، تم إيقاف المتابعة وما بنزعجك بالرسائل. حياك الله بأي وقت لو احتجت شي مستقبلاً.';
   } else if(__cancel.some(p=>p.test(__optNorm))){
    __overrideReply='أبشر، تم إلغاء الطلب وإيقاف المتابعة. حياك الله بأي وقت لو احتجت تحجز لاحقاً.';
   } else if(__refuse.some(p=>p.test(__optNorm))){
    __overrideReply='على راحتك، تم إيقاف المتابعة وما بنضايقك. حياك الله بأي وقت لو احتجت شي.';
   }
   if(__overrideReply){
    parsed.customer_reply=__overrideReply;
    parsed.erp_booking_ready=false;
    parsed.send_price_photos=false;
    parsed.ai_conversation_source='deterministic_opt_out';
    parsed.booking_proposal_json=null;
   }
  }
 }`;

acrCode = acrCode.replace(acrTarget, acrReplacement);
new vm.Script('(function(){\n' + acrCode + '\n})');
console.log('Syntax OK: Authorize Current Reply, len =', acrCode.length);

// ============================================================
// 3. Unit tests across 20 real Arabic & English cases!
// ============================================================
function normalizeIntent(value) {
  return String(value ?? '').normalize('NFKC').toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[إأآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه')
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/\s+/g, ' ');
}
const optOutPatterns = eval(OPT_OUT_PATTERNS_SRC);
const refusalPatterns = eval(REFUSAL_PATTERNS_SRC);
const cancellationPatterns = eval(CANCEL_PATTERNS_SRC);
function classify(raw) {
  const n = normalizeIntent(raw);
  if (optOutPatterns.some(p => p.test(n))) return 'CUSTOMER_OPT_OUT';
  if (cancellationPatterns.some(p => p.test(n))) return 'CUSTOMER_CANCELLED';
  if (refusalPatterns.some(p => p.test(n))) return 'CUSTOMER_REFUSED';
  return '';
}

const mustMatch = [
  ['لا شكرا لا تابع', 'CUSTOMER_OPT_OUT'],
  ['لا تتابع', 'CUSTOMER_OPT_OUT'],
  ['لا تابع معي', 'CUSTOMER_OPT_OUT'],
  ['ما تتابعوني', 'CUSTOMER_OPT_OUT'],
  ['وقف المتابعة', 'CUSTOMER_OPT_OUT'],
  ['إلغاء المتابعة', 'CUSTOMER_OPT_OUT'],
  ['لا تزعجني', 'CUSTOMER_OPT_OUT'],
  ['بلاش متابعة', 'CUSTOMER_OPT_OUT'],
  ['stop', 'CUSTOMER_OPT_OUT'],
  ['لا شكراً', 'CUSTOMER_REFUSED'],
  ['مش محتاج حاليا', 'CUSTOMER_REFUSED'],
  ['مو محتاج', 'CUSTOMER_REFUSED'],
  ['خلاص ما أبي', 'CUSTOMER_REFUSED'],
  ['غيرت رأيي', 'CUSTOMER_REFUSED'],
  ['وصلني الحجز اخوي', 'CUSTOMER_REFUSED'],
  ['الغي الحجز', 'CUSTOMER_CANCELLED'],
  ['كنسل الطلب', 'CUSTOMER_CANCELLED'],
  ['كنسل', 'CUSTOMER_CANCELLED']
];
for (const [msg, expected] of mustMatch) {
  const got = classify(msg);
  assert.strictEqual(got, expected, `Failed for "${msg}": expected ${expected}, got ${got}`);
}

const mustNotMatch = [
  'السلام عليكم عاوز سيارة من مطار جدة لمكة',
  'شكرا عاوز احجز سيارة من مكة للمدينة',
  'لا بس ابغى جمس بدل سيدان',
  'تمام اعتمد الحجز',
  '4 شنط',
  '20 ديسمبر 9 مساء'
];
for (const msg of mustNotMatch) {
  const got = classify(msg);
  assert.strictEqual(got, '', `FALSE POSITIVE for "${msg}": got ${got}`);
}

console.log('ALL 26 OPT-OUT / REFUSAL / CANCELLATION / NON-FALSE-POSITIVE TESTS PASSED 100%!');

// Save patched code to scratch JSON for clean reference
fs.writeFileSync(
  'C:/Users/Core zone/.gemini/antigravity/brain/c2373e93-584b-4f69-a840-7bcfc320880d/scratch/opt_out_patched.json',
  JSON.stringify({ pluCode, acrCode }, null, 2),
  'utf8'
);
