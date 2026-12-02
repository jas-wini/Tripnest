# Tripnest

**Product requirements document · First release**

## 1. Product goal

Give an organizer and their invited travelers one place to plan a trip, delegate preparation, track spending, and share photos. The organizer decides the destination and dates before inviting travelers. Members can then suggest activities, vote, and follow the shared itinerary.

## 2. Roles and permissions

Roles apply per trip. The trip creator becomes its **organizer**. Invited members join as **travelers**.

| Action | Organizer | Traveler |
|---|---|---|
| Edit trip details and manage the invite link | Yes | — |
| View the trip and member list, suggest activities, and vote | Yes | Yes |
| Add, reschedule, or remove itinerary items | Yes | — |
| Create, assign, and reassign tasks | Yes | — |
| View the shared checklist and My Tasks | Yes | Yes |
| Update a task's status or completion note | Any task | Assigned tasks |
| View and log group expenses and download the group expense report | Yes | Yes |
| Edit or delete group expenses | Any entry | Entries they added |
| View, add, edit, or delete personal expenses and download a personal expense report | Own ledger | Own ledger |
| View the trip album and upload photos | Yes | Yes |
| Delete photos | Any photo in the album | Own uploads |

## 3. Trip planning and tasks

| Area | First-release requirements |
|---|---|
| **My Trips** | Signed-in users see trips they organize or have joined. Creating a trip requires a name, destination, start date, and end date. The end date must be on or after the start date. The invite link becomes available once the trip is created. |
| **Overview** | Members see the destination, dates, next scheduled activity, and their upcoming tasks. The organizer can edit trip details. If new dates would put scheduled items outside the trip, the organizer moves or removes those items before saving. |
| **People** | The organizer can copy, revoke, or replace the invite link and can request that it be sent by email. A signed-in invitee can join using a valid link. An existing member who opens the link goes straight to the trip. Members can view the member list. If a traveler leaves, their open tasks become unassigned and their access to shared trip content ends. Their past group expenses and published photos stay with the trip. They can still view and export their own personal expenses through private history. |
| **Ideas** | Members can suggest activities with a title and optional location, estimated cost, notes, and booking link. Each member can cast or withdraw one vote per idea. The organizer decides which ideas to schedule. |
| **Itinerary** | Members see a day-by-day schedule with times shown as entered. Overview uses India Standard Time (IST) to select the next scheduled activity for every trip. The organizer can schedule a suggested activity or add an item directly, such as hotel check-in. Each item has a title and date, plus optional time, location, and notes. |
| **Tasks** | The organizer creates tasks with a title, one optional assignee, an optional due date, and an optional link to an itinerary item. Members see the shared checklist and completion count. **My Tasks** shows the signed-in member's assignments. Tasks start as **To do** and can be marked **Done** with an optional completion note. |

## 4. Expenses

Each trip has an **Expenses** section with two tabs.

| Tab | What members record | Visibility and totals |
|---|---|---|
| **Personal Expenses** | Individual purchases such as a flight ticket, a solo meal, or souvenirs. | Each member sees their own entries, total, and category breakdown. The same privacy rule applies to the organizer. |
| **Group Expenses** | Shared purchases such as a hotel deposit, a cab for three travelers, or breakfast for the group. Each entry records who paid. | All current trip members see the shared ledger, total, and category breakdown. The group total uses entries from this tab. |

An expense has a description, positive amount, category, payment date, and optional link to an itinerary item. The starting categories are **Flights, Accommodation, Food, Transport, Activities, and Other**. The add form defaults to the active tab and shows who can see the entry before saving.

Members can log payments made before or during the trip. Totals and category breakdowns update after entries are added, edited, or deleted. The first release uses one currency per trip. Spending totals use recorded payments. Estimated costs remain available in **Ideas** for planning.

### Downloadable PDF reports

Each expense tab has a **Download expense report** button. Members can download a PDF at any point. The PDF reflects the active tab and the expenses recorded at the time of download.

- Both reports include the trip name, travel dates, currency, report date, total spending, and a category breakdown. Each expense row lists the payment date, description, category, and amount.
- The **Personal Expenses** report contains only the signed-in member's personal ledger. Only that member can download it.
- The **Group Expenses** report contains the shared ledger and lists who paid for each entry. Any current trip member can download it.
- The server checks access when generating or serving a PDF, including requests made directly to the download endpoint.

## 5. Photos

Each trip has one shared **Photos** album for the whole trip. Any current member can select and upload multiple photos at once from a phone or computer. Members can add optional captions, browse the gallery, and open individual photos. The gallery identifies who uploaded each photo.

Only current trip members can view the gallery or open direct photo links. Members can delete their own uploads, and the organizer can remove any photo from the album.

## 6. Requirements across the app

- The server checks current membership and role permissions for shared trip content. Personal expense entries, totals, and PDFs are accessible only to their owner. Former travelers retain read and export access to their own personal expenses. Photo access checks apply to the gallery and direct links.
- Members can accept invites, view the itinerary, update assigned tasks, log expenses, download expense reports, and upload or browse photos from a phone.
- Error messages explain what happened and give a next step. A revoked invite directs the traveler to ask for a fresh link. If a photo fails during a batch upload, the app identifies the failed photo so the member can retry it.

## 7. Release acceptance criteria

1. An organizer creates a trip with a destination and dates, then shares the invite link. A second account joins as a traveler and sees the confirmed details. The organizer can request an invitation email with the same link. Revoking the link prevents new members from joining through either copy.
2. The traveler suggests kayaking and can cast or withdraw one vote. The organizer schedules kayaking for Saturday and assigns **Book four kayaks by Thursday**, linked to the itinerary item. The traveler completes the task in **My Tasks** with a confirmation note. The organizer sees the completed task.
3. The traveler logs a ₹7,000 personal flight and a ₹1,200 group breakfast. Their personal total is ₹7,000, and both accounts see ₹1,200 as the group total. The organizer's direct request for the personal entry is denied.
4. The traveler downloads both expense PDFs. Their personal PDF shows the ₹7,000 flight and the Flights subtotal. The group PDF shows the ₹1,200 breakfast, the Food subtotal, and the payer. The organizer can download the group report. Direct requests for the traveler's personal PDF by the organizer and for the group PDF by a non-member are denied.
5. The traveler corrects breakfast to ₹1,350. Both accounts see the updated group total and Food subtotal in the app and in a fresh download.
6. The traveler uploads three photos from a phone in one batch. Another member can open all three in **Photos**. A signed-in non-member is denied access to the album and direct photo links.
7. The server rejects a traveler's attempt to reschedule an itinerary item, update someone else's task, or edit a group expense another member added.
8. A traveler leaves the trip. Their open tasks become unassigned, their past group expenses and photos remain visible to current members, and the former traveler can still view and export their personal expenses. Requests for the shared itinerary, group expense PDF, and photo links are denied.

## 8. Later release candidates

Expense splitting and settlements, multiple currencies, activity RSVPs, task and itinerary notifications, and a map view.
