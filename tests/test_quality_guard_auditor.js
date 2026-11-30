const assert = require('assert');
const vm = require('vm');

// Node 1: Audit AI Behavior (0-token fast gate before Needs Quality Guard?)
const auditAiBehaviorCode = `const auth = { ...($('Authorize Current Reply').first().json || {}) };
let ctx = {};
try { ctx = $('Enrich Quoted Reply & Burst').first().json || {}; } catch {}
let histRows = [];
try { histRows = $('Get Chat History').all().map(i => i.json || {}).filter(r => Object.keys(r).length); } catch {}

const reply = String(auth.customer_reply || '').trim();
const lang = String(auth.customer_language || ctx.customer_language || 'ar').trim() || 'ar';
const origMsg = String(ctx.original_customer_message || ctx.userMessage || '').trim();
const sentiment = String(ctx.pre_brain?.sentiment || ctx.dialogue_turn?.sentiment || 'calm').trim();
const isEditSignal = ctx.trip_edit_signal === true;
const isAlreadyBooked = ctx.already_booked_signal === true || !!ctx.external_confirmation;

let compact = {};
try { compact = JSON.parse(String(ctx.compactStateJson || '{}')); } catch { compact = {}; }
const fields = (compact && typeof compact.fields === 'object' && compact.fields) ? compact.fields : {};
const missing = Array.isArray(compact.missing) ? compact.missing : (Array.isArray(ctx.booking_missing_fields) ? ctx.booking_missing_fields : []);
const phase = String(compact.phase || '');

const isStructuredSummary =
  auth.booking_confirmed === true ||
  ['deterministic_confirmation', 'deterministic_summary', 'deterministic_greeting'].includes(String(auth.ai_conversation_source || '')) ||
  /(?:ملخص\\s*الحجز|بيانات\\s*الحجز\\s*المعتمدة|تم\\s*تسجيل\\s*حجزك|Booking\\s*Summary)/i.test(reply);

function normText(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/[\\u064b-\\u065f\\u0640]/g, '')
    .replace(/[إأآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[٠-٩]/g, d => String(d.charCodeAt(0) - 1632))
    .replace(/[^\\p{L}\\p{N}\\s]/gu, ' ')
    .replace(/\\s+/g, ' ')
    .trim();
}

const STOP = new Set(['من','في','علي','عن','الي','و','او','هل','ما','هو','هي','هذا','هذه','لك','لكم','مع','تم','في','ان','the','a','an','to','is','are','for','of','and','you','your','please']);
function tokenSet(s) {
  return new Set(normText(s).split(' ').filter(w => w.length >= 2 && !STOP.has(w)));
}
function jaccard(a, b) {
  const sa = tokenSet(a), sb = tokenSet(b);
  if (!sa.size || !sb.size) return 0;
  let inter = 0;
  for (const w of sa) if (sb.has(w)) inter++;
  return inter / (sa.size + sb.size - inter);
}

const currentReceiptId = Number(ctx.current_receipt_id || 0);
const sortedHist = histRows
  .filter(r => r.content && (!currentReceiptId || Number(r.id || 0) < currentReceiptId))
  .sort((a, b) => Number(a.id || 0) - Number(b.id || 0));

const prevAssistantRows = sortedHist.filter(r => r.role === 'assistant' && r.delivery_state === 'provider_accepted');
const prevReply = prevAssistantRows.length ? String(prevAssistantRows[prevAssistantRows.length - 1].content || '').trim() : '';

const paxVal = fields.adults ?? fields.passengers ?? fields.passengers_count ?? fields.adults_count;
const bagsVal = fields.bags ?? fields.luggage ?? fields.bags_count ?? fields.luggage_count;
const vehicleVal = fields.vehicle ?? fields.vehicle_type;

const flags = [];
const knownSummaryParts = [];
if (fields.pickup_manually) knownSummaryParts.push('pickup=' + fields.pickup_manually);
if (fields.drop_off_manually) knownSummaryParts.push('dropoff=' + fields.drop_off_manually);
if (fields.start_date) knownSummaryParts.push('date=' + fields.start_date);
if (fields.arrival_time) knownSummaryParts.push('time=' + fields.arrival_time);
if (Number(paxVal || 0) > 0) knownSummaryParts.push('passengers=' + paxVal);
if (bagsVal !== undefined && bagsVal !== null && bagsVal !== '') knownSummaryParts.push('bags=' + bagsVal);
if (vehicleVal) knownSummaryParts.push('vehicle=' + vehicleVal);
if (fields['passenger.full_name']) knownSummaryParts.push('name=' + fields['passenger.full_name']);
if (fields['passenger.phone']) knownSummaryParts.push('phone=' + fields['passenger.phone']);

// Flag 1: Language mismatch (non-Arabic customer getting Arabic or non-matching language)
const hasArabicText = /[\\u0600-\\u06FF]{4,}/.test(reply);
if (lang !== 'ar' && (hasArabicText || !['ar', 'en'].includes(lang))) {
  flags.push('LANGUAGE_MISMATCH');
}

// Behavior flags only run on non-deterministic AI chat replies (protect deterministic summaries)
if (!isStructuredSummary && reply.length >= 4) {
  const normR = normText(reply);
  const normP = normText(prevReply);

  // Flag 2: High similarity / repeated reply compared to previous AI reply
  if (normR.length >= 20 && normP.length >= 20) {
    const sim = jaccard(normR, normP);
    if (normR === normP || sim >= 0.62 || (normR.length >= 30 && normP.includes(normR)) || (normP.length >= 30 && normR.includes(normP))) {
      flags.push('REPEATED_REPLY');
    }
  }

  // Flag 3: Asking about a field that is ALREADY known & not being edited
  const hasQuestionCue = /[؟?]/.test(reply) || /(?:كم|متي|وش|ايش|وين|فين|زودني|اعطني|ممكن|فضلا|يرجي|اذكر|what|how many|please provide|share your|could you)/i.test(normR);
  if (hasQuestionCue && !isEditSignal) {
    const checks = [
      { key: 'passengers', known: Number(paxVal || 0) > 0 && !missing.some(m => /^(?:adults|passengers|passengers_count)$/i.test(String(m))), re: /(?:كم\\s*(?:عدد\\s*)?(?:الركاب|راكب|شخص|اشخاص|مسافر|افراد)|عدد\\s*الركاب|how\\s*many\\s*(?:passengers|people|guests))/i },
      { key: 'bags', known: bagsVal !== undefined && bagsVal !== null && bagsVal !== '' && !missing.some(m => /^(?:bags|luggage|bags_count)$/i.test(String(m))), re: /(?:كم\\s*(?:عدد\\s*)?(?:الشنط|شنطه|حقيبه|حقائب)|عدد\\s*(?:الشنط|الحقائب)|how\\s*many\\s*(?:bags|luggage|suitcases))/i },
      { key: 'name', known: Boolean(fields['passenger.full_name']) && !missing.includes('passenger.full_name'), re: /(?:الاسم\\s*الكامل|اسمك\\s*(?:الكامل|الكريم)|ما\\s*هو\\s*اسمك|your\\s*full\\s*name)/i },
      { key: 'phone', known: Boolean(fields['passenger.phone']) && !missing.includes('passenger.phone'), re: /(?:رقم\\s*(?:الجوال|الهاتف|التواصل|التلفون)|your\\s*phone\\s*number)/i },
      { key: 'date', known: Boolean(fields.start_date) && !missing.includes('start_date'), re: /(?:(?:ما\\s*هو|وش|ايش|متي)\\s*تاريخ|تاريخ\\s*(?:الرحله|السفر|الوصول)\\s*(?:المطلوب|؟|\\?)|what\\s*date)/i },
      { key: 'time', known: Boolean(fields.arrival_time) && !missing.includes('arrival_time'), re: /(?:الساعه\\s*كم|كم\\s*الساعه|في\\s*اي\\s*ساعه|(?:ما\\s*هو|وش|ايش)\\s*وقت|وقت\\s*(?:الاستلام|الانطلاق|التحرك)\\s*(?:؟|\\?)|what\\s*time)/i },
      { key: 'route', known: Boolean(fields.pickup_manually && fields.drop_off_manually), re: /(?:من\\s*وين\\s*(?:الاستلام|الانطلاق)|وين\\s*التوصيل|نقطه\\s*الاستلام\\s*والتوصيل|where\\s*is\\s*(?:your\\s*)?pickup)/i }
    ];
    for (const c of checks) {
      if (c.known && c.re.test(normR)) {
        flags.push('ASKED_KNOWN_' + c.key.toUpperCase());
      }
    }
  }

  // Flag 4: Repeated exact question topic across 2 consecutive AI turns even after customer replied with content
  if (prevReply && origMsg.length >= 2 && !flags.includes('REPEATED_REPLY')) {
    const topicChecks = [
      ['passengers', /(?:الركاب|راكب|مسافر|passengers|people)/i],
      ['bags', /(?:الشنط|شنطه|حقائب|حقيبه|bags|luggage)/i],
      ['time', /(?:الساعه|الوقت|وقت الاستلام|what time|pickup time)/i],
      ['date', /(?:التاريخ|تاريخ الرحله|اي يوم|what date)/i],
      ['name_phone', /(?:الاسم الكامل|رقم الجوال|full name|phone number)/i]
    ];
    const prevQ = /[؟?]/.test(prevReply) || /(?:كم|متي|وش|ايش|زودني|فضلا|ممكن|what|how many|please)/i.test(normP);
    if (prevQ && hasQuestionCue) {
      for (const [tName, tRe] of topicChecks) {
        if (tRe.test(normP) && tRe.test(normR) && (/\\d/.test(origMsg) || origMsg.length >= 8)) {
          flags.push('REPEATED_TOPIC_' + tName.toUpperCase());
          break;
        }
      }
    }
  }

  // Flag 5: Premature booking confirmation when system has NOT confirmed yet
  if (auth.booking_confirmed !== true && phase !== 'confirmed' && !isAlreadyBooked) {
    if (/(?:تم\\s*تاكيد\\s*حجزك|حجزك\\s*موكد\\s*(?:بالفعل|بنجاح)|تم\\s*الحجز\\s*بنجاح|your\\s*booking\\s*(?:is|has\\s*been)\\s*confirmed)/i.test(normR)) {
      flags.push('PREMATURE_CONFIRMATION');
    }
  }

  // Flag 6: Customer is frustrated or angry — ensure empathetic, concise, non-robotic tone
  if (['frustrated', 'angry'].includes(sentiment)) {
    flags.push('FRUSTRATED_CUSTOMER_GUARD');
  }

  // Flag 7: Excessively long chat reply (> 750 chars)
  if (reply.length > 750) {
    flags.push('TOO_LONG');
  }
}

const recentHistoryLines = sortedHist.slice(-6).map(r => {
  const who = r.role === 'user' ? 'Customer' : (r.delivery_state === 'human_agent' ? 'HumanAgent' : 'AI');
  return who + ': ' + String(r.content || '').replace(/\\s+/g, ' ').trim().slice(0, 220);
});

return [{
  json: {
    ...auth,
    customer_language: lang,
    needs_quality_guard: flags.length > 0,
    quality_guard_flags: flags,
    quality_guard_context: {
      language: lang,
      sentiment,
      flags,
      is_structured_summary: isStructuredSummary,
      booking_confirmed: auth.booking_confirmed === true,
      known_fields: knownSummaryParts.join(', ') || 'none',
      missing_fields: missing.join(', ') || 'none',
      latest_customer_message: origMsg.slice(0, 300),
      previous_ai_reply: prevReply.slice(0, 300),
      recent_history: recentHistoryLines.join('\\n') || '(first turn)'
    }
  }
}];`;

