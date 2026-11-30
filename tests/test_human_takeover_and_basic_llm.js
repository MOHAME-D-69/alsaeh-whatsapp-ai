const assert = require('assert');
const vm = require('vm');

// 1. Extract Human Outbound Event (fromMe === true in private chats)
const extractHumanOutboundCode = `const cfg = $('WhatsApp Configuration').first().json;
const out = [];
for (const input of $input.all()) {
  const p = input.json || {};
  const event = String(p.eventNormalized || p.event || '').replace(/[.-]/g, '_').toUpperCase();
  if (event !== 'MESSAGES_UPSERT') continue;
  if (p.instance !== cfg.INSTANCE_NAME) continue;
  const entries = Array.isArray(p.data) ? p.data : [p.data];
  for (const d of entries) {
    if (!d || d.key?.fromMe !== true) continue;
    const transportJid = String(d.key.remoteJid || '');
    if (!/^\\d+@(?:s\\.whatsapp\\.net|lid)$/.test(transportJid)) continue; // skip groups & broadcasts
    const isLid = /^\\d+@lid$/.test(transportJid);
    const explicitPhone = String(d.key.remoteJidAlt || d.key.senderPn || d.senderPn || '');
    const mappedPhone = isLid && /^\\d+@s\\.whatsapp\\.net$/.test(explicitPhone) ? explicitPhone : '';
    const jid = isLid ? (mappedPhone || transportJid) : transportJid;
    const id = String(d.key.id || '').trim();
    if (!id || !/^[A-Za-z0-9_-]{1,200}$/.test(id)) continue;
    let m = d.message || {};
    for (let n = 0; n < 4; n++) {
      const nested = m.ephemeralMessage?.message || m.viewOnceMessage?.message || m.viewOnceMessageV2?.message || m.documentWithCaptionMessage?.message;
      if (!nested) break;
      m = nested;
    }
    if (m.protocolMessage || m.reactionMessage || m.senderKeyDistributionMessage) continue;
    const text = String(m.conversation ?? m.extendedTextMessage?.text ?? m.imageMessage?.caption ?? m.documentMessage?.caption ?? '').trim();
    const hasMedia = !!(m.imageMessage || m.audioMessage || m.documentMessage || m.videoMessage);
    if (!text && !hasMedia) continue;
    const seconds = Number(d.messageTimestamp?.low ?? d.messageTimestamp) || Math.floor(Date.now() / 1000);
    const chatId = 'wa|' + encodeURIComponent(p.instance) + '|' + jid;
    const isBookingConfirm = /(?:إشعار\\s*ت[أا]كيد\\s*حجز|ت[أا]كيد\\s*حجز\\s*رحلتكم|رقم\\s*الحجز\\s*[:：]|تم\\s*ت[أا]كيد\\s*الحجز|تم\\s*الحجز\\s*بنجاح|booking\\s*confirmed|confirmation\\s*(?:number|id|#))/i.test(text);
    out.push({
      json: {
        chat_id: chatId,
        instance: p.instance,
        remote_jid: jid,
        provider_message_id: id,
        message_type: text ? 'text' : (m.imageMessage ? 'image' : m.audioMessage ? 'audio' : 'document'),
        text: text || '[مرفق مرسل من موظف خدمة العملاء]',
        source: String(d.source || ''),
        timestamp: new Date(seconds * 1000).toISOString(),
        is_human_booking_confirm: isBookingConfirm
      }
    });
  }
}
return out;`;

// 2. Verify Human Agent Takeover (ignore bot-sent messages already in saeh_chat_history)
const verifyHumanTakeoverCode = `const ev = $('Extract Human Outbound Event').first().json;
const existing = $input.all().map(i => i.json || {}).filter(r => Object.keys(r).length > 0);
const isBotSent = existing.some(r => String(r.provider_message_id || '') === String(ev.provider_message_id) && String(r.delivery_state || '') !== 'human_agent');
if (isBotSent) return [];
const alreadySavedHuman = existing.some(r => String(r.provider_message_id || '') === String(ev.provider_message_id) && String(r.delivery_state || '') === 'human_agent');
if (alreadySavedHuman) return [];
return [{ json: ev }];`;

