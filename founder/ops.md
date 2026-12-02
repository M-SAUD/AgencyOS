# Zellink operations review

Applied founder-ops to the approved agency workflow and repository implementation. This is an operating risk review, not a market-demand forecast. No supplier prices, margins, payroll, or budgets were invented.

## Daily operating cycle

1. Admin reviews failed deliveries, pending onboarding, agreements awaiting activation, invoice drafts and overdue balances.
2. PM reviews assigned clients, clarifies briefs, confirms specialist assignments and starts work within paid/approved capacity.
3. Specialists work on assigned tasks, flag blockers and submit deliverables for PM review.
4. PM checks all tasks, shares clean deliverables and requests explicit client approval.
5. Client reviews in the app and discusses questions in Slack. PM handles revisions and closes delivered requests.
6. Admin records payments/credits with references and resolves integration failures.

## Risk register

| Risk | Impact | Control and responsible role |
| --- | --- | --- |
| Catalog edit changes existing promises | High | Immutable product versions and agreement snapshots; admin publishes new versions |
| One-off client requires subscription | High | Standalone project agreements and capacity pools; admin confirms scope |
| Tasks bypass request capacity | High | Server requires active request lane before production starts; PM allocates |
| Two starts claim one lane | High | Atomic D1 guards and unique pool slots |
| Downgrade strands active work | High | Existing work finishes; occupancy blocks new starts; PM clears work |
| Plan replacement bypasses downgrade | High | Count unfinished recurring work across recurring pools |
| Duplicate billing after retries | High | Unique agreement-period/milestone source keys; admin reviews drafts |
| Add-ons bill after base cancellation | High | Parent-state billing checks and ended-child propagation |
| Pause causes catch-up billing surprise | High | Explicit pause billing choice and skipped periods; admin previews |
| Partial payments or credits overstate balance | High | Minor-unit totals, balance guards, references and audit records |
| Scope changes silently expand work | High | Client-approved change orders; additional milestone or recorded credit |
| Sensitive work leaks into client Slack | High | Client-visible event stream and separate internal channel mapping |
| Email/Slack fails after action succeeds | Medium | Durable outbox, bounded retries and admin recovery |
| Reset link reused or sent to disabled user | High | Hashes, expiry, atomic token consumption and account checks |
| Infected file or avatar becomes public | High | Private R2, signature checks, scan gate and authorized reads |
| Designer absent or overloaded | Medium | Workload suggestions plus PM confirmation/reassignment |
| Team roster changes during active work | High | Admin owns roster changes; PM reviews in-flight tasks before removal/archive. Existing assignments persist until explicitly transferred or ended. |
| Turnaround promises include client delays | Medium | Business-day targets with holiday/weekend and waiting pauses |
| Admin has no real account | High | Production bootstrap verified pending; secure interactive setup required |

## Weekly review

Check scope changes, capacity utilization, unpaid invoices, delivery retries, scanner signature freshness, calendar holidays and PM coverage. Confirm that product pricing still supports actual staffing costs before publishing revised terms. Financial modeling requires Zellink's real prices, wages, overhead and service volumes.

## Tools and unresolved inputs

Existing stack: Cloudflare Workers/D1/R2/Queues, ClamAV, Cloudflare Email Sending, Slack, React/shadcn. Configure existing services before considering additional tools. Email sender/domain and Slack bot access are external setup tasks. Tax rules, registration obligations, payroll, legal retention/export requirements and insurance require jurisdiction-specific operational review outside this software change.