// Node 2: Finalize Guarded Reply (with strict numeric/price/phone preservation lock!)
const finalizeGuardedReplyCode = `const audited = { ...($('Audit AI Behavior').first().json || $('Authorize Current Reply').first().json || {}) };
const origReply = String(audited.customer_reply || '').trim();
const rawPolished = String($json?.text ?? '').trim();

function extractProtectedNumbers(text) {
  const norm = String(text || '').replace(/[٠-٩]/g, d => String(d.charCodeAt(0) - 1632));
  const prices = [];
  for (const m of norm.matchAll(/(?:(?:SAR|SR)\\s*(\\d+(?:\\.\\d+)?)|(\\d+(?:\\.\\d+)?)\\s*(?:ريال|SAR|SR|ر\\.س))/gi)) {
    prices.push(m[1] || m[2]);
  }
  const phones = [];
  for (const m of norm.matchAll(/(?:\\+|00)\\d[\\d\\s-]{7,15}\\d/g)) {
    phones.push(m[0].replace(/[^\\d]/g, '').slice(-9));
  }
  return { prices: [...new Set(prices)], phones: [...new Set(phones)] };
}

function numbersPreserved(orig, candidate) {
  const origNorm = String(orig || '').replace(/[٠-٩]/g, d => String(d.charCodeAt(0) - 1632));
  const candNorm = String(candidate || '').replace(/[٠-٩]/g, d => String(d.charCodeAt(0) - 1632));
  const candDigitsOnly = candNorm.replace(/[^\\d]/g, '');
  const { prices, phones } = extractProtectedNumbers(origNorm);
  for (const p of prices) {
    if (!candNorm.includes(p)) return false;
  }
  for (const ph of phones) {
    if (!candDigitsOnly.includes(ph)) return false;
  }
  return true;
}

const didRunLlm = audited.needs_quality_guard === true && Object.prototype.hasOwnProperty.call($json || {}, 'text');
if (didRunLlm && rawPolished && rawPolished.length >= 4 && rawPolished.length <= 3500 && !/^\\{[\\s\\S]*\\}$/.test(rawPolished)) {
  if (numbersPreserved(origReply, rawPolished)) {
    audited.customer_reply = rawPolished;
    audited.quality_guard_applied = true;
  } else {
    audited.quality_guard_applied = false;
    audited.quality_guard_rejected_reason = 'PROTECTED_NUMBER_MISMATCH';
  }
} else {
  audited.quality_guard_applied = false;
}
return [{ json: audited }];`;