// 3. Check Human Takeover Active (2-hour / 120-minute window)
const checkHumanActiveCode = `const item = { ...($json || {}) };
let histRows = [];
try { histRows = $('Get Chat History').all().map(i => i.json || {}).filter(r => Object.keys(r).length); } catch {}
const TWO_HOURS_MS = 2 * 60 * 60 * 1000;
const humanRows = histRows
  .filter(r => String(r.delivery_state || '') === 'human_agent' && Number.isFinite(Date.parse(r.createdAt)))
  .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
const lastHuman = humanRows[0] || null;
const elapsedMs = lastHuman ? (Date.now() - Date.parse(lastHuman.createdAt)) : Infinity;
const active = !!lastHuman && elapsedMs >= 0 && elapsedMs < TWO_HOURS_MS;
return [{ json: { ...item, human_takeover_active: active, human_takeover_last_at: lastHuman?.createdAt || null, human_takeover_remaining_min: active ? Math.ceil((TWO_HOURS_MS - elapsedMs) / 60000) : 0 } }];`;

// 4. Needs Smart Pre-Brain? logic (save tokens on trivial Arabic replies!)
const needsPreBrain = (item) => {
  if (item.inputType === 'ticket') return false;
  const msg = String(item.userMessage || '').trim();
  if (!msg) return false;
  const hasNonArabicLetters = /[A-Za-z\u0400-\u04FF\u0900-\u097F\u0980-\u09FF\u4E00-\u9FFFپچژگڑٹڈںےھ]/.test(msg);
  if (hasNonArabicLetters && msg.length >= 4) return true;
  if (msg.length <= 14) return false;
  return true;
};

// 5. Apply Smart Pre-Brain
const applyPreBrainCode = `const base = { ...($('Normalize Turn Input').first().json || {}) };
let parsed = null;
try {
  const rawTxt = String($json?.text ?? $json?.response ?? '').trim();
  if (rawTxt) {
    const clean = rawTxt.replace(/^\\\`\\\`\\\`(?:json)?\\s*/i, '').replace(/\\s*\\\`\\\`\\\`$/i, '').trim();
    const m = clean.match(/\\{[\\s\\S]*\\}/);
    if (m) parsed = JSON.parse(m[0]);
  }
} catch { parsed = null; }
if (parsed && typeof parsed === 'object') {
  base.pre_brain = {
    language: String(parsed.language || '').trim().slice(0, 16) || null,
    intent: String(parsed.intent || '').trim().slice(0, 40) || null,
    sentiment: String(parsed.sentiment || 'calm').trim().slice(0, 20),
    arabic_extract: String(parsed.arabic_extract || '').trim().slice(0, 400),
    hint: String(parsed.hint || '').trim().slice(0, 200)
  };
  const orig = String(base.userMessage || '');
  base.original_customer_message = base.rawUserMessage || orig;
  const isNonArabic = base.pre_brain.language && base.pre_brain.language !== 'ar';
  const isExtractable = ['booking_details', 'edit_booking'].includes(base.pre_brain.intent || '');
  if (base.pre_brain.arabic_extract && isExtractable && (isNonArabic || base.pre_brain.arabic_extract.length >= 8)) {
    const ext = base.pre_brain.arabic_extract;
    if (!orig.includes(ext)) {
      base.userMessage = orig + '\\n' + ext;
    }
  }
}
return [{ json: base }];`;

// Syntax check all scripts!
for (const [name, code] of [
  ['Extract Human Outbound Event', extractHumanOutboundCode],
  ['Verify Human Agent Takeover', verifyHumanTakeoverCode],
  ['Check Human Takeover Active', checkHumanActiveCode],
  ['Apply Smart Pre-Brain', applyPreBrainCode]
]) {
  new vm.Script('(function(){\n' + code + '\n})');
  console.log('Syntax OK:', name, 'len=', code.length);
}

