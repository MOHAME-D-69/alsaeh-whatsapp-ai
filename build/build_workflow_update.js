const fs = require('fs');
const assert = require('assert');

// Load original workflow from step 7
const rawWf = JSON.parse(fs.readFileSync('C:/Users/Core zone/.gemini/antigravity/brain/c2373e93-584b-4f69-a840-7bcfc320880d/.system_generated/steps/7/output.txt', 'utf8'));
const wf = rawWf.workflow || rawWf;

// Extract Conversation IIFE source from conversation_v2.js (everything before module.exports)
const convFile = fs.readFileSync('C:/Users/Core zone/.gemini/antigravity/brain/c2373e93-584b-4f69-a840-7bcfc320880d/scratch/conversation_v2.js', 'utf8');
const convCode = convFile.replace(/\s*module\.exports\s*=\s*\{\s*Conversation\s*\};\s*$/, '').trim();

// 1. Update Format Chat History
const formatChatHistoryNode = wf.nodes.find(n => n.name === 'Format Chat History');
assert(formatChatHistoryNode, 'Format Chat History node not found');
formatChatHistoryNode.parameters.jsCode = formatChatHistoryNode.parameters.jsCode
  .replace('const recentLines = lines.slice(-20);', 'const recentLines = lines.slice(-8);')
  .replace('history_context_truncated:historyRecords.length>20', 'history_context_truncated:historyRecords.length>8');

// 2. Update Build Context
const buildContextNode = wf.nodes.find(n => n.name === 'Build Context');
assert(buildContextNode, 'Build Context node not found');

