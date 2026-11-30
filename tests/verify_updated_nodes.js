const fs = require('fs');
const assert = require('assert');

const wf = JSON.parse(fs.readFileSync('C:/Users/Core zone/.gemini/antigravity/brain/c2373e93-584b-4f69-a840-7bcfc320880d/scratch/updated_workflow_8xfrZVysY5gktrT9.json', 'utf8'));
const rates = JSON.parse(fs.readFileSync('C:/Users/Core zone/.gemini/antigravity/brain/c2373e93-584b-4f69-a840-7bcfc320880d/scratch/sample_car_prices.json', 'utf8'));

for (const name of ['Format Chat History', 'Build Context', 'Resolve Approved Booking', 'Prepare Customer Reply + Service Summary']) {
  const node = wf.nodes.find(n => n.name === name);
  assert(node, 'Missing node ' + name);
  // Verify valid JS syntax
  new Function('$json', '$input', '$', '$execution', node.parameters.jsCode);
  console.log(`✅ [SYNTAX OK] ${name} (${node.parameters.jsCode.length} chars)`);
}

// Verify Structured AI Response schema is valid JSON
const structuredNode = wf.nodes.find(n => n.name === 'Structured AI Response');
const parsedSchema = JSON.parse(structuredNode.parameters.inputSchema);
assert.strictEqual(parsedSchema.type, 'object');
assert.deepStrictEqual(parsedSchema.required, [
  'customer_reply',
  'booking_intent',
  'booking_updates',
  'send_price_photos',
  'human_escalation',
  'send_customer_service_alert'
]);
console.log(`✅ [SCHEMA OK] Structured AI Response (${structuredNode.parameters.inputSchema.length} chars)`);

// Execute Build Context + Prepare Customer Reply on Exec #118 scenario
const buildContextFn = new Function('$json', '$', wf.nodes.find(n => n.name === 'Build Context').parameters.jsCode);
const prepareReplyFn = new Function('$json', '$', '$execution', wf.nodes.find(n => n.name === 'Prepare Customer Reply + Service Summary').parameters.jsCode);

const chatId = 'wa|n8n|100012742701286@lid';
const nowIso = new Date().toISOString();
const mockHistory = [
  // Old turn from earlier booking that had roundTrip and offline_payment
  {
    id: 40,
    chat_id: chatId,
    role: 'user',
    content: 'ذهاب وعودة كاش والجوال 01001134678',
    provider: 'evolution',
    provider_instance: 'n8n',
    message_type: 'text',
    createdAt: new Date(Date.now() - 7200000).toISOString()
  },
  {
    id: 41,
    chat_id: chatId,
    role: 'assistant',
    content: 'تمام',
    provider: 'evolution',
    provider_instance: 'n8n',
    provider_message_id: 'MSG41',
    delivery_state: 'provider_accepted',
    createdAt: new Date(Date.now() - 7190000).toISOString(),
    booking_proposal_json: JSON.stringify({
      contract: 'alsaeh-booking-state-v1',
      conversation_state: {
        contract: 'alsaeh-conversation-state-v1',
        chat_id: chatId,
        instance_id: 'n8n',
        fields: { trip_type: 'roundTrip', gateway: 'offline_payment', 'passenger.phone': '01001134678' },
        provenance: {
          trip_type: { receipt_id: 40, evidence: 'ذهاب وعودة' },
          gateway: { receipt_id: 40, evidence: 'كاش' },
          'passenger.phone': { receipt_id: 40, evidence: '01001134678' }
        },
        phase: 'COLLECTING_DETAILS',
        boundary_id: 0,
        last_receipt_id: 40,
        conflicts: [],
        pricing: null,
        approval: null
      }
    })
  }
];

