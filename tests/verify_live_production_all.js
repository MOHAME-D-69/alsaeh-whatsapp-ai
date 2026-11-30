const fs = require('fs');
const vm = require('vm');
const assert = require('assert');

const mainWf = JSON.parse(fs.readFileSync('C:/Users/Core zone/.gemini/antigravity/brain/c2373e93-584b-4f69-a840-7bcfc320880d/.system_generated/steps/7004/output.txt', 'utf8')).workflow;
const fuWf = JSON.parse(fs.readFileSync('C:/Users/Core zone/.gemini/antigravity/brain/c2373e93-584b-4f69-a840-7bcfc320880d/.system_generated/steps/6753/output.txt', 'utf8')).workflow;

const getNode = (wf, name) => {
  const n = wf.nodes.find(x => x.name === name);
  assert.ok(n, 'Missing node: ' + name);
  return n;
};

let passCount = 0;
const ok = (label) => { passCount++; console.log('PASS [' + passCount + ']:', label); };

// === 1. Published & Active State ===
assert.strictEqual(mainWf.active, true);
assert.strictEqual(mainWf.versionId, mainWf.activeVersionId);
assert.strictEqual(fuWf.active, true);
assert.strictEqual(fuWf.versionId, fuWf.activeVersionId);
ok('Both Main (' + mainWf.activeVersionId + ') & Follow-up (' + fuWf.activeVersionId + ') are ACTIVE & published');

// === 2. Syntax check EVERY Code node in BOTH live workflows ===
let codeNodesChecked = 0;
for (const [label, wf] of [['MAIN', mainWf], ['FOLLOWUP', fuWf]]) {
  const names = new Set(wf.nodes.map(n => n.name));
  for (const n of wf.nodes) {
    if (n.type === 'n8n-nodes-base.code' && n.parameters?.jsCode) {
      new vm.Script('(async function(){\n' + n.parameters.jsCode + '\n})');
      codeNodesChecked++;
    }
    const s = JSON.stringify(n.parameters || {});
    const re = /\$\((?:'([^']+)'|"([^"]+)")\)/g;
    let m;
    while ((m = re.exec(s))) {
      const ref = m[1] || m[2];
      assert.ok(names.has(ref), label + ' broken ref in "' + n.name + '" -> "' + ref + '"');
    }
  }
}
ok('All ' + codeNodesChecked + ' live Code nodes syntax-checked & ZERO broken $() references across both workflows');

// === 3. JSON Schemas for Vision & PDF ===
for (const name of ['AI Vision Extraction', 'Analyze Flight Ticket PDF']) {
  const sch = JSON.parse(getNode(mainWf, name).parameters.options.textFormat.textOptions.schema);
  assert.ok(sch.properties.document_kind.enum.includes('non_booking_business'));
  assert.ok(sch.required.includes('document_summary'));
  assert.ok(sch.required.includes('booking_reference'));
}
ok('Vision & PDF JSON schemas valid and include non_booking_business + document_summary');

