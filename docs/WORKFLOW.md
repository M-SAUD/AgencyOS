# Zellink Studio workflow

This guide describes the end-to-end path from studio setup to client delivery. It distinguishes account roles, client access, product entitlements and staff assignment so an administrator can see who owns each step.

## Release and setup status

The December 21, 2026 production release deployed Worker version 9e6bc064-69d8-4f41-85be-04fe4a5ab55e; D1 migrations 0034–0037 are applied after a private export. Health/auth return 200, and the signed-out studio-setup route returns 401 rather than 500. The [implementation tracker](WORKFLOW_IMPROVEMENT_TRACKER.md#current-production-check) records the verified release and remaining setup. First-admin bootstrap, authenticated role checks and live integrations still need completion.

Production has no demo accounts or shared demo password. The first administrator is created with the one-time bootstrap described in [First user](FIRST_USER.md). Local demo accounts are synthetic identities enabled only by local development seeding.

## Who owns each action

| Action | Responsible role | Notes |
| --- | --- | --- |
| Create staff accounts and teams | Admin or super admin | Only a super admin can provision other admin/super admin accounts. Studio team roster changes are restricted to admins. |
| Assign a PM to a client | Admin or super admin | A client organization has a primary PM and may have a backup PM. This is separate from studio team membership. |
| Publish products and activate client terms | Admin or super admin | A product version is the offer; an agreement assigns that version to one client. |
| Complete onboarding and create client requests | Client owner or member with submit permission | Clients create requests. They do not create or assign internal specialist tasks. |
| Review a request, prepare a brief and assign specialist tasks | Client's assigned PM | The PM can select enabled specialists from teams they lead. The PM must also be assigned to the client. |
| Produce work and submit task evidence | Assigned specialist | A Figma link is optional. A task can be submitted without one. |
| Review specialist work and share it with the client | PM | The PM can return work with private production instructions or share the deliverable for client review. |
| Approve or request client changes | Client user with approval permission | A revision records written feedback, a Loom link, or both. |
| Close delivery and release the request lane | PM | After client approval and task completion, the PM marks the request delivered. |

Global roles are fixed: super admin, admin, PM, specialist and client. Client members can receive limited per-organization permissions such as submit, approve, manage members or manage billing. This is not a custom global role builder. A job title is descriptive and does not grant access.

## Studio setup and access

1. **Sign in as the first super admin.** Use the real production login at `https://app.zellinkstudio.com`. There is no default production password. Use the interactive bootstrap only once on a new/unclaimed database; never insert or edit password rows by hand. See [First user](FIRST_USER.md).
2. **Set up company details and integrations.** Open `/app/settings` to set the studio's legal/invoice identity, payment instructions and operating defaults. Configure Cloudflare Email Service and Slack through the admin pages before relying on invitations or delivery alerts. Brevo is a separate marketing checklist integration; production verification is pending. Uploads are enabled in the current production health response, but files are not malware-scanned. Test the documented type/signature/size/count limits and access controls before relying on uploads.
3. **Create staff accounts.** In the admin Team screen, create PM and specialist accounts using their individual email addresses. The app issues an invitation; the person sets their own password through the private invitation link. Use the admin reset flow if an account is locked out. Do not share a team password.
4. **Create studio teams.** Open `/app/studio-teams`. An admin names a team, selects one PM lead and adds enabled specialists. A PM can view the members of teams they lead, but cannot change membership or add themselves to a team. The PM endpoint returns no other PM's teams or members. A specialist may be on several teams. A PM's assignable members are the union of active teams they lead. In this guide, a team's roster means its list of specialists.
5. **Assign a PM to each client.** The team lead is not automatically assigned to any client. In the client setup/assignment flow, an administrator sets the primary PM and optional backup. Only the PM with an active client appointment can manage that client's requests. Team membership does not grant access to a client's projects, billing, files or requests.
6. **Publish product versions.** In `/app/products`, set the service menu, price, billing interval, turnaround, capacity lanes and applicable scope. Publishing creates a new immutable version. Review the [product scope schedule](../legal/PRODUCT_SCOPES.md) and obtain the agreed contract/IP terms outside the app until electronic signature capture is implemented.
7. **Create the client organization.** In `/app/clients`, add the organization and its owner, then assign its PM. The app creates the owner membership and onboarding record. Invite the client owner to set a password. Existing client owners can be reused rather than given duplicate accounts.

## Product assignment is the client's license

There is no separate product license key or per-user seat license. An administrator attaches a published product version through an agreement for a client organization. That agreement is the entitlement used by request eligibility, capacity, billing and product scope. It is independent of login accounts and team membership.

Before activation, confirm the agreement dates, renewal, currency, price/tax, services, capacity pool, lane count and one-off project/milestones. A one-off agreement is attached to a project. Scheduled starts, payment gates and capacity reductions can prevent new work from starting. Existing product versions are snapshots: publishing a newer version does not rewrite accepted client agreements. See [Products, agreements and scope](USER_GUIDE.md#products-agreements-and-scope) and the [operating rules](../OPERATING_GUIDE.md).

## Client request to delivery

```mermaid
sequenceDiagram
    participant A as Admin
    participant C as Client
    participant P as PM
    participant D as Assigned specialist
    A->>C: Assign PM, activate product agreement, invite owner
    C->>C: Sign in, complete onboarding, create project
    C->>P: Submit scoped request
    P->>C: Clarify request and prepare brief
    C->>P: Approve brief or ask for changes
    P->>D: Allocate request lane and assign internal tasks
    D->>P: Submit task for PM review (Figma link optional)
    P->>D: Return for production changes, or share approved work
    P->>C: Send deliverables for client review
    C->>P: Approve or request changes with note and/or Loom
    P->>D: Assign any revision work
    P->>C: Mark delivery after approval and task closure
```

### 1. Client onboarding, project and request

- The client follows its invitation, chooses a password and signs in. In the overview, the client can save and resume the three onboarding steps: company and contact, goals and priorities, and brand assets and tools. Sending the form records it for PM review. The PM reviews onboarding and follows up on missing information; custom checklist items remain assigned to either the client or studio.
- A PM can save checklist progress while the client is still preparing answers, but cannot complete onboarding until the client submits and the PM saves the reviewed checklist. If staff change answers after review, the PM must save the checklist again before completing onboarding. If a client has an older form open when another session saves answers, the app rejects that stale save and asks the client to copy unsaved changes before reloading.
- The client creates a project and submits a request from `/app/clients/{organizationId}/requests`. The request form checks the agreement, service selection and project. A request can wait in the queue when the agreement's active lanes are full. If no services are configured, the client should contact the PM and a studio admin can update the agreement's service scope.
- Saving a draft does not send it to the PM. The client must use the draft's submit action. The action is unavailable while onboarding is incomplete, the organization or funding pool is paused, or the agreement no longer includes the selected service. The request detail explains the next step. Submission notifies the PM through the app; Slack notification delivery depends on a configured bot/channel mapping.
- Clients may submit a request for review, but they cannot set production statuses, start a lane or assign specialists. A project or request is still subject to the client's role permissions, onboarding status and agreement rules.
- The Worker supplies the next handoff and available action with each request, taking the current approval, member permissions and enabled transitions into account. The client request detail shows who acts next. The overview's **Needs your action** count and request filter use the same result, including information requests and pending brief or deliverable reviews when the viewer can act. The overview also shows submitted-this-month, pending and delivered counts, recent client-visible activity, and the setup checklist. Local checks cover this behavior; production sign-in and role checks remain pending first-admin setup.
- If an otherwise authorized client is blocked because a required transition is disabled, the next-step message assigns the issue to the studio. The current interface does not include a workflow-rule editor. An administrator or authorized operator must inspect `GET /api/admin/orgs/{organizationId}/workflow` and resolve the configuration through the admin API. `PUT` on that endpoint replaces the organization's enabled rule set: it first disables all existing transitions and then applies the supplied list, so sending only one rule can disable the rest. It records an audit event but does not provide a version check; coordinate changes and review the complete set before submitting. Workflow rules do not bypass approval, authorization, lane or version safeguards.

### 2. PM review, brief and lane

- The PM opens **Needs your review** on the overview, checks the brief and scope, and asks the client for missing information when required. This list also includes work returned by a specialist, client revisions, approved briefs ready for queueing, and approved deliveries ready for closure. The client sees client-facing status changes and can resubmit after supplying the information.
- Staff can initiate supported handoffs from the request board with the card's **Move** handle and confirmation. Queueing an approved brief, allocating a lane, sharing reviewed delivery links, returning a revision with instructions, and closing approved work all use the existing Worker actions and checks. The board leaves invalid moves in place. Clients can reorder eligible queue items, while production handoffs remain staff actions.
- The PM prepares the work brief. The client approves the version or asks for changes. Approval is version-checked; an old approval cannot approve a newer brief.
- After approval, the PM queues the request. The PM can prepare and assign internal tasks while it is queued, then allocates an available lane from the active agreement. Queue placement alone does not start production, and a specialist cannot start a task until the request has an active lane. A lane is a concurrent client request allowance, not a staff seat or task limit. A request holds its lane through client review and revisions; delivery releases it.

### 3. PM tasks and specialist assignment

- The PM creates internal specialist tasks or uses a service template and confirms its suggested assignee. Tasks can be prepared while the request is queued, but specialists cannot start work until an active lane is allocated. A request can contain multiple tasks; they do not consume extra request lanes.
- The assignment picker is scoped by server-side authorization. Admins can select any enabled specialist. A PM can select only enabled specialists who share an active studio team with that PM, and only for a client that PM is assigned to. The API and database repeat the check when writing the assignment.
- If a PM has no eligible team roster, the assignment list is empty and new assignments are denied. An admin must add the PM and at least one specialist to an active team. PMs cannot edit the roster themselves.
- Removing a member, disabling a specialist or archiving a team stops future assignments through that team. The admin edit form omits disabled specialists from the saved roster. Existing task assignments remain active so work is not silently orphaned. Transfer or end those assignments separately before disabling a person who must lose access to in-flight tasks.

### Staff hours

- Staff can record time against tasks they can currently access, using a timer or a manual entry. Entries and notes remain internal. The timesheet groups a person's entries by client and UTC Monday-start week; assigned PMs and studio admins review submitted sheets.
- Ending task access hides that task's entry details and prevents edits or deletion. A running timer remains stoppable, with the task name hidden. A week containing an inaccessible entry cannot be submitted until the PM restores access for review. Approval and invoicing remain separate; tracked hours do not change invoices or request lane capacity.

### 4. Specialist production and PM review

- The specialist opens **My assignments**, reviews the production notes and starts work when the parent request is active. The specialist may add a Figma link before submitting; the link is optional.
- Selecting **Submit for PM review** records task status and any submitted link. A blocked task requires a reason. Specialists may submit work without an attached link, but must give the PM enough information to review the work through the task and agreed studio process.
- The PM checks the submission. **Return to production** records private instructions and reopens work. These internal notes are not client feedback. **Share with client** sends the selected deliverable links to client review; those links are frozen in the approval record for that review. The underlying Figma document can still change, so use a version-specific Figma reference when exact review history matters.
- The task's assigned specialist can see feedback relevant to the authorized task. The PM owns task acceptance/closure. The parent request cannot advance to PM review until all active tasks are submitted or done.

### 5. Client review, feedback and closure

- The client sees a deliverable approval in the app after the PM shares it. Client-visible request events and approval records appear in the client's request history. Internal task scope, PM-only return instructions and internal comments are not shown in the client event stream.
- A client with approval permission selects **Approve** or **Request changes**. A revision must include written feedback, a valid Loom share link, or both. The app records the reviewer, decision, note, submitted design links and Loom link on the review record; previous review records remain available as history. Each pending approval accepts one decision, so the client should check the note and Loom link before sending. Submitted feedback cannot be edited or deleted; later reviews create separate records.
- The client can open a Figma link using its own Figma access and can record a walkthrough in Loom. The app stores the Loom URL; it does not host the recording or control sharing permissions in Figma/Loom. Confirm the client can open each external link before sharing it.
- When changes are requested, the PM reviews the recorded feedback, returns the request to production and creates/assigns follow-up work to an eligible specialist. The PM controls internal tasks and may share a new version for another approval. Slack can be used for discussion; the ticket remains the record of approval and revision evidence.
- After all internal tasks are complete and the client approves the final version, the PM marks the request delivered. That closes the client delivery flow and releases the capacity lane. A PDF/email invoice is a separate billing record and does not by itself close a task or prove payment.

## What each party can see

| Record | Client | Assigned specialist | PM | Admin |
| --- | --- | --- | --- | --- |
| Client request, project and client company details | Own organization, subject to member permission | Only authorized context for assigned work | Assigned client | Studio-wide authorized view |
| Internal task scope and private production return note | No | Yes, for assigned task | Yes | Yes, authorized admin view |
| Task status and assigned person | Client-facing summary where shown; cannot edit production status | Own assignment | Assigned client | Studio-wide authorized view |
| Figma links | Only links shared for client review | Submitted/authorized links for assigned work | All links for assigned client | Authorized admin view |
| Client approval, written feedback and Loom link | Own approval history | Visible only through authorized task/request context | Assigned client | Authorized admin view |
| Slack messages | In Slack | In Slack | In Slack | In Slack |

The notification bell shows workspace events; project discussion takes place in Slack. Browser push is opt-in, tied to the current browser session and uses generic device text. Opening a request or permission alert marks it read; invoice alerts link to the invoice and can be marked read from the bell. Slack alerts are optional and require a token and separate internal/client channel mappings. Unfinished onboarding or pending client actions receive an email digest after three days and repeat no sooner than every three days while a matching action remains open. Monthly report and workspace-anniversary email is sent only when an admin selected a recipient per client. The deployed Worker creates in-app alerts and email outbox entries for request submission, information requests, brief and deliverable reviews, client decisions, task assignment/return/blocking, delivery, invoice issue, payment recording and member permission changes. Billing email is rechecked against the active billing contact before sending; permission-change email is rechecked against current workspace-owner or Zellink-admin access. The code is deployed; live email and push delivery remain unverified until providers are configured and authenticated checks run. Scheduled invoice-overdue reminders exist. Payment-failure alerts need a payment provider event, and task-overdue alerts need a task due-date rule. See the [notification matrix](NOTIFICATIONS.md) and [workflow tracker](WORKFLOW_IMPROVEMENT_TRACKER.md#current-production-check). Additional routine status-change emails outside the approved list are undecided. Check **Automation** and the [Cloudflare logs guide](LOGGING_AND_ANALYTICS.md) when delivery or scheduled jobs fail.

## Gaps and operational checks

- Team membership narrows future assignment choices but does not remove an existing assignee from an in-progress task. Offboarding needs an explicit reassignment/end-assignment step.
- Team membership is studio-wide. If Zellink later needs different eligible specialists per client, add an explicit client-to-team rule rather than treating PM assignment as equivalent.
- Product and agreement versions freeze commercial terms, but narrative scope and IP clauses still need signed evidence outside the app. The software does not collect electronic signatures or per-project portfolio consent.
- Figma and Loom links depend on external sharing permissions and can change outside the app. Review the target links as the client before handoff.
- Client owners can update their company identity/details; members with billing permission can update billing fields. Personal name, title and picture are user-level profile settings. Admins can set a client logo and checklist items. The logo is checked for an allowed image extension/type/signature/size and is not malware-scanned. The client checklist combines built-in PM-reviewed onboarding and per-client actions assigned to Client or Zellink. PMs can complete Zellink-owned items but only admins can create/edit/archive them. Team members receive a brief role-specific quick-start tip, not a checklist. See the [client experience audit](CLIENT_EXPERIENCE_AUDIT.md) for remaining component boundaries and the [notification matrix](NOTIFICATIONS.md).
- Request/onboarding attachments are deployed; each record accepts up to 10 files by default, 20 MiB each. R2 remains private and downloads are access-checked. Production health reports uploads enabled; authorized upload/download behavior still needs the controlled smoke check after first-admin bootstrap.
- Email, Slack and notification providers require external setup. An in-app saved record can succeed even when a downstream provider has a delivery problem; inspect the outbox and Automation status before retrying.
- Production demo accounts are intentionally absent. To inspect role-specific interfaces, use local seed/demo access or create authorized production accounts with real email invitations.
- Check [Workflow improvement tracker](WORKFLOW_IMPROVEMENT_TRACKER.md) for local-only work, rollout blockers and verification status before promising a feature to a client.
