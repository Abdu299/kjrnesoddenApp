# Free-plan fee approvals and notifications

Fee proposals and decisions use Firestore transactions and security rules, with an audit record. No Firebase Cloud Functions or Blaze billing upgrade is required for this code. Firestore Spark and Cloudflare Workers Free have usage limits. The customer or an admin can approve a proposed delivery fee before pickup. Admin approval records the admin UID and queues an order notification for the customer.

Order updates from the updated app write the customer inbox notification in the same Firestore transaction. A scheduled Cloudflare Worker checks pending notifications once a minute, requests the customer's Expo push tokens, and sends a push. Old app versions that write status changes without the notification transaction do not produce the new inbox events. In-app inbox events are retained when phone permission is denied.

## Setup before release

1. Test in a non-production Firebase project first. Deploy the updated rules and collection-group index using the `firebase.json` in this directory (`firebase deploy --only firestore:rules,firestore:indexes`).
2. Configure an IAM service account for the correct Firebase/Google Cloud project with Firestore access and create its JSON key. Treat that key as highly sensitive. Never commit it to GitHub or send it in chat.
3. In `push-worker/wrangler.toml`, set `GOOGLE_PROJECT_ID` to the test project ID. Authenticate Wrangler with the intended Cloudflare account. From `push-worker`, add the *contents* of the JSON key as a secret using `npx wrangler secret put GOOGLE_SERVICE_ACCOUNT_JSON < /path/to/key.json`; keep the key file private. Deploy with `npx wrangler deploy`. For production, repeat with the production project and a separate key.
4. Configure APNs and FCM push credentials in Expo/EAS, create new native builds and grant notification permission. Android remote push requires a development or release build, not Expo Go.
5. Test fee proposal, acceptance, rejection, assignment, every delivery stage, inbox, and push on real devices. Check Cloudflare logs and the Firestore `pushState` field if delivery fails.

The Worker uses Firestore collection-group queries and processes up to 100 notices per run. Cron timing and provider delivery can be delayed; a crash after Expo accepts a message can cause a duplicate when the notice is retried. Expo ticket acceptance does not guarantee device delivery. Invalid-token cleanup and receipt processing are not implemented. The JSON service account key has project access: restrict its IAM permissions, protect the Cloudflare account and revoke/rotate the key if exposed.

## Customer broadcasts

In the admin profile, open **Kundevarsler**, enter a title and message, review the preview, and confirm **Send nå** or **Planlegg**. A scheduled time is entered in the admin device's time zone. The app stores it as an absolute time in Firestore so the admin can close the app after confirming.

Before enabling this feature, deploy the rules and indexes from the app directory. Wait until the Firestore collection-group index on `pushTokens.token` is ready. Deploy the updated `push-worker` to the same Cloudflare Worker with its existing Google service account secret. Wrangler configures two cron triggers. If deploying through the dashboard, update the Worker code and configure both `* * * * *` for order updates and `*/2 * * * *` for broadcasts.

The broadcast runs independently every two minutes. Each run handles up to 100 registered tokens and verifies the account still has the customer role. The admin page displays queue status and accepted and rejected Expo tickets. Allow extra time for larger audiences. Push receipt on the phone depends on Expo and device settings, and a worker interrupted after Expo accepts a batch can retry that batch.
