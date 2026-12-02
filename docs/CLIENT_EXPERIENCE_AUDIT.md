# Client experience audit

Audit date: 2026-12-01. Scope: client navigation, onboarding, request review, notification behavior, tenant-specific customization, and component boundaries. This describes the local source, not a production release.

## Findings and changes

| Priority | Finding | Effect | Current treatment |
| --- | --- | --- | --- |
| High | The client overview counted only `brief_ready` and `client_review` as work waiting on the client. Requests in `needs_client_info` or `waiting_on_client` were easy to miss. | A client could leave a request stalled without a clear next action. | Fixed locally: the overview now counts information requests for owners or members who can submit, and reviews for owners or members who can approve. The card opens a matching **Needs your action** filter. |
| High | Client request filters used the same internal review labels as the PM queue. Some of those states do not need a client action. | Clients saw PM workflow vocabulary and could mistake studio work for something they needed to do. | Fixed locally: clients now see **All work**, **Needs your action**, **In progress**, and **Queued**. PM/admin filters remain unchanged. |
| Medium | Clicking a notification's **Open request** link did not mark that notice read even though the API supports per-notice read state. | The unread count could stay high after a client followed an alert. | Fixed locally: opening a request marks its notice read; notices also have a quiet **Mark as read** action. |
| Medium | The client guide previously hid profile-load and progress-save failures. | A client could click Next or Dismiss without knowing progress had not saved. | Fixed locally: the guide has loading, retry, and visible save/load error states. |
| High | Client logos and per-client report recipients were not configurable. | Client workspace identity and summary emails could not be set up in admin. | Implemented locally: admin-managed logo (shared Zellink theme remains) and an admin-only monthly report/anniversary recipient. Logo uploads are accepted without malware scanning after extension, type, signature and size checks. |
| High | The generic guide had no per-client action list; staff had no first-run guide. | Clients could not see their assigned next steps; staff lacked a quick workflow reminder. | Implemented locally: built-in onboarding item plus admin-authored per-client items, each assigned to Client or Zellink. Staff get a short PM/specialist quick start with no checklist. |
| Medium | Pending client actions and monthly client activity had no email cadence or compact dashboard. | Clients could miss a stalled request and had to inspect each request for an overview. | Implemented locally: dashboard counts and client-visible activity; one digest for unfinished onboarding or pending client actions every three days; optional monthly report and anniversary emails use the admin-selected client recipient. |

## What clients can do today

- **Workspace identity:** a client owner can change the organization/company name and its company details. A member with the right permission can edit billing details only. These fields are stored separately from Zellink's studio settings. The company name is not a custom logo or a full client theme.
- **Personal profile:** every user, including clients, can change their display name, title and profile picture. Titles are descriptive and do not alter permissions.
- **Appearance:** the global Zellink purple styling is shared. A logo is managed by Zellink admins, checked for allowed image extension/type/signature/size, and does not change colors, typography or invoice identity. It is not malware-scanned.
- **Work:** clients can see their projects, requests, client-visible progress, review records and their own approvals. The staff task board and internal task instructions remain staff-only. Clients submit requests; PMs create and assign specialist tasks.
- **Communication:** the app has no workspace inbox. Slack is the conversation channel when the organization has a configured Slack link. Decisions and approval evidence stay on the request.

## Client onboarding and minimum path to value

The client invitation takes the user to sign-in and profile setup. The overview checklist always includes **Complete onboarding**; Zellink admins can add account-specific items such as confirming a deposit, supplying a logo or enabling browser alerts. Each custom item belongs to either the Client or Zellink. Client completion is per signed-in member; Studio completion is shared and handled by the PM/admin. The onboarding form still supports saving for later and sending company/contact details, links, goals, brand inputs and working preferences to the PM. The dashboard also shows requests created this month, currently pending requests, completed deliveries and client-visible recent activity.

The shortest useful first session is: verify company/contact details, send the onboarding context, create or open a project, submit one scoped request, then review a brief or deliverable when the PM shares it. Avoid asking the client to configure studio settings, team rosters, billing operations or internal task assignments.

Current friction and gaps:

