# Zellink checklist and Brevo setup

When Brevo is configured, the Worker sends each requested PDF link through Brevo, records each request and its delivery status in AgencyOS D1, and adds a person to the shared marketing list only after double opt-in. The resource form is separate from the general enquiry form.
## Current production status, December 22, 2026

- Worker version 9e6bc064-69d8-4f41-85be-04fe4a5ab55e is deployed. Migrations 0034–0037 were applied after a private D1 export; Wrangler reports none pending.
- GET /api/marketing/config returns 200 when called with the configured https://zellinkstudio.com origin. It probes the published catalog and reports resourceCatalogReady=false, deliveryReady=false and marketingSignupReady=false.
- The deployed Worker has no BREVO_API_KEY or BREVO_WEBHOOK_SECRET, and no Brevo sender/list values are configured. Do not enter secret values in chat, shell arguments, Pages CMS, or Git.
- The local `ZellinkSite` checkout passed `npm run check` (110 files, zero diagnostics) and `npx astro build` (47 static pages), including `/resources/catalog.json`, `/resources/email-updates/` and four resource landing pages. However, `HEAD` and `origin/main` are both `80ba833` from December 3; the new route sources and PDF assets remain untracked locally and are absent from GitHub `main`.
- The current Cloudflare account has no Zellink Pages project, while `https://zellinkstudio.com/` currently serves an Astro home page through Cloudflare. The production `/resources/catalog.json`, `/email-updates/`, `/marketing-toolkit/`, and `/resources/email-updates/` paths return 404. DNS and response headers do not identify which account or deployment serves the home page. Review the existing local site changes, identify the serving deployment/account, then publish and verify the intended resource routes without creating a duplicate site. `/marketing-toolkit/` is also absent from the current local build.
- No controlled address, confirmation, Brevo list sync, unsubscribe webhook or email delivery has been tested in production. The private admin leads screen also needs first-admin bootstrap before it can be checked while signed in.


## Prepare Brevo

1. Authenticate `zellinkstudio.com` as a sending domain in Brevo. Add the records Brevo shows for the domain in Cloudflare DNS. Set Brevo DKIM CNAMEs to **DNS only** and preserve the existing mailbox routing records.
2. Add and verify the sender address that should deliver the checklist (for example, `hello@zellinkstudio.com`). Confirm transactional sending is active.
3. Create a marketing contact list called **SaaS Website Launch Checklist** and note its numeric list ID from the list details.
4. Create a Brevo API key for the server integration. Keep it in a password manager until it is entered as a Worker secret. Never put it in Pages CMS, site code, Git, or a `PUBLIC_` variable.
5. Create an automation triggered by **contact added to the checklist list**. This happens only after the person confirms the double opt-in email. A useful starting sequence is:
   - Immediately: welcome them and suggest one actionable checklist section to use first.
   - After 2 days: share a short lesson on one common SaaS website conversion issue.
   - After 4 more days: ask which area they want to improve and offer a relevant next step.
6. Use Brevo marketing emails for the nurture sequence so the standard unsubscribe link is included. Keep frequency modest and stop the sequence when the contact unsubscribes.
7. Create a **Marketing** webhook for the `unsubscribed` event. Set its URL to `https://app.zellinkstudio.com/api/marketing/brevo-webhook` and configure Bearer authentication with the same secret that will be stored as `BREVO_WEBHOOK_SECRET` on the Worker.

## Prepare Cloudflare and the Worker

Migrations 0034-0037 were applied on December 21 after a private export. Verify the remote migration list before following these steps; do not reapply completed migrations. Any future schema changes still require a reviewed backup and release sequence.

From the AgencyOS repository root:

1. Confirm `MARKETING_SITE_ORIGIN` is exactly `https://zellinkstudio.com`. The site's canonical origin is `https://zellinkstudio.com` (without `www`).
2. Update the existing Cloudflare Turnstile widget so its allowed hostnames include both `zellinkstudio.com` and `app.zellinkstudio.com`. Keep its secret key in the Worker secret store.
3. Set the public Worker variables in `wrangler.core.jsonc` or the Cloudflare Worker settings:
   - `BREVO_MARKETING_LIST_ID`: the numeric Brevo list ID.
   - `BREVO_SENDER_EMAIL`: the verified sender address.
   - `BREVO_SENDER_NAME`: a sender label such as `Zellink Studio`.
4. Add the API key and webhook credential as Worker secrets. Run each command and paste the value only at the Wrangler prompt:

   ```powershell
   npx wrangler secret put BREVO_API_KEY --config wrangler.core.jsonc
   npx wrangler secret put BREVO_WEBHOOK_SECRET --config wrangler.core.jsonc
   ```

   If the Turnstile secret is not already present in the deployed Worker, set `TURNSTILE_SECRET` the same way. Do not paste secret values into shell commands, screenshots, commit history, or chat.

5. The current Worker code and migrations are already deployed. After configuration is complete, verify the public config endpoint with the correct Origin. Deploy a matching Worker only if its code or configuration changes, using the production release procedure.
6. Rebuild and deploy the marketing site so its CSP permits connections to `https://app.zellinkstudio.com` and Turnstile. The Pages CMS copy and article selection take effect on the next site build.

## Verify the flow with one controlled address

1. Use an inbox you control and request the checklist without selecting the marketing checkbox. Confirm the delivery arrives and the AgencyOS **Marketing leads** screen shows `download only`.
2. Repeat with the optional marketing checkbox selected. Confirm the checklist email arrives and a separate subscription-confirmation email arrives. The contact should not enter the Brevo marketing list yet.
3. Open the confirmation link and check that it shows a confirmation button without adding the contact to Brevo. Press the button and verify that the contact appears in the selected list, the AgencyOS status becomes `subscribed`, and the automation begins.
4. Unsubscribe that controlled address from a Brevo marketing email. Verify the webhook changes the AgencyOS status to `unsubscribed`.
5. Submit an invalid address, complete no security check, and submit repeatedly to confirm validation, challenge, and rate-limit messages.
6. Test the enquiry form separately. It still uses the existing email fallback and is not wired to this lead-magnet integration.

Create a **Lead magnets** entry in Pages CMS for each new resource. Upload the file under **Downloadable resources** and select it in the entry. Set the resource name, delivery subject, page copy, and placements. Use a stable lowercase filename because it sets the page URL. Enable the entry and deploy the site. The Worker resolves the resource identifier against the published `/resources/catalog.json` and sends the PDF link from that catalog.

Migrations 0034 and 0035 are already applied, and the compatible Worker is deployed. After Brevo and Pages setup, test two different resources with one controlled address and verify that the emails link to their respective PDFs and AgencyOS shows two request rows. The marketing list and consent remain shared across resources.

## Current integration endpoints

- Public configuration: `GET /api/marketing/config`
- Checklist request: `POST /api/marketing/leads`
- Double opt-in: `GET /api/marketing/confirm?token=...` displays the confirmation page. Its button submits `POST /api/marketing/confirm` with the token in the form body.
- Brevo unsubscribe webhook: `POST /api/marketing/brevo-webhook`
- Admin lead list: `GET /api/admin/marketing/leads` (admin or super-admin session required)

The public signup request does not use portal cookies. Confirmation tokens are stored hashed and expire after two days. The public site never receives the Brevo API key or portal data.