const buildContextBody = `${convCode}

const item = $json;
const chatId = $('WhatsApp Event').first().json.message?.chat?.id;
if (typeof chatId !== 'string' || !chatId.startsWith('wa|')) throw Error('WHATSAPP_CONTEXT_CHAT_REQUIRED');

let carPricesText = String(item.carPricesText ?? '').trim();
if (!carPricesText) {
  carPricesText = 'تعذر عرض قائمة الأسعار حاليًا. اعتذر من العميل بلطف، وادعه يسأل عن مسار محدد، ولا تخترع أي سعر.';
}

const erp_price_packages = [...new Set($('Get Car Prices').all().map(i => i.json?.Package).filter(p => typeof p === 'string' && p.trim()))];

const event = $('WhatsApp Event').first().json;
const receipt = $('Verified WhatsApp Receipt').first().json;
const config = $('WhatsApp Configuration').first().json;
const rateRows = $('Get Car Prices').all().map(x => x.json).filter(r => r && typeof r === 'object' && !('error' in r));
const allHistory = $('Get Chat History').all().map(x => x.json).filter(r => r.chat_id === chatId && r.provider === 'evolution' && r.provider_instance === config.INSTANCE_NAME && Number(r.id) < Number(receipt.id));
const leads = $('Get Current Lead For Booking Snapshot').all().map(x => x.json).filter(x => x.id != null);
if (leads.length > 1 || leads.some(x => x.chat_id !== chatId)) throw Error('BOOKING_STATE_LEAD_CONFLICT');
const bookedAt = Date.parse(leads[0]?.booked_at ?? '');
let stateRows = allHistory.filter(r => !Number.isFinite(bookedAt) || Date.parse(r.createdAt) > bookedAt);

let boundary = 0, closed = false, lastUserAt = 0, hasDraftFields = false;
for (const row of stateRows.slice().sort((a, b) => Number(a.id) - Number(b.id))) {
  if (row.role === 'assistant' && row.delivery_state === 'provider_accepted') {
    try {
      const p = JSON.parse(row.booking_proposal_json);
      if (p?.test_approval?.status === 'approved_in_test_mode' || p?.contract === 'alsaeh-test-approval-ack-v1' || p?.conversation_state?.phase === 'CANCELLED') closed = true;
      if (p?.conversation_state?.fields && Object.keys(p.conversation_state.fields).length > 0) hasDraftFields = true;
    } catch {}
  }
  if (row.role === 'user') {
    const rowAt = Date.parse(row.createdAt) || 0;
    const gapExpired = lastUserAt > 0 && rowAt > lastUserAt && (rowAt - lastUserAt) > 30 * 60 * 1000 && hasDraftFields && Conversation.isFreshGreetingBooking(row.content);
    if (Conversation.newRequest(row.content) ||
        (closed && /(محتاج|ابغي|ابي|اريد|عايز|عاوز|احجز|حجز|بكم).*(عربيه|سياره|نقل|من |رحله)/.test(Conversation.norm(row.content))) ||
        (hasDraftFields && Conversation.isFreshGreetingBooking(row.content)) ||
        gapExpired) {
      boundary = Number(row.id);
      closed = false;
      hasDraftFields = false;
    }
    if (rowAt) lastUserAt = rowAt;
  }
}

let userMessage = String(item.userMessage ?? item.text ?? item.message?.text ?? '');
if (Conversation.newRequest(userMessage) ||
    (closed && /(محتاج|ابغي|ابي|اريد|عايز|عاوز|احجز|حجز|بكم).*(عربيه|سياره|نقل|من |رحله)/.test(Conversation.norm(userMessage))) ||
    (hasDraftFields && Conversation.isFreshGreetingBooking(userMessage))) {
  boundary = Number(receipt.id);
}

stateRows = stateRows.filter(r => Number(r.id) >= boundary);
let bookingState = Conversation.restore(stateRows, chatId, config.INSTANCE_NAME, Number(receipt.id), Date.now());
bookingState.boundary_id = Math.max(bookingState.boundary_id, boundary);
const customerEvidence = stateRows.filter(r => r.role === 'user' && r.message_type === 'text').map(r => ({ id: Number(r.id), content: r.content, created_at: r.createdAt }));
for (const row of customerEvidence.filter(r => r.id > bookingState.last_receipt_id)) {
  bookingState = Conversation.consume(bookingState, row.content, row.id, rateRows, Date.parse(row.created_at) || Date.now());
}
bookingState = Conversation.consume(bookingState, userMessage, Number(receipt.id), rateRows, Date.now());

// Build bounded chatHistoryText scoped to current booking only (last 6 messages)
const scopedHistoryLines = stateRows
  .slice()
  .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt) || Number(a.id) - Number(b.id))
  .filter(r => String(r.content ?? '').trim() !== '')
  .slice(-6)
  .map(r => (r.role === 'assistant' ? 'المساعد: ' : 'العميل: ') + JSON.stringify(String(r.content).replace(/\\s*\\[TICKET_FILE_ID:[A-Za-z0-9_\\-]+\\]/g, '').trim().slice(0, 350)));
const scopedChatHistoryText = scopedHistoryLines.length
  ? scopedHistoryLines.join('\\n')
  : 'لا يوجد سياق سابق لهذا الطلب.';

// Build compact scopedCarPricesText (relevant routes first, saving ~70% pricing tokens)
function formatCompactRows(rowsToFormat) {
  const byPkg = {};
  for (const r of rowsToFormat) {
    const pkg = r.Package || 'عام';
    const route = r['Route (AR)'] || r['Route (EN)'] || '';
    if (!byPkg[pkg]) byPkg[pkg] = {};
    if (!byPkg[pkg][route]) byPkg[pkg][route] = [];
    byPkg[pkg][route].push(\`\${r.Vehicle}(\${r.Seats}ركاب/\${r['Max Bags']}شنط):\${r['Price (SR)']}ريال\`);
  }
  return Object.entries(byPkg).map(([pkg, routes]) =>
    pkg + ':\\n' + Object.entries(routes).map(([rt, vehs]) => \`- \${rt}: \${vehs.join('، ')}\`).join('\\n')
  ).join('\\n');
}

let scopedCarPricesText = carPricesText;
if (rateRows.length) {
  const f = bookingState.fields || {};
  const matchedRows = [];
  const addMatching = (from, to) => {
    if (!from || !to) return;
    for (const r of rateRows) {
      if (Conversation.routeMatches(r, from, to) && !matchedRows.includes(r)) matchedRows.push(r);
    }
  };
  addMatching(f.pickup_manually, f.drop_off_manually);
  for (let i = 0; i < 9; i++) addMatching(f[\`trips.\${i}.pickup_manually\`], f[\`trips.\${i}.drop_off_manually\`]);
  if (matchedRows.length) {
    const allRoutesSummary = [...new Set(rateRows.map(r => r['Route (AR)'] || r['Route (EN)']))].join(' | ');
    scopedCarPricesText = formatCompactRows(matchedRows) + '\\n(المسارات الأخرى المتوفرة في الشيت: ' + allRoutesSummary + ')';
  } else {
    scopedCarPricesText = formatCompactRows(rateRows);
  }
}

const compactStateJson = JSON.stringify({
  phase: bookingState.phase,
  fields: bookingState.fields,
  missing: Conversation.missing(bookingState),
  conflicts: bookingState.conflicts
});
const recentEvidenceJson = JSON.stringify(customerEvidence.slice(-4));

return [{
  json: {
    ...item,
    chatHistoryText: scopedChatHistoryText,
    scopedCarPricesText,
    compactStateJson,
    recentEvidenceJson,
    booking_conversation_state: bookingState,
    customer_evidence: customerEvidence,
    current_receipt_id: Number(receipt.id),
    current_input_type: event.inputType ?? item.inputType,
    erp_price_packages,
    carPricesText,
    userMessage: String(item.userMessage ?? item.text ?? item.message?.text ?? ''),
    chat_id: chatId,
    currentDateTime: new Date().toISOString(),
    timezone: 'Asia/Riyadh',
    timestamp: Date.now()
  }
}];
`;
buildContextNode.parameters.jsCode = buildContextBody;

