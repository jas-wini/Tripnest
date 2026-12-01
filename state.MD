# Tripnest project state

Last updated 2026-12-01.

## Where work stands

- Development branch `dev` tracks `origin/dev` in the private [jas-wini/Tripnest repository](https://github.com/jas-wini/Tripnest). The responsive My Trips dashboard milestone is `b62b4b3`.
- The current milestone is Group Expenses. The shared Tasks checklist and My Tasks are in `7b60dfd`. Ideas and voting are in `67bd29c`. Itinerary was pushed in `98f4d66`. Trip Overview and invitations were pushed in `e8bc79f`.
- Tripnest runs as a Next.js App Router application with TypeScript and the Node.js runtime.

## Implemented

| Area | Current behavior |
| --- | --- |
| Public landing | Responsive Stitch-inspired home at `/`. Sign in opens `/sign-in`. Plan a trip opens the protected `/trips/new` form. |
| Authentication | Google and passwordless email through Firebase. Both exchange a Firebase ID token for an HTTP-only server session. Sign-out clears the cookie. Validated return paths resume trip creation, a trip overview, or an invitation. A pending email link survives a same-tab refresh. If Firebase redeems a link but the server session fails, the page directs the user to request a fresh link. |
| Trip creation | The form collects name, destination, dates, and currency. Built-in destination suggestions prefill currency and manual entry is supported. Currency is fixed at creation. The server validates dates, then atomically writes the trip, organizer membership, and encrypted initial invite. |
| Safe retries | The form chooses a stable key from normalized trip details. The API scopes keys to the signed-in user and returns the original result on a matching retry. Reusing a key with changed details returns a conflict. Recovery from pre-removal time-zone fingerprints persists the new key as an alias on the original trip. |
| My Trips | Responsive desktop and mobile layouts based on Stitch. Shows active memberships with Organizer or Traveler labels. Features an in-progress trip first, then the soonest upcoming trip. Past-only results use the list layout. Pagination preserves the first page’s featured exclusion. Status follows the India Standard Time calendar for every destination. |
| Trip Overview | Active members can open `/trips/[tripId]` from My Trips and see name, destination, dates, currency, role, and active members in the Stitch layout. Overview and its API show the next scheduled activity. Overview and its API show the signed-in member’s upcoming open tasks. |
| Itinerary | Active members can view the day-by-day schedule and filter by date. Organizers can add, edit, and remove activities within the trip dates. Activity creation reuses a stable key on retry and returns the original result. Successful activity saves open the date returned by the server without the previous pagination cursor. Later item pages show only dates represented on that page. Overview selects the next activity using the IST calendar and clock. Organizers can schedule a trip idea directly into the itinerary. |
| Ideas | Active members can suggest activities, vote or withdraw one vote per idea, and see the current vote counts. Suggestion retries reuse a stable key scoped to the trip and author. The organizer can schedule an idea with its title, location, and notes prefilled. Scheduled ideas stay on the board and link to their itinerary date. |
| Tasks | Active trip members can browse the checklist and filter by My tasks, To do, or Done. Organizers can create and edit tasks with an optional active assignee, due date, and same-trip activity. Edits send only changed fields, and explicitly cleared optional values are sent as null. The activity picker preserves its selection while more options load. The assignee or organizer can mark a task done and add or edit a completion note. Create retries reuse the original task and repeated completion preserves attribution and timestamp. |
| Personal Expenses | Each member can view their own ledger, including category totals and paginated entries. Active members can add, edit, and delete their entries and optionally link an activity from the same trip. Former members have read-only access without activity details. Create retries reuse the original entry, and the save confirmation links to that entry. |
| Group Expenses | Active members share a ledger with payer attribution, exact totals by category, and optional itinerary links. New entries default to the current member as payer. Travelers manage entries they added and organizers manage any entry. Former payers retain attribution on existing entries. Create retries reuse the original entry and save confirmations link to it directly. |
| Invitations | Organizers can copy the reusable invite URL from Trip Overview. Recipients open `/join/[token]` to see the Stitch invitation layout with the trip summary, organizer name, and active member count. They sign in if needed and explicitly join. Firebase email links carry a 24-hour opaque continuation reference. Tripnest resolves it only for the intended verified email and checks that the original invite is still active. Invitees signed in with a different account can switch accounts without losing the reference or seeing the intended email. Invite continuation resends return a uniform acknowledgement and are sent server-side only for the matching recipient of an active reference, with one 30-second cooldown shared by all references for the same invite and recipient. Eligible resends mint a new reference with a full 24-hour window. Active members opening an invite go directly to Trip Overview. Redemption checks that the invite is active and creates or reactivates a traveler membership. Repeated joins reuse the existing membership. The trip appears in the traveler’s My Trips. |

## Development setup

- Use Node.js 22 or later, run `npm ci`, then run `npm run dev`. The local app uses `http://localhost:3000`.
- **Firebase** uses the free Spark development project `tripnest-dev-55003` with Google and passwordless email enabled and localhost authorized. Firebase Admin connectivity was verified.
- **MongoDB** uses the free Atlas cluster `TripnestDev` in a separate Tripnest Dev project. The application database user has read/write access scoped to `tripnest`.
- The local checkout uses Git-ignored `.env.local` for Firebase settings, Admin credentials, the Atlas URI, the exact browser origin, and the invite encryption key. See [README.md](README.md) and [.env.example](.env.example) for setup and variable names. Keep the invite encryption key stable for existing links.

## Verification and next work

- Production build and TypeScript checks passed for the current feature code. Local HTTP checks exercised protected routes, the valid and revoked join states, limited invite preview, and same-origin enforcement. Chrome fixture checks covered the Overview and Join layouts from 320px to 1280px.
- Atlas checks verified transaction writes, retry deduplication and legacy aliases, featured ranking and pagination, organizer-only invite access, active-member roster access, concurrent joins, reactivation, revocation rejection, redemption rate limits, and shared resend cooldowns across renewed references. Focused tests verified uniform resend responses and fresh continuation expiry. Synthetic data used for checks was cleaned up.
- Atlas itinerary checks verified that an invited traveler can read the trip, organizers alone can write, dates stay in range, pagination preserves activity order, and deletion clears only same-trip references. The checks also verified next-activity selection and that concurrent create retries save only one activity. Focused checks verified that off-page dates do not show empty states and that saves open the server-returned date while deletion refreshes in place.
- Atlas Ideas checks verified suggestions, exact minor-unit storage, unique votes and withdrawal, viewer-scoped cursors, organizer-only scheduling, stable scheduling retries, concurrent suggestion deduplication scoped to trip and author, and the Ideas-to-Itinerary link.
- Atlas Tasks checks verified assignment permissions, trip-scoped activity links, duplicate creation retries, checklist filters and pagination, the Overview preview, and completion attribution. Local HTTP checks verified authentication and same-origin guards. A focused payload check verified that title-only edits omit unchanged fields and explicit clears use null. TypeScript checks covered the controlled activity picker.
- Personal Expenses passed TypeScript and production build checks. Atlas fixtures verified owner isolation, former-member read access, exact totals, pagination, itinerary linking, CRUD, and concurrent retry deduplication. Local HTTP checks verified private cache headers, sign-in return paths, and same-origin enforcement. An authenticated browser walkthrough of the ledger is pending.
- Group Expenses passed the production build and TypeScript checks. Local HTTP checks verified private cache headers, authentication, same-origin enforcement, and return to a focused expense after sign-in. Atlas fixtures verified active-member visibility, creator and organizer permissions, payer validation and retention, separation from personal entries, exact totals, pagination, focused saved entries, and concurrent retry deduplication. An authenticated browser walkthrough is pending.
- The live two-account browser walkthrough is pending. Verify the organizer can copy a link, a second account can open it after signing in, and both accounts see the trip with the correct roles. Record live Google and email-link results separately from the earlier Admin and HTTP checks.
- Invite rotation, explicit revocation controls, email delivery, traveler departure, the cross-trip personal ledger index, PDF exports, R2 photo workflows, and production deployment are pending.

## Reference documents

- [Product requirements](docs/prd.md)
- [Architecture](docs/architecture.md)
- [API contract](docs/api-reference.md)
- [Database design](docs/database-design.md)
- [Design guide](DESIGN.md) and [screen inventory](docs/design-plan.md)
