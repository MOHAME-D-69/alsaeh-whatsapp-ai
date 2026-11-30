const fs = require('fs');
const assert = require('assert');

const LIVE_WF_PATH = 'C:/Users/Core zone/.gemini/antigravity/brain/c2373e93-584b-4f69-a840-7bcfc320880d/.system_generated/steps/5888/output.txt';
const PATCH_OUT_PATH = 'C:/Users/Core zone/.gemini/antigravity/brain/c2373e93-584b-4f69-a840-7bcfc320880d/scratch/alsaeh_patch_ops.json';

const raw = fs.readFileSync(LIVE_WF_PATH, 'utf8');
let wf = JSON.parse(raw);
if (wf.workflow) wf = wf.workflow;
if (wf.data) wf = wf.data;
const byName = Object.fromEntries(wf.nodes.map(n => [n.name, n]));

// ============================================================
// 1. Patch: Normalize WhatsApp Incoming
// ============================================================
let normCode = byName['Normalize WhatsApp Incoming'].parameters.jsCode;
const normTarget = `    const text = m.conversation ?? m.extendedTextMessage?.text;
    const image = m.imageMessage;
    const pdf = m.documentMessage?.mimetype === 'application/pdf' ? m.documentMessage : null;
    const audio = m.audioMessage;
    const conversation = 'wa|' + encodeURIComponent(p.instance) + '|' + jid;
    const message = { chat: { id: conversation }, message_id: id, date: seconds, from: { first_name: String(d.pushName || ''), id: jid } };
    let kind = 'unsupported', mime = '', caption = '';
    if (typeof text === 'string' && text.trim()) { message.text = text; kind = 'text'; }
    else if (audio) { message.voice = { file_id: id }; kind = 'audio'; mime = audio.mimetype || 'audio/ogg'; }
    else if (image) { message.photo = [{ file_id: id }]; message.caption = image.caption || ''; kind = 'image'; mime = image.mimetype || 'image/jpeg'; caption = image.caption || ''; }
    else if (pdf) { message.document = { file_id: id, mime_type: 'application/pdf' }; message.caption = pdf.caption || ''; kind = 'document'; mime = 'application/pdf'; caption = message.caption; }
    out.push({ json: { provider: 'evolution', instance: p.instance, remote_jid: jid, transport_jid: lookupJid, conversation_id: conversation,
      phone_jid: /^\\d+@s\\.whatsapp\\.net$/.test(jid) ? jid : null, identity_kind: jid.endsWith('@lid') ? 'lid' : 'phone',
      provider_message_id: id, timestamp: new Date(seconds * 1000).toISOString(), message_type: kind,
      media: { message_id: ['image','audio','document'].includes(kind) ? id : '', mimetype: mime, caption },
      direction: 'inbound', delivery_state: 'received', message }, pairedItem: { item: $input.all().indexOf(input) } });`;

