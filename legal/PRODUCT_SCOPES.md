# Product scope schedules

**DRAFT v1.0 — capacity facts are confirmed; service bundles and commercial fields need owner/client approval.** Prepared 2026-11-29. Do not publish sample services or invented prices as current Zellink offers.

## Confirmed catalog baseline

| Product | Confirmed capacity | Billing / deliverable scope |
| --- | --- | --- |
| Foundation | 1 concurrent client request | Recurring base plan; eligible services, price, turnaround and deliverables must be filled below |
| Growth | 2 concurrent client requests | Recurring base plan; do not infer more services, faster delivery or dedicated staff merely from its name |
| Scale | 3 concurrent client requests | Recurring base plan; remaining scope must be explicitly approved |
| Extra-lane add-on | Agreed additional request lanes | Monthly, fixed price or accepted percentage of base monthly equivalent; existing default is 25% |
| Service add-on | Only its expressly listed scope/capacity | Does not automatically add a lane; fixed/percentage terms must be approved |
| Standalone one-off product | Agreed project-specific request lanes | Fixed agreed project scope with balanced milestones; no recurring subscription required |

All recurring base tiers use the same platform workflow and tenant protections. A PM coordinates every client. The repo does not substantiate a special service menu, hours allowance, dedicated headcount or premium SLA for any tier. Existing seed prices are intentionally unknown.

## Complete one schedule for EACH product version

Duplicate this schedule separately for Foundation, Growth, Scale and each add-on/one-off product. Attach the accepted version to the order.

| Attribute | Required definition |
| --- | --- |
| Product name, kind, version and effective date | `[EXACT CATALOG REFERENCE]` |
| Client/agreement/project, if bespoke | `[IDS OR CATALOG-WIDE]` |
| Eligible services | `[EXPLICIT LIST]` — avoid a blank list when service restrictions are intended |
| Included deliverables and formats | `[WHAT IS PRODUCED, FILE TYPES, VARIANTS, LANGUAGES, CHANNELS]` |
| Quantities / request-size assumptions | `[LIMIT OR EXPLICIT NO FIXED DELIVERABLE COUNT]` |
| Out-of-scope work | `[EXPLICIT EXCLUSIONS AND WHEN A CHANGE ORDER IS REQUIRED]` |
| Concurrent request lanes | `[FOUNDATION 1 / GROWTH 2 / SCALE 3 / AGREED ADD-ON OR PROJECT AMOUNT]` |
| Billing price/currency/tax | `[APPROVED VALUES]` |
| Billing interval and invoice due terms | `[MONTHLY / ANNUAL / ONE-OFF AND DUE DATES]` |
| Contract duration and start/end dates | `[VALUES OR NO FIXED MINIMUM TERM, IF ACTUALLY AGREED]` |
| Renewal and cancellation notice | `[AUTO / END; EXPRESS NOTICE RULES]` |
| Target turnaround and business calendar | `[DAYS, TIMEZONE, WORKING DAYS, HOLIDAYS, DEPENDENCIES]` |
| Any firm deadline / special SLA | `[EXPRESS COMMITMENT OR NONE]` |
| Review/revisions | `[IN-BRIEF PROCESS; EXPRESS CAP OR UNLIMITED IN-SCOPE REVISIONS IF AGREED]` |
| Client inputs and access | `[ASSETS, CONTENT, APPROVERS, INTEGRATIONS AND DUE DATES]` |
| Source/editable files and ownership | `[MATCH THE IP SCHEDULE]` |
| Third-party purchases | `[FONTS, STOCK, PLUG-INS, HOSTING, WHO LICENSES/PAYS]` |
| Milestones and acceptance criteria | `[TRIGGER, AMOUNT, DUE DATE, PAYMENT GATE, DELIVERABLE CHECKS]` |
| Handoff/support | `[DEPLOYMENT, TRAINING, MAINTENANCE/WARRANTY PERIOD OR NONE]` |
| Portfolio choice | `[SEPARATE SIGNED CONSENT REFERENCE OR NO PERMISSION]` |

### Foundation schedule to approve

One lane. Eligible services: `[REQUIRED]`. Deliverables: `[REQUIRED]`. Exclusions: `[REQUIRED]`. Price/currency/tax/interval: `[REQUIRED]`. Turnaround and review rules: `[REQUIRED]`. Complete the full attribute table; no other Foundation-specific commercial scope is evidenced in the repository.

### Growth schedule to approve

Two lanes. Eligible services: `[REQUIRED]`. Deliverables: `[REQUIRED]`. Exclusions: `[REQUIRED]`. Price/currency/tax/interval: `[REQUIRED]`. Turnaround and review rules: `[REQUIRED]`. Two lanes are concurrent requests, not two dedicated employees or twice a fixed deliverable quota.

### Scale schedule to approve

Three lanes. Eligible services: `[REQUIRED]`. Deliverables: `[REQUIRED]`. Exclusions: `[REQUIRED]`. Price/currency/tax/interval: `[REQUIRED]`. Turnaround and review rules: `[REQUIRED]`. Do not promise priority access, enterprise compliance or a shorter SLA without express agreement.

### Add-on schedule

Parent base agreement: `[REQUIRED]`. Additional services/lanes: `[REQUIRED]`. Price method and calculation basis: `[FIXED AMOUNT OR % OF ACCEPTED BASE MONTHLY EQUIVALENT]`. Interval: `[MONTHLY FOR LANE ADD-ONS]`. Effective date, pause/end treatment and exclusions: `[REQUIRED]`. A percentage-derived amount is captured in the agreement snapshot; revising the base product catalog alone does not authorize repricing it.

### One-off schedule

Project, deliverable inventory, included concepts/variants, revision boundaries, request capacity, dependencies and acceptance criteria: `[REQUIRED]`. Total pre-tax project price: `[REQUIRED]`. Milestone table:

| Milestone | Deliverable / readiness trigger | Amount | Due date | Payment needed before production? |
| --- | --- | --- | --- | --- |
| `[NAME]` | Acceptance / delivery / manual readiness, with exact criteria | `[AMOUNT]` | `[DATE]` | Yes / No |

Milestone amounts must balance to the pre-tax project total. Additional work needs an approved change order; cancellation identifies completed work, unpaid milestones and credits/refunds. Project-specific capacity cannot authorize unrelated client projects.

## Shared boundaries and edge cases

- A lane limits concurrent requests. Specialist tasks within the request do not consume extra lanes, but cannot bypass the parent request's production gate.
- Unlimited queued requests or in-scope revisions are not unlimited simultaneous delivery, fixed output quotas or a right to change the brief without a change order.
- Client review/information delays pause business-day targets while retaining capacity until delivery or an authorized release.
- Product catalog changes do not overwrite accepted client terms. A downgrade preserves active work and prevents new starts until capacity permits.
- Pause billing, renewal/end behavior, immediate upgrades, additional scope, credits and cancellation settlement require explicit decisions; an overdue label or draft invoice does not silently change service rights.
- Source files, website deployment, hosting, media spend, third-party licences, trademark clearance and ongoing maintenance must be expressly included if promised. Do not treat this list as exclusions already accepted by a client.

## Mapping to AgencyOS

Use Products for the approved version's price, currency, billing interval, service names, lanes, turnaround, duration and tax rate. Use Agreements for client-specific dates, renewal, activation and milestones. Record the signed scope reference in the agreement's reason/order records and retain the actual signed schedule privately.

Detailed deliverable inventories, revision caps, IP terms and portfolio consent are not structured/enforced legal fields in the current app. The narrative description and these documents must not be misrepresented as automatic legal acceptance or automated enforcement of every scope clause.
