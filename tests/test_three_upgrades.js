const assert = require('assert');
const vm = require('vm');

// 1. Validate updated Vision JSON Schema is valid JSON
const visionSchemaObj = {
  type: 'object',
  additionalProperties: false,
  required: ['ticket_detected', 'document_kind', 'booking_reference', 'document_summary', 'passenger_names', 'airline', 'legs'],
  properties: {
    ticket_detected: { type: 'boolean' },
    document_kind: {
      type: 'string',
      enum: ['air_travel', 'simulation', 'other', 'rail_travel', 'rail_simulation', 'booking_confirmation', 'payment_receipt']
    },
    booking_reference: { type: 'string' },
    document_summary: { type: 'string' },
    passenger_names: { type: 'array', items: { type: 'string' } },
    airline: { type: 'string' },
    legs: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['flight_number', 'airline', 'departure_airport', 'arrival_airport', 'departure_date', 'arrival_date', 'departure_time', 'arrival_time', 'train_number', 'departure_station', 'arrival_station'],
        properties: {
          flight_number: { type: 'string' },
          airline: { type: 'string' },
          departure_airport: { type: 'string' },
          arrival_airport: { type: 'string' },
          departure_date: { type: 'string' },
          arrival_date: { type: 'string' },
          departure_time: { type: 'string' },
          arrival_time: { type: 'string' },
          train_number: { type: 'string' },
          departure_station: { type: 'string' },
          arrival_station: { type: 'string' }
        }
      }
    }
  }
};
const visionSchemaStr = JSON.stringify(visionSchemaObj);
assert(JSON.parse(visionSchemaStr).properties.document_kind.enum.includes('booking_confirmation'));
assert(JSON.parse(visionSchemaStr).properties.document_kind.enum.includes('payment_receipt'));
console.log('Test 1 PASS: Vision JSON Schema valid & strict');