const normReplacement = `    const text = m.conversation ?? m.extendedTextMessage?.text;
    const image = m.imageMessage;
    const pdf = m.documentMessage?.mimetype === 'application/pdf' ? m.documentMessage : null;
    const audio = m.audioMessage;
    const ci = m.extendedTextMessage?.contextInfo || m.imageMessage?.contextInfo || m.audioMessage?.contextInfo || m.documentMessage?.contextInfo || m.videoMessage?.contextInfo || d.contextInfo || d.message?.extendedTextMessage?.contextInfo || null;
    let quoted_reply = null;
    if (ci && (ci.quotedMessage || ci.stanzaId)) {
      let qm = ci.quotedMessage || {};
      for (let qn = 0; qn < 4; qn++) {
        const qNested = qm.ephemeralMessage?.message || qm.viewOnceMessage?.message || qm.viewOnceMessageV2?.message || qm.documentWithCaptionMessage?.message;
        if (!qNested) break;
        qm = qNested;
      }
      let qText = String(qm.conversation ?? qm.extendedTextMessage?.text ?? qm.imageMessage?.caption ?? qm.documentMessage?.caption ?? qm.videoMessage?.caption ?? '').trim();
      let qType = 'text';
      if (qm.imageMessage) { qType = 'image'; if (!qText) qText = '[صورة]'; }
      else if (qm.audioMessage) { qType = 'audio'; if (!qText) qText = '[رسالة صوتية]'; }
      else if (qm.documentMessage) { qType = 'document'; if (!qText) qText = qm.documentMessage.fileName ? ('[ملف: ' + qm.documentMessage.fileName + ']') : '[ملف]'; }
      else if (qm.videoMessage) { qType = 'video'; if (!qText) qText = '[فيديو]'; }
      const stanzaId = String(ci.stanzaId || '').trim();
      if (qText || stanzaId) {
        quoted_reply = { stanza_id: stanzaId || null, text: qText.slice(0, 800), message_type: qType, participant: String(ci.participant || '').trim() || null };
      }
    }
    const conversation = 'wa|' + encodeURIComponent(p.instance) + '|' + jid;
    const message = { chat: { id: conversation }, message_id: id, date: seconds, from: { first_name: String(d.pushName || ''), id: jid }, ...(quoted_reply ? { reply_to_message: quoted_reply } : {}) };
    let kind = 'unsupported', mime = '', caption = '';
    if (typeof text === 'string' && text.trim()) { message.text = text; kind = 'text'; }
    else if (audio) { message.voice = { file_id: id }; kind = 'audio'; mime = audio.mimetype || 'audio/ogg'; }
    else if (image) { message.photo = [{ file_id: id }]; message.caption = image.caption || ''; kind = 'image'; mime = image.mimetype || 'image/jpeg'; caption = image.caption || ''; }
    else if (pdf) { message.document = { file_id: id, mime_type: 'application/pdf' }; message.caption = pdf.caption || ''; kind = 'document'; mime = 'application/pdf'; caption = message.caption; }
    out.push({ json: { provider: 'evolution', instance: p.instance, remote_jid: jid, transport_jid: lookupJid, conversation_id: conversation,
      phone_jid: /^\\d+@s\\.whatsapp\\.net$/.test(jid) ? jid : null, identity_kind: jid.endsWith('@lid') ? 'lid' : 'phone',
      provider_message_id: id, timestamp: new Date(seconds * 1000).toISOString(), message_type: kind,
      media: { message_id: ['image','audio','document'].includes(kind) ? id : '', mimetype: mime, caption },
      quoted_reply,
      direction: 'inbound', delivery_state: 'received', message }, pairedItem: { item: $input.all().indexOf(input) } });`;

assert(normCode.includes(normTarget), 'Normalize WhatsApp Incoming target not found!');
normCode = normCode.replace(normTarget, normReplacement);

// ============================================================
// 2. Patch: Verify Inbound Message at Evolution
// ============================================================
let verifyCode = byName['Verify Inbound Message at Evolution'].parameters.jsCode;
const verifyTarget = `const canonicalMessage={...e.message,date:canonicalSeconds,chat:{...e.message.chat,id:canonicalConversation},from:{...e.message.from,id:canonicalRemoteJid}};
return [{json:{...e,remote_jid:canonicalRemoteJid,transport_jid:canonicalTransportJid,conversation_id:canonicalConversation,phone_jid:/^\\d+@s\\.whatsapp\\.net$/.test(canonicalRemoteJid)?canonicalRemoteJid:null,identity_kind:canonicalRemoteJid.endsWith('@lid')?'lid':'phone',timestamp:new Date(canonicalSeconds*1000).toISOString(),message:canonicalMessage,provider_event_verified:true}}];`;

