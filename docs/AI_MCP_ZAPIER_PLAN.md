# AI, MCP and Zapier integration plan

**Status: design proposal only, December 22, 2026.** AgencyOS has no MCP server or Zapier connector today. This plan defines the permission boundary and rollout shape before implementation. It does not add routes, APIs, functions, OAuth clients, provider credentials or automated outbound delivery.

## Goals

- Let a person use an AI client or Zapier connection only for work that person can already access in AgencyOS.
- Keep tenant isolation, role checks, current workflow rules, and request version checks in the Worker.
- Start with read-only MCP access and outbound Zapier events. Add write actions only after the owner approves their scopes and confirmation rules.
- Keep secrets out of client browsers, prompts, logs and exported event payloads.

## Existing Worker foundation

The Worker already resolves organization roles and request access in [`worker/authorization.ts`](../worker/authorization.ts). Request responses derive `nextAction` in [`worker/requests.ts`](../worker/requests.ts), and request/task/email notification records are queued transactionally in [`worker/workflow-notifications.ts`](../worker/workflow-notifications.ts). Time-entry and timesheet authorization lives in [`worker/time-tracking.ts`](../worker/time-tracking.ts).

These are authorization and workflow foundations, not an external integration API. The existing outbox supports email and Slack delivery; it does not provide Zapier subscriptions, MCP authentication, or external event delivery. A connector must call the same authorization and transition rules rather than reimplementing them.

## Identity and workspace scope

Every external call should resolve to one AgencyOS user and one integration connection. A shared studio-wide token must not act as every user. Prefer delegated authorization with short-lived, revocable tokens and explicit scopes. The current application uses cookie-backed sessions; external bearer-token authorization would need a separately reviewed authentication design before implementation.

After authenticating the user, each request must call the existing Worker authorization checks for the requested organization, request, invoice, task or time entry. The integration must not accept a client-supplied role as evidence of permission. Resolve roles from current database records:

| Role | Proposed scope |
| --- | --- |
| Studio admin or super admin | Studio resources and client organizations allowed by the current admin routes. |
| Project manager | Organizations with an active PM assignment; PM-only assignment and production details stay within current Worker rules. |
| Specialist | Requests with an active task assignment, plus the assigned task and permitted shared materials. |
| Client owner/member | Member workspaces and only the request, billing, approval and submission actions enabled for that membership. |

Check access on every call and again before sending delayed events. Revoked membership, assignment, account or integration access must take effect immediately. Cross-organization IDs, guessed IDs and prompt-provided IDs receive the same authorization checks as ordinary portal requests.

## MCP tools

The first release should be read-only. Candidate tools, all subject to existing authorization, are:

- `list_workspaces`: only workspaces visible to the authenticated user.
- `list_requests`: status, next action and due-date fields the same user can see in the portal.
- `get_request`: client-visible history for a client; authorized production and assignment details for staff.
- `list_time_entries`: entries visible to the current staff member or authorized manager.
- `get_invoice`: billing details only for a billing-authorized client member or authorized studio staff.

Do not expose passwords, session or recovery tokens, private production notes to clients, unrelated client data, full database rows, or unrestricted search. Shared files, Figma URLs, Loom URLs and client feedback may contain confidential information; return them only when the requesting user can already access that record, and avoid placing them in model instructions or analytics by default.

Possible later write tools include creating a request draft, adding a work note, starting/stopping a time entry, or updating a client checklist item. Each must use the existing Worker transition or mutation path and version checks. Request approval/revision, invoice issue/payment/void, role changes, data deletion and request closure should require a human confirmation in the connected client and an auditable Worker authorization. Do not create generic `set_status` or arbitrary SQL tools.

## Zapier triggers and actions

Candidate outbound trigger events are authoritative Worker transitions already represented in the app: request submitted, brief or deliverable shared, client decision, task assigned/returned, request delivered, onboarding submitted, timesheet submitted/approved, invoice issued, and payment recorded. These are not all connected to the current notification outbox. Enable only event types and organizations selected in a connection.

Use a small versioned event envelope:

```json
{
  "eventId": "opaque-id",
  "schemaVersion": 1,
  "eventType": "request.delivered",
  "occurredAt": "ISO-8601",
  "organizationId": "opaque-id",
  "resourceId": "opaque-id"
}
```

Do not include note text, internal notes, passwords, tokens, payment references, file contents, Figma/Loom links or full organization records in the default envelope. Zapier should fetch details through a separately authorized action when the connection has the required scope.

Delivery should use an event ID as the idempotency key, signed requests with a per-connection secret, timestamp/replay checks, retry with backoff, and a dead-letter state that an admin can inspect. Store delivery status and safe error codes; never log the signing secret or full request body. Disconnecting an integration must stop queued deliveries and revoke its credentials.

If Zapier actions are added, begin with low-risk actions such as creating a request draft or adding a note visible to the same people as an ordinary note. Use existing Worker endpoints and their normal rate limits, authorization and expected-version checks. Do not allow a Zap to bypass brief approval, lane capacity, assignment eligibility, client feedback or delivery closure rules.

## Security and verification requirements

Before release, verify:

1. A client cannot read another workspace, internal notes, staff-only assignment data or unauthorized billing records through MCP or Zapier.
2. A specialist cannot read an unassigned request or another specialist's time entries.
3. PM access ends when the PM assignment is removed; client access ends when membership or permission is revoked.
4. Stale request versions, replayed webhooks and duplicate retries do not repeat transitions or create duplicate records.
5. Prompt-injected request titles, notes and files cannot select a different tenant, change role scope, or trigger an unapproved write.
6. Disconnect, user suspension and credential rotation stop future API access and queued delivery.
7. Audit logs identify the user, integration, workspace, scope, event ID and outcome without storing secrets or unnecessary customer content.

## Decisions needed before implementation

- Which AI client/provider should be supported, and may it retain submitted workspace content?
- Should integrations use delegated per-user accounts, admin-created service connections, or both? The recommendation is delegated access for user-facing MCP and admin-approved scoped connections for Zapier.
- Which outbound events should be available by default, and which require per-workspace opt-in?
- Which write actions are needed first, and which require an in-product confirmation?
- What retention period applies to integration logs, event payloads and delivery failures?

Do not implement the authentication/token endpoints, MCP transport or Zapier webhook/action routes until the owner approves the decisions above and explicitly approves creation of the required APIs/functions under [AGENTS.md](../AGENTS.md).
