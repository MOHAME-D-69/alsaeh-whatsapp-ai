const assert = require('assert');
const vm = require('vm');

// Simulate the exact non-booking media handling block in Post-Process Customer Reply Base
const nonBookingBlock = `
if (ctx.non_booking_media && typeof ctx.non_booking_media === 'object') {
  const nb = ctx.non_booking_media;
  const rawJid = String(ctx.remote_jid || out.chat_id || ctx.chat_id || '');
  const digitsMatch = rawJid.match(/(\\d{7,15})@s\\.whatsapp\\.net/);
  const senderPhone = digitsMatch ? ('+' + digitsMatch[1]) : (validPhone(out.customer_phone) || validPhone(ctx.phone_normalized) || 'غير مذكور');
  const senderName = safeStr(ctx.customer_name || ctx.lead?.customer_name || out.customer_name || '') || 'غير مذكور';
  const mediaLabel = nb.media_type === 'document' ? 'ملف PDF' : 'صورة';
  const summaryTxt = safeStr(nb.document_summary) || 'مرفق غير متعلق بحجز رحلة فردية';
  const capTxt = safeStr(nb.caption || '');
  out.human_escalation = true;
  out.erp_booking_ready = false;
  out.erp_request_payload = null;
  out.send_customer_service_alert = true;
  out.response_action = 'human_escalation';
  out.customer_phone = senderPhone;
  out.customer_name = senderName;
  out.complaint = 'مرفق غير متعلق بحجز: ' + summaryTxt;
  out.complaint_summary = summaryTxt;
  out.escalation_reason = 'NON_BOOKING_MEDIA_FORWARD';
  out.cs_alert_text = [
    '📎 مرفق / طلب غير متعلق بحجز رحلة (تحويل للعمليات)',
    '',
    'رقم المرسل: ' + senderPhone,
    'اسم المرسل: ' + senderName,
    'نوع المرفق: ' + mediaLabel,
    'محتوى المرفق:',
    summaryTxt,
    ...(capTxt ? ['', 'تعليق المرسل:', capTxt] : []),
    '',
    'chat_id: ' + String(out.chat_id || ctx.chat_id || ''),
    '',
    'المطلوب: مراجعة المرفق والتواصل مع المرسل مباشرة (سيصلك المرفق الأصلي في الرسالة التالية).'
  ].join('\\n');
  const replyBad = !String(out.customer_reply || '').trim() || /(?:وصلتني التذكره|مكان الاستلام والوجهه|وين مكان الاستلام|كم عدد الركاب|كم شنطه)/.test(norm(out.customer_reply || ''));
  if (replyBad) {
    out.customer_reply = 'حياكم الله 🌹 شكرًا لتواصلكم مع شركة السائح. تم استلام رسالتكم والمرفق بنجاح وتحويلهما مباشرة إلى إدارة العمليات للمراجعة والتواصل معكم قريبًا بإذن الله.';
  }
}
`;

// Verify syntax
new vm.Script('(function(ctx, out, safeStr, validPhone, norm){\n' + nonBookingBlock + '\n})');