const verifyReplacement = `let resolvedQuoted = e.quoted_reply || null;
if (!resolvedQuoted || !resolvedQuoted.text) {
  const cm = unwrapMsg(canonical);
  const cci = cm?.extendedTextMessage?.contextInfo || cm?.imageMessage?.contextInfo || cm?.audioMessage?.contextInfo || cm?.documentMessage?.contextInfo || cm?.videoMessage?.contextInfo || canonical?.contextInfo || null;
  if (cci && (cci.quotedMessage || cci.stanzaId)) {
    let qm = cci.quotedMessage || {};
    for (let qn = 0; qn < 4; qn++) {
      const qNested = qm.ephemeralMessage?.message || qm.viewOnceMessage?.message || qm.viewOnceMessageV2?.message || qm.documentWithCaptionMessage?.message;
      if (!qNested) break;
      qm = qNested;
    }
    let qText = String(qm.conversation ?? qm.extendedTextMessage?.text ?? qm.imageMessage?.caption ?? qm.documentMessage?.caption ?? qm.videoMessage?.caption ?? '').trim();
    let qType = resolvedQuoted?.message_type || 'text';
    if (qm.imageMessage) { qType = 'image'; if (!qText) qText = '[صورة]'; }
    else if (qm.audioMessage) { qType = 'audio'; if (!qText) qText = '[رسالة صوتية]'; }
    else if (qm.documentMessage) { qType = 'document'; if (!qText) qText = qm.documentMessage.fileName ? ('[ملف: ' + qm.documentMessage.fileName + ']') : '[ملف]'; }
    else if (qm.videoMessage) { qType = 'video'; if (!qText) qText = '[فيديو]'; }
    const stanzaId = String(cci.stanzaId || resolvedQuoted?.stanza_id || '').trim();
    if (qText || stanzaId) {
      resolvedQuoted = { stanza_id: stanzaId || null, text: (qText || resolvedQuoted?.text || '').slice(0, 800), message_type: qType, participant: String(cci.participant || resolvedQuoted?.participant || '').trim() || null };
    }
  }
}
const canonicalMessage={...e.message,date:canonicalSeconds,chat:{...e.message.chat,id:canonicalConversation},from:{...e.message.from,id:canonicalRemoteJid},...(resolvedQuoted?{reply_to_message:resolvedQuoted}:{})};
return [{json:{...e,quoted_reply:resolvedQuoted,remote_jid:canonicalRemoteJid,transport_jid:canonicalTransportJid,conversation_id:canonicalConversation,phone_jid:/^\\d+@s\\.whatsapp\\.net$/.test(canonicalRemoteJid)?canonicalRemoteJid:null,identity_kind:canonicalRemoteJid.endsWith('@lid')?'lid':'phone',timestamp:new Date(canonicalSeconds*1000).toISOString(),message:canonicalMessage,provider_event_verified:true}}];`;

assert(verifyCode.includes(verifyTarget), 'Verify Inbound Message at Evolution target not found!');
verifyCode = verifyCode.replace(verifyTarget, verifyReplacement);

// ============================================================
// 3. Patch: Build Context (quoted_reply DB resolution + coalesced_messages burst)
// ============================================================
let bcCode = byName['Build Context'].parameters.jsCode;
const bcTarget = `const lastAssistant=histRows.filter(row=>row.role==="assistant"&&row.delivery_state==="provider_accepted"&&
Number(row.id)<Number(ctx.current_receipt_id)&&Number(row.id)>=Number(state?.boundary_id??0)).at(-1);
const contact=state?.fields??{};
ctx.dialogue_turn={
intent_hint:ctx.resolved_conversation_intent||null,
previous_reply:lastAssistant?String(lastAssistant.content??"").slice(0,240):null,
name_known:!!contact["passenger.full_name"],
phone_known:!!contact["passenger.phone"],
next_required:ctx.booking_progress?.allowed_question_labels?.slice(0,2)??[]
};
ctx.cs_handoff=alsaehCsContext(ctx,histRows);
return [{ json: ctx }];`;

