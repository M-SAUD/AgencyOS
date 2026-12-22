# Zellink Studio user guide

Use the deployed app's real login at https://app.zellinkstudio.com or start locally at http://127.0.0.1:5173 for demo roles. See [First user](FIRST_USER.md) for initial administrator creation, the [end-to-end workflow](WORKFLOW.md) for ownership and review steps, and the [workflow tracker](WORKFLOW_IMPROVEMENT_TRACKER.md#current-production-check) for release status.

## Find your workspace

The sidebar groups work, billing and management. Admins and PMs select the client workspace they manage. A client sees the workspace picker only when they belong to multiple client workspaces; specialists do not see it. The **Company** page is available to clients and admins, not PMs or specialists. URLs preserve navigation and work with refresh/back; a link does not grant access.

| Destination | URL pattern | Purpose / access |
| --- | --- | --- |
| Profile | `/app/profile` | Every signed-in user: display name, title, picture |
| Clients | `/app/clients` | Studio client management |
| Products | `/app/products` | Admin catalog and version publishing |
| Studio settings | `/app/settings` | Admin company/billing identity and operating defaults |
| Automation | `/app/automation` | Admin delivery/integration setup and recovery |
| Templates | `/app/templates` | Admin service/task templates |
| Reports | `/app/reports` | Authorized operational summaries |
| Studio teams | `/app/studio-teams` | Admin-managed PM/specialist rosters; PMs can view teams they lead |
| Client overview | `/app/clients/{organizationId}/overview` | Selected client's summary |
| Requests / studio queue | `/app/clients/{organizationId}/requests` | Requests and review filters |
| Projects | `/app/clients/{organizationId}/projects` | Project context for requests |
| Tasks / assignments | `/app/clients/{organizationId}/tasks` | Internal task board / assigned work |
| Team | `/app/clients/{organizationId}/team` | Authorized membership and staff controls |
| Company | `/app/clients/{organizationId}/company` | Client company and billing details |
| Agreements | `/app/clients/{organizationId}/agreements` | Client funding, dates, pauses and changes |
| Invoices | `/app/clients/{organizationId}/invoices` | Authorized billing records/PDFs |
| Approvals | `/app/clients/{organizationId}/approvals` | Authorized brief/deliverable review |

Replace `{organizationId}` with the real ID from the sidebar's links; do not type the braces literally. Onboarding is part of the client/PM overview and its review dialog, rather than a separate sidebar page. The app also supports `/app/overview` and unscoped workspace paths when a selected client is available. Some destinations are hidden or denied for particular roles.

## Administrator: prepare the studio

The admin welcome flow guides a new studio through **Studio details → Team → Services → First client**. Each step opens the existing settings, staff/team, product, or client form. **Next** and **Back** save the current step for the admin; **Skip for now** returns to the dashboard, where a checklist links to unfinished steps and offers **Continue setup**. Visiting a form does not mark it complete. The checklist derives completion from saved studio identity, an active team with an enabled PM and specialist, a non-archived product whose latest version lists services, and a non-closed client. Existing studios with all four records go directly to the dashboard. The December 21 release includes migration 0036 and this flow; authenticated production checks await first-admin setup.

1. Create the first super admin through the [one-time bootstrap](FIRST_USER.md). Configure email before inviting people.
2. Open **Studio settings**. Fill the legal business name, billing address, invoice identity/payment instructions and business calendar. Set reminder offsets intentionally; an empty list disables reminders.
3. Create PM and specialist accounts through the admin **Team** controls, using real addresses and invitations. Verify the intended recipient can set their password. Titles are descriptive and do not change access rights.
4. Open **Studio teams** and create a named team with one PM lead and its enabled specialists. PMs can view, but cannot manage, their own team rosters. New task assignments by a PM are limited to their active team members; a client PM appointment is still required separately.
   Team creation, editing and archive confirmation are inline on the page, not pop-up modals. A PM only receives teams they lead; the API does not return other PMs' team members. If an admin adds one specialist to multiple teams, each PM may assign that person on clients they manage.