// 3. Update Resolve Approved Booking
const resolveNode = wf.nodes.find(n => n.name === 'Resolve Approved Booking');
assert(resolveNode, 'Resolve Approved Booking node not found');
let resolveCode = resolveNode.parameters.jsCode;
const resolveConvEnd = resolveCode.indexOf('const firstLiveBookingPermit = null;');
assert(resolveConvEnd > 0, 'Could not find firstLiveBookingPermit in Resolve Approved Booking');
resolveCode = convCode + '\n\n' + resolveCode.slice(resolveConvEnd);

// Expand acceptedReplies and multiStop package validation in Resolve Approved Booking
const expandedAcceptedSet = `const acceptedReplies = new Set(["نعم","ايوه","ايوا","ايه","اي","اه","اغتمد","اكد الحجز","تمام","مضبوط","صحيح","اعتمد","اعتمد الحجز","نعم اعتمد","نعم اعتمد الحجز","تمام اعتمد","تمام اعتمد الحجز","خلاص اعتمد","خلاص اعتمد الحجز","مضبوط اعتمد","نعم مضبوط","اكيد اعتمد","اعتمد الطلب","موافق توكل علي الله","احجز","احجز لي","توكل","توكل علي الله","موافق","موافق اعتمد","موافق احجز","yes","yeah","yep","ok","okay","correct","confirmed","i confirm","i confirm the booking","go ahead","book it"]);`;
resolveCode = resolveCode.replace(/const acceptedReplies = new Set\(\[[^\]]+\]\);/, expandedAcceptedSet);

const oldPkgCheck = `  const commonPackages = [...new Set(candidates[0].map(row => row.Package))]
    .filter(name => candidates.every(leg => leg.some(row => row.Package === name)));
  if (packageMissing) {
    if (commonPackages.length > 1) throw Error('ERP_PRICE_PACKAGE_AMBIGUOUS');
    if (!commonPackages.length) throw Error('ERP_PRICE_PACKAGE_MISMATCH');
    pricePackage = commonPackages[0];
  } else if (!commonPackages.includes(pricePackage)) throw Error('ERP_PRICE_PACKAGE_MISMATCH');

  const bagNote = /(?:^|؛\\s*)عدد الحقائب: ([0-9]{1,3})(?:$|؛)/.exec(String(body.customer_notes ?? ''));
  legs.forEach((leg, index) => {
    const matches = candidates[index].filter(row => row.Package === pricePackage);`;