const bcReplacement = `const lastAssistant=histRows.filter(row=>row.role==="assistant"&&row.delivery_state==="provider_accepted"&&
Number(row.id)<Number(ctx.current_receipt_id)&&Number(row.id)>=Number(state?.boundary_id??0)).at(-1);
let rawQuoted=null;
try{rawQuoted=$("WhatsApp Event").first().json?.quoted_reply||$("WhatsApp Event").first().json?.message?.reply_to_message||null;}catch{}
let quotedReply=null;
if(rawQuoted&&(rawQuoted.text||rawQuoted.stanza_id)){
const matchedQuoted=rawQuoted.stanza_id?histRows.find(row=>String(row.provider_message_id||"")===String(rawQuoted.stanza_id)):null;
const resolvedQuotedText=String(rawQuoted.text||matchedQuoted?.content||"").replace(/\\s*\\[TICKET_FILE_ID:[A-Za-z0-9_\\-]+\\]/g,"").trim().slice(0,600);
if(resolvedQuotedText||rawQuoted.stanza_id){
quotedReply={
stanza_id:rawQuoted.stanza_id||null,
sender:matchedQuoted?(matchedQuoted.role==="assistant"?"assistant":"customer"):null,
text:resolvedQuotedText,
message_type:rawQuoted.message_type||matchedQuoted?.message_type||"text"
};
}
}
const lastAssistantAny=histRows.filter(row=>row.role==="assistant"&&Number(row.id)<Number(ctx.current_receipt_id)).sort((a,b)=>Number(a.id)-Number(b.id)).at(-1);
const burstFloorId=Math.max(Number(lastAssistantAny?.id||0),Number(state?.boundary_id||0));
const coalescedMessages=histRows
.filter(row=>row.role==="user"&&Number(row.id)>burstFloorId&&Number(row.id)<Number(ctx.current_receipt_id))
.sort((a,b)=>Number(a.id)-Number(b.id))
.map(row=>String(row.content??"").replace(/\\s*\\[TICKET_FILE_ID:[A-Za-z0-9_\\-]+\\]/g,"").trim())
.filter(txt=>txt&&txt!=="[رسالة واردة قيد المعالجة]")
.slice(-6);
ctx.quoted_reply=quotedReply;
ctx.quoted_reply_text=quotedReply?.text||"";
ctx.coalesced_messages=coalescedMessages;
const contact=state?.fields??{};
ctx.dialogue_turn={
intent_hint:ctx.resolved_conversation_intent||null,
previous_reply:lastAssistant?String(lastAssistant.content??"").slice(0,240):null,
quoted_reply:quotedReply?{sender:quotedReply.sender,text:quotedReply.text.slice(0,300)}:null,
burst_messages:coalescedMessages.length?coalescedMessages:null,
name_known:!!contact["passenger.full_name"],
phone_known:!!contact["passenger.phone"],
next_required:ctx.booking_progress?.allowed_question_labels?.slice(0,2)??[]
};
ctx.cs_handoff=alsaehCsContext(ctx,histRows);
return [{ json: ctx }];`;

assert(bcCode.includes(bcTarget), 'Build Context target not found!');
bcCode = bcCode.replace(bcTarget, bcReplacement);

// ============================================================
// 4. Patch: Prepare Customer Reply Base (suggestedCar respects quoted_reply)
// ============================================================
let pcrbCode = byName['Prepare Customer Reply Base'].parameters.jsCode;
const pcrbTarget = `suggestedCar:(()=>{const pr=(ctx.history_records??[]).filter(x=>Number(x.id)<t&&x.role==="assistant").at(-1)?.content||"";const cls=String(pr).split(/\\n|(?<=[.؟?!])\\s+/).map(s=>s.trim()).filter(Boolean);const q=cls.slice().reverse().find(c=>/[؟?]$/.test(c))||cls.at(-1)||pr;const vs=Conversation.vehicle(q,n)?[Conversation.vehicle(q,n)]:[];return vs[0]||Conversation.vehicle(pr,n)||"";})()`;
const pcrbReplacement = `suggestedCar:(()=>{const qt=String(ctx.quoted_reply?.text||"").trim();if(qt){const qv=Conversation.vehicle(qt,n);if(qv)return qv;}const pr=(ctx.history_records??[]).filter(x=>Number(x.id)<t&&x.role==="assistant").at(-1)?.content||"";const cls=String(pr).split(/\\n|(?<=[.؟?!])\\s+/).map(s=>s.trim()).filter(Boolean);const q=cls.slice().reverse().find(c=>/[؟?]$/.test(c))||cls.at(-1)||pr;const vs=Conversation.vehicle(q,n)?[Conversation.vehicle(q,n)]:[];return vs[0]||Conversation.vehicle(pr,n)||"";})()`;

