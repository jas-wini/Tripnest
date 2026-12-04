# Tripnest · MongoDB database design

**Scope** First release on MongoDB Atlas  
**Related documents** [PRD](prd.md) · [Architecture](architecture.md)

## 1. Conventions

Use one application database per environment. Use the verified Firebase UID as `users._id` and for all user references. Use BSON ObjectIds for all other document IDs and references. All trip-owned documents carry `tripId`, even when a parent reference already implies the trip. Timestamps such as `createdAt` and `updatedAt` are BSON Dates in UTC. Calendar dates such as travel dates, payment dates, and due dates use validated `YYYY-MM-DD` strings. Itinerary times use local clock values in `HH:mm`.

Use BSON Int64 for integer minor-unit amounts, including idea estimates. Parse amounts from decimal strings according to the trip currency. Preserve integer precision in API serialization and totals. Currency is fixed at trip creation. Optional fields are omitted when unset, except where a lifecycle state explicitly requires a value below.

Each collection has the MongoDB default unique `_id` index. In the index list, `+` means ascending and `−` means descending. Fields marked with `?` are optional.

## 2. Collections and indexes

| Collection | Document fields beyond `_id` | Additional indexes |
|---|---|---|
| `users` | `displayName, createdAt, updatedAt`. Firebase owns credentials and sign-in. | — |
| `trips` | `name, destination, startDate, endDate, currency, cover?, planningRevision, createdAt, updatedAt, archivedAt?, deletedAt?, creation?`. The creation record holds the organizer UID, original idempotency key, claimed retry keys, original input, and the original cover choice and fingerprint. | Unique partial `(+creation.userId, +creation.key)` for records with a creation key and unique partial `(+creation.userId, +creation.keys)` for claimed keys. |
| `tripCovers` | Trip ID as `_id` and optimized WebP `image` bytes. Uploads are stored separately from trip summaries and replaced or cleared in the same transaction as the trip cover choice. Trip deletion removes the upload. | — |
| `memberships` | `tripId, userId, role, status, writeRevision, joinedAt, leftAt?`. Roles are `organizer` or `traveler`. Status is `active`, `left`, or `archived`. Closing a trip updates active memberships and revokes the active invite in the same transaction. Deleting a trip also marks ready photos as deleting and queues their published objects in that transaction. Trip records are retained to preserve creation retry keys. | Unique `(+tripId, +userId)`. Unique partial `(+tripId)` where `role = organizer`. `(+userId, +status, −joinedAt)` for My Trips and private history. `(+tripId, +status, +joinedAt)` for People. |
| `invites` | `tripId, tokenDigest, encryptedToken?, status, createdBy, createdAt, revokedAt?, writeRevision`. Status is `active` or `revoked`. Keep the encrypted token only while active so the organizer can copy or email it again. | Unique `(+tokenDigest)`. Unique partial `(+tripId)` where `status = active`. |
| `inviteContinuations` | Digest of an opaque email sign-in reference as `_id`, invite `tokenDigest`, keyed `recipientDigest` of the normalized email, and `expiresAt`. References expire after 24 hours. An eligible resend issues a fresh reference with its own expiry. The application checks expiry, invite status, and that the signed-in account has the matching verified email. | TTL `(+expiresAt)`. |
| `inviteResendCooldowns` | Invite and recipient digests as the composite `_id`, with `nextAllowedAt`. Original and renewed references for the same invite and recipient share one 30-second resend cooldown. | TTL `(+nextAllowedAt)`. |
| `inviteRedemptionLimits` | Firebase UID as `_id`, `windowStart` in epoch milliseconds, and `count`. Each user can attempt redemption 20 times per ten-minute window. | — |
| `inviteEmailRequests` | `tripId, inviteId, requestedBy, requestId, recipientDigest, payloadDigest, status, providerMessageId?, lease?, attemptLeaseUntil?, retryUntil, createdAt, updatedAt`. Status is `pending`, `accepted`, or `failed`. | Deterministic `_id` from trip, requester, and request ID. `(+requestedBy, −createdAt)` for rate limits. |
| `ideas` | `tripId, authorId, title, location?, estimatedCostMinor?, notes?, bookingUrl?, createdAt, updatedAt, submissionKey?` | `(+tripId, −createdAt, −_id)`. Unique partial `(+tripId, +authorId, +submissionKey)` for records with a submission key. |
| `votes` | `tripId, ideaId, voterId, createdAt` | Unique `(+ideaId, +voterId)`. `(+tripId, +ideaId)` for scoped counts. |
| `itineraryItems` | `tripId, sourceIdeaId?, title, date, time?, location?, notes?, createdAt, updatedAt` | `(+tripId, +date, +time, +_id)` |
| `itineraryCreations` | Trip ID, organizer UID, and submission key encoded together as `_id`, plus `tripId` and the original activity result plus the normalized request for new records. Written in the same transaction as the activity and retained if the activity is removed. | `(+tripId)` |
| `tasks` | `tripId, title, assigneeId?, dueDate?, itineraryItemId?, status, completionNote?, completedAt?, completedBy?, createdAt, updatedAt`. Status is `todo` or `done`. | `(+tripId, +status, +dueDate, +_id)` for the checklist. `(+tripId, +assigneeId, +status, +dueDate, +_id)` for My Tasks and departure cleanup. `(+tripId, +itineraryItemId)` for unlinking. |
| `taskCreations` | Trip ID, organizer UID, and submission key encoded together as `_id`, plus `tripId`, the normalized request, and the original result. Written with the task in one transaction. | `(+tripId)`. |
| `personalExpenses` | `tripId, ownerId, description, amountMinor, category, paymentDate, itineraryItemId?, createdAt, updatedAt` | `(+ownerId, +tripId, −paymentDate, −_id)` for the ledger and export. `(+tripId, +itineraryItemId)` for unlinking. |
| `personalExpenseCreations` | `_id, tripId, ownerId, request, result` | Unique `_id` encodes trip, owner, and submission key. `(+tripId, +ownerId)` for cleanup. Receipts are written in the same transaction as the expense. |
| `groupExpenses` | `tripId, createdBy, payerId, description, amountMinor, category, paymentDate, itineraryItemId?, createdAt, updatedAt` | `(+tripId, −paymentDate, −_id)` for the ledger and export. `(+tripId, +itineraryItemId)` for unlinking. |
| `groupExpenseCreations` | `_id, tripId, ownerId, request, result` | Unique `_id` encodes trip, submitting member, and submission key. `(+tripId, +ownerId)` for cleanup. Receipts are written in the same transaction as the group expense. |
| `photos` | `tripId, uploaderId, caption?, status, stagingKey, publishedKey?, thumbnail?, declaredContentType, declaredSize, verifiedContentType?, sizeBytes?, uploadExpiresAt, finalizeAttemptId?, finalizeLeaseUntil?, readyAt?, deletedAt?, createdAt, updatedAt`. Status is `pending`, `processing`, `ready`, `deleting`, or `deleted`. The thumbnail holds WebP bytes and the matching published object key. Photo deletion clears the cached bytes. | Unique `(+stagingKey)`. Unique partial `(+publishedKey)` for documents with a published key. `(+tripId, +status, −readyAt, −_id)` for the album. `(+status, +uploadExpiresAt)` and `(+status, +updatedAt)` for cleanup. |
| `photoCleanup` | Object key as `_id`, `photoId, dueAt`. Entries cover staging uploads, publish attempts, and deleted photos until object cleanup succeeds. | `(+dueAt)` for scheduled cleanup. |