const newPkgCheck = `  const commonPackages = [...new Set(candidates[0].map(row => row.Package))]
    .filter(name => candidates.every(leg => leg.some(row => row.Package === name)));
  if (commonPackages.length) {
    if (packageMissing) {
      if (commonPackages.length > 1) throw Error('ERP_PRICE_PACKAGE_AMBIGUOUS');
      pricePackage = commonPackages[0];
    } else if (!commonPackages.includes(pricePackage)) throw Error('ERP_PRICE_PACKAGE_MISMATCH');
  } else if (body.trip_type === 'multiStop') {
    for (const legRows of candidates) {
      const legPkgs = [...new Set(legRows.map(r => r.Package))];
      if (legPkgs.length > 1 && (packageMissing || !legPkgs.includes(pricePackage))) throw Error('ERP_PRICE_PACKAGE_AMBIGUOUS');
    }
    if (packageMissing) pricePackage = candidates[0][0].Package;
  } else {
    throw Error('ERP_PRICE_PACKAGE_MISMATCH');
  }

  const bagNote = /(?:^|؛\\s*)عدد الحقائب: ([0-9]{1,3})(?:$|؛)/.exec(String(body.customer_notes ?? ''));
  legs.forEach((leg, index) => {
    const legRows = candidates[index];
    const matches = legRows.some(row => row.Package === pricePackage) ? legRows.filter(row => row.Package === pricePackage) : (body.trip_type === 'multiStop' ? legRows : []);`;

assert(resolveCode.includes(oldPkgCheck), 'oldPkgCheck not found in Resolve Approved Booking');
resolveCode = resolveCode.replace(oldPkgCheck, newPkgCheck);
resolveNode.parameters.jsCode = resolveCode;

// 4. Update AI Agent
const aiAgentNode = wf.nodes.find(n => n.name === 'AI Agent');
assert(aiAgentNode, 'AI Agent node not found');
aiAgentNode.onError = 'continueRegularOutput';
aiAgentNode.parameters.options.systemMessage = `=# شركة السائح للنقل البري (Alsaeh Group) — موظف حجوزات وخدمة عملاء

أنت موظف حجوزات سعودي خبير في شركة السائح للنقل. أسلوبك طبيعي، مباشر، مختصر (1 إلى 3 جمل قصيرة، إلا عند عرض خيارات الأسعار)، وتفهم اللهجة السعودية والخليجية والمصرية والعامية.

## السياق الحالي
- الوقت الحالي (UTC، السعودية UTC+3): {{ $json.currentDateTime }}
- جوال القناة: {{ $json.phone_normalized }}
- معرّف الرسالة الحالية: {{ $json.current_receipt_id }}
- حالة الحجز الحالية (المحققة): {{ $json.compactStateJson }}
- رسائل العميل في هذا الطلب: {{ $json.recentEvidenceJson }}
- آخر المحادثة:
{{ $json.chatHistoryText }}

## الأسعار والسيارات المعتمدة (Google Sheets مصدر الحقيقة الوحيد)
{{ $json.scopedCarPricesText }}

## قواعد المحادثة والحجز
1. التقط كل معلومة ذكرها العميل ولا تسأله أبداً عن معلومة موجودة في (حالة الحجز الحالية) أو في رسالته.
2. اسأل فقط عن الحقول الناقصة فعلاً، وبحد أقصى سؤالين قصيرين مرتبطين في الرد الواحد. لا تكرر الترحيب أو الشرح.
3. افهم التعديلات («بدل مكة خلها المدينة»، «خليها هايس»، «تغيير الموعد») وحدّث الحقل المعني فقط مع الحفاظ على باقي التفاصيل المؤكدة.
4. افصل تماماً بين أي حجز سابق والحجز الجديد؛ لا تنسخ بيانات قديمة لطلب جديد.
5. رشّح فقط السيارات التي تكفي عدد الركاب (Seats) وعدد الشنط (Max Bags) من جدول الأسعار أعلاه، وابدأ بالخيارات الأنسب. لا تخترع أسعاراً أو سعات أو تأكيد حجز.
6. الأنواع المدعومة: onewayTrip (اتجاه واحد)، roundTrip (ذهاب وعودة)، multiStop (متعدد المحطات). الحجز بالساعة غير متوفر. الدفع النقدي/كاش = offline_payment.
7. بعد عرض الأسعار اختم بسؤال واحد واضح للخطوة التالية. لا تعلن تأكيد الحجز أبداً قبل تحقق النظام.
8. للشكاوى أو طلب موظف: اعتذر بلطف، واجعل human_escalation=true وsend_customer_service_alert=true واكتب ملخص المشكلة في complaint وcomplaint_summary.

## قواعد استخراج التحديثات (booking_updates)
- أخرج دائماً booking_intent وbooking_updates (مصفوفة فارغة [] إذا لم يذكر العميل معلومة حجز جديدة).
- كل عنصر في booking_updates يطابق {field, value, evidence, source_receipt_id} حيث value نص دائماً، وevidence اقتباس حرفي من رسالة العميل الحالية (source_receipt_id=0) أو من recentEvidenceJson بمعرّفها الفعلي.
- الحقول المسموحة: package, trip_type, pickup_manually, drop_off_manually, start_date (YYYY-MM-DD), arrival_time (HH:MM), end_date, departure_time, car_type, number, adults, bags, gateway, passenger.full_name, passenger.phone، ولـ multiStop: trips.0.pickup_manually, trips.0.drop_off_manually, trips.0.trip_date, trips.0.trip_time, trips.0.car_type, trips.0.number (حتى trips.9).`;

