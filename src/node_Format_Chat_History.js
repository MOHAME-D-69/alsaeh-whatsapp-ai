function canonicalizeReceipts(items) {
  if (items.length >= 100) throw new Error('WHATSAPP_RECEIPT_LOOKUP_INCOMPLETE');
  const groups = new Map(), output = [];
  for (const item of items) {
    const r = item.json || {};
    if (!r.provider_message_id || r.role !== 'user') { output.push(item); continue; }
    if (r.provider !== 'evolution' || !String(r.chat_id || '').startsWith('wa|') || !Number.isSafeInteger(Number(r.id)) || Number(r.id) <= 0) throw new Error('WHATSAPP_STORED_IDENTITY_INVALID');
    const key = JSON.stringify([r.chat_id, r.provider_message_id]);
    const list = groups.get(key) || []; list.push(item); groups.set(key, list);
  }
  for (const list of groups.values()) {
    list.sort((a,b) => Number(a.json.id) - Number(b.json.id));
    const first = list[0], r = first.json;
    if (list.some(i => i.json.provider_instance !== r.provider_instance || i.json.remote_jid !== r.remote_jid || Date.parse(i.json.telegram_message_at) !== Date.parse(r.telegram_message_at))) throw new Error('WHATSAPP_DUPLICATE_IDENTITY_CONFLICT');
    if (list.slice(1).some(i => ['CLAIMED','PROCESSED','UNKNOWN','REQUIRES_RECONCILIATION'].includes(i.json.processing_state))) throw new Error('WHATSAPP_DUPLICATE_ATTEMPT_REQUIRES_REVIEW');
    output.push({ ...first, json: { ...r, telegram_update_id: Number(r.id) } });
  }
  return output;
}

const selectHistoryRows=function selectHistoryRows(inputRows,event,canonical){
 const chat=String(event.message?.chat?.id??''),update=event.update_id,at=event.message?.date*1000;
 if(!chat||!Number.isSafeInteger(update)||update<0||!Number.isFinite(at)||at<=0||
    String(canonical.chat_id)!==chat||canonical.role!=='user'||canonical.telegram_update_id!==update||
    Date.parse(canonical.telegram_message_at)!==at||!Number.isSafeInteger(Number(canonical.id))||Number(canonical.id)<=0)
  throw new Error('CURRENT_HISTORY_EVENT_IDENTITY_INVALID');
 const rows=inputRows.filter(r=>r&&Object.keys(r).length),byId=new Map();
 for(const r of rows){
  if(String(r.chat_id)!==chat||!['user','assistant'].includes(r.role)||!Number.isSafeInteger(Number(r.id))||
     Number(r.id)<=0||!Number.isFinite(Date.parse(r.createdAt)))throw new Error('HISTORY_ROW_IDENTITY_ROLE_OR_TIME_INVALID');
  const id=String(r.id),prior=byId.get(id);
  const fields=['chat_id','role','content','createdAt','telegram_update_id','telegram_message_at','processing_state','processor_id'];
  if(prior&&fields.some(k=>JSON.stringify(prior[k]??null)!==JSON.stringify(r[k]??null)))
   throw new Error('HISTORY_NATIVE_ROW_SNAPSHOT_CONFLICT');
  if(!prior)byId.set(id,r);
 }
 let excluded=0,collapsed=rows.length-byId.size;
 const keep=[],groups=new Map();
 for(const r of byId.values()){
  const hasProviderId=r.telegram_update_id!==null&&r.telegram_update_id!==undefined&&r.telegram_update_id!=='';
  if(r.role!=='user'||!hasProviderId){keep.push(r);continue;}
  if(!Number.isSafeInteger(r.telegram_update_id)||r.telegram_update_id<0||!Number.isFinite(Date.parse(r.telegram_message_at)))
   throw new Error('HISTORY_PROVIDER_EVENT_IDENTITY_INVALID');
  if(r.telegram_update_id===update){
   if(Date.parse(r.telegram_message_at)!==at)throw new Error('HISTORY_CURRENT_EVENT_TIME_CONFLICT');
   excluded++;continue;
  }
  const key=String(r.telegram_update_id),g=groups.get(key)||[];g.push(r);groups.set(key,g);
 }
 for(const g of groups.values()){
  if(g.length===1){keep.push(g[0]);continue;}
  const times=new Set(g.map(r=>Date.parse(r.telegram_message_at)));
  if(times.size!==1||g.some(r=>['UNKNOWN','REQUIRES_RECONCILIATION'].includes(String(r.processing_state||''))))
   throw new Error('HISTORY_DUPLICATE_PROVIDER_EVENT_REQUIRES_REVIEW');
  const contents=new Set(g.map(r=>String(r.content??'')));
  let chosen;
  if(contents.size===1)chosen=g.slice().sort((a,b)=>Number(a.id)-Number(b.id))[0];
  else{
   // A committed canonical processing owner may have replaced a raw voice/file placeholder.
   // Never infer the canonical transcript from its text. Ambiguous provenance fails closed.
   const processed=g.filter(r=>r.processing_state==='PROCESSED'&&String(r.processor_id??'').trim());
   if(processed.length!==1||g.some(r=>r!==processed[0]&&!['RECEIVED','DUPLICATE'].includes(String(r.processing_state||''))))
    throw new Error('HISTORY_DUPLICATE_CONTENT_REQUIRES_REVIEW');
   chosen=processed[0];
  }
  keep.push(chosen);collapsed+=g.length-1;
 }
 return{rows:keep,current_event_copies_excluded:excluded,duplicate_event_copies_collapsed:collapsed};
};
const selectedHistory=selectHistoryRows(canonicalizeReceipts($input.all()).map(i=>i.json||{}),$('WhatsApp Event').first().json,$('Verified WhatsApp Receipt').first().json);
const rows=selectedHistory.rows;
const expectedChat=String($('WhatsApp Event').first().json.message.chat.id);
const ordered=rows.slice().sort((a,b)=>Date.parse(a.createdAt)-Date.parse(b.createdAt)||Number(a.id)-Number(b.id));