function makeLookup(ctxOut, userMsg, receiptId = 70) {
  return (nodeName) => {
    const map = {
      'WhatsApp Event': { message: { chat: { id: chatId } }, inputType: 'text' },
      'Verified WhatsApp Receipt': { id: receiptId, intake_claim_verified: true, processing_state: 'CLAIMED', processor_id: '999', chat_id: chatId, provider_instance: 'n8n', provider_message_id: 'WAMSG70', telegram_message_at: nowIso },
      'WhatsApp Configuration': { INSTANCE_NAME: 'n8n', TEST_MODE: true, TEST_LID_JID: '100012742701286@lid' },
      'Get Car Prices': rates.map(r => ({ json: r })),
      'Get Chat History': mockHistory.map(r => ({ json: r })),
      'Get Current Lead For Booking Snapshot': [{ json: { id: 1, chat_id: chatId, booked_at: null } }],
      'Format Car Prices': { pricesFetchedAt: nowIso },
      'Build Context': ctxOut
    };
    const val = map[nodeName];
    return {
      first: () => ({ json: Array.isArray(val) ? val[0]?.json : val }),
      all: () => (Array.isArray(val) ? val : [{ json: val }]),
      item: { json: Array.isArray(val) ? val[0]?.json : val }
    };
  };
}

const userMsg1 = 'السلام عليكم، محتاج عربية من مطار جدة لمكة يوم 15 نوفمبر الساعة 4 العصر، إحنا 4 ركاب ومعانا 5 شنط. إيه العربيات المناسبة وأسعارها؟';
const bcRes = buildContextFn(
  { userMessage: userMsg1, carPricesText: 'full prices', phone_normalized: '' },
  makeLookup({}, userMsg1, 70)
)[0].json;

console.log('Build Context result on Exec #118 message:');
console.log('  boundary_id:', bcRes.booking_conversation_state.boundary_id);
console.log('  fields:', bcRes.booking_conversation_state.fields);
console.log('  scopedCarPricesText length:', bcRes.scopedCarPricesText.length);
console.log('  chatHistoryText:', bcRes.chatHistoryText);

assert.strictEqual(bcRes.booking_conversation_state.boundary_id, 70, 'Fresh greeting booking should set boundary_id = 70');
assert.strictEqual(bcRes.booking_conversation_state.fields.trip_type, 'onewayTrip', 'Should be onewayTrip, not contaminated roundTrip');
assert.strictEqual(bcRes.booking_conversation_state.fields['passenger.phone'], undefined, 'Old phone should be cleared');
assert.ok(bcRes.scopedCarPricesText.length < 700, 'Scoped prices should be < 700 chars');

// Test Prepare Customer Reply with new 6-field AI output
const prepRes1 = prepareReplyFn(
  {
    output: {
      customer_reply: 'حياك الله، هذه الخيارات المتاحة:',
      booking_intent: 'inquiry',
      booking_updates: [],
      send_price_photos: false,
      human_escalation: false,
      send_customer_service_alert: false
    }
  },
  makeLookup(bcRes, userMsg1, 70),
  { id: '999' }
)[0].json;

console.log('Prepare Customer Reply (6-field schema):');
console.log('  ai_output_valid:', prepRes1.ai_output_valid);
console.log('  customer_reply:\n' + prepRes1.customer_reply);
assert.strictEqual(prepRes1.ai_output_valid, true);
assert.ok(prepRes1.customer_reply.includes('300 ريال') && prepRes1.customer_reply.includes('ستاريا'));

// Test Prepare Customer Reply when AI Agent FAILS (output: undefined)
const prepResFail = prepareReplyFn(
  { error: 'Google Gemini quota exceeded' },
  makeLookup(bcRes, userMsg1, 70),
  { id: '999' }
)[0].json;

console.log('Prepare Customer Reply (when AI Agent fails):');
console.log('  customer_reply:\n' + prepResFail.customer_reply);
assert.ok(prepResFail.customer_reply.includes('300 ريال') && prepResFail.customer_reply.includes('ستاريا'), 'Even when AI Agent fails, deterministic reply should answer accurately!');
assert.ok(prepResFail.booking_proposal_json, 'Should still persist booking_proposal_json when AI Agent fails!');
console.log('✅ All node integration checks passed!');