// Syntax checks
for (const [name, code] of [
  ['Audit AI Behavior', auditAiBehaviorCode],
  ['Finalize Guarded Reply', finalizeGuardedReplyCode]
]) {
  new vm.Script('(function(){\n' + code + '\n})');
  console.log('Syntax OK:', name, 'len=', code.length);
}

function runAudit({ auth, ctx = {}, histRows = [] }) {
  const fn = new Function('$', auditAiBehaviorCode);
  const $ = (nodeName) => {
    if (nodeName === 'Authorize Current Reply') return { first: () => ({ json: auth }) };
    if (nodeName === 'Enrich Quoted Reply & Burst') return { first: () => ({ json: ctx }) };
    if (nodeName === 'Get Chat History') return { all: () => histRows.map(r => ({ json: r })) };
    throw new Error('Unexpected node: ' + nodeName);
  };
  return fn($)[0].json;
}

function runFinalize({ audited, llmJson }) {
  const fn = new Function('$', '$json', finalizeGuardedReplyCode);
  const $ = (nodeName) => {
    if (nodeName === 'Audit AI Behavior') return { first: () => ({ json: audited }) };
    if (nodeName === 'Authorize Current Reply') return { first: () => ({ json: audited }) };
    throw new Error('Unexpected node: ' + nodeName);
  };
  return fn($, llmJson)[0].json;
}