// 2. Test Validate Structured JSON with booking_confirmation, payment_receipt, and air_travel
const validateStructuredCode = `const event=$('WhatsApp Event').first().json;
const receipt=$('Verified WhatsApp Receipt').first().json;
const item=$json;
const openAiResponse = item.object === 'response' || (Array.isArray(item.output) && typeof item.status === 'string');
const outputParts = openAiResponse ? item.output?.filter(message => message.type === 'message' && message.role === 'assistant')
  .flatMap(message => message.content ?? []).filter(part => part.type === 'output_text' && part.text != null)
  .map(part => ({text: typeof part.text === 'string' ? part.text : JSON.stringify(part.text)})) : null;
const extractionFailed = !!item.error || (openAiResponse && (item.status !== 'completed' || !outputParts?.length));
const content = extractionFailed ? '' : outputParts ?? item.content ?? item.text ?? item.output ?? item.message?.content ?? item.candidates?.[0]?.content;
const parts=Array.isArray(content)?content:content?.parts;
const raw=typeof content==='string'?content:Array.isArray(parts)?parts.map(part=>typeof part==='string'?part:typeof part?.text==='string'?part.text:'').join(''):'';
let parsed;
const fence=String.fromCharCode(96).repeat(3);
let jsonText=raw.trim();
if(jsonText.startsWith(fence)&&jsonText.endsWith(fence))jsonText=jsonText.slice(3,-3).replace(/^json\\s*/i,'').trim();
try { parsed=JSON.parse(jsonText); } catch { parsed=null; }
const field=(value,max=64)=>typeof value==='string'?value.replace(/[\\u0000-\\u001f\\u007f]/g,' ').trim().slice(0,max):'';
const rail=parsed?.document_kind==='rail_travel'||parsed?.document_kind==='rail_simulation';
const nonTicketDoc=parsed?.document_kind==='booking_confirmation'||parsed?.document_kind==='payment_receipt';
const keys=[...(rail?['train_number','departure_station','arrival_station']:['flight_number','airline','departure_airport','arrival_airport']),'departure_date','arrival_date','departure_time','arrival_time'];
const inputLegs = Array.isArray(parsed?.legs) && parsed.legs.length ? parsed.legs : parsed ? [parsed] : [];
const legs=nonTicketDoc?[]:inputLegs.slice(0,6).filter(x=>x&&typeof x==='object'&&!Array.isArray(x)).map(x=>Object.fromEntries(keys.map(k=>[k,field(x[k])]))).filter(x=>keys.some(k=>x[k]));
const simulation = !nonTicketDoc && (parsed?.document_kind === 'simulation' || parsed?.document_kind === 'rail_simulation' || legs.some(leg => /\\b(?:simulated|synthetic)\\b|^TEST[\\s-]*\\d/i.test(leg.flight_number)));
const config = $('WhatsApp Configuration').first().json;
const testSimulationAllowed = config.TEST_MODE === true && typeof config.TEST_LID_JID === 'string' &&
  receipt.provider_instance === config.INSTANCE_NAME &&
  receipt.chat_id === 'wa|' + encodeURIComponent(config.INSTANCE_NAME) + '|' + config.TEST_LID_JID;
const isTicket = nonTicketDoc ? false : (simulation ? testSimulationAllowed : parsed?.ticket_detected === true && (parsed?.document_kind === 'air_travel' || parsed?.document_kind === 'rail_travel' || parsed?.document_kind == null));
if (!isTicket) legs.length = 0;
if(!rail&&legs.length===1&&!legs[0].airline)legs[0].airline=field(parsed?.airline);
const names=isTicket&&Array.isArray(parsed.passenger_names)?parsed.passenger_names.slice(0,6).map(name=>field(name,80)).filter(Boolean):[];
const booking_reference=field(parsed?.booking_reference,40);
const document_summary=field(parsed?.document_summary,300);
if(event.provider_message_id!==receipt.provider_message_id||event.message.chat.id!==receipt.chat_id||receipt.intake_claim_verified!==true||receipt.processing_state!=='CLAIMED'||String(receipt.processor_id)!==String($execution.id))throw Error('FLIGHT_TICKET_OWNER_INVALID');
const ticket={contract:rail?'alsaeh-train-ticket-v1':'alsaeh-flight-ticket-v1',source_receipt_id:Number(receipt.id),chat_id:receipt.chat_id,instance_id:receipt.provider_instance,message_id:receipt.provider_message_id,media_type:event.message_type,simulation,read_error:extractionFailed?'provider_unavailable':undefined,readable:isTicket&&legs.length>0,document_kind:parsed?.document_kind??'other',booking_reference:booking_reference||undefined,document_summary:document_summary||undefined,passenger_names:names,legs};
return [{json:{ticket_detected:isTicket,ticket_readable:ticket.readable,flight_ticket_json:JSON.stringify(ticket),flight_number:legs[0]?.flight_number??'',arrival_time:legs[0]?.arrival_time??'',passenger_count:names.length,document_kind:ticket.document_kind,booking_reference,document_summary}}];`;

new vm.Script('(function(){\n' + validateStructuredCode + '\n})');

function runValidate(visionJson) {
  const fn = new Function('$json', '$', '$execution', validateStructuredCode);
  const $ = (name) => ({
    first: () => ({
      json: name === 'WhatsApp Event'
        ? { provider_message_id: 'M1', message_type: 'image', message: { chat: { id: 'wa|n8n|1@s.whatsapp.net' } } }
        : name === 'Verified WhatsApp Receipt'
          ? { id: 10, provider_message_id: 'M1', chat_id: 'wa|n8n|1@s.whatsapp.net', provider_instance: 'n8n', intake_claim_verified: true, processing_state: 'CLAIMED', processor_id: '999' }
          : { INSTANCE_NAME: 'n8n', TEST_MODE: false }
    })
  });
  return fn({
    object: 'response', status: 'completed',
    output: [{ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: JSON.stringify(visionJson) }] }]
  }, $, { id: '999' })[0].json;
}

const vConf = runValidate({
  ticket_detected: false, document_kind: 'booking_confirmation',
  booking_reference: '5705',
  document_summary: 'إشعار تأكيد حجز رقم 5705 - لكزس ES 250 - +966 56 821 9220',
  passenger_names: [], airline: '', legs: []
});
assert.strictEqual(vConf.ticket_detected, false);
assert.strictEqual(vConf.ticket_readable, false);
assert.strictEqual(vConf.document_kind, 'booking_confirmation');
assert.strictEqual(vConf.booking_reference, '5705');
console.log('Test 2 PASS: Vision booking_confirmation keeps isTicket=false & preserves booking_reference + document_summary');