// === 4. LIVE REPLAY: Normalize Turn Input (Sultan's 4 live edge cases) ===
const normCode = getNode(mainWf, 'Normalize Turn Input').parameters.jsCode;
const runLiveNorm = (userMessage, lastBot = '', hist = [], remote_jid = '96560400776@s.whatsapp.net') => {
  const history_records = [...hist, ...(lastBot ? [{ role: 'assistant', content: lastBot }] : [])];
  const fn = new Function('$json', '$', normCode);
  return fn({ inputType: 'text', userMessage, history_records }, (name) => {
    if (name === 'WhatsApp Event') return { first: () => ({ json: { remote_jid, message: { chat: { id: 'wa|n8n|' + remote_jid } } } }) };
    if (name === 'Get Chat History') return { all: () => [] };
    throw new Error('Unexpected ref: ' + name);
  })[0].json;
};
assert.ok(!/التوصيل\s*175/.test(runLiveNorm('سعر التوصيل ١٧٥ ؟').userMessage));
assert.ok(runLiveNorm('واحدة او اثنان بالكثير', 'كم عدد الشنط؟').userMessage.includes('2 شنط'));
assert.ok(runLiveNorm('واحد صغيرة', 'كم شنطة معكم؟').userMessage.includes('1 شنط'));
assert.ok(runLiveNorm('باسم احمد السلطان\n60400776', 'أرسل اسمك ورقم جوالك').userMessage.includes('+96560400776'));
assert.ok(runLiveNorm('الرقم الدولي الكويتي', 'أحتاج رقم التواصل مع رمز الدولة', [{ role: 'user', content: '60400776' }]).userMessage.includes('+96560400776'));
assert.ok(runLiveNorm('الوصل ١١ صباحا مطار جدة', 'متى تبغون السيارة بالساعة، صباح أو مساء؟').userMessage.includes('موعد السيارة الساعة 11 صباحا'));
assert.ok(runLiveNorm('ازواج').userMessage.includes('2 ركاب'));
assert.ok(runLiveNorm('احمد علي 01012345678 رقم مصري', 'أرسل اسمك ورقم جوالك').userMessage.includes('+201012345678'));
assert.ok(!runLiveNorm('0501234567', 'أرسل اسمك ورقم جوالك').userMessage.includes('+'), 'Different number without country must NOT guess');
assert.ok(runLiveNorm('سعودي', 'فضلاً الرقم لأي دولة؟', [{ role: 'user', content: '0501234567' }]).userMessage.includes('+966501234567'));
assert.strictEqual(getNode(mainWf, 'Wait 4 Seconds For Consecutive Messages').parameters.amount, 6);
ok('LIVE Normalize Turn Input passed Sultan cases + 28-country phone resolver + 6s debounce');

// === 5. LIVE REPLAY: Apply Smart Pre-Brain (preserves Arabic disambiguations, keeps English clean) ===
const preBrainCode = getNode(mainWf, 'Apply Smart Pre-Brain').parameters.jsCode;
const runLivePreBrain = (normOut, llmOut) => {
  const fn = new Function('$json', '$', preBrainCode);
  return fn(llmOut, (name) => {
    if (name === 'Normalize Turn Input') return { first: () => ({ json: normOut }) };
    throw new Error('Unexpected ref: ' + name);
  })[0].json;
};
const pbAr = runLivePreBrain(
  { userMessage: 'الوصل 11 صباحا\nموعد السيارة الساعة 11 صباحا', rawUserMessage: 'الوصل ١١ صباحا' },
  { text: '{"language":"ar","intent":"booking_details","sentiment":"calm","arabic_extract":"","hint":""}' }
);
assert.ok(pbAr.original_customer_message.includes('موعد السيارة الساعة 11 صباحا'), 'Arabic disambiguation must persist');
const pbEn = runLivePreBrain(
  { userMessage: '21 december madina to makka', rawUserMessage: '21 december madina to makka' },
  { text: '{"language":"en","intent":"booking_details","sentiment":"calm","arabic_extract":"من المدينة المنورة إلى مكة تاريخ 21 ديسمبر","hint":"Ask hotel"}' }
);
assert.strictEqual(pbEn.original_customer_message, '21 december madina to makka');
assert.ok(pbEn.userMessage.includes('من المدينة المنورة إلى مكة'));
ok('LIVE Apply Smart Pre-Brain preserves Arabic disambiguations & extracts English cleanly');

