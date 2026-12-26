# payments-worker SIGIL API routes

This file records the production routing contract for the MMD Privé / SIGIL payment API.

## Cloudflare route ownership

The payments worker must own these production host routes so requests do not fall through to the origin and return Cloudflare `522`:

```toml
routes = [
  { pattern = "sigil.mmdbkk.com/v1/pay/*", zone_name = "mmdbkk.com" },
  { pattern = "sigil.mmdbkk.com/v1/payments/*", zone_name = "mmdbkk.com" },
  { pattern = "sigil.mmdbkk.com/v1/confirm/*", zone_name = "mmdbkk.com" }
]
```

## Current production endpoints

| Method | Path | Purpose | Notes |
| --- | --- | --- | --- |
| POST | `/v1/pay/verify` | Create or return a payment intent | Manual PromptPay flow, pending review |
| POST | `/v1/payments/notify` | Internal/admin payment notification | Requires internal auth, can mark paid/verified |
| POST | `/v1/confirm/link` | Create customer/model confirmation links | Internal flow |
| POST | `/v1/pay/slip/evidence` | Accept slip evidence from Payment Confirmation | Evidence-only, official verification still required |
| POST | `/v1/confirm/payment-choice` | Customer picks deposit / 30% / 50% / full before proof (Public and Private) | Signed customer token; server amount, evidence lock and verified read-back |

## `POST /v1/confirm/payment-choice` — customer payment amount

For eligible Public (`public_model_v1`, `curated_agreed_v1`) and Private (`private_model_v1/v2`) jobs, the MMD quote is fixed. The floor is the deposit agreed in Create Job; the customer may choose `deposit`, `deposit_30`, `deposit_50` (ceil of the total, only when above the floor and below the total) or `full`. The choice may be changed freely until a slip is submitted or verified money exists (then `payment_choice_locked`). Customer promo edits are blocked. An unavailable option returns 409 `payment_choice_not_available`. The request contains only `{t, expected_role: "customer", choice}`; no browser amount is accepted. The same original signed checkout is retained.

Payment Confirmation uses `choice: "options"` to read `options` (`[{choice, percent, amount_thb}]`), `selected_choice`, the deposit/full amounts, current stage, and payment reference without changing the bill. After the customer selects an amount, it obtains the QR through Payment Instructions for that same reference.

The handler verifies the canonical Session, public lane, immutable price snapshot, original Payment and empty verified ledger, then serializes with the payment evidence lock. It updates only the original pending Payment's amount/stage, clears any stale QR and records a bounded choice audit marker. Replays are idempotent, changing between options remains possible before proof; a 30/50% choice keeps stage `deposit` with the chosen amount and an audit marker, and a verified full payment settles the work gate without creating a final invoice.

## Slip evidence route contract

Implemented route:

```txt
POST /v1/pay/slip/evidence
```

Purpose: accept customer slip evidence from the Payment Confirmation page.

Hard lock:

```txt
Slip = supporting evidence only.
Payment / access / session confirmation = official verification required.
```

The slip evidence route must not:

- mark payment as paid
- mark verification as verified
- unlock access
- activate member status
- confirm session/job
- award points

The route may:

- accept `multipart/form-data`
- record `session_id`, `payment_ref`, `payment_type`, `payment_stage`, `source_page`, `proof_type`
- write a pending/manual review note
- notify Telegram/admin for manual verification

The unified web intake stores the original file in the private `PAYMENT_SLIP_EVIDENCE` R2 bucket and creates a pending record in `MMD — Payment Proofs`, linked to the canonical Payment and Session when available. The R2 key and SHA-256 are stored in the proof note; this is private evidence storage, not a public attachment URL. Telegram delivery uses a durable outbox with five-minute retries.

For canonical membership payments, `liff_proof_sync` reports correlation to the exact LIFF session after checking the payment session ID, package and amount. The projection links the proof and records the upload timestamp. It adds the verification timestamp only after both the canonical Payment and Proof are officially verified; it never changes money, membership entitlements or LIFF business state. A partial projection failure returns `review_required` and can be repaired by replaying the evidence request without creating a second proof. LINE OA chat evidence has a separate outbox and hourly evidence maintenance; five-minute notification-only ticks preserve that existing schedule.

GET smoke behavior:

```txt
GET /v1/pay/slip/evidence -> 405 Method Not Allowed
Allow: POST
```

Expected POST response before official verification:

```json
{
  "ok": true,
  "evidence_only": true,
  "official_verification_required": true,
  "verification_status": "pending",
  "payment_status": "pending",
  "message": "Slip evidence received. Official verification is still required."
}
```

Safe smoke command:

```bash
curl -i https://sigil.mmdbkk.com/v1/pay/slip/evidence

curl -i -X POST https://sigil.mmdbkk.com/v1/pay/slip/evidence \
  -F "payment_ref=pay_test" \
  -F "session_id=sess_test" \
  -F "payment_stage=deposit" \
  -F "proof_type=payment_slip" \
  -F "source_page=payment_confirmation" \
  -F "file=@/path/to/slip.jpg"
```

## `POST /v1/confirm/payment-instructions` — instruction profile selection

The destination (PromptPay, bank transfer, PayPal) is read server-side from the Payment Instructions Airtable table (`Status = active`, latest effective `Version`). The profile (`Instruction ID`) is chosen from the validated confirmation, never from the browser. Candidates are tried in order; the first with an active, effective row wins:

| Item type | Candidates (in order) |
| --- | --- |
| Shop (`shop` stage / shop order) | `mmd_shop_himai_v1` |
| Job (`deposit`, `balance`, `final`, `full`, `extension`, `adjustment`, `points_topup`, `tmib_story`) | `mmd_job_v1` → `mmd_payment_primary_v1` |
| Membership (`membership`, `renewal`, `blackcard`, `redcard`, `elite`, `mmdmember`, or a `publicmem_*` session) | `mmd_membership_v1` → `mmd_payment_primary_v1` |
| Anything else | `mmd_payment_primary_v1` |

The fallback to `mmd_payment_primary_v1` keeps payments working until a profile's own row exists. Each row controls its own `Methods`, so one profile can disable `bank_transfer` without affecting the others. The response `instruction_profile` is the profile that was actually used.
