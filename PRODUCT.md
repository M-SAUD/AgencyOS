# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

Chosen by the user for Cloudflare: React and TypeScript with Vite, Workers Static Assets, a same-origin Hono API Worker, D1, private R2, and Queues for asynchronous delivery. This keeps one Worker-side authorization boundary and avoids SSR work for a private operations app.

## Launch and sign-in

Users sign in with email/password. Admin-provisioned accounts receive expiring invitation links; password reset links are single use. Cloudflare Email Sending delivers transactional mail when configured; local development provides previews. Slack is the conversation channel and receives configured workflow alerts. Approval decisions, internal production notes and audit history remain in the app. Invoices are drafted, approved and emailed; payments are recorded offline and never presented as provider-verified charges.

## Users

Client owners and members manage their organization's work. Client organizations have no member cap; client owners and studio admins can provision members. Project managers handle assigned client organizations. Specialists work on assigned tasks. Admins manage clients, staff, plans, capacity, settings, and audit records. Super admins control sensitive system and administrator access.

## Product purpose

Zellink Studio needs one place to manage its client relationships from onboarding through request delivery, revisions, approval, and handoff. Clients should know what is happening without chasing updates. Every client has a named primary project manager. Zellink staff keep briefs, files, feedback, assignments, and decisions with the work.

## Positioning

The platform follows the assigned PM, the client's approved plan capacity, and the recorded work history through the complete client-to-delivery workflow. It is built for Zellink's service model, not as a generic project-management template.

## Operating context

The client flow starts with an organization and PM assignment, invitation, client onboarding, PM review, a first brief, and client approval. A client can then submit unlimited requests and revisions, subject to configured service eligibility and active lane capacity. Work moves through PM review, queue, production, internal review, client review, revisions, approval, and delivery. A request may be split into internal tasks or milestones without silently adding client-facing requests or changing billing.

Clients see their organization's projects, queue, lane use, assigned PM, client-visible conversation, files, and activity. Project managers see only organizations assigned to them. Specialists see assigned work and only the client context needed for it. Internal notes and files remain separate from client-visible content.

Products are versioned recurring base plans, add-ons and standalone one-off projects. Existing agreements preserve accepted prices, currency, services, capacity, targets, dates and renewal choices. Foundation/Growth/Scale remain migrated catalog records with 1/2/3 lanes; unknown prices are never invented. One lane means one active request, containing multiple specialist tasks. Extra-lane add-ons bill monthly at a fixed price or an agreed percentage of the base monthly equivalent, initially 25%. One-off agreements need no subscription and use project-specific capacity and balanced milestones.

Changes require explicit effective dates and client-approved change orders. Immediate upgrades require adjustment-invoice review. Downgrades preserve active work and block new starts until capacity permits. Pauses require an explicit billing choice and resume date. Contract end behavior is explicitly selected. Client boards are read-only apart from approval/revision actions; PMs and assigned specialists manage tasks, with audited admin overrides.

Status changes record the actor, time, previous and new status, optional reason, and client visibility. Admins can adjust lane allocations with a recorded reason. PM and assignment history must remain available. Onboarding and client files need secure storage. Passwords and third-party credentials must never go into ordinary text fields.

## Capabilities and constraints

The product must enforce roles, organization membership, PM assignments, task assignments, and file permissions on the server for every relevant request. A browser-supplied organization ID cannot grant access. Client members can use only permissions their owner grants. Admin and super-admin privileges remain distinct.

The workflow includes Draft, Submitted, PM review, Needs client information, Brief ready, Queued, In progress, Internal review, Client review, Revision requested, Approved, Delivered/closed, Waiting on client, On hold, and Cancelled. Admins can configure permitted transitions. Each transition defines who may move the work and whether the client sees a notification. The first brief requires client approval. Other approval rules, deadlines, and notification details are open until Zellink approves them.

The app must make missing email/Slack configuration visible and recoverable; development previews preserve local testing. Admins must see the real integration status. Notifications need deduplication and safe retry. Zellink's current upload policy accepts files without malware scanning: the server validates allowed extension, declared media type, file signature, size and per-record count, stores them in private R2, and records `malware_scan_skipped`. Downloads require fresh authorization. Revisit scanning only if a later business or legal requirement justifies it.

When an agreement is paused, its pool cannot start new work. Other independently active agreements may still authorize work in their scope. Existing active work can continue to completion, and its lane can be released. Client records and files are retained permanently after closure. The first release has no client export or deletion action; closing an organization changes its status and preserves its history.

Configuration still required: real product prices/currencies/tax treatment, company identities/payment instructions, service eligibility, business calendar, Slack channels/credentials and Cloudflare email readiness. Internal-user MFA and safe third-party access grants remain operating decisions. Until an operational policy is approved, the affected action must remain unset or be blocked. Permanent retention and the absence of export/deletion controls are approved product choices; legal requirements may require a later policy change.

## Brand commitments

The experience should feel calm, human, and creative. Keep Violet Bloom recognizable and use the existing shadcn-compatible color tokens in `color.css`. Do not present the app as a generic SaaS dashboard. Use concise language, purposeful status color, clear primary actions, useful empty and error states, and optional motion that respects reduced-motion preferences.

## Evidence on hand

The workspace began as `color.css` plus a short Next-style `sample-layout.js` stub. It now contains the Vite/React application, Hono Worker API, D1 migrations, synthetic seed data, and Cloudflare configuration. The color file remains the incumbent visual asset, and the user selected the Studio overview composition. There is no real client activity, Zellink website copy, or verified plan-price catalog in this workspace. Demo records must be fictional and labeled as demo data. Do not fabricate client names, activity, metrics, testimonials, or prices.

## Product principles

- Clients can see the next useful action and the person responsible for it.
- Every tenant read, write, and file operation checks server-side scope.
- Keep client-visible communication distinct from internal work.
- Preserve decisions and changes as a durable work history.
- Leave commercial and operational policies unset until Zellink approves them.

## Accessibility & inclusion

The app must work on desktop, tablet, and mobile. Support keyboard navigation and alternatives to drag-and-drop. Use visible focus, accessible labels, sufficient contrast, and reduced-motion settings. Provide complete responsive loading, empty, failure, full-capacity, missing-information, permission, and offline states.

## Profile and company identity

Every user may edit their display name, optional job title and private avatar. Avatar files use the upload validation rules and are not malware-scanned. Job titles do not change authorization. Studio admins edit business/invoice settings. Client owners edit company profiles; billing permission controls billing details. Issued invoices retain their original identity snapshot. The supplied Zellink logo and favicon are the brand assets.

## Operating references

See OPERATING_GUIDE.md for workflows and release setup, founder/ops.md for the operations risk register, and IMPLEMENTATION_TRACKER.md for implementation and validation status.