assert(pcrbCode.includes(pcrbTarget), 'Prepare Customer Reply Base target not found!');
pcrbCode = pcrbCode.replace(pcrbTarget, pcrbReplacement);

// ============================================================
// 5. Patch: AI Agent text & systemMessage
// ============================================================
const aiTextNew = `={{ (Array.isArray($json.coalesced_messages) && $json.coalesced_messages.length ? 'رسائل العميل المتتابعة في نفس الدفعة:\\n' + [...$json.coalesced_messages, $json.userMessage].map((m, i) => (i + 1) + ') ' + m).join('\\n') : 'رسالة العميل: ' + $json.userMessage) + ($json.quoted_reply && $json.quoted_reply.text ? '\\n[العميل يرد باقتباس على رسالة سابقة' + ($json.quoted_reply.sender === 'assistant' ? ' من المساعد' : $json.quoted_reply.sender === 'customer' ? ' من العميل' : '') + ': "' + $json.quoted_reply.text + '"]' : '') + '\\nاستدع Search_Conversation_Knowledge فقط عند الحاجة لإرشاد سياسة أو سيناريو (تحية/صور/فلاير/موديلات/سائق/شكوى/اعتراض/سؤال عام). لا تستدعها عند مجرد تقديم بيانات رحلة أو اسم أو جوال أو وقت أو دفع.' }}`;

let aiSysMsg = byName['AI Agent'].parameters.options.systemMessage;
const aiSysTarget = `previous_reply مرجع للردود القصيرة وليس دليلًا على معلومة جديدة.`;
const aiSysReplacement = `previous_reply مرجع للردود القصيرة وليس دليلًا على معلومة جديدة. إذا كان في الرسالة رد مقتبس (quoted_reply)، فسّر إشارات العميل القصيرة (مثل «هذا/دي/أبي هذي/تمام/احجزها/نفس هذا/كم سعرها») بناءً على نص الرسالة المقتبسة مباشرة. وإذا أرسل العميل عدة رسائل متتابعة في نفس الدفعة (burst_messages)، اقرأها كلها كرسالة واحدة كاملة وردّ عليها ردًا واحدًا شاملًا ومختصرًا (وردّ التحية إذا بدأت الدفعة بتحية).`;

assert(aiSysMsg.includes(aiSysTarget), 'AI Agent systemMessage target not found!');
aiSysMsg = aiSysMsg.replace(aiSysTarget, aiSysReplacement);

// ============================================================
// 6. Syntax-check ALL modified JS code strings using vm.Script
// ============================================================
const vm = require('vm');
for (const [label, code] of [
  ['Normalize WhatsApp Incoming', normCode],
  ['Verify Inbound Message at Evolution', verifyCode],
  ['Build Context', bcCode],
  ['Prepare Customer Reply Base', pcrbCode]
]) {
  new vm.Script('(function(){\n' + code + '\n})');
  console.log('Syntax OK:', label, 'len=', code.length);
}

// ============================================================
// 7. Functional Unit Tests!
// ============================================================
function runNormalize(payload) {
  const fn = new Function('$input', '$', normCode);
  const cfg = {
    INSTANCE_NAME: 'alsaeh',
    TEST_MODE: false,
    RESTRICT_WHATSAPP_TO_TEST_NUMBERS: false,
    TEST_LID_JID: '12345@lid'
  };
  const $ = (name) => ({ first: () => ({ json: name === 'WhatsApp Configuration' ? cfg : {} }) });
  return fn({ all: () => [{ json: payload }] }, $);
}

