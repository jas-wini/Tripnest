# Tripnest · API reference

**Status** First-release implementation contract  
**Related documents** [PRD](prd.md) · [Architecture](architecture.md) · [Database design](database-design.md)

## 1. Conventions

- The API is same-origin under `/api`. In the tables, `/T` abbreviates `/api/trips/{tripId}`. Braced names are path parameters. The SDK and UI use the full paths.
- JSON requests use `Content-Type: application/json`. Successful JSON responses use `{"data": ...}`. A list uses `{"data":{"items":[],"nextCursor":null}}`. A `204` response has no body. PDF and photo routes return binary bodies.
- Authenticated requests use the Firebase-backed session cookie. Browser mutations, including session creation and sign-out, require the app's CSRF protection. The server derives identity and permissions from the session and MongoDB. Sensitive responses use `Cache-Control: private, no-store`.
- The Android foundation also accepts a Firebase ID token in `Authorization: Bearer …` on trip list, create, overview, settings, cover, and invite preview, read, rotation, revocation, organizer email delivery, and redemption routes, plus itinerary, ideas, and tasks reads and mutations and the active member roster and traveler departure, as well as personal and group expense reads, mutations, and PDF reports, plus private Expense History and trip photo listing, upload, publication, content, and deletion. Native token requests send neither browser cookies nor an Origin header. The server verifies the token and checks for revocation, then uses the same user ID and membership checks as the web app. Browser mutations continue to require the configured origin and session cookie.
- Trip and resource IDs are strings representing MongoDB ObjectIds. User IDs are Firebase UIDs. Calendar dates use `YYYY-MM-DD`, itinerary times use local clock values in `HH:mm`, and event timestamps use ISO 8601 UTC.
- Monetary values are base-10 strings of integer minor units. For an INR trip, `"120000"` means ₹1,200. The API returns the trip currency with expense totals. Supported category codes are `flights`, `accommodation`, `food`, `transport`, `activities`, and `other`.
- List routes accept an opaque `cursor` and optional `limit` (proposed default 20, maximum 100). Cursors are scoped to the route, trip, viewer where applicable, and filters. Use a stable ID tie-breaker. Expense and task summaries cover the entire authorized ledger or checklist, independent of pagination.
- For `PATCH`, omitted properties retain their value. Explicit `null` clears an optional property. IDs, ownership, timestamps, and trip currency are server-managed or immutable after creation. Reject unknown properties.

### Errors

Errors use a stable machine-readable code and a message suitable for display. A `requestId` allows support to locate the request without exposing private data.

```json
{
  "error": {
    "code": "ITINERARY_OUTSIDE_TRIP",
    "message": "Move or remove activities outside the new date range before saving.",
    "requestId": "req_123"
  }
}
```

| Status | Meaning and example codes |
|---|---|
| `400` | Malformed request or cursor. `INVALID_REQUEST`, `INVALID_CURSOR` |
| `401` | Session missing, expired, or invalid. `AUTH_REQUIRED` |
| `403` | Signed-in caller lacks permission for an action in a trip they can access, or the CSRF check failed. `FORBIDDEN`, `CSRF_FAILED` |
| `404` | Resource does not exist or is outside the caller's visibility. `NOT_FOUND`. Covers shared content requested by non-members and personal expenses requested by anyone other than the owner. |
| `409` | Valid request conflicts with current state. `ITINERARY_OUTSIDE_TRIP`, `IDEMPOTENCY_CONFLICT`, `ORGANIZER_CANNOT_LEAVE`, `UPLOAD_INCOMPLETE` |
| `410` | Invite or upload authorization is no longer usable. `INVITE_UNAVAILABLE`, `UPLOAD_EXPIRED` |
| `413`, `415` | File exceeds the upload limit or is an unsupported image. `PHOTO_TOO_LARGE`, `UNSUPPORTED_IMAGE` |
| `422` | Field values fail validation. `VALIDATION_FAILED`. The error can include `fields` keyed by request property. |
| `429`, `503` | Rate limit or temporary provider failure. `RATE_LIMITED`, `SERVICE_UNAVAILABLE`. Include `Retry-After` when known. |

## 2. Session, trips, and people

