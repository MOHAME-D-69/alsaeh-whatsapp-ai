# Alsaeh WhatsApp Automation (n8n)

n8n workflows and verification scripts for Alsaeh Private Transportation WhatsApp customer service, automated follow-ups, and ERP booking integration.

## Structure

- `workflows/` — Sanitized n8n workflow exports (`01_whatsapp_ai_customer_service.json`, `02_whatsapp_followup_recovery.json`, `03_erp_booking_ledger.json`)
- `src/` — Code node scripts
- `tests/` — Local regression and workflow validation tests
- `build/` — Build helpers for workflow updates

## Setup

1. Import the three JSON files from `workflows/` into your n8n instance.
2. Connect your credentials in n8n (Evolution API, OpenAI/Gemini, Google Service Account, and ERP HTTP auth).
3. Update the placeholder phone JIDs and `INSTANCE_NAME` in `WhatsApp Configuration`, `WhatsApp Error Configuration`, and `Follow-up Timing Config`.
4. Create the required n8n Data Tables (`saeh_lead_status`, `saeh_chat_history`, `saeh_followup_control`, `saeh_erp_booking_ledger`, `saeh_operational_events`).
5. Publish `03_erp_booking_ledger.json` first, then `01_whatsapp_ai_customer_service.json` and `02_whatsapp_followup_recovery.json`.
