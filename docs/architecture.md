# Tripnest · First-release architecture

**Status** Proposed implementation for the agreed product scope  
**Product requirements** [Tripnest PRD](prd.md)

## 1. System design

Tripnest runs as one Next.js application with server-side modules for identity, trips and membership, planning, tasks, expenses and reports, and photos. Use TypeScript and the Node.js runtime for server routes. The browser uses Firebase Authentication to sign in, calls Next.js for business operations, and uploads photos directly to private Cloudflare R2 using narrowly scoped upload URLs.

| Component | Responsibility |
|---|---|
| **Next.js on Vercel** | Responsive UI, server-side authorization, trip workflows, PDF rendering, and authenticated photo delivery |
| **Firebase Authentication** | User identity and sign-in |
| **MongoDB Atlas** | Trip membership and roles, planning data, expenses, photo metadata, and upload state |
| **Private Cloudflare R2** | Staged uploads and published photo files |
| **Resend API** | Transactional emails triggered by explicit user requests, starting with organizer-requested trip invitations |

The PRD defines the product scope. The session flow, data layout, route shapes, and storage lifecycle below are implementation decisions. The Firebase sign-in providers remain open.

## 2. Identity and access

1. The browser signs in with Firebase and sends the ID token to a same-origin Next.js session endpoint. The server verifies it and issues a Firebase session cookie with `HttpOnly`, `Secure`, and `SameSite=Lax`. Protect the token exchange and cookie-authenticated mutations against cross-site requests. Sign-out clears the application session.
2. Each protected operation verifies the session and derives the caller's Firebase UID server-side. Trip roles come from the caller's current MongoDB membership record.
3. Shared content requires active membership. Organizer mutations additionally require the organizer role. Group expense edits and photo deletes allow the creator or organizer. Task completion allows the assignee or organizer. Every lookup for a trip resource is scoped to its trip ID.
4. Personal expense reads and exports derive the owner from the verified session. The same rule applies to the organizer. Current members can create, edit, and delete their own entries. Former travelers have read and export access through a private history view.

Use server-side access checks for server-rendered pages, API routes, photo files, and PDFs. Exclude private responses from shared caching. Rate-limit invite redemption, photo upload requests, and PDF generation.

## 3. MongoDB model

| Collection | Key data and constraints |
|---|---|
| `users` | Unique Firebase UID, display name |
| `trips` | Name, destination, start and end dates, currency |
| `memberships` | Unique `(tripId, userId)`, role, status, joined and left timestamps |
| `invites` | Trip ID, unique token digest, creation and revocation timestamps. Use a partial unique index for one active invite per trip. |
| `ideas` | Trip ID, author, title, optional location, estimated cost, notes, and booking link |
| `votes` | Trip ID, idea ID, voter ID. Unique `(ideaId, voterId)`. |
| `itineraryItems` | Trip ID, title, local date, optional local time, optional location and notes, optional source idea ID |
| `tasks` | Trip ID, title, optional assignee and due date, optional itinerary item ID, status, and optional completion note |
| `personalExpenses` | Trip ID, owner UID, description, amount in minor units, payment date, category, optional itinerary item ID |
| `groupExpenses` | Trip ID, creator UID, payer UID, description, amount in minor units, payment date, category, optional itinerary item ID |
| `photos` | Trip ID, uploader UID, optional caption, upload status, staging and published object keys, size, format, and timestamps |

