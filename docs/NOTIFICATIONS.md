# Notification audiences and pending setup

The notification audiences below were confirmed by the Zellink owner. “Yes” means the event should notify the listed role by email. Browser push should use the same recipient rules when enabled. In-app activity remains available where the application currently creates a notification record.

| Event | Recipient | Email | Browser push |
| --- | --- | --- | --- |
| New request submitted | Client’s assigned primary PM | Yes | Yes |
| PM requests missing information | Client request owner / client workspace | Yes | Yes |
| Brief ready for approval | Client request owner / client workspace | Yes | Yes |
| Design shared for review | Client request owner / client workspace | Yes | Yes |
| Client approves or requests changes | Assigned PM and specialists on the request | Yes | Yes |
| Task assigned or returned | Current assigned specialist | Yes | Yes |
| Task blocked or overdue | Client’s assigned primary PM | Yes | Yes |
| Request delivered | Client workspace members allowed to receive work updates | Yes | Yes |
| Invoice issued, payment recorded, payment failed, or overdue | Client billing contact | Yes | Yes |
| Member invitation or permission change | Relevant workspace owner and Zellink admin | Yes | Yes |

## What is still pending

- The deployed Worker writes in-app notifications and idempotent email outbox entries in the same D1 batch as request/task transitions: request submitted, information requested, brief ready, deliverable shared, client decision, task assigned or returned, task blocked, and request delivered. Recipient selection checks current membership, assignment and pending approval; the email sender rechecks access and request version before sending.
- Invoice-issued and payment-recorded alerts are also deployed. Invoice issuance and payment recording append the notification records to the same D1 batch as the financial change. Email goes to the current client billing email; the outbox sender rechecks that address and an active owner or billing manager still exists. In-app alerts go to active owners and billing managers. The inbox API and push scheduler recheck current billing access, so old billing alerts stop appearing or sending after permission is revoked. The request/task and billing changes are deployed; production recipient and provider delivery checks remain pending.
- Member permission changes now add in-app alerts and idempotent email outbox entries in the same D1 batch as the permission update. Recipients follow the approved matrix: the active workspace owner and active Zellink admins. The changed member is not a recipient. The inbox filters by organization access, the email sender rechecks the current owner/admin role, and browser push uses the existing generic alert delivery. This change is deployed; live recipient delivery still needs verification.
- Existing browser push reads unread in-app notifications and sends generic device text. The deployed request/task and billing records feed that path, but configured-device delivery and recipient behavior have not been verified against the live Worker.
- Billing coverage remains partial: scheduled invoice-overdue reminders already exist, but payment-failure events do not exist because payments are recorded manually without a payment provider. Task-overdue alerts also remain undefined because tasks do not currently have due dates.
- Invitation emails use the existing account-mail path. Workspace owner/admin notifications for invitations are not wired. Task-overdue notifications also remain undefined because tasks do not currently have due dates.
- Cloudflare Email Service needs a verified sending domain, sender address and a real delivery test. Free sends are limited to verified destination addresses. Sending to normal client addresses needs Workers Paid. Current Paid includes 3,000 outbound messages per account each month, then $0.35 per 1,000.
- Zellink must decide whether failed email deliveries should also generate an in-app admin alert, and whether duplicate status changes should be grouped into a daily digest. Until decided, use one email per distinct event and deduplicate by event ID.
- Configure the email sender and test a PM, client, specialist, billing contact and workspace owner before using real client data.

## Delivery rules

1. Create each notification from the authoritative database transition, not from a browser click.
2. Resolve recipients using current request assignment, organization membership, billing contact and permissions; recheck access at send time.
3. Skip disabled users and users who no longer have access. Do not include private/internal task details in client messages.
4. Use one idempotency key per event and recipient so retries do not create a new logical alert.
5. Keep email and browser-push delivery independent; a push subscription failure must not cancel email.
6. Add preference controls only after default, required billing/security notices and admin policy are decided.

Cloudflare Email Service’s current limits are documented at [Cloudflare Email Service pricing](https://developers.cloudflare.com/email-service/platform/pricing/) and [limits](https://developers.cloudflare.com/email-service/platform/limits/).