const nowSec = Math.floor(Date.now() / 1000) - 5;

// Test A: Quoted Reply in extendedTextMessage.contextInfo
const resA = runNormalize({
  event: 'messages.upsert',
  instance: 'alsaeh',
  data: {
    key: { id: 'MSG_Q1', fromMe: false, remoteJid: '966501112222@s.whatsapp.net' },
    messageTimestamp: nowSec,
    pushName: 'Ahmed',
    message: {
      extendedTextMessage: {
        text: 'أبي هذي',
        contextInfo: {
          stanzaId: 'BOT_MSG_99',
          quotedMessage: { conversation: 'سيارة جمس 2025 بسعر 300 ريال' }
        }
      }
    }
  }
});
assert.strictEqual(resA.length, 1);
assert.strictEqual(resA[0].json.message.text, 'أبي هذي', 'message.text must stay untouched for Evolution verification');
assert.strictEqual(resA[0].json.quoted_reply.stanza_id, 'BOT_MSG_99');
assert.strictEqual(resA[0].json.quoted_reply.text, 'سيارة جمس 2025 بسعر 300 ريال');
console.log('Test A PASS: extendedTextMessage.contextInfo quoted reply');

// Test B: Quoted Reply in top-level d.contextInfo (Evolution API v2 format)
const resB = runNormalize({
  event: 'messages.upsert',
  instance: 'alsaeh',
  data: {
    key: { id: 'MSG_Q2', fromMe: false, remoteJid: '966501112222@s.whatsapp.net' },
    messageTimestamp: nowSec,
    pushName: 'Ahmed',
    contextInfo: {
      stanzaId: 'BOT_MSG_100',
      quotedMessage: { extendedTextMessage: { text: 'فندق سويس أوتيل مكة' } }
    },
    message: { conversation: 'ايوه نفس الفندق' }
  }
});
assert.strictEqual(resB.length, 1);
assert.strictEqual(resB[0].json.message.text, 'ايوه نفس الفندق');
assert.strictEqual(resB[0].json.quoted_reply.stanza_id, 'BOT_MSG_100');
assert.strictEqual(resB[0].json.quoted_reply.text, 'فندق سويس أوتيل مكة');
console.log('Test B PASS: top-level d.contextInfo quoted reply');

// Test C: Quoted Reply with stanzaId only (no quotedMessage text in webhook -> fallback later in Build Context)
const resC = runNormalize({
  event: 'messages.upsert',
  instance: 'alsaeh',
  data: {
    key: { id: 'MSG_Q3', fromMe: false, remoteJid: '966501112222@s.whatsapp.net' },
    messageTimestamp: nowSec,
    pushName: 'Ahmed',
    contextInfo: { stanzaId: 'BOT_MSG_101' },
    message: { conversation: 'تمام' }
  }
});
assert.strictEqual(resC.length, 1);
assert.strictEqual(resC[0].json.quoted_reply.stanza_id, 'BOT_MSG_101');
assert.strictEqual(resC[0].json.quoted_reply.text, '');
console.log('Test C PASS: stanzaId-only quoted reply');

// Test D: Normal message without quote -> quoted_reply is null
const resD = runNormalize({
  event: 'messages.upsert',
  instance: 'alsaeh',
  data: {
    key: { id: 'MSG_N1', fromMe: false, remoteJid: '966501112222@s.whatsapp.net' },
    messageTimestamp: nowSec,
    pushName: 'Ahmed',
    message: { conversation: 'السلام عليكم' }
  }
});
assert.strictEqual(resD.length, 1);
assert.strictEqual(resD[0].json.quoted_reply, null);
console.log('Test D PASS: normal message has quoted_reply === null');