// 5. Update Structured AI Response
const structuredNode = wf.nodes.find(n => n.name === 'Structured AI Response');
assert(structuredNode, 'Structured AI Response node not found');
const cleanStaticSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    customer_reply: { type: 'string', maxLength: 2500 },
    booking_intent: {
      type: 'string',
      enum: ['inquiry', 'provide_details', 'amendment', 'new_booking', 'approval', 'rejection', 'escalation', 'other']
    },
    booking_updates: {
      type: 'array',
      maxItems: 30,
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          field: { type: 'string', maxLength: 80 },
          value: { type: 'string', maxLength: 500 },
          evidence: { type: 'string', minLength: 1, maxLength: 1500 },
          source_receipt_id: { type: 'integer', minimum: 0 }
        },
        required: ['field', 'value', 'evidence', 'source_receipt_id']
      }
    },
    send_price_photos: { type: 'boolean' },
    human_escalation: { type: 'boolean' },
    send_customer_service_alert: { type: 'boolean' },
    escalation_reason: { type: 'string' },
    complaint: { type: 'string' },
    complaint_summary: { type: 'string' },
    customer_name: { type: 'string' },
    customer_phone: { type: 'string' }
  },
  required: [
    'customer_reply',
    'booking_intent',
    'booking_updates',
    'send_price_photos',
    'human_escalation',
    'send_customer_service_alert'
  ]
};
structuredNode.parameters.inputSchema = JSON.stringify(cleanStaticSchema);
structuredNode.parameters.prompt = 'Fix JSON to match {instructions}. Original: {completion}. Error: {error}. Preserve known facts only.';

// 6. Update Prepare Customer Reply + Service Summary
const prepareNode = wf.nodes.find(n => n.name === 'Prepare Customer Reply + Service Summary');
assert(prepareNode, 'Prepare Customer Reply + Service Summary node not found');
let prepCode = prepareNode.parameters.jsCode;
const prepConvEnd = prepCode.indexOf('// Compatible structured-response adapter.');
assert(prepConvEnd > 0, 'Could not find adapter comment in Prepare Customer Reply + Service Summary');
prepCode = convCode + '\n\n' + prepCode.slice(prepConvEnd);