Use stable cursor ordering for paginated lists, including the ID as a tie-breaker. Use partial indexes when uniqueness applies to a subset of documents. [MongoDB partial indexes](https://www.mongodb.com/docs/manual/core/index-partial/)

## 3. Validation and access

- **Database validators.** Enforce BSON types, required fields, lifecycle enums, non-empty required text, bounded lengths, positive expense amounts, and non-negative idea estimates. Store category codes `flights`, `accommodation`, `food`, `transport`, `activities`, and `other`. The application enforces calendar validity, currency precision, date ranges, state transitions, and same-trip references. [MongoDB schema validation](https://www.mongodb.com/docs/manual/core/schema-validation/)
- **Shared content.** Verify the Firebase session and look up current membership. Use the role and owner rules from the PRD. Filter resource queries by both `tripId` and resource ID. Validate assignment targets, payers on new or changed group expense entries, and linked records within that trip. Keep historical payer and uploader references after departure.
- **Personal expenses.** Require `ownerId = session.uid` on every row query, mutation, and summary. Current members can make changes. Former members can read and export their own ledger through retained memberships. Former-member PDFs may include the trip name, dates, and currency from `trips`. Personal totals use only the owner's rows, and shared summaries use only `groupExpenses`.
- **Totals and reports.** Derive vote counts, task progress, and ledger totals from the source documents. Use a consistent scoped ledger read for the rows and totals of each PDF. Personal payments may predate the trip, as may shared payments. Idea estimates stay in `ideas`.

## 4. Consistency and lifecycle

| Operation | Database behavior |
|---|---|
| **Create a trip** | In one transaction, insert the trip, active organizer membership, and initial invite. Validate the date range and record the currency. |
| **Join, revoke, or replace an invite** | Hash the submitted token for lookup. For a new or returning traveler, conditionally update the active invite's revision and upsert membership in the same transaction. Revoke or replace by updating that same invite record so concurrent joins and revocations have a clear commit order. An existing active member already has trip access. |
| **Cast or withdraw a vote** | Upsert or delete by idea and voter after a scoped lookup. The unique index prevents duplicate votes. |
| **Change dates or schedule activities** | Update the trip's `planningRevision` in the transaction for both trip range changes and itinerary writes. Check the date-range invariant against the transaction's data. Itinerary removal clears linked task and expense references without deleting those records. Coordinate creation of itinerary links with the same revision so a concurrent link cannot point to a removed item. |
| **Assign a task or leave a trip** | When assigning, conditionally update the assignee's active membership revision in the transaction. When leaving, mark that same membership `left` and clear the assignee on open tasks. Keep completed task history, posted group expenses, and published photos. A valid invite can reactivate the existing traveler membership. |
| **Email an invitation** | Create or reuse a request record keyed by the caller's request ID and verify its recipient digest and invite match. Claim a pending attempt using a time-bounded lease. Call Resend outside the transaction with a stable idempotency key within the provider's retry window. Store provider acceptance separately from delivery. Require a fresh explicit request after the retry window. |
| **Publish or delete a photo** | Create a pending record before issuing the staging upload URL. Claim finalize with a conditional state update and a lease. Validate the bytes and publish those same bytes to a private key unique to the finalize attempt before marking ready. Record only the winning attempt’s key on the ready photo so a stale attempt cannot overwrite it. The final database transaction conditionally writes the uploader's active membership revision and marks the photo ready for the current finalize attempt. Mark a deletion before removing the R2 objects. Retry unfinished work and reconcile stale attempt objects against the ready photo’s key after their leases expire. |

Use the MongoDB driver's transaction retry handling with bounded requests. Keep Firebase, Resend, and R2 calls outside retryable transaction callbacks. MongoDB state changes and external provider operations have separate failure and retry paths. [MongoDB transactions](https://www.mongodb.com/docs/manual/core/transactions/)

## 5. Atlas rollout and verification

1. Create collections, validators, and indexes with a repeatable migration against a separate development database first. Use a database-scoped application account and a separate migration credential where deployment permissions require it.
2. Seed an organizer, two travelers, and a non-member. Verify duplicate joins and votes, invite rotation and email retry, concurrent trip-date and itinerary edits, and assignment versus departure.
3. Verify owner-only reads and PDFs, including a former traveler. Confirm shared totals exclude personal rows and preserve payer attribution after departure.
4. Interrupt photo finalization and deletion. Verify cleanup can recover, published photos remain accessible to current members, and shared photo URLs deny requests from former travelers.
5. Inspect query plans for **My Trips**, People, both expense ledgers, and the gallery against realistic data. Check stable pagination when multiple records share a date or timestamp.

**Operational defaults to set during implementation** include retention for revoked invites and email request records, upload size and batch limits, and the cleanup schedule. Keep cleanup metadata until its corresponding R2 object has been deleted.