// Functional Unit Tests
// Test 1: Extract Human Outbound Event catches fromMe=true private chat, ignores groups & fromMe=false
const runExtract = (payload) => {
  const fn = new Function('$input', '$', extractHumanOutboundCode);
  return fn({ all: () => [{ json: payload }] }, () => ({ first: () => ({ json: { INSTANCE_NAME: 'n8n' } }) }));
};
const h1 = runExtract({
  event: 'messages.upsert', instance: 'n8n',
  data: { key: { fromMe: true, remoteJid: '923337400736@s.whatsapp.net', id: 'HUMAN_MSG_1' }, messageTimestamp: 1795948279, source: 'web', message: { conversation: 'Hello, I will confirm your booking now.' } }
});
assert.strictEqual(h1.length, 1);
assert.strictEqual(h1[0].json.chat_id, 'wa|n8n|923337400736@s.whatsapp.net');
assert.strictEqual(h1[0].json.is_human_booking_confirm, false);

const h2 = runExtract({
  event: 'messages.upsert', instance: 'n8n',
  data: { key: { fromMe: true, remoteJid: '923337400736@s.whatsapp.net', id: 'HUMAN_MSG_2' }, messageTimestamp: 1795948280, source: 'web', message: { conversation: 'إشعار تأكيد حجز رقم الحجز: 5705' } }
});
assert.strictEqual(h2[0].json.is_human_booking_confirm, true);

const hGroup = runExtract({
  event: 'messages.upsert', instance: 'n8n',
  data: { key: { fromMe: true, remoteJid: '120363197061960459@g.us', id: 'GRP_1' }, messageTimestamp: 1795948280, message: { conversation: 'test' } }
});
assert.strictEqual(hGroup.length, 0, 'Groups must be ignored');
console.log('Test 1 PASS: Human Takeover extraction & booking confirmation detection');

// Test 2: Verify Human Agent Takeover drops bot-sent messages and keeps human-sent messages
const runVerifyHuman = (ev, dbRows) => {
  const fn = new Function('$input', '$', verifyHumanTakeoverCode);
  return fn({ all: () => dbRows.map(r => ({ json: r })) }, () => ({ first: () => ({ json: ev }) }));
};
assert.strictEqual(runVerifyHuman(h1[0].json, [{ provider_message_id: 'HUMAN_MSG_1', delivery_state: 'provider_accepted' }]).length, 0, 'Bot message must be ignored');
assert.strictEqual(runVerifyHuman(h1[0].json, []).length, 1, 'Human message must pass');
console.log('Test 2 PASS: Bot messages ignored, Human agent messages accepted');

// Test 3: 2-hour window check
const runCheckActive = (rows) => {
  const fn = new Function('$json', '$', checkHumanActiveCode);
  return fn({ userMessage: 'hi' }, () => ({ all: () => rows.map(r => ({ json: r })) }))[0].json;
};
const activeNow = runCheckActive([{ delivery_state: 'human_agent', createdAt: new Date(Date.now() - 30 * 60000).toISOString() }]);
assert.strictEqual(activeNow.human_takeover_active, true);
const expiredNow = runCheckActive([{ delivery_state: 'human_agent', createdAt: new Date(Date.now() - 125 * 60000).toISOString() }]);
assert.strictEqual(expiredNow.human_takeover_active, false);
console.log('Test 3 PASS: 2-hour Human Takeover window active at 30m, expired at 125m');

// Test 4: Needs Smart Pre-Brain token saver
assert.strictEqual(needsPreBrain({ inputType: 'text', userMessage: '4' }), false);
assert.strictEqual(needsPreBrain({ inputType: 'text', userMessage: 'كاش' }), false);
assert.strictEqual(needsPreBrain({ inputType: 'text', userMessage: 'تمام' }), false);
assert.strictEqual(needsPreBrain({ inputType: 'text', userMessage: 'From madina shmas madina to fawad nas' }), true);
assert.strictEqual(needsPreBrain({ inputType: 'text', userMessage: 'عاوز سيارة من مطار جدة لفندق سويس أوتيل بكرة الساعة 9' }), true);
console.log('Test 4 PASS: Smart Pre-Brain token-saving gate works accurately');

console.log('\nALL HUMAN TAKEOVER & BASIC LLM TESTS PASSED 100%!');