| Method and path | Access | Request | Success |
|---|---|---|---|
| `POST /api/session` | Firebase ID token | `{idToken}` | `204` and sets the session cookie |
| `DELETE /api/session` | Same-origin browser | — | `204` and clears the session cookie |
| `GET /api/trips` | Signed-in user | Pagination | `200` active trip memberships with trip summaries and the viewer's role |
| `POST /api/trips` | Signed-in user | `{name,destination,startDate,endDate,currency,cover?}` | `201` trip summary. Creates organizer membership and initial invite atomically. |
| `GET /T` | Active member | — | `200` trip overview with confirmed details, viewer's role, next activity or `null`, and a preview of the viewer's upcoming open tasks |
| `PATCH /T` | Organizer | Any of `name,destination,startDate,endDate,cover` | `200` updated trip summary. A date range that strands an itinerary item returns `409 ACTIVITIES_OUTSIDE_TRIP`. The organizer must move or remove the affected items before saving. |
| `POST /T` | Organizer | `action` is `archive` or `delete` | `204` on success or a retry of the same completed action. Both actions hide the trip and revoke its active invitation. Archive preserves read-only personal expense access and PDF downloads. Delete queues published trip photos for removal and returns `409 TRIP_DELETE_UNAVAILABLE` if another traveler ever joined or any expense remains. |
| `GET /T/cover` | Active member | — | `200 image/webp` for an uploaded cover, served with private, no-store caching. |
| `GET /T/members` | Active member | Pagination | `200` active members with `userId,displayName,role,joinedAt` |
| `DELETE /T/members/me` | Traveler | — | `204`. Ends shared access and atomically unassigns open tasks. Earlier expenses and photos remain with the trip. Repeating the request as the same former traveler returns `204`. |

Trip cover writes accept `null` for automatic selection, a built-in ID (`travel`, `goa`, `jaipur`, `kochi`), or `{image}` with a base64-encoded JPEG, PNG, or WebP up to 2 MB before encoding. Trip summaries include `cover` for an explicit choice. Uploaded covers use the value `upload`.

Trip creation requires an `Idempotency-Key` header with a UUID v4. Retry the same request with the same key to receive the original `201` summary. Keys are scoped to the signed-in user. Reusing a key with different trip details returns `409 IDEMPOTENCY_CONFLICT`.

A trip summary contains `id,name,destination,startDate,endDate,currency,role`. The organizer cannot leave through the traveler endpoint. Former travelers access personal expenses through section 5.

### Invitations

| Method and path | Access | Request | Success |
|---|---|---|---|
| `GET /T/invite` | Organizer | — | `200` active invite with `url,createdAt,version,emailEnabled`, or `data: null` |
| `POST /T/invite/rotate` | Organizer | `{version}` | `200` newly issued invite. Revokes the old link. A stale version returns `409 INVITE_CHANGED`. |
| `DELETE /T/invite` | Organizer | `{version}` | `204` revokes the matching invite, if any. A stale version returns `409 INVITE_CHANGED`. |
| `POST /api/invites/preview` | Public with a valid invite. Optional authentication | `{token}` | `200` limited trip preview with organizer, member count, and viewer-specific `alreadyJoined`. `410` if the link is unavailable. |
| `POST /api/invites/redeem` | Signed-in user | `{token}` | `200` trip summary. Returns the existing membership or joins as a traveler. An unusable link returns `410`. |
| `POST /T/invite/email` | Organizer | `{email,requestId,version}` | `200` with `{requestId,status:"accepted"}` after Resend accepts the send. `202` with `status:"pending"` if the same attempt is still running. |
| `POST /api/invites/native-continuation` | Public native JSON request without an Origin header or browser cookies | `{token,email}` | `201` with a 24-hour opaque reference bound to the normalized email and active invite. Each active invite allows 20 native requests per fixed 10-minute window. Excess requests return `429 RATE_LIMITED` with `Retry-After`. |
| `GET /api/invites/native-continuation?reference=…` | Verified Firebase bearer token for the intended email | — | `200` with the invite token. `403` for a different or unverified account, or `410` if the reference or invite is unavailable. |

The `emailEnabled` flag reports whether invite email delivery is configured. Both reading and rotating an active invite return this flag.

Use the version returned with the invite shown in the confirmation. Send `version: null` when no link is active. Refresh with GET after a conflict or ambiguous network failure before trying again. If an active legacy link cannot be copied, its version is returned with `url: null` so the organizer can replace or revoke it.

Email sends require the current active link version. Each organizer can start up to ten sends per rolling hour across their trips. Retries reuse the original request and are available for 23 hours. Reuse the same client-generated `requestId` and recipient when retrying the same send within its retry window. A different recipient on the same request ID returns `409`. Acceptance confirms handoff to Resend. Both copied and emailed links use the same revocable token. The server never returns token digests or encryption fields.

## 3. Ideas and itinerary