Index the main list queries by trip and sort order. Index personal expenses by owner, trip, and payment date, and memberships by user and status for **My Trips** and private history. Use MongoDB transactions for changes that must commit together. MongoDB unique indexes enforce membership and vote uniqueness under concurrent requests. [MongoDB unique indexes](https://www.mongodb.com/docs/manual/core/index-unique/)

## 4. Trip and planning flows

**My Trips** uses the India Standard Time calendar (`Asia/Kolkata`) for all trip statuses and featured-trip selection. A trip is in progress from its start date through its end date, inclusive, on that calendar. The dates change status at midnight IST for every destination. Overview uses the same calendar and clock to select the next timed activity. Itinerary times are displayed as entered.

- **Create and invite.** Validate the destination and inclusive date range. Save the trip, its organizer membership, and initial invite in one transaction. Store a high-entropy invite token as a digest and show the reusable link to the organizer through a protected flow. Keep a server-encrypted copy of the token if the organizer needs to copy the same link later. Rotate the token when replacing the link. Coordinate redemption and revocation through a conditional update to the same invite record in the join transaction so a revoked link cannot admit a new member. Joining again through a valid invite reactivates the existing traveler membership.
- **Vote and schedule.** Model casting and withdrawing a vote as idempotent operations. Scheduling copies the idea into an editable itinerary item and retains its source ID. Store trip dates and itinerary dates as local calendar dates and show itinerary times as entered. Serialize itinerary writes and trip date changes through the trip record so concurrent edits preserve the date-range rule.
- **Tasks and departure.** Validate that assignees are active trip members and linked itinerary items belong to the trip. Leaving marks the traveler membership inactive and unassigns their open tasks in one transaction. Coordinate task assignment and departure through the assignee's membership record to prevent a concurrent assignment from being left behind. Subsequent shared requests fail membership checks. Existing group expenses and published photos stay with the trip. The former traveler can still view and export their own personal expenses through private history.

## 5. Expense ledgers and PDF downloads

Use separate personal and group collections and dedicated server queries. The personal query always filters by the session owner and trip. The group query always checks active membership. For former travelers, expose only the trip label, dates, and currency needed for their private ledger and report.

Set one currency when creating the trip. Keep it fixed for the first release to preserve the meaning of recorded amounts. Parse and store positive amounts as integers in the currency's smallest unit. Use actual payments for totals and keep idea estimates in the planning data.

The screen and PDF use the same ledger query and total calculation. For each export, read one consistent set of entries and compute the line items, category subtotals, and total from that set. Render the PDF on demand in Next.js and return it as an attachment with `Cache-Control: private, no-store`. Include trip name, travel dates, currency, report date, and payment rows. Include the payer in group reports. Use an embedded font that supports the currency symbols the app displays.

## 6. Shared photo album

Each trip has one album. Photo metadata is scoped to the trip, with no itinerary link.

1. For each selected file, Next.js checks current membership, creates a pending photo record, and issues a short-lived presigned PUT URL for a unique staging key. Keep R2 private and allow the app's origin for browser uploads. [Cloudflare R2 presigned URLs](https://developers.cloudflare.com/r2/api/s3/presigned-urls/)
2. After upload, the client calls finalize. Next.js checks membership and upload ownership again, enforces size limits, and verifies the actual image format. Publish the validated bytes to a separate private key that the upload URL cannot overwrite. Mark the record ready after the published file exists. Make finalize safe to retry and return per-file status so failed images can be retried individually.
3. The gallery lists ready photos only. A stable Tripnest photo URL checks active membership before streaming the image from R2. Use private, no-store responses so access is checked when a linked photo is requested again.
4. On delete, hide the photo immediately and record pending storage deletion. Retry failed object deletes, and expire abandoned staging objects. Reconcile pending metadata and objects after interrupted uploads or finalization.

## 7. Route outline

| Route or route group | Purpose |
|---|---|
| `/api/session` | Session creation and sign-out |
| `/api/trips`, `/api/invites/redeem` | Trip list and creation, invite redemption |
| `/api/trips/:tripId/{invite,members,ideas,itinerary,tasks}` | Trip-scoped planning and membership operations |
| `POST /api/trips/:tripId/invite/email` | Send the active invite link to an email address at the organizer’s request |
| `/api/trips/:tripId/expenses/{personal,group}` | Expense list, summaries, and mutations through scoped item routes |
| `/api/trips/:tripId/expenses/{personal,group}/report` | PDF download using the applicable ledger policy |
| `/api/me/personal-expenses` | Private expense history index, including eligible former trips |
| `/api/trips/:tripId/photos` | Gallery, upload initiation, finalize, deletion, and protected image delivery through photo-specific routes |

## 8. User-requested email

The organizer can explicitly request an invitation email with the active trip invite link. Next.js verifies organizer access, validates the recipient, applies a per-organizer rate limit, and sends through the Resend API using a verified sender domain. The email goes through the existing invite redemption flow, so revocation applies to emailed links too. The sender sees whether Resend accepted the request and can retry a failure. Reuse the same idempotency key for retries of the same send attempt. The organizer can also copy and share the invite link. Firebase Authentication continues to handle sign-in.

## 9. Deployment and verification

Deploy Next.js on Vercel using Node.js Functions and connect to a transaction-capable MongoDB Atlas cluster. Place the functions and cluster in nearby regions, configure Atlas network access for Vercel, and reuse a MongoDB client within each warm function instance. Keep Firebase Admin credentials, invite encryption keys, the Atlas connection string, R2 credentials, and the Resend API key in server-only Vercel environment variables. Photo uploads go directly to R2. Stream authenticated photo responses and test large PDFs and photo downloads on the deployed runtime. Use separate environments for production and development or preview. Record request IDs and error codes for invite, PDF, and upload failures. Exclude raw tokens, signed URLs, and personal expense details from logs.

Verify against the PRD using an organizer, two travelers, and a non-member. Exercise invite revocation and duplicate joins, concurrent voting, date changes versus scheduling, assignment versus departure, and photo upload versus departure. Confirm that a former traveler loses shared album and group PDF access while retaining their personal ledger and PDF. Compare each PDF to its corresponding ledger, including empty and multi-page reports. Test an interrupted batch upload and access to a copied photo URL after leaving. Verify that only the organizer can request an invite email, that retrying the same request avoids a duplicate send, and that revocation blocks redemption from an already-sent email.

## References

- [Firebase Authentication session cookies](https://firebase.google.com/docs/auth/admin/manage-cookies)
- [MongoDB unique indexes](https://www.mongodb.com/docs/manual/core/index-unique/)
- [Cloudflare R2 presigned URLs](https://developers.cloudflare.com/r2/api/s3/presigned-urls/)

- [Vercel Functions payload and streaming guidance](https://vercel.com/kb/guide/how-to-bypass-vercel-body-size-limit-serverless-functions)
- [MongoDB Atlas integration with Vercel](https://www.mongodb.com/docs/atlas/reference/partner-integrations/vercel/)
- [Resend idempotency keys](https://resend.com/docs/dashboard/emails/idempotency-keys)