// Test E: Verify Inbound Message at Evolution preserves & enriches quoted_reply
function runVerify(normItem, evoRecord) {
  const fn = new Function('$json', '$', verifyCode);
  const cfg = { INSTANCE_NAME: 'alsaeh', TEST_MODE: false, RESTRICT_WHATSAPP_TO_TEST_NUMBERS: false };
  const $ = (name) => ({
    first: () => ({ json: name === 'WhatsApp Configuration' ? cfg : normItem })
  });
  return fn({ success: true, data: { messages: { records: [evoRecord] } } }, $);
}
const verRes = runVerify(resC[0].json, {
  key: { id: 'MSG_Q3', fromMe: false, remoteJid: '966501112222@s.whatsapp.net' },
  messageTimestamp: nowSec,
  message: {
    extendedTextMessage: {
      text: 'تمام',
      contextInfo: { stanzaId: 'BOT_MSG_101', quotedMessage: { conversation: 'سيدان بـ 200 ريال' } }
    }
  }
});
assert.strictEqual(verRes[0].json.provider_event_verified, true);
assert.strictEqual(verRes[0].json.quoted_reply.text, 'سيدان بـ 200 ريال');
console.log('Test E PASS: Verify Inbound Message enriches quoted_reply from Evolution record');

// Test F: Coalesced burst messages & quoted reply resolution logic (matches Build Context snippet)
function testBurstAndQuote(histRows, currentId, boundaryId, rawQuoted) {
  let quotedReply = null;
  if (rawQuoted && (rawQuoted.text || rawQuoted.stanza_id)) {
    const matchedQuoted = rawQuoted.stanza_id ? histRows.find(row => String(row.provider_message_id || '') === String(rawQuoted.stanza_id)) : null;
    const resolvedQuotedText = String(rawQuoted.text || matchedQuoted?.content || '').replace(/\s*\[TICKET_FILE_ID:[A-Za-z0-9_\-]+\]/g, '').trim().slice(0, 600);
    if (resolvedQuotedText || rawQuoted.stanza_id) {
      quotedReply = {
        stanza_id: rawQuoted.stanza_id || null,
        sender: matchedQuoted ? (matchedQuoted.role === 'assistant' ? 'assistant' : 'customer') : null,
        text: resolvedQuotedText,
        message_type: rawQuoted.message_type || matchedQuoted?.message_type || 'text'
      };
    }
  }
  const lastAssistantAny = histRows.filter(row => row.role === 'assistant' && Number(row.id) < Number(currentId)).sort((a, b) => Number(a.id) - Number(b.id)).at(-1);
  const burstFloorId = Math.max(Number(lastAssistantAny?.id || 0), Number(boundaryId || 0));
  const coalescedMessages = histRows
    .filter(row => row.role === 'user' && Number(row.id) > burstFloorId && Number(row.id) < Number(currentId))
    .sort((a, b) => Number(a.id) - Number(b.id))
    .map(row => String(row.content ?? '').replace(/\s*\[TICKET_FILE_ID:[A-Za-z0-9_\-]+\]/g, '').trim())
    .filter(txt => txt && txt !== '[رسالة واردة قيد المعالجة]')
    .slice(-6);
  return { quotedReply, coalescedMessages };
}

const histSample = [
  { id: 10, role: 'user', content: 'السلام عليكم', provider_message_id: 'U1' },
  { id: 11, role: 'assistant', content: 'وعليكم السلام، تفضل عندنا سيدان 200 وجمس 300', provider_message_id: 'A1' },
  { id: 12, role: 'user', content: 'مرحبا', provider_message_id: 'U2' },
  { id: 13, role: 'user', content: 'عاوز من مطار جدة لمكة', provider_message_id: 'U3' },
  { id: 14, role: 'user', content: 'بكرة الساعة 5 العصر', provider_message_id: 'U4' }
];
const fRes = testBurstAndQuote(histSample, 14, 0, { stanza_id: 'A1', text: '', message_type: 'text' });
assert.deepStrictEqual(fRes.coalescedMessages, ['مرحبا', 'عاوز من مطار جدة لمكة']);
assert.strictEqual(fRes.quotedReply.sender, 'assistant');
assert.strictEqual(fRes.quotedReply.text, 'وعليكم السلام، تفضل عندنا سيدان 200 وجمس 300');
console.log('Test F PASS: Burst messages coalesced & stanza_id DB lookup resolved');

