# Tripnest

Tripnest is a group trip planner. The [architecture](docs/architecture.md) describes the first release and the [PRD](docs/prd.md) defines the product scope.

The Android development app lives in [apps/mobile](apps/mobile/README.md) and uses this app’s API and Firebase project.

## Local development

Use Node.js 22 or later as required by the Firebase Admin SDK. The MongoDB driver requires Node.js 20.19 or later.

```sh
npm ci
npm run dev
```

Open `http://localhost:3000`. Run `npm run typecheck` and `npm run build` to verify changes.

The scaffold includes a TypeScript App Router, the Node.js runtime, a public starter page, and a server-only MongoDB connection that is created on first use. For database-backed development, copy `.env.example` to `.env.local` and set the Atlas URI.

## Google and email-link sign-in

1. In the [Firebase console](https://console.firebase.google.com/), create a development project, register a web app, and enable Google under Authentication → Sign-in method. Enable the Email/Password provider and its Email link (passwordless sign-in) option for email links.
2. Add `localhost` to Authentication → Settings → Authorized domains for local testing. Add the deployed hostname to the corresponding project's authorized domains when deploying.
3. Copy `.env.example` to `.env.local` and fill in the four `NEXT_PUBLIC_FIREBASE_*` values from the web app configuration. Set `TRIPNEST_ORIGIN` to the exact browser origin, with no trailing slash.
4. Configure Firebase Admin Application Default Credentials or set both `FIREBASE_ADMIN_CLIENT_EMAIL` and `FIREBASE_ADMIN_PRIVATE_KEY` from the project's service account. Keep these credentials server-side and out of version control.
5. Restart Next.js, select **Sign in** on the home page, and try **Continue with Google**. For email, request a link, open the message, and confirm the same email address on the sign-in page. Both flows should open **My Trips**. After signing out, opening **My Trips** should redirect to **Sign in**.

Use HTTPS for deployed environments. The session cookie is always Secure and works on localhost in browsers that support the localhost exception.

## Trip creation

Set `MONGODB_URI` in `.env.local` to a transaction-capable Atlas cluster and use a database user with read/write access to `MONGODB_DATABASE` (defaults to `tripnest`). Set `TRIPNEST_INVITE_KEY` to a stable base64-encoded 32-byte secret. Generate it once per environment with `openssl rand -base64 32`. Restart Next.js after updating local configuration.

Sign in, open **Plan a trip**, and submit the form. The trip should appear in **My Trips** with the Organizer role.

Organizers can copy the active invite from Trip Overview. A signed-in recipient can join from that link and open the trip as a Traveler.

Invite rotation and email delivery, planning, expenses and PDF reports, R2 photo handling, and Resend invitations remain to be implemented.

### Email invitations

To enable **Invite by email** in the People tab, set the server-only `RESEND_API_KEY` and `TRIPNEST_INVITE_FROM` in `.env.local` or the deployment environment. Use a sender address on a domain verified in Resend. Set `TRIPNEST_ORIGIN` to the deployed app’s browser origin for links recipients can open from their own devices. Organizers can still copy and share invite links when email is unavailable.

### Trip photos

Set `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, and `R2_BUCKET` in `.env.local` or the deployment environment. Keep the R2 bucket private and scope the credentials to that bucket. Configure its CORS policy with the exact `TRIPNEST_ORIGIN` as an allowed origin, `PUT` as an allowed method, and `Content-Type` as an allowed header.

Vercel Production runs photo cleanup daily at 21:00 UTC using the schedule in `vercel.json`. Set `CRON_SECRET` in the production environment so Vercel can authenticate the request. Other deployments can schedule an authenticated `GET /api/internal/photo-cleanup` with `Authorization: Bearer <CRON_SECRET>`. The job removes deleted photos, abandoned staging uploads, and objects from interrupted publish attempts.