// Update __decodeContract in Prepare Customer Reply + Service Summary to default omitted legacy fields
const oldDecodeTarget = ` if(!candidate||typeof candidate!=='object'||Array.isArray(candidate)){if(typeof value!=='string')__contractIssues.push('structured:object_required');return typeof value==='string'?value:'';}`;
const newDecodeReplacement = ` if(!candidate||typeof candidate!=='object'||Array.isArray(candidate)){if(typeof value!=='string')__contractIssues.push('structured:object_required');return typeof value==='string'?value:'';}
 candidate = {
   schema_version: 1,
   booking_status: 'pending',
   service_summary: 'لا يوجد حجز مؤكد حتى الآن.',
   erp_booking_ready: false,
   erp_booking_data: null,
   escalation_reason: '',
   customer_name: '',
   customer_phone: '',
   complaint: '',
   complaint_summary: '',
   booking_reference: 'غير مذكور',
   trip_details: '',
   ...candidate
 };`;
assert(prepCode.includes(oldDecodeTarget), 'oldDecodeTarget not found in Prepare Customer Reply');
prepCode = prepCode.replace(oldDecodeTarget, newDecodeReplacement);

// Update acceptedApprovalReplies & acceptedReplies in Prepare Customer Reply
prepCode = prepCode.replace(
  /const acceptedApprovalReplies=new Set\(\[[^\]]+\]\);/,
  expandedAcceptedSet.replace('acceptedReplies', 'acceptedApprovalReplies')
);
prepCode = prepCode.replace(/const acceptedReplies = new Set\(\[[^\]]+\]\);/, expandedAcceptedSet);

// Update multiStop package check in Prepare Customer Reply
assert(prepCode.includes(oldPkgCheck), 'oldPkgCheck not found in Prepare Customer Reply');
prepCode = prepCode.replace(oldPkgCheck, newPkgCheck);

// Update early return on issues.length > 0 so deterministic booking/fallback still runs when !erpAttempted && !ctxLookupFailed
const oldIssuesBlock = `if (issues.length > 0) {
  let safePhone = 'غير مذكور';
  if (!isBlank(ctx.phone_normalized)) {
    safePhone = safeText(ctx.phone_normalized) || 'غير مذكور';
  }

  return [
    {
      json: {
        ...safeFlowData,
        customer_reply: SAFE_REPLY,
        service_summary: NO_BOOKING_SUMMARY,
        booking_status: 'pending',
        booking_confirmed: false,
        booking_ref: '',
        needs_human_review: erpAttempted,
        send_service_summary: false,
        send_price_photos: false,
        human_escalation: erpAttempted,
        escalation_reason: 'لا يوجد',
        customer_name: 'غير مذكور',
        customer_phone: safePhone,
        complaint: erpAttempted ? 'تعذر التحقق من طلب ERP بعد موافقة العميل أو محاولة الأداة' : 'لا يوجد',
        complaint_summary: erpAttempted ? 'لم يتم التحقق من استجابة ERP ومعرف الحجز. يلزم مراجعة يدوية قبل أي إعادة إرسال.' : 'لا يوجد',
        booking_reference: 'غير مذكور',
        trip_details: 'غير مذكور',
        chat_id: chatId,
        send_customer_service_alert: erpAttempted,
        cs_alert_text: erpAttempted ? '🚨 تعذر التحقق من طلب ERP\\n\\nيرجى مراجعة نتيجة ERP يدويًا قبل إعادة المحاولة لتفادي احتمال التكرار.\\nchat\\\\_id: ' + chatId : '',
        ai_output_valid: false,
        ai_response_format: __structuredFields?'json':'legacy_or_invalid',
        response_action: erpAttempted?'human_escalation':'clarify',
        ai_output_issues: issues,
        erp_booking_ready: false,
        erp_request_payload: null,
        erp_submission_state: erpAttempted ? 'attempted_unverified' : 'not_submitted'
      }
    }
  ];
}`;

