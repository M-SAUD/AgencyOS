# Client experience audit

Audit updated: 2026-12-22. Scope: client navigation, onboarding, request review, notification behavior, tenant-specific customization, and component boundaries. Production deployment and authenticated verification status are recorded in the [workflow tracker](WORKFLOW_IMPROVEMENT_TRACKER.md#current-production-check).

## Findings and changes

| Priority | Finding | Effect | Current treatment |
| --- | --- | --- | --- |
| High | The client overview counted only `brief_ready` and `client_review` as work waiting on the client. Requests in `needs_client_info` or `waiting_on_client` were easy to miss. | A client could leave a request stalled without a clear next action. | Implemented: the overview counts information requests for owners or members who can submit, and reviews for owners or members who can approve. The card opens the matching **Needs your action** filter. |
| High | Client request filters used the same internal review labels as the PM queue. Some of those states do not need a client action. | Clients saw PM workflow vocabulary and could mistake studio work for something they needed to do. | Implemented: clients see **All work**, **Needs your action**, **In progress**, and **Queued**. PM/admin filters remain unchanged. |
| Medium | Clicking a notification's **Open request** link did not mark that notice read even though the API supports per-notice read state. | The unread count could stay high after a client followed an alert. | Implemented: opening a request marks its notice read; notices also have a quiet **Mark as read** action. |
| Medium | The client guide previously hid profile-load and progress-save failures. | A client could click Next or Dismiss without knowing progress had not saved. | Implemented: the guide has loading, retry, and visible save/load error states. |
| High | Client logos and per-client report recipients were not configurable. | Client workspace identity and summary emails could not be set up in admin. | Implemented: admins manage the workspace logo (the shared Zellink theme remains) and a per-client monthly report/anniversary recipient. Logo uploads pass extension, type, signature and size checks; they are not malware-scanned. |
| High | The generic guide had no per-client action list; staff had no first-run guide. | Clients could not see their assigned next steps; staff lacked a quick workflow reminder. | Implemented: the built-in onboarding item and admin-authored per-client items can be assigned to Client or Zellink. Staff get a short PM/specialist quick start with no checklist. |
| Medium | Pending client actions and monthly client activity had no email cadence or compact dashboard. | Clients could miss a stalled request and had to inspect each request for an overview. | Implemented: dashboard counts and client-visible activity; one digest for unfinished onboarding or pending client actions every three days; optional monthly report and anniversary emails use the admin-selected client recipient. Live mail delivery remains unverified. |

## What clients can do today

- **Workspace identity:** a client owner can change the organization/company name and its company details. A member with the right permission can edit billing details only. These fields are stored separately from Zellink's studio settings. The company name is not a custom logo or a full client theme.
- **Personal profile:** every user, including clients, can change their display name, title and profile picture. Titles are descriptive and do not alter permissions.
- **Appearance:** the global Zellink purple styling is shared. A logo is managed by Zellink admins, checked for allowed image extension/type/signature/size, and does not change colors, typography or invoice identity. It is not malware-scanned.
- **Work:** clients can see their projects, requests, client-visible progress, review records and their own approvals. The staff task board and internal task instructions remain staff-only. Clients submit requests; PMs create and assign specialist tasks.
- **Communication:** the app has no workspace inbox. Slack is the conversation channel when the organization has a configured Slack link. Decisions and approval evidence stay on the request.

The **Client workspace** picker lets admins and PMs choose the client context they are managing. A client sees it only when they belong to more than one workspace; a specialist does not see it. **Company** appears for client users and admins, not PMs or specialists.

## Client onboarding and minimum path to value

The client invitation takes the user to sign-in and profile setup. The overview checklist always includes **Complete onboarding**; Zellink admins can add account-specific items such as confirming a deposit, supplying a logo or enabling browser alerts. Each custom item belongs to either the Client or Zellink. Client completion is per signed-in member; Studio completion is shared and handled by the PM/admin. The onboarding form still supports saving for later and sending company/contact details, links, goals, brand inputs and working preferences to the PM. The dashboard also shows requests created this month, currently pending requests, completed deliveries and client-visible recent activity.

The shortest useful first session is: verify company/contact details, send the onboarding context, create or open a project, submit one scoped request, then review a brief or deliverable when the PM shares it. Avoid asking the client to configure studio settings, team rosters, billing operations or internal task assignments.

Current friction and gaps:

- Client onboarding uses three resumable steps: company and contact, goals and priorities, and brand assets and tools. Local acceptance checks cover save, resume and PM review. A fresh browser review on a physical phone remains outstanding; authenticated production checks await first-admin setup.
- The built-in onboarding item completes only after PM review. It is an operational gate; it does not replace signed scope or agreement terms.
- Staff receive a short dismissible PM or specialist quick start, not a checklist. Its dismissed state is stored in that browser for the signed-in user.
- Production reports uploads enabled, but files are not malware-scanned. Test supported files, rejection cases and access controls against the deployed Worker before relying on uploads.

## Pending work list, notifications and reminders

The client-facing pending-work list is the **Needs your action** request filter. It contains information requests for owners or members who can submit and brief/deliverable reviews for owners or members who can approve. It is separate from the staff task board, which clients cannot access. Requests without an action for the current client's permissions remain visible under **All work**.

The notification bell lists in-app notices for client-visible request changes and other relevant events. Browser push is optional, tied to the current signed-in browser session, and uses generic device text. Slack is optional and depends on the studio bot and client channel mapping. Unfinished onboarding or a client action waiting at least three days triggers one email digest for each eligible owner/member; another is held for three days, and resolved actions are removed before delivery. Monthly report and workspace-anniversary emails are off until an admin chooses a recipient in that client's Company settings. Request/task, invoice/payment, and member permission-change events write local notifications and email outbox records with recipient reauthorization at send time; this Worker code is in the December 21 release. Live email/push delivery and authenticated production checks remain unverified. Payment-failure events need a payment provider, and overdue task alerts need a task due-date rule.

The onboarding/request reminder and monthly/anniversary emails are implemented. They do not mean every request status sends an email.

## Component structure for maintainability

The component split is present in source. `studio-pages.tsx` is a barrel for separate settings, products, agreements, invoices, automation and other page modules. Role views are in `client-view.tsx`, `pm-view.tsx`, `specialist-view.tsx` and `admin-view.tsx`; request creation and detail UI are in `request-wizard.tsx` and `request-detail.tsx`; client overview and checklist UI are in `client-dashboard.tsx` and `client-checklist-settings.tsx`. Worker routes remain responsible for authorization and workflow decisions.

`App.tsx` is 928 lines, down from roughly 5,700. The approved `useRequestDetailLifecycle` hook owns request-detail loading, refresh/polling, stale-draft handling and cleanup when access is revoked. `studio-pages.tsx` is a 12-line export barrel. App-level session/workspace loading, mutations and route composition remain in `App.tsx`; further extraction should preserve routes and behavior. Any new hook/function requires explicit approval under [AGENTS.md](../AGENTS.md).

## Approved alerts and remaining decisions

Email and browser push are approved for the event groups and audiences in the [notification matrix](NOTIFICATIONS.md). Request/task, invoice/payment-recorded and member permission-change event routing is implemented and deployed with recipient checks at send time. Live provider delivery still needs setup and testing. Payment-failure alerts need a payment provider; task-overdue alerts need a task due-date rule. Additional routine status-change emails outside the approved list have no email decision yet. Whether to group them into a digest and whether delivery failures should alert an admin also remain open.

## Acceptance criteria for follow-up

- A client can find every request requiring their permission in one list, with clear next action, owner and last update.
- Client users do not see internal notes, specialist-only task details or controls they cannot use.
- An alert's link opens the correct request and clears its unread state.
- Onboarding can be resumed, has a visible completion state, and its review owner is clear. Admin-added items show the assigned owner and current state.
- Branded fields cannot change invoice/legal snapshots accidentally, and any theme remains readable with keyboard focus and contrast.
- The PM/specialist quick start is dismissible and does not add a checklist for studio staff.