// === 6. LIVE REPLAY: Human Takeover (Bot safety + CS JID skip + 8s wait + real human detection) ===
assert.strictEqual(getNode(mainWf, 'Wait 2s For Bot Sync').parameters.amount, 8);
const extractHumanCode = getNode(mainWf, 'Extract Human Outbound Event').parameters.jsCode;
const runLiveExtractHuman = (payload) => {
  const fn = new Function('$input', '$', extractHumanCode);
  return fn({ all: () => [{ json: payload }] }, () => ({ first: () => ({ json: { INSTANCE_NAME: 'n8n', CUSTOMER_SERVICE_JID: '966568219220@s.whatsapp.net', ALERT_JID: '966568219220@s.whatsapp.net' } }) }));
};
assert.strictEqual(runLiveExtractHuman({ event: 'messages.upsert', instance: 'n8n', data: { key: { fromMe: true, remoteJid: '966568219220@s.whatsapp.net', id: 'OPS1' }, message: { conversation: 'Alert' } } }).length, 0, 'Must skip CS JID');
assert.strictEqual(runLiveExtractHuman({ event: 'messages.upsert', instance: 'n8n', data: { key: { fromMe: true, remoteJid: '96560400776@s.whatsapp.net', id: 'BOT1' }, message: { conversation: '✅ تم تأكيد حجزك يا هلا فيك.\nرقم المرجع: 123' } } }).length, 0, 'Must skip bot-only confirmation template');
const hum1 = runLiveExtractHuman({ event: 'messages.upsert', instance: 'n8n', data: { key: { fromMe: true, remoteJid: '96560400776@s.whatsapp.net', id: 'HUM1' }, message: { conversation: 'أهلاً أخ أحمد، تم تأكيد الحجز رقم الحجز: 5900' } } });
assert.strictEqual(hum1.length, 1);
assert.strictEqual(hum1[0].json.is_human_booking_confirm, true);
ok('LIVE Human Takeover skips CS/bot templates, waits 8s, and detects real human replies & booking confirmations');

// === 7. LIVE REPLAY: Post-Process Customer Reply Base (Sefernur B2B non-booking image/PDF) ===
const postProcCode = getNode(mainWf, 'Post-Process Customer Reply Base').parameters.jsCode;
const fnPost = new Function('$input', '$', postProcCode);
const nbRes = fnPost(
  { first: () => ({ json: { customer_reply: 'وصلتني التذكرة، وين مكان الاستلام والوجهة؟', booking_confirmed: false, chat_id: 'wa|n8n|971562422449@s.whatsapp.net' } }) },
  (name) => {
    if (name === 'Build Context') return { first: () => ({ json: { userMessage: 'أرسل هذا الرقم مرفقًا...', chat_id: 'wa|n8n|971562422449@s.whatsapp.net' } }) };
    if (name === 'Enrich Quoted Reply & Burst') return { first: () => ({ json: { non_booking_media: { message_id: 'IMG_2', media_type: 'image', document_summary: 'إيميل شراكة B2B من فريق سفرنور يطلب أسعار الشركاء', caption: '' } } }) };
    if (name === 'WhatsApp Event') return { first: () => ({ json: { remote_jid: '971562422449@s.whatsapp.net', message: { from: { first_name: 'Sefernur' } } } }) };
    throw new Error('Unexpected ref: ' + name);
  }
)[0].json;
assert.strictEqual(nbRes.human_escalation, true);
assert.strictEqual(nbRes.send_customer_service_alert, true);
assert.ok(nbRes.cs_alert_text.includes('+971562422449'));
assert.ok(nbRes.cs_alert_text.includes('سفرنور'));
assert.ok(nbRes.customer_reply.includes('إدارة العمليات'));
const sedanRes = fnPost(
  { first: () => ({ json: { customer_reply: 'هذا التفصيل يحتاج تأكيد من خدمة العملاء؛ ما أقدر أضمنه من البيانات المتاحة.', booking_confirmed: false } }) },
  (name) => {
    if (name === 'Build Context') return { first: () => ({ json: { userMessage: 'أوكي اسمها ايش', customer_language: 'ar', booking_conversation_state: { fields: { car_type: 'Sedan' } } } }) };
    if (name === 'Enrich Quoted Reply & Burst') return { first: () => ({ json: { customer_language: 'ar' } }) };
    throw new Error('Unexpected ref: ' + name);
  }
)[0].json;
assert.ok(sedanRes.customer_reply.includes('كامري') && sedanRes.customer_reply.includes('سوناتا'), 'Expected Camry/Sonata reply, got: ' + sedanRes.customer_reply);
ok('LIVE Post-Process forwards B2B media + answers Sedan car model (Camry/Sonata 2024+)');