// Test 1: Normal clean Arabic turn -> 0 tokens (needs_quality_guard = false!)
const t1 = runAudit({
  auth: { customer_reply: 'حياك الله 🌹 كم عدد الركاب والشنط لو سمحت؟', customer_language: 'ar' },
  ctx: {
    customer_language: 'ar',
    original_customer_message: 'ابي سيارة من مطار جدة لمكة بكرة الساعة 5 العصر',
    compactStateJson: JSON.stringify({ phase: 'collecting', fields: { pickup_manually: 'مطار جدة', drop_off_manually: 'مكة', start_date: '2026-11-30', arrival_time: '17:00' }, missing: ['passengers_count', 'bags_count'] }),
    pre_brain: { sentiment: 'calm' }
  },
  histRows: [{ id: 1, role: 'user', content: 'ابي سيارة من مطار جدة لمكة بكرة الساعة 5 العصر' }]
});
assert.strictEqual(t1.needs_quality_guard, false, 'Clean Arabic turn must skip LLM (0 tokens)');
console.log('Test 1 PASS: Clean Arabic turn skips LLM (0 tokens)');

// Test 2: AI repeats almost identical reply -> triggers REPEATED_REPLY
const t2 = runAudit({
  auth: { customer_reply: 'حياك الله، فضلاً تزويدي بعدد الركاب وعدد الشنط لإرسال السعر المناسب.', customer_language: 'ar' },
  ctx: { customer_language: 'ar', original_customer_message: '4', current_receipt_id: 10 },
  histRows: [
    { id: 8, role: 'assistant', delivery_state: 'provider_accepted', content: 'حياك الله، فضلاً تزويدي بعدد الركاب وعدد الشنط لإرسال السعر المناسب لك.' }
  ]
});
assert.strictEqual(t2.needs_quality_guard, true);
assert.ok(t2.quality_guard_flags.includes('REPEATED_REPLY'), 'Expected REPEATED_REPLY, got ' + t2.quality_guard_flags);
console.log('Test 2 PASS: Detects REPEATED_REPLY ->', t2.quality_guard_flags);

