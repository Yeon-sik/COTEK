# Data ownership and contracts

One authoritative writer per domain; cross-product consumers read owner-approved projections. This is the target policy, not a claim that legacy implementations already comply.

| Domain | Authority |
|---|---|
| Notes, tasks, project records | COTEK |
| Workouts, meals, nutrition, body weight/composition | TERON |
| Symptoms, conditions, medications, supplements | TALA (supplement product identity remains PRIC; historical TERON supplement contracts require review) |
| Sleep sessions and metrics | LATO (legacy TALA sleep compatibility retained until verified migration) |
| Cash flow, purchases, payments, investment lots | LUCA |
| Product/store/restaurant/menu identity and price observations | PRIC |
| OCR originals, extracted candidates, explicit review evidence and routing | PARSE |

COTEK integrates approved summaries; it must not silently overwrite other owners' original records. PARSE is an evidence and fan-out coordinator, not authoritative for product identity, nutrition or payments. Preserve original evidence, extracted values and user-confirmed corrections as distinct records. Never infer exact identity from OCR or names alone.

Keep existing record identifiers and versioned wire contracts (including legacy owner_app tokens such as fitness, cashos, pricetrace, healthtrace) stable. For a new contract, document producer, consumer, owner, units, IDs, schema version, validation, idempotency, deletion semantics, provenance, privacy, and migration/rollback. Never expose private raw receipts, financial or health records in public projections. Contract migrations require producer/consumer fixture tests, RLS and two-account isolation checks where applicable. No remote migration is authorized by this document.