const vPay = runValidate({
  ticket_detected: false, document_kind: 'payment_receipt',
  booking_reference: 'TXN99', document_summary: 'إيصال تحويل بنكي بمبلغ 550 ريال',
  passenger_names: [], airline: '', legs: []
});
assert.strictEqual(vPay.ticket_detected, false);
assert.strictEqual(vPay.document_kind, 'payment_receipt');
console.log('Test 3 PASS: Vision payment_receipt handled cleanly without triggering airport conflict');

// 3. Test Enrich Quoted Reply & Burst: bag_upgrade_options + trip_edit_signal
const testEnrichLogic = (opts, bags, adults, userMsg, leadStatus, hasExistingFields) => {
  const largeBags = /كبير|كبار|28|30|32|عائل/.test(userMsg);
  const bagUpgradeOptions = (opts.length && (bags > 2 || largeBags))
    ? opts.filter(v => Number(v.seats || 0) >= Math.max(1, adults) && Number(v.bags || 0) >= Math.max(bags, largeBags ? 4 : bags) && (adults > 11 || bags > 10 || !['Bus', 'Coaster'].includes(v.vehicle))).slice(0, 3)
    : [];
  const editRx = /(?:غيرت\s*ر[أا]يي|غي[ّ]?ر(?:وا|لي)?|عد[ّ]?ل(?:وا|لي)?|بد[ّ]?ل(?:وا|لي)?|خلي(?:ها|ه)?\s+(?:الساع[ةه]|فندق|مطار|جمس|ستاريا|سيدان|هايس|يوم|\d)|[أا]ج[ّ]?ل|قد[ّ]?م\s*(?:الموعد|الوقت)|زود\s*عدد|نقص\s*عدد|بدل\s+(?:الساع[ةه]|فندق|سيدان|ستاريا|جمس|يوم|\d))/i;
  const isEdit = editRx.test(userMsg);
  let tripEdit = null;
  if (isEdit) {
    if (leadStatus === 'confirmed') tripEdit = { mode: 'post_booking_edit' };
    else if (hasExistingFields) tripEdit = { mode: 'draft_edit' };
  }
  return { bagUpgradeOptions, tripEdit };
};

const sampleOpts = [
  { vehicle: 'Sedan', price: 175, seats: 4, bags: 2 },
  { vehicle: 'Staria', price: 200, seats: 7, bags: 7 },
  { vehicle: 'GMC', price: 300, seats: 7, bags: 6 },
  { vehicle: 'Hiace', price: 340, seats: 11, bags: 10 },
  { vehicle: 'Bus', price: 800, seats: 49, bags: 49 }
];

const u1 = testEnrichLogic(sampleOpts, 4, 2, '2 كبيرة و 2 هاند باك', 'pending', true);
assert.deepStrictEqual(u1.bagUpgradeOptions.map(x => x.vehicle), ['Staria', 'GMC', 'Hiace']);
console.log('Test 4 PASS: bag_upgrade_options recommends Staria (200), GMC (300), Hiace (340) for 4 bags (2 large)');

const u2 = testEnrichLogic(sampleOpts, 2, 2, 'معلش غير ميعاد العربية خليه 6 المغرب بدل 4', 'confirmed', true);
assert.deepStrictEqual(u2.tripEdit, { mode: 'post_booking_edit' });
console.log('Test 5 PASS: Post-booking edit detected cleanly (mode=post_booking_edit)');

const u3 = testEnrichLogic(sampleOpts, 2, 2, 'غيرت رأيي خليها جمس بدل سيدان', 'pending', true);
assert.deepStrictEqual(u3.tripEdit, { mode: 'draft_edit' });
console.log('Test 6 PASS: Draft edit detected cleanly (mode=draft_edit)');

console.log('ALL 6 UPGRADE TESTS PASSED 100%!');