// Test 3: AI asks for bags/passengers even though already stored in draft -> ASKED_KNOWN_PASSENGERS & ASKED_KNOWN_BAGS
const t3 = runAudit({
  auth: { customer_reply: 'ممتاز، ممكن تعطيني كم عدد الركاب وكم عدد الشنط؟', customer_language: 'ar' },
  ctx: {
    customer_language: 'ar',
    original_customer_message: 'الساعة 9 مساء',
    compactStateJson: JSON.stringify({ phase: 'collecting', fields: { adults: 4, bags: 3, vehicle: 'Staria', arrival_time: '21:00' }, missing: ['start_date'] })
  },
  histRows: []
});
assert.strictEqual(t3.needs_quality_guard, true);
assert.ok(t3.quality_guard_flags.includes('ASKED_KNOWN_PASSENGERS'));
assert.ok(t3.quality_guard_flags.includes('ASKED_KNOWN_BAGS'));
console.log('Test 3 PASS: Detects ASKED_KNOWN fields ->', t3.quality_guard_flags);

// Test 4: AI prematurely claims booking confirmed when booking_confirmed !== true -> PREMATURE_CONFIRMATION
const t4 = runAudit({
  auth: { customer_reply: 'أبشر تم تأكيد حجزك بنجاح والسائق بانتظارك.', customer_language: 'ar', booking_confirmed: false },
  ctx: { customer_language: 'ar', compactStateJson: JSON.stringify({ phase: 'collecting', fields: {} }) }
});
assert.strictEqual(t4.needs_quality_guard, true);
assert.ok(t4.quality_guard_flags.includes('PREMATURE_CONFIRMATION'));
console.log('Test 4 PASS: Detects PREMATURE_CONFIRMATION');

// Test 5: Frustrated customer triggers FRUSTRATED_CUSTOMER_GUARD
const t5 = runAudit({
  auth: { customer_reply: 'يرجى تزويدنا ببيانات الرحلة.', customer_language: 'ar' },
  ctx: { customer_language: 'ar', pre_brain: { sentiment: 'angry' } }
});
assert.strictEqual(t5.needs_quality_guard, true);
assert.ok(t5.quality_guard_flags.includes('FRUSTRATED_CUSTOMER_GUARD'));
console.log('Test 5 PASS: Detects FRUSTRATED_CUSTOMER_GUARD');