| Method and path | Access | Request | Success |
|---|---|---|---|
| `GET /T/ideas` | Active member | Pagination | `200` ideas with vote counts and the viewer's vote state |
| `POST /T/ideas` | Active member | Required `title`. Optional `location,estimatedCostMinor,notes,bookingUrl`. | `201` idea |
| `PUT /T/ideas/{ideaId}/vote` | Active member | — | `200` with `{ideaId,voteCount,votedByMe:true}`. One vote per member. |
| `DELETE /T/ideas/{ideaId}/vote` | Active member | — | `200` with `{ideaId,voteCount,votedByMe:false}` |
| `GET /T/itinerary` | Active member | Pagination and optional inclusive `from,to` dates | `200` itinerary items ordered by date, time, and ID. Untimed items appear first on their day. |
| `POST /T/itinerary` | Organizer | Required `date` and either `title` or `sourceIdeaId`. Optional `time,location,notes`. | `201` itinerary item |
| `PATCH /T/itinerary/{itemId}` | Organizer | Any of `title,date,time,location,notes` | `200` updated item |
| `DELETE /T/itinerary/{itemId}` | Organizer | — | `204`. Removes the item and clears references from associated tasks and expenses. |

Idea creation requires an `Idempotency-Key` header with a UUID v4 scoped to the trip and author. A matching retry returns the original idea and a key reused with different details returns `409 IDEMPOTENCY_CONFLICT`. Ideas return `id,authorId,authorName,title,location,estimatedCostMinor,notes,bookingUrl,voteCount,votedByMe,createdAt,scheduled`, with optional fields omitted when unset. Itinerary items return `id,sourceIdeaId,title,date,time,location,notes` with the same optional-field convention. Scheduling from an idea copies its title, location, and notes where the request omits them. Passing `null` for location or notes clears that copied value. A scheduled idea remains on the board and links to its itinerary date. Attempting to schedule it again with a new key returns `409 IDEA_ALREADY_SCHEDULED`. Edit or remove the activity in Itinerary. The scheduled date must fall inside the trip's dates. Activity creation requires an `Idempotency-Key` header containing a UUID v4. Keys are scoped to the trip and organizer. A retry with the same details returns the original activity, and a key reused with different details returns `409 IDEMPOTENCY_CONFLICT`. The original idea remains available.

## 4. Tasks

| Method and path | Access | Request | Success |
|---|---|---|---|
| `GET /T/tasks` | Active member | Pagination. Optional `assignedTo=me` and `status=todo\|done`. | `200` task list plus `progress:{total,done}` for the shared checklist |
| `POST /T/tasks` | Organizer | Required `title`. Optional `assigneeId,dueDate,itineraryItemId`. | `201` task with `status:"todo"` |
| `PATCH /T/tasks/{taskId}` | Organizer | Any of `title,assigneeId,dueDate,itineraryItemId` | `200` updated task |
| `PUT /T/tasks/{taskId}/completion` | Organizer or assigned traveler | `{status:"done",completionNote?}` | `200` completed task. Retrying without changing the note preserves the original completion timestamp. |

Task creation requires an `Idempotency-Key` header with a UUID v4 scoped to the trip and organizer. A matching retry returns the original result and a different request using the same key returns `409 IDEMPOTENCY_CONFLICT`. Task records include `id,title,status` and applicable optional assignment, due date, itinerary link, note, and completion details. An assignee must be an active trip member. A linked activity must belong to the same trip. Only the current assignee or organizer can update a completion note.

## 5. Expenses and PDF reports

In the routes below, `{ledger}` is either `personal` or `group`.

| Method and path | Access | Request | Success |
|---|---|---|---|
| `GET /T/expenses/{ledger}` | Personal ledger owner with current or former membership, or active member for group | Pagination. Optional `expense` focuses one entry. | `200` expense rows and whole-ledger summary. Includes trip metadata and total entry count. |
| `POST /T/expenses/{ledger}` | Active member | Required `description,amountMinor,category,paymentDate`. Optional `itineraryItemId`. Group also requires `payerId`. | `201` expense |
| `GET /T/expenses/{ledger}/{expenseId}` | Same as the corresponding ledger read, with personal row ownership checked | — | `200` expense |
| `PATCH /T/expenses/{ledger}/{expenseId}` | Active personal owner, or group entry creator or organizer with active membership | Any writable fields from create | `200` updated expense |
| `DELETE /T/expenses/{ledger}/{expenseId}` | Same as edit | — | `204` |
| `GET /T/expenses/{ledger}/report` | Same as the corresponding ledger read | — | `200 application/pdf` attachment |
| `GET /api/me/personal-expenses` | Signed-in user | Pagination | `200` trip labels, travel dates, currency, and membership state for the viewer's ledgers, including former trips with personal entries |