5. Review the [contract pack](../legal/README.md). Complete legal identity/jurisdiction, IP ownership, service boundaries, prices, tax, turnaround and cancellation choices. Obtain signed terms/scope externally; signing and portfolio-consent capture are not implemented in the app.
6. Publish approved **Products**. Add a client and owner through **Clients**, assign a primary PM, and record the setup reason.
7. Have the client complete onboarding/company details. The PM opens **Review onboarding**, checks and saves the review checklist, then selects **Complete onboarding**. An admin can add client-specific checklist items and choose whether the client or studio owns each item. Create a project, then attach its funding agreement. A one-off needs its project before agreement creation.
8. Configure separate client/internal Slack channels in Automation. Verify mail and Slack with authorized test data. Uploads use the approved no-scanner policy: extension/type/signature/size/count checks, private R2 storage, and a visible malware_scan_skipped flag. The matching Worker is deployed; complete the authorized upload/download smoke check after first-admin bootstrap.

Do not publish demo/unknown prices as real offers. An empty studio in production is expected: local demo records are never copied into the live database.

## Products, agreements and scope

In **Products**, choose recurring base, add-on or standalone one-off. Define currency, price, billing interval, tax rate, services, request lanes, turnaround and duration. Publishing creates an immutable version. Existing agreements keep their accepted snapshot when you publish a newer version.

Foundation/Growth/Scale are confirmed as **1/2/3 concurrent request lanes**. A lane is an active client request, not an employee or guaranteed output count. Their exact service menus, prices and deliverable boundaries still require approval. Complete a separate [scope schedule](../legal/PRODUCT_SCOPES.md) for every offer/version. Detailed IP rights, source-file handoff and revision boundaries need the signed scope; the software does not enforce every narrative clause.

Use **Agreements** to select the published version and client-specific dates/renewal. Admin review/activation or explicit scheduled approval is required. Only one base recurring agreement can be live for a client. Add-ons attach to that base. One-off agreements attach to a project and do not require a subscription.

- Annual prices represent the full annual amount; billing interval and contract duration are separate.
- Extra-lane add-ons bill monthly. Price may be fixed or a percentage of the accepted base monthly equivalent; the existing default percentage is 25. Review the calculated snapshot before accepting.
- One-off milestone amounts must balance to the pre-tax project total. Choose acceptance/delivery/manual readiness and whether payment is required before production. Issuing an invoice does not satisfy a payment gate.
- Lowering capacity preserves active work and blocks new starts until capacity permits. Pauses require an explicit continue/stop-billing choice and resume date; existing issued invoices remain recorded obligations.
- Scope/price changes use approved change orders. Immediate increases require the issued adjustment invoice reference; reductions require a recorded credit. Review cancellation settlement and remaining invoices explicitly.

Current money inputs assume two decimal minor units. The app records chosen tax treatment; it does not determine your tax obligations. Detailed rules and edge cases are in the [operating guide](../OPERATING_GUIDE.md).

## Client: your first request

1. Open your private invitation, set your password and sign in. Open **My profile** to set a display name, title and picture; photos require enabled uploads and pass image validation.
2. Complete **Onboarding** in three steps: **Company and contact**, **Goals and priorities**, and **Brand assets and tools**. Save and continue to store your progress, or choose **Save for later** and return on another visit. Send the final step to your PM; the overview confirms the handoff. You can review the submitted details, and your PM can help if they need changing. Do not paste passwords or tokens in these fields. Follow the team's approved secure credential-sharing process.
3. Check **Company**, your project and active agreement with the PM. Ask the PM about missing scope or funding before submitting work.
4. In **Requests**, select **New request**. Complete the steps for project, service, agreement, brief and review. Add links to any reference material.
5. Review the PM's brief and explicitly approve or request changes. Follow review notifications and provide consolidated feedback.
6. Open the Figma delivery when one is attached. To share a walkthrough, record your review in Loom and paste its share link into **Loom recording link**. Add written feedback if useful. A revision request needs written feedback, a Loom link, or both. The request ticket retains the feedback and decision for each review. Give the studio access to the recording in Loom.

**Proofing** is the client review of a PM-shared brief or deliverable. A client with approval permission enters written feedback and, for a deliverable, may include a Loom link before choosing **Approve** or **Request a revision**. Each approval accepts one decision; after submission, the decision, note and Loom link stay in request history and cannot be edited or deleted. Check them before sending. A later review creates a separate history record.