const safeStr = (v) => String(v ?? '').replace(/[*_`\[\]]/g, ' ').replace(/[ \t]{2,}/g, ' ').trim();
const validPhone = (v) => /^\+?[0-9]{7,15}$/.test(String(v || '').trim()) ? String(v).trim() : '';
const norm = (v) => String(v ?? '').toLowerCase().replace(/[إأآٱ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي');

function runBlock(ctx, out) {
  const fn = new Function('ctx', 'out', 'safeStr', 'validPhone', 'norm', nonBookingBlock + '; return out;');
  return fn(ctx, { ...out }, safeStr, validPhone, norm);
}

// Test 1: Sefernur B2B partnership email screenshot (2nd page even if priorEscalated = true!)
const res1 = runBlock(
  {
    chat_id: 'wa|n8n|971562422449@s.whatsapp.net',
    remote_jid: '971562422449@s.whatsapp.net',
    customer_name: 'Sefernur Team',
    lead: { human_escalation: true },
    non_booking_media: {
      message_id: '3AE3C51F0B86ED12F1B3',
      media_type: 'image',
      document_summary: 'إيميل شراكة أعمال B2B من شركة سفرنور (www.sefernur.com / info@sefernur.com) يطلبون قائمة الأسعار الصافية للشركاء وشروط الدفع والفواتير وترتيب اجتماع',
      caption: ''
    }
  },
  {
    customer_reply: 'وصلتني التذكرة، شكرًا لك. وين مكان الاستلام والوجهة؟',
    send_customer_service_alert: false,
    human_escalation: false
  }
);
assert.strictEqual(res1.human_escalation, true);
assert.strictEqual(res1.send_customer_service_alert, true);
assert.strictEqual(res1.customer_phone, '+971562422449');
assert.ok(res1.cs_alert_text.includes('+971562422449'));
assert.ok(res1.cs_alert_text.includes('سفرنور'));
assert.ok(res1.cs_alert_text.includes('نوع المرفق: صورة'));
assert.ok(res1.customer_reply.includes('إدارة العمليات'), 'Must replace bad ticket reply with smart B2B escalation reply');
console.log('Test 1 PASS: B2B screenshot forces Ops alert, preserves phone & summary, repairs bad AI reply');

// Test 2: Smart AI reply is preserved when AI already replied appropriately to Sefernur!
const res2 = runBlock(
  {
    chat_id: 'wa|n8n|971562422449@s.whatsapp.net',
    remote_jid: '971562422449@s.whatsapp.net',
    non_booking_media: {
      message_id: 'PDF_123',
      media_type: 'document',
      document_summary: 'ملف PDF عرض شراكة B2B من شركة سفرنور',
      caption: 'مرفق ملف الشركة'
    }
  },
  {
    customer_reply: 'أهلاً بفريق سفرنور 🌹 شكرًا لتواصلكم، تم تحويل طلب الشراكة والملف لإدارة العمليات لدينا وسيتواصلون معكم قريبًا.',
    send_customer_service_alert: true,
    human_escalation: true
  }
);
assert.strictEqual(res2.send_customer_service_alert, true);
assert.ok(res2.cs_alert_text.includes('نوع المرفق: ملف PDF'));
assert.ok(res2.cs_alert_text.includes('مرفق ملف الشركة'));
assert.ok(res2.customer_reply.includes('أهلاً بفريق سفرنور'), 'Must keep smart AI reply intact');
console.log('Test 2 PASS: PDF non-booking file keeps smart AI reply & builds complete Ops alert');

// Test 3: Caption expression for Send Original Ticket To Customer Service
const captionExpr = `(() => {
  const prep = $('Prepare Customer Reply + Service Summary').first().json || {};
  const ctx = $('Build Context').first().json || {};
  const chatId = String($('WhatsApp Event').first().json.message.chat.id || '');
  const ref = String(prep.booking_ref || '').trim();
  if (ref && !ctx.non_booking_media) return '🎫 صورة التذكرة الأصلية | رقم المرجع: ' + ref + ' | chat_id: ' + chatId;
  const m = chatId.match(/(\\d{7,15})@s\\.whatsapp\\.net/);
  const ph = m ? ('+' + m[1]) : chatId;
  const sum = String(ctx.non_booking_media?.document_summary || prep.complaint_summary || '').trim().slice(0, 220);
  return '📎 مرفق وارد من الرقم: ' + ph + (sum ? '\\n📝 ' + sum : '') + '\\nchat_id: ' + chatId;
})()`;
const evalCap = (prep, ctx, chatId) => new Function('$', 'return ' + captionExpr)((name) => {
  if (name === 'Prepare Customer Reply + Service Summary') return { first: () => ({ json: prep }) };
  if (name === 'Build Context') return { first: () => ({ json: ctx }) };
  if (name === 'WhatsApp Event') return { first: () => ({ json: { message: { chat: { id: chatId } } } }) };
});
const c1 = evalCap({ booking_ref: 'BK-99' }, {}, 'wa|n8n|966501111111@s.whatsapp.net');
assert.ok(c1.startsWith('🎫 صورة التذكرة الأصلية | رقم المرجع: BK-99'));
const c2 = evalCap({}, { non_booking_media: { document_summary: 'إيميل شراكة B2B من سفرنور' } }, 'wa|n8n|971562422449@s.whatsapp.net');
assert.ok(c2.includes('📎 مرفق وارد من الرقم: +971562422449'));
assert.ok(c2.includes('سفرنور'));
console.log('Test 3 PASS: Smart Ops attachment caption for both tickets & non-booking files');
console.log('ALL 3 NON-BOOKING MEDIA TESTS PASSED!');