The server infers the personal owner and group entry creator from the session. Expense rows include `id,description,amountMinor,category,paymentDate,itineraryItemId` where applicable. Group rows also include `createdBy,payerId,payerDisplayName`. Personal rows exposed to former members omit itinerary references. Payment dates may predate the trip. Entries remain in their original ledger.

Expense creation requires a UUID v4 `Idempotency-Key` scoped to the ledger, trip, and submitting member. Matching retries return the original result. Reusing the key with different details returns `409 IDEMPOTENCY_CONFLICT`. Both ledger reads accept an optional `category` filter and keep the summary scoped to the entire ledger. Setting `itineraryItemId` to null in a personal expense patch clears the link. Group expense patches use the same clearing behavior. A new or changed group payer must be an active member. A former payer remains attributed to existing entries.

A list returns `{items,nextCursor,summary}` inside `data`. The summary format is:

```json
{
  "currency": "INR",
  "totalMinor": "120000",
  "byCategory": [
    {"category": "food", "totalMinor": "120000"}
  ]
}
```

The personal expense history index includes active memberships, including empty ledgers, and former memberships with at least one personal expense. Its response data includes `items,nextCursor,tripCount,recordedTripCount,totals`. Each item contains `id,name,startDate,endDate,currency,role,status,paymentCount,totalMinor`. The response totals cover the viewer’s complete history and are returned separately by currency. Items sort by trip end date and trip ID, newest first. The API accepts `limit` and `cursor` and returns private, no-store responses.

Both reports include trip name, travel dates, currency, report date, totals by category, and payment rows. Group reports include who paid. The server generates the PDF on demand from the same scoped ledger used by the UI and sends `Content-Disposition: attachment`. Reports include the full ledger regardless of the active tab’s filters or page. Rows and totals come from the same database snapshot. Downloads use `Cache-Control: private, no-store`. If the embedded fonts cannot render user-entered text, the report marks the affected text and includes the exact originals in a UTF-8 `ledger-text.json` PDF attachment. A permitted empty ledger yields a report with a zero total. The personal endpoint accepts no owner override. The group endpoint requires current membership even for someone who paid for an entry.

## 6. Trip photos

| Method and path | Access | Request | Success |
|---|---|---|---|
| `GET /T/photos` | Active member | Pagination | `200` ready photos with caption where set, uploader, and protected content URL |
| `POST /T/photos/uploads` | Active member | `{contentType,sizeBytes,caption?}` for one selected file | `201` with `{photoId,uploadUrl,method:"PUT",requiredHeaders,expiresAt}` |
| `POST /T/photos/{photoId}/finalize` | Active uploader | — | `200` ready photo, including on repeat after success. `202` when finalization is in progress. |
| `GET /T/photos/{photoId}/content` | Active member | Optional `size=thumbnail` | `200` full image with its verified content type, or a WebP thumbnail up to 360 × 360. Thumbnails are generated on demand and reused for the same published object. Only ready photos are available. |
| `DELETE /T/photos/{photoId}` | Active uploader or organizer | — | `204`. Immediately hides the photo and schedules object cleanup. |

Uploads accept single-frame JPEG, PNG, or WebP up to 15 MB and 25 megapixels. The browser accepts up to 20 files per batch. Staging URLs expire after five minutes. Use the returned method and headers to upload the bytes directly to private Cloudflare R2. The browser initializes and finalizes files individually so it can show per-photo results for a multi-select upload. The server verifies actual file size and image format before publication. If a staging URL expires, start a fresh upload for that file. Refreshing the album or retrying finalize recovers a successful response lost in transit. Published photo links point back to Tripnest, which verifies current membership each time.

## 7. Contract checks

- Create a trip, join from an emailed invite, and verify that a revoked copy cannot admit a new traveler.
- Repeat vote, task completion, and upload finalize requests and verify the intended operation is applied once. Verify concurrent invite email retries use the same send attempt.
- Compare expense list summaries with PDF amounts, including an empty ledger. Verify the organizer cannot open another user's personal expense and that personal expenses never contribute to group totals.
- Leave a trip with an open task, a personal expense, and a published photo. Verify task unassignment, private ledger and PDF access, loss of shared access, and continued photo visibility to current members.
- Attempt cross-trip access using IDs from another trip. Verify shared reads, writes, reports, and photo delivery respect the visibility rules.