- The onboarding form places all six topics on one page. It can feel long on a phone even though the client can save without submitting.
- The built-in onboarding item completes only after PM review. It is an operational gate; it does not replace signed scope or agreement terms.
- Staff receive a short dismissible PM or specialist quick start, not a checklist. Its dismissed state is stored in that browser for the signed-in user.
- The production version recorded in the deployment notes predates direct upload support. Local uploads do not have antivirus scanning; accepted objects are clearly flagged. Test them with trusted files and verify access controls after the pending migration/deploy.

## Pending work list, notifications and reminders

The client-facing pending-work list is the **Needs your action** request filter. It contains information requests for owners or members who can submit and brief/deliverable reviews for owners or members who can approve. It is separate from the staff task board, which clients cannot access. Requests without an action for the current client's permissions remain visible under **All work**.

The notification bell lists in-app notices for client-visible request changes and other relevant events. Browser push is optional, tied to the current signed-in browser session, and uses generic device text. Slack is optional and depends on the studio bot and client channel mapping. Unfinished onboarding or a client action waiting at least three days triggers one email digest for each eligible owner/member; another is held for three days, and resolved actions are removed before delivery. Monthly report and workspace-anniversary emails are off until an admin chooses a recipient in that client's Company settings. The owner has now approved the ten event audiences in [NOTIFICATIONS.md](NOTIFICATIONS.md); event-to-email/browser-push wiring and real delivery tests remain pending.

The onboarding/request reminder and monthly/anniversary emails are implemented. They do not mean every request status sends an email.

## Component structure for maintainability

The client flow currently lives across the large [application shell](../src/App.tsx), shared [studio pages](../src/components/studio-pages.tsx), [request wizard](../src/components/request-wizard.tsx), [notification panel](../src/components/workspace-notifications.tsx), and [worker onboarding routes](../worker/onboarding.ts). `App.tsx` and `studio-pages.tsx` contain unrelated role-specific screens, which makes client-only changes harder to review.

The client dashboard and checklist are in [client-dashboard.tsx](../src/components/client-dashboard.tsx), checklist administration in [client-checklist-settings.tsx](../src/components/client-checklist-settings.tsx), and admin logo settings in [client-logo-settings.tsx](../src/components/client-logo-settings.tsx). The remaining safe decomposition should keep role and domain boundaries explicit:

1. `components/client/client-overview.tsx`: overview composition, next-action card, active work, queue summary and PM contact. Keep counts derived from permission-filtered client requests.
2. `components/client/client-onboarding.tsx`: company-context form, file list, progress display and PM review summary. Keep answers, uploads and PM checklist as separate child components.
3. `components/client/client-requests-page.tsx`: client-only action filters, request board, request creation entry and review entry. Keep status mutations behind explicit approval/revision actions.
4. `components/client/client-projects-page.tsx`: project cards and empty state.
5. `components/client/client-workspace-navigation.tsx`: client-only navigation and account/billing visibility. Continue to enforce permissions in the Worker; hiding a link is not authorization.
6. `components/client/client-notification-settings.tsx`: after the approved email/push event rules are wired and the remaining preference and digest behavior is decided. Keep notification delivery logic in worker modules.

Extract one page at a time and preserve the existing API contracts. Do not duplicate request permission rules in a new client component; use a shared typed view model and keep server checks authoritative.

## Approved alerts and remaining decisions

Email and browser push are approved for all ten events and audiences in the [notification matrix](NOTIFICATIONS.md): new request; missing information; brief approval; design review; client decision; task assigned/returned; task blocked/overdue; request delivered; invoice/payment events; and invitation/permission changes. The event routing, email sender setup and live delivery checks are still pending. Additional routine status changes outside this approved list have no email decision yet. Whether to group them into a digest and whether delivery failures should alert an admin also remain open.

## Acceptance criteria for follow-up

- A client can find every request requiring their permission in one list, with clear next action, owner and last update.
- Client users do not see internal notes, specialist-only task details or controls they cannot use.
- An alert's link opens the correct request and clears its unread state.
- Onboarding can be resumed, has a visible completion state, and its review owner is clear. Admin-added items show the assigned owner and current state.
- Branded fields cannot change invoice/legal snapshots accidentally, and any theme remains readable with keyboard focus and contrast.
- The PM/specialist quick start is dismissible and does not add a checklist for studio staff.