// بوابة الحجز الحالي (لو موجودة) — بتفصل التاريخي عن الحالي في المحادثة
// عشان الـAI ميخلطشش بيانات حجز قديم منتهي مع حجز جديد.
let leadRows = [];
try { leadRows = $('Get Current Lead For Booking Snapshot').all().map(i => i.json); } catch (e) { leadRows = []; }
leadRows = leadRows.filter(r => r && Object.keys(r).length > 0);
if (leadRows.length > 1 || leadRows.some(r => String(r.chat_id) !== expectedChat)) throw new Error('BOOKING_SNAPSHOT_DUPLICATE_OR_MISMATCH');
const lead = leadRows[0] || {};
const bookedAtMs = lead.booked_at ? new Date(lead.booked_at).getTime() : null;

const BOUNDARY_LINE = '───── (الحجز اللي فوق ده تم واتقفل. أي حجز جديد لازم بياناته تتذكر من جديد، ما تستخدمش تفاصيله إلا لو العميل قال صراحة "نفس الحجز السابق") ─────';

// علامة داخلية بتتحفظ مع صف التذكرة (file_id بتاع صورة التذكرة الأصلية على تيليجرام).
// بنسحبها هنا وبنشيلها من النص اللي بيوصل للـAI، وبنمررها كحقل ticketFileId لباقي الـflow.
const TICKET_MARK = /\s*\[TICKET_FILE_ID:([A-Za-z0-9_\-]+)\]/g;
let ticketFileId = '';

const lines = [];
const historyRecords=[];
let insertedBoundary = false;

for (const r of ordered) {
  const roleLabel = r.role === 'assistant' ? 'المساعد' : 'العميل';
  let content = String(r.content ?? '').trim();
  if (!content) continue;

  const rowMs = r.createdAt ? new Date(r.createdAt).getTime() : null;

  if (bookedAtMs && !insertedBoundary && rowMs && rowMs > bookedAtMs) {
    lines.push(BOUNDARY_LINE);
    insertedBoundary = true;
    ticketFileId = ''; // تذاكر الحجز القديم المقفول متتنقلش للحجز الجديد
  }

  const marks = [...content.matchAll(TICKET_MARK)];
  if (marks.length) {
    ticketFileId = marks[marks.length - 1][1];
    content = content.replace(TICKET_MARK, '').trim();
  }

  // JSON quoting preserves message boundaries even if customer text contains role labels.
  lines.push(roleLabel+': '+JSON.stringify(content));
  historyRecords.push({id:Number(r.id),role:r.role,content,created_at:new Date(rowMs).toISOString()});
}

// ticketFileId اتحسب فوق من كل الصفوف الراجعة؛ الـAI بياخد آخر 20 سطر بس.
const recentLines = lines.slice(-8);
const chatHistoryText = recentLines.length
  ? recentLines.join('\n')
  : 'لا يوجد سياق سابق - دي أول رسالة من العميل.';

return [{ json: { chatHistoryText, ticketFileId, history_records:historyRecords.slice(-60), history_context_truncated:historyRecords.length>8, history_order:'persisted_createdAt_then_id', history_current_event_excluded:selectedHistory.current_event_copies_excluded, history_duplicate_event_copies_collapsed:selectedHistory.duplicate_event_copies_collapsed } }];