// ============================================================
// 8. Build atomic update_workflow operations payload!
// ============================================================
const operations = [
  {
    type: 'setNodeParameter',
    nodeName: 'Normalize WhatsApp Incoming',
    path: '/jsCode',
    value: normCode
  },
  {
    type: 'setNodeParameter',
    nodeName: 'Verify Inbound Message at Evolution',
    path: '/jsCode',
    value: verifyCode
  },
  {
    type: 'setNodeParameter',
    nodeName: 'Build Context',
    path: '/jsCode',
    value: bcCode
  },
  {
    type: 'setNodeParameter',
    nodeName: 'Prepare Customer Reply Base',
    path: '/jsCode',
    value: pcrbCode
  },
  {
    type: 'setNodeParameter',
    nodeName: 'AI Agent',
    path: '/text',
    value: aiTextNew
  },
  {
    type: 'setNodeParameter',
    nodeName: 'AI Agent',
    path: '/options/systemMessage',
    value: aiSysMsg
  },
  // Add Debounce Gate + 4s Wait between Record WhatsApp Receipt and Acquire Intake Mutex
  {
    type: 'addNode',
    node: {
      name: 'Should Debounce Text?',
      type: 'n8n-nodes-base.if',
      typeVersion: 2.2,
      position: [-1120, 720],
      parameters: {
        conditions: {
          options: {
            caseSensitive: true,
            leftValue: '',
            typeValidation: 'strict',
            version: 2
          },
          conditions: [
            {
              id: 'debounce-text-only',
              leftValue: "={{ $('Validate WhatsApp Receipt').first().json.message_type === 'text' }}",
              rightValue: true,
              operator: {
                type: 'boolean',
                operation: 'true',
                singleValue: true
              }
            }
          ],
          combinator: 'and'
        },
        options: {}
      }
    }
  },
  {
    type: 'addNode',
    node: {
      name: 'Wait 4 Seconds For Consecutive Messages',
      type: 'n8n-nodes-base.wait',
      typeVersion: 1.1,
      position: [-1120, 560],
      parameters: {
        amount: 4
      }
    }
  },
  {
    type: 'removeConnection',
    source: 'Record WhatsApp Receipt',
    target: 'Acquire Intake Mutex',
    sourceIndex: 0,
    targetIndex: 0
  },
  {
    type: 'addConnection',
    source: 'Record WhatsApp Receipt',
    target: 'Should Debounce Text?',
    sourceIndex: 0,
    targetIndex: 0
  },
  {
    type: 'addConnection',
    source: 'Should Debounce Text?',
    target: 'Wait 4 Seconds For Consecutive Messages',
    sourceIndex: 0,
    targetIndex: 0
  },
  {
    type: 'addConnection',
    source: 'Wait 4 Seconds For Consecutive Messages',
    target: 'Acquire Intake Mutex',
    sourceIndex: 0,
    targetIndex: 0
  },
  {
    type: 'addConnection',
    source: 'Should Debounce Text?',
    target: 'Acquire Intake Mutex',
    sourceIndex: 1,
    targetIndex: 0
  },
  // Reduce post-AI guard wait from 10s to 1s since Pre-AI 4s debounce handles coalescing!
  {
    type: 'setNodeParameter',
    nodeName: 'Wait 10 Seconds Before Ordinary Reply',
    path: '/amount',
    value: 1
  }
];

fs.mkdirSync('C:/Users/Core zone/.gemini/antigravity/brain/c2373e93-584b-4f69-a840-7bcfc320880d/scratch', { recursive: true });
fs.writeFileSync(PATCH_OUT_PATH, JSON.stringify({ operations }, null, 2), 'utf8');
console.log('ALL TESTS PASSED! Wrote', operations.length, 'operations to', PATCH_OUT_PATH);