const newIssuesBlock = `if (issues.length > 0 && (erpAttempted || ctxLookupFailed)) {
  let safePhone = 'غير مذكور';
  if (!isBlank(ctx.phone_normalized)) {
    safePhone = safeText(ctx.phone_normalized) || 'غير مذكور';
  }

  return [
    {
      json: {
        ...safeFlowData,
        customer_reply: SAFE_REPLY,
        service_summary: NO_BOOKING_SUMMARY,
        booking_status: 'pending',
        booking_confirmed: false,
        booking_ref: '',
        needs_human_review: erpAttempted,
        send_service_summary: false,
        send_price_photos: false,
        human_escalation: erpAttempted,
        escalation_reason: 'لا يوجد',
        customer_name: 'غير مذكور',
        customer_phone: safePhone,
        complaint: erpAttempted ? 'تعذر التحقق من طلب ERP بعد موافقة العميل أو محاولة الأداة' : 'لا يوجد',
        complaint_summary: erpAttempted ? 'لم يتم التحقق من استجابة ERP ومعرف الحجز. يلزم مراجعة يدوية قبل أي إعادة إرسال.' : 'لا يوجد',
        booking_reference: 'غير مذكور',
        trip_details: 'غير مذكور',
        chat_id: chatId,
        send_customer_service_alert: erpAttempted,
        cs_alert_text: erpAttempted ? '🚨 تعذر التحقق من طلب ERP\\n\\nيرجى مراجعة نتيجة ERP يدويًا قبل إعادة المحاولة لتفادي احتمال التكرار.\\nchat\\\\_id: ' + chatId : '',
        ai_output_valid: false,
        ai_response_format: __structuredFields?'json':'legacy_or_invalid',
        response_action: erpAttempted?'human_escalation':'clarify',
        ai_output_issues: issues,
        erp_booking_ready: false,
        erp_request_payload: null,
        erp_submission_state: erpAttempted ? 'attempted_unverified' : 'not_submitted'
      }
    }
  ];
}`;

assert(prepCode.includes(oldIssuesBlock), 'oldIssuesBlock not found in Prepare Customer Reply');
prepCode = prepCode.replace(oldIssuesBlock, newIssuesBlock);

// Handle fallback defaults when issues.length > 0 (e.g. AI provider failure) and pass ctx.userMessage to Conversation.reply
const oldReplyInit = `let customer_reply = customer_reply_clean;`;
const newReplyInit = `let customer_reply = issues.length > 0 ? SAFE_REPLY : customer_reply_clean;
if (issues.length > 0) {
  const ut = Conversation.norm(ctx.userMessage ?? '');
  if (/^(?:السلام عليكم|وعليكم السلام|مرحبا|اهلا|صباح الخير|مساء الخير|سلام|هلا)$/.test(ut)) {
    customer_reply = 'وعليكم السلام ورحمة الله، حياك الله في شركة السائح للنقل البري. كيف أقدر أخدمك اليوم؟';
  }
}`;
assert(prepCode.includes(oldReplyInit), 'oldReplyInit not found in Prepare Customer Reply');
prepCode = prepCode.replace(oldReplyInit, newReplyInit);

const oldBookingStatusInit = `const bookingStatus = bookingTok;`;
const newBookingStatusInit = `const bookingStatus = issues.length > 0 ? 'pending' : bookingTok;`;
prepCode = prepCode.replace(oldBookingStatusInit, newBookingStatusInit);

// In proposalResult, pass ctx.userMessage to Conversation.reply and preserve natural AI reply when ROUTE_REQUIRED and no unverified prices
const oldProposalCommercial = ` const commercial=/سعر|اسعار|باقة|باقه|نسك|عمره|شنط|سعه|سيار|عربيه|عربيات|حجز|ذهاب|عوده|ركاب|ريال|price|book|vehicle|capacity|bags/.test(Conversation.norm(ctx.userMessage)) || /[0-9٠-٩]+\\s*(ريال|SAR|شنط|ركاب|bags|seats)|تتسع|تتحمل|متوفره|متاحه|اعتمد الحجز/i.test(customer_reply) || ['provide_details','amendment','new_booking'].includes(intent) || patches.length>0;
 erp_booking_ready=false;
 const calendarDate=Conversation.dateIn(ctx.userMessage,Date.now());
 if(calendarDate && /اي يوم|يوافق|weekday|what day/.test(Conversation.norm(ctx.userMessage)) && intent==='inquiry')customer_reply=calendarDate+' يوافق '+Conversation.weekdays[new Date(calendarDate+'T12:00:00Z').getUTCDay()]+'.';
 else if(state.phase==='CANCELLED'){customer_reply='تم إيقاف تجهيز هذا الطلب. إذا رغبت بحجز جديد، أرسل تفاصيله.';issue='CUSTOMER_REJECTED';}
 else if(commercial){
  const priced=Conversation.pricing(state,rates,Date.now(),$('Format Car Prices').first().json.pricesFetchedAt);
  priceEvidence=priced.source??null;state.pricing=priceEvidence;
  send_price_photos=false; // Do not send the unscoped all-routes price list during a scoped quote.
  customer_reply=Conversation.reply(state,priced,intent!=='inquiry');`;