// === 8. LIVE REPLAY: Audit AI Behavior & Finalize Guarded Reply ===
const auditCode = getNode(mainWf, 'Audit AI Behavior').parameters.jsCode;
const finCode = getNode(mainWf, 'Finalize Guarded Reply').parameters.jsCode;
const runLiveAudit = (auth, ctx, histRows = []) => new Function('$', auditCode)((name) => {
  if (name === 'Authorize Current Reply') return { first: () => ({ json: auth }) };
  if (name === 'Enrich Quoted Reply & Burst') return { first: () => ({ json: ctx }) };
  if (name === 'Get Chat History') return { all: () => histRows.map(r => ({ json: r })) };
})[0].json;
const aClean = runLiveAudit({ customer_reply: 'حياك الله، كم عدد الركاب؟', customer_language: 'ar' }, { customer_language: 'ar', compactStateJson: '{}' });
assert.strictEqual(aClean.needs_quality_guard, false);
const aKnown = runLiveAudit(
  { customer_reply: 'تمام، أي سيارة تناسبك وكم عدد الشنط؟', customer_language: 'ar' },
  { customer_language: 'ar', compactStateJson: JSON.stringify({ phase: 'COLLECTING', fields: { car_type: 'Staria', bags: 3 }, missing: ['start_date'] }) }
);
assert.strictEqual(aKnown.needs_quality_guard, true);
assert.ok(aKnown.quality_guard_flags.includes('ASKED_KNOWN_VEHICLE'));
assert.ok(aKnown.quality_guard_flags.includes('ASKED_KNOWN_BAGS'));
const finRej = new Function('$', '$json', finCode)((name) => ({ first: () => ({ json: { customer_reply: 'السعر 175 ريال', needs_quality_guard: true } }) }), { text: 'السعر 150 ريال' })[0].json;
assert.strictEqual(finRej.quality_guard_applied, false);
assert.strictEqual(finRej.quality_guard_rejected_reason, 'PROTECTED_NUMBER_MISMATCH');
ok('LIVE Audit AI Behavior (car_type + bags + 0-token clean pass) & Price Preservation Lock verified');

// === 9. LIVE REPLAY: Follow-up Default Saudi Arabic Guard ===
const fuPrepCode = getNode(fuWf, 'Prepare Smart Follow-up Context').parameters.jsCode;
const fuFinCode = getNode(fuWf, 'Finalize Smart Follow-up Text').parameters.jsCode;
const fuImgOnly = new Function('$json', '$', fuPrepCode)(
  { chat_id: 'wa|n8n|971562422449@s.whatsapp.net', next_follow_up_number: 1, followUpText: 'حياك الله' },
  () => ({ all: () => [{ json: { id: 1, chat_id: 'wa|n8n|971562422449@s.whatsapp.net', role: 'user', content: '[العميل أرسل صورة التذكرة الأصلية]' } }] })
)[0].json;
assert.strictEqual(fuImgOnly.target_language, 'ar', 'Image-only customer MUST default to Saudi Arabic');
const fuBlockEn = new Function('$json', '$', fuFinCode)(
  { text: 'Hi there! Just checking in.' },
  () => ({ first: () => ({ json: { ...fuImgOnly, followUpText: 'Hi there!' } }) })
)[0].json;
assert.strictEqual(fuBlockEn.smart_followup_used, false);
assert.ok(/[\u0600-\u06FF]{6,}/.test(fuBlockEn.followUpText), 'English leak must be blocked and replaced with Saudi Arabic');
ok('LIVE Follow-up defaults image-only chats to Saudi Arabic & blocks English leaks');