The request detail shows its current status and who acts next. When your account has permission, use its available action to submit information or review the current brief or delivery. The client overview shows requests waiting for your review or information. **Needs your action** opens the same filtered request list; it includes reviews for owners or members with approval permission and information requests for owners or members with submit permission. The request board shows client-facing progress and queue status, not the staff task board or private production notes. The overview also shows requests created this month, current pending requests, completed deliveries and recent client-visible history.

If another session saves different onboarding answers while your form is open, your save is stopped to protect the newer draft. Copy your unsaved changes before reloading, then add them to the latest version. After submission, contact your PM to change the answers.

The setup checklist includes **Complete onboarding** and any custom items an admin added to your workspace. A Client-owned item is marked complete by each signed-in client member separately. A Zellink-owned item is completed by the PM/admin and is shared across client users. Checklist items do not replace agreement rules or the onboarding request gate.

## Client workspace identity and alerts

An authorized client owner can update the company name and company details in **Company**. A client member with billing permission can update billing-only details. Your own display name, title and picture live in **My profile**. Zellink admins can add a workspace logo from the selected client's admin view. The upload is checked for an allowed extension, MIME type, file signature and size; it is not malware-scanned. Client users cannot change the logo or theme. The workspace keeps Zellink's shared purple theme. Changing the company name does not edit Zellink's studio identity or previously issued invoice snapshots.

