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

- The event-to-recipient email rules above are approved but not yet implemented as a single auditable notification policy. The current outbox handles account messages, invoices, reports/reminders and Slack events; it does not cover this complete matrix.
- Browser push infrastructure and preferences exist, but each event must be connected to the same audience rules and verified for multiple active devices, unsubscribed sessions and disabled users.
- Cloudflare Email Service needs a verified sending domain, sender address and a real delivery test. Free sends are limited to verified destination addresses. Sending to normal client addresses needs Workers Paid. Current Paid includes 3,000 outbound messages per account each month, then $0.35 per 1,000.
- Zellink must decide whether failed email deliveries should also generate an in-app admin alert, and whether duplicate status changes should be grouped into a daily digest. Until decided, use one email per distinct event and deduplicate by event ID.
- Configure the email sender and test a PM, client, specialist, billing contact and workspace owner before using real client data.

## Delivery rules to implement

1. Create one notification event from the authoritative database transition, not from a browser click.
2. Resolve recipients using current request assignment, organization membership, billing contact and permissions at send time.
3. Skip disabled users and users who no longer have access. Do not include private/internal task details in client messages.
4. Use one idempotency key per event and recipient so retries do not create a new logical alert.
5. Keep email and browser-push delivery status separate; a push subscription failure must not cancel email.
6. Add preference controls only after default, required billing/security notices and admin policy are decided.

Cloudflare Email Service’s current limits are documented at [Cloudflare Email Service pricing](https://developers.cloudflare.com/email-service/platform/pricing/) and [limits](https://developers.cloudflare.com/email-service/platform/limits/).