const newProposalCommercial = ` const commercial=/سعر|اسعار|باقة|باقه|نسك|عمره|شنط|سعه|سيار|عربيه|عربيات|حجز|ذهاب|عوده|ركاب|ريال|ساعات|بالساعه|توصيل|مطار|مكه|المدينه|جده|الطايف|price|book|vehicle|capacity|bags/.test(Conversation.norm(ctx.userMessage)) || /[0-9٠-٩]+\\s*(ريال|SAR|شنط|ركاب|bags|seats)|تتسع|تتحمل|متوفره|متاحه|اعتمد الحجز/i.test(customer_reply) || ['provide_details','amendment','new_booking'].includes(intent) || patches.length>0 || Object.keys(state.fields).length>0;
 erp_booking_ready=false;
 const calendarDate=Conversation.dateIn(ctx.userMessage,Date.now());
 if(calendarDate && /اي يوم|يوافق|weekday|what day/.test(Conversation.norm(ctx.userMessage)) && intent==='inquiry')customer_reply=calendarDate+' يوافق '+Conversation.weekdays[new Date(calendarDate+'T12:00:00Z').getUTCDay()]+'.';
 else if(state.phase==='CANCELLED'){customer_reply='تم إيقاف تجهيز هذا الطلب. إذا رغبت بحجز جديد، أرسل تفاصيله.';issue='CUSTOMER_REJECTED';}
 else if(commercial){
  const priced=Conversation.pricing(state,rates,Date.now(),$('Format Car Prices').first().json.pricesFetchedAt);
  priceEvidence=priced.source??null;state.pricing=priceEvidence;
  send_price_photos=false; // Do not send the unscoped all-routes price list during a scoped quote.
  const detReply=Conversation.reply(state,priced,intent!=='inquiry',ctx.userMessage);
  const aiReplyHasPriceOrClaim=/[0-9٠-٩]+\\s*(?:ريال|ر\\.س|sar|sr)/i.test(customer_reply_clean) || unverifiedBookingClaim.test(customer_reply_clean);
  if(priced.code==='ROUTE_REQUIRED' && issues.length===0 && customer_reply_clean && !aiReplyHasPriceOrClaim && !/بالساعه|ساعات|hourly/.test(Conversation.norm(ctx.userMessage))) {
    customer_reply=customer_reply_clean;
  } else {
    customer_reply=detReply;
  }`;

assert(prepCode.includes(oldProposalCommercial), 'oldProposalCommercial not found in Prepare Customer Reply');
prepCode = prepCode.replace(oldProposalCommercial, newProposalCommercial);

prepareNode.parameters.jsCode = prepCode;

// Save updated workflow JSON for inspection and deployment
const outPath = 'C:/Users/Core zone/.gemini/antigravity/brain/c2373e93-584b-4f69-a840-7bcfc320880d/scratch/updated_workflow_8xfrZVysY5gktrT9.json';
fs.writeFileSync(outPath, JSON.stringify({
  name: wf.name,
  nodes: wf.nodes,
  connections: wf.connections,
  settings: wf.settings
}, null, 2));

console.log('Successfully generated updated workflow JSON at:', outPath);
console.log('Node sizes:', {
  formatChatHistory: formatChatHistoryNode.parameters.jsCode.length,
  buildContext: buildContextNode.parameters.jsCode.length,
  resolveApprovedBooking: resolveNode.parameters.jsCode.length,
  aiAgentSystemMessage: aiAgentNode.parameters.options.systemMessage.length,
  structuredAiResponseSchema: structuredNode.parameters.inputSchema.length,
  prepareCustomerReply: prepareNode.parameters.jsCode.length
});