// Test 6: Deterministic Arabic booking summary is NEVER modified by behavior guard
const t6 = runAudit({
  auth: { customer_reply: 'ملخص الحجز:\nمن مطار جدة إلى مكة\nالسعر: 250 ريال\nهل البيانات صحيحة؟', customer_language: 'ar', ai_conversation_source: 'deterministic_summary' },
  ctx: { customer_language: 'ar', pre_brain: { sentiment: 'angry' } }
});
assert.strictEqual(t6.needs_quality_guard, false, 'Deterministic Arabic summary must not be altered');
console.log('Test 6 PASS: Deterministic Arabic summary protected');

// Test 7: Non-Arabic customer with deterministic Arabic summary DOES trigger LANGUAGE_MISMATCH
const t7 = runAudit({
  auth: { customer_reply: 'ملخص الحجز:\nمن مطار جدة إلى مكة\nالسعر: 250 ريال', customer_language: 'en', ai_conversation_source: 'deterministic_summary' },
  ctx: { customer_language: 'en' }
});
assert.strictEqual(t7.needs_quality_guard, true);
assert.deepStrictEqual(t7.quality_guard_flags, ['LANGUAGE_MISMATCH']);
console.log('Test 7 PASS: Non-Arabic deterministic summary translated via LANGUAGE_MISMATCH');

// Test 8: Repeated question topic after customer gave numbers/details -> REPEATED_TOPIC_TIME
const t8 = runAudit({
  auth: { customer_reply: 'بخصوص وقت الاستلام، الساعة كم بالضبط يناسبك التحرك؟', customer_language: 'ar' },
  ctx: { customer_language: 'ar', original_customer_message: 'بكرة الساعة 8 مساء', current_receipt_id: 20 },
  histRows: [
    { id: 18, role: 'assistant', delivery_state: 'provider_accepted', content: 'متى وقت الاستلام المطلوب؟' }
  ]
});
assert.strictEqual(t8.needs_quality_guard, true);
assert.ok(t8.quality_guard_flags.includes('REPEATED_TOPIC_TIME'));
console.log('Test 8 PASS: Detects REPEATED_TOPIC_TIME ->', t8.quality_guard_flags);

// Test 9: Finalize Guarded Reply accepts valid polished reply preserving SAR price & phone
const f1 = runFinalize({
  audited: { customer_reply: 'سعر السيدان 250 ريال، للتواصل +966 56 821 9220', needs_quality_guard: true },
  llmJson: { text: 'The Sedan price is 250 SAR. For support, contact +966 56 821 9220.' }
});
assert.strictEqual(f1.quality_guard_applied, true);
assert.ok(f1.customer_reply.includes('250 SAR'));
console.log('Test 9 PASS: Finalize accepts valid edit preserving price & phone');

// Test 10: Finalize Guarded Reply REJECTS edit if LLM hallucinated/altered price!
const f2 = runFinalize({
  audited: { customer_reply: 'سعر السيدان 250 ريال، كم عدد الركاب؟', needs_quality_guard: true },
  llmJson: { text: 'سعر السيدان 200 ريال، تفضل بإرسال التاريخ المطلوب.' }
});
assert.strictEqual(f2.quality_guard_applied, false);
assert.strictEqual(f2.quality_guard_rejected_reason, 'PROTECTED_NUMBER_MISMATCH');
assert.ok(f2.customer_reply.includes('250'), 'Must keep original 250 price');
console.log('Test 10 PASS: Finalize rejects hallucinated price change and keeps original');

// Test 11: Finalize pass-through when LLM did not run (false branch of Needs Quality Guard?)
const f3 = runFinalize({
  audited: { customer_reply: 'حياك الله', needs_quality_guard: false },
  llmJson: { customer_reply: 'حياك الله', needs_quality_guard: false }
});
assert.strictEqual(f3.quality_guard_applied, false);
assert.strictEqual(f3.customer_reply, 'حياك الله');
console.log('Test 11 PASS: Finalize clean pass-through when LLM skipped');

console.log('ALL 11 TESTS PASSED!');
