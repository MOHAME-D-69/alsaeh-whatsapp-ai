const assert = require('assert');
const vm = require('vm');

// Test helper mirroring Enrich Quoted Reply & Burst detection logic
const enrichDetect = (combinedTurnText, recentUserMsgs, curUserMessage) => {
  const officialOpsRx = /(?:\+?966|00966|0)?\s*56\s*821\s*9220/;
  const pastedConfirmRx = /(?:إشعار\s*ت[أا]كيد\s*حجز|ت[أا]كيد\s*حجز\s*رحلتكم|رقم\s*الحجز\s*[:：]\s*[A-Za-z0-9-]+|نوع\s*المركبة\s*[:：]|ت[أا]كيد\s*(?:حجز)?\s*من\s*رقم\s*(?:ثاني|تاني|آخر|اخر|غير))/i;
  const allRecent = [...recentUserMsgs, combinedTurnText].join('\n');
  const hasOfficialOps = officialOpsRx.test(allRecent);
  const hasExternalConfirm = pastedConfirmRx.test(allRecent) || hasOfficialOps;
  const refMatch = /رقم\s*الحجز\s*[:：]\s*([A-Za-z0-9-]{2,20})/i.exec(allRecent);
  const bookingRef = refMatch ? refMatch[1] : null;
  const trimmedCur = String(curUserMessage || '').trim();
  const isEmojiOnlyAck = !!trimmedCur && /^[^\p{L}\p{N}]+$/u.test(trimmedCur) && /[🙏🌹🌷❤️👍👌🤝✨😊🥰]/u.test(trimmedCur);
  return { hasExternalConfirm, hasOfficialOps, bookingRef, isEmojiOnlyAck };
};

// Test 1: Exact pasted confirmation from Mazen (+971506244307)
const mazenNotice = `عزيزي العميل، مازن البيطار
نرسل لكم إشعار تاكيد حجز رحلتكم كما يلي👇
👤 اسم الضيف: مازن البيطار
📄 رقم الحجز: 5705
🚘 نوع المركبة: لكزس ـ ES 250 ـ VIP
☎️ للدعم والتواصل مع العمليات:
+966 56 821 9220`;

const r1 = enrichDetect(mazenNotice, [], mazenNotice);
assert.strictEqual(r1.hasExternalConfirm, true);
assert.strictEqual(r1.hasOfficialOps, true);
assert.strictEqual(r1.bookingRef, '5705');
assert.strictEqual(r1.isEmojiOnlyAck, false);
console.log('Test 1 PASS: Exact Mazen confirmation detected (ref=5705, officialOps=true)');

// Test 2: Follow-up message "🙏" right after pasted confirmation
const r2 = enrichDetect('🙏', [mazenNotice], '🙏');
assert.strictEqual(r2.hasExternalConfirm, true);
assert.strictEqual(r2.hasOfficialOps, true);
assert.strictEqual(r2.bookingRef, '5705');
assert.strictEqual(r2.isEmojiOnlyAck, true);
console.log('Test 2 PASS: Emoji-only 🙏 after confirmation keeps external_confirmation & sets emoji_only_ack=true');

// Test 3: Inquiry about confirmation from another number (before pasting)
const r3 = enrichDetect('جاني تأكيد من رقم ثاني غير هذا الرقم', [], 'جاني تأكيد من رقم ثاني غير هذا الرقم');
assert.strictEqual(r3.hasExternalConfirm, true);
assert.strictEqual(r3.hasOfficialOps, false);
assert.strictEqual(r3.bookingRef, null);
console.log('Test 3 PASS: Inquiry about confirmation from another number detected');

// Test 4: Normal booking request must NOT trigger external confirmation
const r4 = enrichDetect('عاوز سيارة من مطار جدة لمكة يوم 20 ديسمبر', [], 'عاوز سيارة من مطار جدة لمكة يوم 20 ديسمبر');
assert.strictEqual(r4.hasExternalConfirm, false);
assert.strictEqual(r4.hasOfficialOps, false);
assert.strictEqual(r4.isEmojiOnlyAck, false);
console.log('Test 4 PASS: Normal booking request untouched');

console.log('ALL 4 EXTERNAL CONFIRMATION TESTS PASSED 100%!');