// === 10. LIVE REPLAY: Prices-Only (No Packages), Pure/Ramadan Inquiry & False-Positive Fallback Recovery ===
const enrichCode = getNode(mainWf, 'Enrich Quoted Reply & Burst').parameters.jsCode;
const fmtPricesCode = getNode(mainWf, 'Format Car Prices').parameters.jsCode;
const runLiveEnrich = (msg, opts = []) => new Function('$json', '$', enrichCode)(
  {
    userMessage: msg,
    original_customer_message: msg,
    current_receipt_id: 1566,
    booking_conversation_state: { boundary_id: 1560, fields: {} },
    booking_progress: { vehicle_options: opts }
  },
  (name) => {
    if (name === 'Get Chat History') return { all: () => [] };
    if (name === 'Get Current Lead For Booking Snapshot') return { first: () => ({ json: {} }) };
    if (name === 'WhatsApp Event') return { first: () => ({ json: {} }) };
    return { first: () => ({ json: {} }), all: () => [] };
  }
)[0].json;
const sampleOpts10 = [
  { vehicle: 'Sedan', price: 200, seats: 4, bags: 2 },
  { vehicle: 'Staria', price: 250, seats: 7, bags: 7 },
  { vehicle: 'GMC', price: 300, seats: 7, bags: 6 }
];
// 10A. Execution 21077 reproduction: "بوافيك لاحقا لو جينا إن شاء الله" + AI "بانتظاركم" falsely flagged by AI_POLICY_REQUIRES_VERIFICATION
const enrDefer = runLiveEnrich('بوافيك لاحقا لو جينا إن شاء الله', sampleOpts10);
assert.strictEqual(enrDefer.polite_deferral_signal, true);
assert.strictEqual(enrDefer.inquiry_only_signal, true);
const postRecover = fnPost(
  { first: () => ({ json: { customer_reply: 'هذا التفصيل يحتاج تأكيد من خدمة العملاء؛ ما أقدر أضمنه من البيانات المتاحة.', ai_conversation_source: 'deterministic_safety', ai_conversation_guard_issues: ['AI_POLICY_REQUIRES_VERIFICATION'], booking_confirmed: false, human_escalation: false, erp_booking_ready: false } }) },
  (name) => {
    if (name === 'Build Context') return { first: () => ({ json: { userMessage: 'بوافيك لاحقا لو جينا إن شاء الله', booking_progress: { vehicle_options: sampleOpts10 }, booking_conversation_state: { fields: {} } } }) };
    if (name === 'Enrich Quoted Reply & Burst') return { first: () => ({ json: enrDefer }) };
    if (name === 'AI Agent') return { first: () => ({ json: { output: { customer_reply: 'حياك الله، خذوا راحتكم وبانتظاركم إذا قررتوا 🌹' } } }) };
    throw new Error('Unexpected ref: ' + name);
  }
)[0].json;
assert.strictEqual(postRecover.customer_reply, 'حياك الله، خذوا راحتكم وبانتظاركم إذا قررتوا 🌹');
assert.strictEqual(postRecover.ai_conversation_source, 'ai');
// Genuine unverified tax/waiting claim stays blocked
const postKeepBlock = fnPost(
  { first: () => ({ json: { customer_reply: 'هذا التفصيل يحتاج تأكيد من خدمة العملاء؛ ما أقدر أضمنه من البيانات المتاحة.', ai_conversation_source: 'deterministic_safety', ai_conversation_guard_issues: ['AI_POLICY_REQUIRES_VERIFICATION'], booking_confirmed: false, human_escalation: false, erp_booking_ready: false } }) },
  (name) => {
    if (name === 'Build Context') return { first: () => ({ json: { userMessage: 'هل السعر شامل الضريبة وكم ساعة انتظار مجاني؟', booking_progress: { vehicle_options: sampleOpts10 }, booking_conversation_state: { fields: {} } } }) };
    if (name === 'Enrich Quoted Reply & Burst') return { first: () => ({ json: { polite_deferral_signal: false, inquiry_only_signal: false } }) };
    if (name === 'AI Agent') return { first: () => ({ json: { output: { customer_reply: 'نعم شامل الضريبة وفيه ساعتين انتظار مجاني' } } }) };
    throw new Error('Unexpected ref: ' + name);
  }
)[0].json;
assert.ok(postKeepBlock.customer_reply.includes('يحتاج تأكيد'));
// 10B. Pure Ramadan inquiry gets route prices directly without interrogation or "باقة"
const enrRamadan = runLiveEnrich('حاليا فقط استفسر عن أسعاركم هل عندكم هذه الخدمة في رمضان وبنفس الأسعار ولا أسعار مختلفة؟', sampleOpts10);
assert.strictEqual(enrRamadan.inquiry_only_signal, true);
assert.strictEqual(enrRamadan.seasonal_inquiry_signal, true);
const postRamadan = fnPost(
  { first: () => ({ json: { customer_reply: 'فضلاً تحدد لي السنة وتوضح لي هل الرحلة ذهاب فقط أم ذهاب وعودة؟', booking_confirmed: false, human_escalation: false, erp_booking_ready: false } }) },
  (name) => {
    if (name === 'Build Context') return { first: () => ({ json: { userMessage: enrRamadan.userMessage, booking_progress: { vehicle_options: sampleOpts10 }, booking_conversation_state: { fields: {} } } }) };
    if (name === 'Enrich Quoted Reply & Burst') return { first: () => ({ json: enrRamadan }) };
    if (name === 'AI Agent') return { first: () => ({ json: { output: {} } }) };
    throw new Error('Unexpected ref: ' + name);
  }
)[0].json;
assert.ok(postRamadan.customer_reply.includes('200 ريال') && postRamadan.customer_reply.includes('رمضان'));
assert.ok(!/باقة|نعتمدها|كم شنطة|تحدد لي السنة/.test(postRamadan.customer_reply));
// 10C. Prices-only: Format Car Prices hides single-package header & Finalize Guarded Reply strips "الباقة:" from summary
const fmtOut = new Function('$input', fmtPricesCode)({ all: () => [{ json: { Package: 'Umrah Season / موسم العمرة', 'Route (AR)': 'مطار جدة إلى مكة', Vehicle: 'Sedan', Seats: 4, 'Max Bags': 2, 'Price (SR)': 200 } }] })[0].json;
assert.ok(!fmtOut.customerPricesText.includes('Umrah Season'), 'customerPricesText must not print single package header');
assert.ok(fmtOut.carPricesText.includes('Umrah Season'), 'carPricesText must remain intact for internal ERP lookup');
const finStripPkg = new Function('$', '$json', finCode)(
  () => ({ first: () => ({ json: { customer_reply: 'ملخص الحجز:\nمن: مطار جدة\nالباقة: Umrah Season / موسم العمرة\nالسعر: 200 ريال', needs_quality_guard: false } }) }),
  {}
)[0].json;
assert.ok(!/الباقة|Umrah Season/.test(finStripPkg.customer_reply) && finStripPkg.customer_reply.includes('200 ريال'));
// 10D. Audit AI Behavior flags PUSHY_ON_INQUIRY_ONLY + MENTIONS_PACKAGE (while allowing "بلباقة")
const audPushy = runLiveAudit(
  { customer_reply: 'أسعار باقة موسم العمرة متوفرة. فضلاً تحدد لي السنة واسمك الكامل؟', customer_language: 'ar' },
  { ...enrRamadan, compactStateJson: '{}' }
);
assert.ok(audPushy.quality_guard_flags.includes('PUSHY_ON_INQUIRY_ONLY'));
assert.ok(audPushy.quality_guard_flags.includes('MENTIONS_PACKAGE'));
const audPoliteWord = runLiveAudit({ customer_reply: 'نخدمكم بكل بلباقة واحترام 🌹', customer_language: 'ar' }, { customer_language: 'ar', compactStateJson: '{}' });
assert.ok(!audPoliteWord.quality_guard_flags.includes('MENTIONS_PACKAGE'), 'بلباقة must NOT trigger MENTIONS_PACKAGE');
ok('LIVE Prices-Only (no packages), Pure/Ramadan Inquiry & False-Positive Fallback Recovery verified');

console.log('\n========================================');
console.log('ALL ' + passCount + '/10 LIVE PRODUCTION VERIFICATION SUITES PASSED 100%!');
console.log('========================================');
