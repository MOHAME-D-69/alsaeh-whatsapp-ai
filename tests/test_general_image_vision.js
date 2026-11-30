const assert = require('assert');
const vm = require('vm');

// Test Ticket To AI Message expressions
function evalTicketUserMessage(bookingProposalJson, caption = '') {
  const $json = { booking_proposal_json: bookingProposalJson };
  const $ = (name) => {
    if (name === 'WhatsApp Event') return { first: () => ({ json: { message: { caption }, caption } }) };
    throw new Error('Unexpected node ' + name);
  };
  const expr = `(() => {
    try {
      const t = JSON.parse($json.booking_proposal_json);
      let cap = '';
      try { cap = String($('WhatsApp Event').first().json.message?.caption ?? $('WhatsApp Event').first().json.caption ?? '').trim(); } catch {}
      if (t.document_kind === 'booking_confirmation') return 'أرسلت صورة إشعار تأكيد حجز' + (t.booking_reference ? ' رقم ' + t.booking_reference : '') + (t.document_summary ? ' (' + t.document_summary + ')' : '') + (cap ? ' | تعليق العميل: ' + cap : '');
      if (t.document_kind === 'payment_receipt') return 'أرسلت صورة إيصال تحويل/دفع' + (t.document_summary ? ' (' + t.document_summary + ')' : '') + (cap ? ' | تعليق العميل: ' + cap : '');
      if (t.contract === 'alsaeh-train-ticket-v1') return 'أرسلت تذكرة القطار' + (cap ? ' | تعليق العميل: ' + cap : '');
      if (t.document_kind === 'other' || t.read_error) {
        if (t.document_summary) return 'أرسل العميل صورة (ليست تذكرة طيران): ' + t.document_summary + (cap ? ' | تعليق العميل مع الصورة: ' + cap : '');
        if (cap) return 'أرسل العميل صورة مع تعليق: ' + cap;
        return 'أرسل العميل صورة غير واضحة (ليست تذكرة طيران)';
      }
      return 'أرسلت تذكرة الطيران' + (cap ? ' | تعليق العميل: ' + cap : '');
    } catch {}
    return 'أرسلت تذكرة الطيران';
  })()`;
  return new Function('$json', '$', 'return ' + expr)($json, $);
}

function evalTicketInputType(bookingProposalJson) {
  const $json = { booking_proposal_json: bookingProposalJson };
  const expr = `(() => {
    try {
      const t = JSON.parse($json.booking_proposal_json);
      if (t.document_kind === 'other') return 'image';
    } catch {}
    return 'ticket';
  })()`;
  return new Function('$json', 'return ' + expr)($json);
}

function evalSaveUserContent(buildCtx) {
  const $ = (name) => {
    if (name === 'Build Context') return { item: { json: buildCtx } };
    throw new Error('Unexpected node ' + name);
  };
  const expr = `$('Build Context').item.json.inputType === 'ticket' ? '[العميل أرسل صورة التذكرة الأصلية]' : ($('Build Context').item.json.inputType === 'image' ? ('[صورة من العميل: ' + String($('Build Context').item.json.userMessage || '').replace(/^أرسل العميل صورة \\(ليست تذكرة طيران\\):\\s*/, '').slice(0, 220) + ']') : ($('Build Context').item.json.inputType === 'voice' && !String($('Build Context').item.json.userMessage ?? '').trim() ? '[رسالة صوتية تعذر تفريغها]' : ($('Build Context').item.json.original_customer_message || $('Build Context').item.json.userMessage)))`;
  return new Function('$', 'return ' + expr)($);
}

// 1. Hotel voucher screenshot -> inputType = 'image', clear description passed to AI!
const hotelJson = JSON.stringify({ contract: 'alsaeh-flight-ticket-v1', document_kind: 'other', document_summary: 'حجز فندق أنوار المدينة موفنبيك في المدينة المنورة من 2026-12-21 إلى 2026-12-24 باسم أحمد علي', legs: [] });
assert.strictEqual(evalTicketInputType(hotelJson), 'image');
const hotelMsg = evalTicketUserMessage(hotelJson, 'How much from Jeddah airport to this hotel?');
assert.ok(hotelMsg.includes('ليست تذكرة طيران'));
assert.ok(hotelMsg.includes('أنوار المدينة موفنبيك'));
assert.ok(hotelMsg.includes('How much from Jeddah airport'));
assert.ok(evalSaveUserContent({ inputType: 'image', userMessage: hotelMsg }).startsWith('[صورة من العميل: حجز فندق أنوار المدينة'));
console.log('Test 1 PASS: Hotel voucher image + caption');

// 2. Car photo -> inputType = 'image'
const carJson = JSON.stringify({ contract: 'alsaeh-flight-ticket-v1', document_kind: 'other', document_summary: 'صورة سيارة هيونداي ستاريا سوداء عائلية 7 ركاب', legs: [] });
assert.strictEqual(evalTicketInputType(carJson), 'image');
const carMsg = evalTicketUserMessage(carJson);
assert.ok(carMsg.includes('هيونداي ستاريا'));
console.log('Test 2 PASS: Car photo');

// 3. Blurry/unreadable non-ticket image without caption -> never called a flight ticket!
const blurJson = JSON.stringify({ contract: 'alsaeh-flight-ticket-v1', document_kind: 'other', legs: [] });
assert.strictEqual(evalTicketInputType(blurJson), 'image');
const blurMsg = evalTicketUserMessage(blurJson);
assert.strictEqual(blurMsg, 'أرسل العميل صورة غير واضحة (ليست تذكرة طيران)');
console.log('Test 3 PASS: Unclear non-ticket image');

// 4. Real flight ticket -> still inputType = 'ticket' & unchanged behavior!
const flightJson = JSON.stringify({ contract: 'alsaeh-flight-ticket-v1', document_kind: 'air_travel', readable: true, legs: [{ flight_number: 'SV123' }] });
assert.strictEqual(evalTicketInputType(flightJson), 'ticket');
assert.strictEqual(evalTicketUserMessage(flightJson), 'أرسلت تذكرة الطيران');
assert.strictEqual(evalSaveUserContent({ inputType: 'ticket', userMessage: 'أرسلت تذكرة الطيران' }), '[العميل أرسل صورة التذكرة الأصلية]');
console.log('Test 4 PASS: Real flight ticket untouched');

// 5. Booking confirmation screenshot -> stays inputType = 'ticket' with summary
const confJson = JSON.stringify({ contract: 'alsaeh-flight-ticket-v1', document_kind: 'booking_confirmation', booking_reference: '5705', document_summary: 'تأكيد حجز #5705' });
assert.strictEqual(evalTicketInputType(confJson), 'ticket');
assert.ok(evalTicketUserMessage(confJson).includes('إشعار تأكيد حجز رقم 5705'));
console.log('Test 5 PASS: Booking confirmation untouched');

console.log('ALL 5 VISION IMAGE TESTS PASSED!');