The notification bell contains in-app client-visible updates. Opening a linked request marks that notice read; you can also mark a notice read directly. Browser push is optional and tied to the current browser session; device alerts use generic text. Slack handles discussion; the app has no workspace inbox. Unfinished onboarding or eligible client actions waiting at least three days generate an email digest, with one repeat no sooner than three days later while an action remains unresolved. Zellink admins can set a separate per-client email address for the previous-month request summary and workspace-creation anniversary email. Leave the address blank to disable both. Invoice-issued email and unpaid-invoice reminders use the client billing email. Request/task, invoice-issued, payment-recorded and member-permission alerts are deployed with send-time access checks. Production email and push delivery still need verification; provider setup and first-admin bootstrap remain pending. Payment-failure alerts need a payment provider, and task-overdue alerts need a due-date rule. See the [notification matrix](NOTIFICATIONS.md) and [workflow tracker](WORKFLOW_IMPROVEMENT_TRACKER.md#current-production-check).

## Account data and deletion

**My profile → Account data** downloads your profile, client memberships and deletion request history as JSON. A client owner or studio admin can use **Company → Download workspace data** to export projects, requests, approvals, agreement terms and issued or void invoices for the selected client. This download excludes internal tasks, audit logs, authentication data and external Figma file contents. Request additional records through the studio.

**Request account data deletion** creates a case you can track here. A studio admin opens **Automation → Account data requests**, selects **Start review**, and verifies account ownership through the approved contact process. Fill in the **Private review checklist** for Zellink account data and files, backups, and external services. For each system, record whether required work is complete, records are retained under studio policy, or no relevant data was found. Save progress while any steps remain. Keep identity documents, passwords and access tokens out of the notes.

After verifying ownership, handling each system under Zellink's retention procedure, and saving the checklist, choose **Completed**. Explain the work performed and any retained data in the outcome visible to the requester. Use **Declined** with a clear reason when the request cannot be fulfilled. Private notes and checklist entries are visible only to studio admins and are excluded from the requester's export.

The review queue records the decision. An admin's status update does not erase data or revoke access. Use the existing account controls when a separately approved access change is part of the outcome.

## PM: turn a request into assigned work

Open **Tasks → Progress** for completion by request. Each task shows its current stage and active assignees. **Kanban** shows the same assignees alongside the existing status controls. PMs see work for their assigned clients. Studio admins see work across clients.

Clients first select a project, then choose services from the selected agreement's published terms and applicable active add-ons. A project-scoped add-on contributes services only to its project. When the agreement has no configured services, the new request form asks the client to contact a studio admin. Publish the intended service list and assign or update the client agreement through the commercial workflow. Editing a catalog product alone does not change an existing agreement snapshot. If the included service is removed before draft submission or lane allocation, review the funding and service selection with the PM and studio admin.

Figma handoff and optional designer links are deployed. See the [improvement tracker](WORKFLOW_IMPROVEMENT_TRACKER.md) for device/provider checks that still need to be completed.

Review onboarding and eligibility, prepare the brief and obtain client approval. Queue the request, prepare/assign specialist tasks, then allocate an available lane from its funding agreement. A queued request is not yet active production; specialists cannot start until a lane is allocated.

On the request board, use a card's **Move** handle to drag an eligible request between columns, then confirm the action. You can also focus the handle and use Space and the arrow keys. Queue an approved brief, start queued work, share work in internal review, return a client revision with instructions, or close an approved request. The Worker checks permissions, approval, lane availability and the current version. If another user changed the request, refresh before trying again. Other moves require the actions in the request details. Clients can reorder eligible queued requests but cannot move production work between stages.

Create specialist tasks, or review a service template's task suggestions. Confirm the assigned specialist for each task; assignments are not automatically inferred from job titles. The specialist sees their authorized assignments/context. A request can contain multiple tasks without consuming extra request lanes.

Track blockers and submissions on the task board. Every active task must be submitted or done before the parent enters PM review. When Figma links are attached, open them and verify client access before selecting **Share with client**. For internal or client revisions, use **Return to production** and add instructions. The app freezes the URL set sent for each approval, including reviews that have no attached design link. Figma content can still change at the same URL, so use a version-specific reference where the review must preserve the exact design. Once internal tasks are done and the client approves, select **Mark delivered** to release the request lane. Client review and information delays pause the turnaround clock while retaining the lane.

Use the brief, task submission, sharing, and approval controls to advance review. These actions record the evidence for each step, including under custom workflow settings. Returning a request to production saves the revision instructions and reopens its submitted or completed tasks together.

## Specialist: complete assigned work

Open **My assignments** or **Tasks**, inspect production notes and start work when the parent request has an active lane. Select **Submit for PM review** and add a Figma link when useful. For client feedback and Loom recordings, open the request from the task card. Record a reason when blocked. Discuss the work in Slack and record its approval in the app.

Task status changes are checked on the server against assignment/role. Studio admins can perform authorized overrides with a reason; client users cannot change task production status.

On first visit, PMs and specialists see a short role-specific quick-start guide. It can be dismissed and does not add checklist tasks for studio staff.

## Billing: draft, issue, record payment

Generate due drafts from **Agreements/Invoices** or scheduled automation. Recurring drafts are deduplicated by agreement/period. Review amounts, taxes, client billing identity, issuer details, due date and payment instructions before issuing. Issued invoices preserve their lines and company details; the app can email a PDF after email setup.

Record offline payments with a real reference after verifying receipt. Partial payments are supported; overpayments are rejected. Credits reduce unpaid balances. Void eligible unpaid invoices and issue a corrected replacement rather than rewriting issued history. Refunds/bank/card collection happen outside this app and require reconciliation. A PDF or "issued" label is not proof of payment.

The invoice PDF uses a fixed layout. **Studio settings** controls issuer details and payment instructions. The **Templates** page manages service briefs and task suggestions. Invitation, recovery, invoice and reminder email copy is built into the Worker.

Default reminder offsets are three days before and three/seven days after due. Paid, fully credited and void invoices must not receive balance reminders. Check the outbox before retrying a suspected failed send: email can be delivered more than once across a provider/database failure boundary.

## Profile, company and permissions

**Profile** edits your display name, title and picture. Avatar replacements stay private and must scan clean; the old photo remains on failure. Changing a title does not change a role.

Use **Profile → Change password** with your current and new passwords. **Forgot password** on the login screen sends a single-use reset link after email delivery is configured. An authorized admin can also use **Team → Reset password** to issue a temporary password, revoke existing sessions and require the user to choose a new password at sign-in. That admin flow does not require email delivery.

**Studio settings** controls Zellink's company/invoice identity. The selected client's **Company** page controls that client's details. Issued invoices retain their identity snapshot after later company edits.

| Role | Typical scope |
| --- | --- |
| Super admin / Admin | Studio settings, clients/staff, catalog, agreements, invoices, integration recovery |
| PM | Assigned clients, onboarding, briefs, lanes, task assignment and delivery review |
| Specialist | Assigned tasks and authorized request context |
| Client owner | Own organization, requests/approvals, membership and billing |
| Client member | Own organization with separately granted submit/approve/manage-members/billing permissions |

Roles are fixed in this release. Owners/admins adjust client member permissions in **Team**; PM/client/task assignments constrain staff access. There is no arbitrary custom-role builder. See the operating guide before promising a different permission model.

## Staff two-step verification

Admins and super admins control availability in **Studio settings → Staff two-step verification**. It starts enabled, and staff choose whether to enroll in **My profile → Two-step verification**. Client sign-in uses its existing flow. Changing the setting requires your current admin password. Turning it off pauses new enrollment and sign-in code prompts. Turning it back on restores saved enrollments and signs enrolled staff out so they can verify again.

## Automation and trouble recovery

Open the notification bell and choose **Enable browser notifications**. Then choose **Send test notification** and check this device for a Zellink Studio alert. The workspace also refreshes while open, even if browser notifications are disabled. Request notices are created for client-visible workflow events. Three-day email digests for onboarding or pending client actions are separate from invoice reminder offsets under Studio settings.

Production cron runs every minute. It processes scheduled commercial transitions, draft generation, reminders and deliveries; scanning health is checked periodically when uploads are enabled. Business records can save even while a provider is unavailable. **Automation** shows readiness/failures and retry controls; correct the underlying configuration first.

| Symptom | Check |
| --- | --- |
| No demo buttons in production | Expected; use a real account |
| New request/start blocked | Onboarding, service eligibility, active/scheduled agreement, pause, payment gate and lane availability |
| Task cannot start | Assignment and active parent request lane |
| Parent has not entered PM review | Other unfinished/unsubmitted active tasks |
| A historical file is unavailable | Ask your PM to check access and its scan status. Share current design work through the Figma review flow. |
| Mail/Slack not delivered | Provider configuration, channel mapping, outbox attempts; local delivery is a preview |
| Automation idle locally | Run pending automation as an admin; local cron is not automatic |
| Existing client terms did not change | Expected snapshot behavior; use an approved change order |

Before showing client work publicly, obtain the separate [portfolio consent](../legal/PORTFOLIO_CONSENT.md) for the exact assets/channels and check embargo/confidentiality. There is no automatic portfolio publishing or in-app consent registry. Keep signed evidence externally until that functionality exists.


## Log staff hours and review timesheets

From **Tasks**, open a task and choose **Track time**, or open **Hours** and choose a task. Start a timer for live work or enter the work date, minutes and an optional note. Timers run on the server and continue after you leave the page. Stop a timer before submitting its week. Each staff member can have one timer running.

Hours are grouped by client and week. Weeks start on Monday in UTC. Check the selected week, edit or remove any incorrect entries, then submit the client's hours. The assigned PM or a studio admin can review the line items, approve the sheet, or return it with a note. Return unlocks the entries so the author can correct and resubmit them. Submitted and approved hours are locked. Reviewers cannot approve their own sheets. Hours remain internal and do not change invoices or agreement capacity. Staff can see and edit entries only while they still have access to the linked task. If that access ends during a timer, the task name is hidden but the timer can still be stopped. A week containing an inaccessible entry cannot be submitted; ask the PM to restore task access to review the full week.

## Role responsibilities and workspace navigation

| Role | Daily workspace | Project access |
| --- | --- | --- |
| Client | Overview, onboarding, requests and approvals. Owners or authorized members also manage company, team and billing. | Owners and members with submit access can create projects after onboarding, subject to workspace status. |
| Project manager | Assigned client requests, briefs, queue and lane allocation, tasks, approvals and hours. | Can create projects for assigned clients. |
| Specialist | Assigned tasks, production context, status updates and hours. | Opens the parent request for authorized work context. |
| Studio admin | Studio overview, client directory, client controls, products, agreements, team access and hours review. | Can create projects inside client workspaces. |
| Super admin | Studio admin work and privileged account operations. | Same project access as a studio admin. |

To configure a client's service menu, a studio admin opens **Clients → select client → Agreements → Change terms**, updates **Eligible services**, and sends the change for client billing approval. For a new agreement, publish the service list in **Products** before creating the agreement. Product edits do not rewrite accepted agreements. A full lane count queues eligible work.

For a profile image, open **My profile**, choose a PNG, JPEG or WebP up to 5 MB under **Profile photo**, then select **Upload photo**.
