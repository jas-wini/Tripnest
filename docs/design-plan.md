# Tripnest · Design plan

**Status** Plan only. No screens generated yet.
**Sources** [PRD](prd.md) · [Architecture](architecture.md) · [API reference](api-reference.md) · [Database design](database-design.md) · [DESIGN.md](../DESIGN.md)
**Final references in Stitch** "Welcome to Tripnest — Oat Seamless Header" (landing) and "My Trips — Weekend Scrapbook (Dark Plum)". Design system: "Tripnest Weekend Scrapbook (Plum & Oat)".

Acceptance scenarios are cited as **AC1–AC8** (PRD §7).

---

## 1. Decisions needed before designing

These change what goes on screens. Each has a suggested default so work can start.

**Decided 2026-11-30:** the user approved the suggested defaults for **D1–D4** (time zone and currency derived from the destination and editable, currency locked after creation; Google + email-link sign-in; PRD section names and Organizer/Traveler wording only; oat seamless header across the signed-in app, no left sidebar). D5–D8 still use their suggested defaults until the user says otherwise.

| # | Decision | Why it matters | Suggested default |
|---|---|---|---|
| D1 | **How are the trip's time zone and currency picked?** The API requires both at creation; the PRD form asks only name, destination and dates. | Create Trip form, every date/time and amount display. | Derive both from the chosen destination (place search), show them as editable fields prefilled. Currency locked after creation (per architecture); time zone editable by organizer. |
| D2 | **Sign-in methods** (architecture leaves Firebase providers open). | Sign-in screen layout. | Google + email link (passwordless). |
| D3 | **Signed-in app navigation.** The Dark Plum My Trips shows "Shared Vault", "Saved Spots", "Reservations", "Nest Ledger", "Curator", "Journal" — none are in the PRD. | Global header and in-trip nav on every screen. | Global header: Tripnest logo, My Trips, Personal expense history, avatar menu. In-trip tabs: Overview · Ideas · Itinerary · Tasks · Expenses · Photos · People. Roles say "Organizer" / "Traveler". Use the Oat Seamless header style (oat bar, cream pill buttons) rather than the My Trips dark-plum pill nav, or confirm the plum pill is wanted. |
| D4 | **Header style for the signed-in app.** Landing uses the oat seamless header; My Trips uses a different top bar + left sidebar. | Consistency across all screens. | Oat seamless header everywhere; drop the left sidebar on desktop in favour of in-trip tabs (sidebar becomes a phone bottom bar or tab scroller). |
| D5 | **Gaps no doc covers** — organizer removes a traveler; transfer organizer / delete trip; edit or delete ideas; reopen a Done task; edit captions after upload. | Extra buttons, menus and confirm dialogs. | Out of scope for first release; design only what the PRD lists. Mark as "later" so nobody draws them. |
| D6 | **Upload limits** (size, batch count, formats). | Photo upload copy and error states. | 20 photos per batch, 15 MB each, JPEG/PNG/HEIC/WebP. |
| D7 | **Design phone first or desktop first?** PRD §6 requires phone for invites, itinerary, tasks, expenses, PDFs and photos. | Doubles the screen count. | Design every screen at desktop (1280) and phone (390). Phone first for the traveler-heavy screens (Join, Itinerary, My Tasks, Expenses add, Photo upload). |
| D8 | **Expense entry "who paid" default** and whether the payer picker lists former members on edit. | Group expense form. | Default payer = me; picker lists active members only. |

---

## 2. Shared components (design once, before screens)

Build these as a component sheet in Stitch first so every screen reuses them.

| Group | Components |
|---|---|
| Shell | Oat seamless header (signed-out and signed-in variants), in-trip tab bar (desktop tabs, phone scrolling tabs or bottom bar), trip header strip (name, destination, dates, role chip), footer |
| Actions | Primary plum button (12 px radius, cream text), secondary cream pill, text link, icon button with label, destructive button, 44 px targets, 2 px focus ring |
| Forms | Label-above input, date picker (local dates), time picker, currency amount field (right-aligned, tabular numerals), category select (6 codes), member picker, URL field, textarea, inline error + recovery text below field |
| Data | Trip card (photo frame, destination, dates, role chip), idea card with vote button (pressed state + count), itinerary item row (time or "anytime", title, location), task row (native checkbox, assignee, due date, linked activity), expense row (date, description, category, amount, payer on group), totals + category breakdown block, member row with role chip, photo tile with caption + uploader |
| Feedback | Empty state (role-aware next action), skeletons matching each list, toast, inline banner (error / info / success), confirm dialog, upload progress list with per-file status and retry |
| Chips | Role (Organizer / Traveler), task status (To do / Done, with text), visibility ("Only you can see this" / "All trip members can see this"), category |

---

## 3. Screen inventory by flow

Each screen needs **desktop + phone**. States to draw are listed per screen; "Org/Trav" means organizer and traveler variants differ.

### A. Public, sign-in and invite join

| ID | Screen | Key states | Components | AC |
|---|---|---|---|---|
| A1 | **Landing** (done: Oat Seamless Header) | Phone layout still needed | Header, hero, how-it-works | — |
| A2 | **Sign in** | Default, loading, provider error, "signing in to join *Trip*" variant when arriving from an invite | Provider buttons, inline error | AC1 |
| A3 | **Invite landing / Join trip** | Valid invite (trip name, destination, dates, organizer, Join button), signed-out (sign in to join), already a member (redirect message), revoked/unavailable (410: "ask the organizer for a fresh link"), rate-limited, loading | Trip summary card, banner | AC1 |
| A4 | **Generic error pages** | 404 "not found or no access", 401 session expired, 500 with request ID | Empty state pattern | AC3, AC4, AC6, AC8 |

### B. My Trips and trip creation

| ID | Screen | Key states | Components | AC |
|---|---|---|---|---|
| B1 | **My Trips** (done: Dark Plum, needs nav/wording fix per D3) | Empty (first trip CTA), one trip, many trips, loading skeleton, phone | Trip cards, role chips, Create trip button | AC1 |
| B2 | **Create trip** (page or modal) | Empty form, validation (end before start, missing fields), time zone/currency fields per D1, submitting, server error | Form fields, date range picker | AC1 |
| B3 | **Trip created — share invite** | Invite link shown with Copy, Email invite, Go to trip | Copy field, success banner | AC1 |
| B4 | **Personal expense history** (`/api/me/personal-expenses`) | List of trips with ledgers incl. former trips ("You left this trip"), empty, loading | Trip rows with membership state | AC8 |

### C. Trip Overview

| ID | Screen | Key states | Components | AC |
|---|---|---|---|---|
| C1 | **Overview** | Org/Trav, next activity or none, my upcoming tasks or none, loading, phone | Trip header, next-activity card, my-tasks preview, quick links | AC1, AC2 |
| C2 | **Edit trip details** (organizer) | Default, validation, **dates strand itinerary items (409)** listing the items to move/remove, saving | Form, conflict banner with item list | AC1 |

### D. Ideas

| ID | Screen | Key states | Components | AC |
|---|---|---|---|---|
| D1s | **Ideas list** | Empty (suggest first idea), list with votes, voted vs not voted, Org sees "Schedule" on each, loading, phone | Idea cards, vote toggle, sort | AC2 |
| D2s | **Suggest idea** form | Default, validation (title, URL, cost), submitting | Form, cost field in trip currency | AC2 |
| D3s | **Schedule idea** (organizer) | Pick date within trip, optional time, prefilled title/location/notes, out-of-range error | Date/time pickers | AC2 |

### E. Itinerary

| ID | Screen | Key states | Components | AC |
|---|---|---|---|---|
| E1 | **Itinerary day-by-day** | Empty days, untimed items first, times in trip local time with zone label, Org has add/edit/remove, Trav read-only, loading, phone | Day sections, item rows | AC2, AC7, AC8 |
| E2 | **Add / edit item** (organizer) | Add direct (e.g. hotel check-in), edit, date out of range, remove confirm (warns linked tasks/expenses get unlinked) | Form, confirm dialog | AC2, AC7 |
| E3 | **Item detail** | Linked tasks and expenses, source idea | Detail sheet | AC2 |

### F. Tasks

| ID | Screen | Key states | Components | AC |
|---|---|---|---|---|
| F1 | **Shared checklist** | Empty, progress count (x of y done), filter To do / Done, unassigned tasks, Org has create/assign, loading, phone | Task rows, progress bar | AC2, AC7, AC8 |
| F2 | **My Tasks** | Empty ("nothing assigned"), list, overdue, phone | Task rows | AC2 |
| F3 | **Create / edit task** (organizer) | Title, assignee picker (active members), due date, link to itinerary item, validation | Form | AC2 |
| F4 | **Complete task** | Mark Done with optional note, 150 ms checkmark, done state shows note, who completed and when; traveler blocked on others' tasks | Checkbox, note sheet | AC2, AC7 |

### G. Expenses

| ID | Screen | Key states | Components | AC |
|---|---|---|---|---|
| G1 | **Expenses — Personal tab** | Empty, list, total + category breakdown, visibility note "Only you", Download report, loading, phone; former-member read-only variant | Tabs, totals block, expense rows | AC3, AC4, AC8 |
| G2 | **Expenses — Group tab** | Empty, list with payer, total + breakdown, visibility note "All members", edit/delete only on own entries (Trav) or all (Org), Download report | Same + payer column | AC3, AC4, AC5, AC7 |
| G3 | **Add / edit expense** | Defaults to active tab, shows visibility before saving, payer field on group, amount validation (positive, currency precision), link to itinerary item, delete confirm | Form, visibility chip | AC3, AC5 |
| G4 | **PDF report — Personal** | Header (trip, dates, currency, report date), total, category subtotals, rows; empty ledger (zero total); multi-page | Print layout | AC4 |
| G5 | **PDF report — Group** | Same plus Paid by column | Print layout | AC4, AC5 |
| G6 | **Download states** | Generating, failed with retry, denied | Toast/banner | AC4 |

### H. Photos

| ID | Screen | Key states | Components | AC |
|---|---|---|---|---|
| H1 | **Album grid** | Empty (upload first photos), grid with uploader names, loading skeleton, phone | Photo tiles | AC6 |
| H2 | **Upload** | Multi-select from phone/computer, optional captions, per-file progress, partial failure with retry per photo, too large / unsupported, expired upload | Upload list | AC6 |
| H3 | **Photo viewer** | Full photo, caption, uploader, prev/next, delete (own or organizer) with confirm | Lightbox | AC6 |

### I. People, invite management and leaving

| ID | Screen | Key states | Components | AC |
|---|---|---|---|---|
| I1 | **People** | Member list with roles; Org sees invite panel beside list; Trav sees list + Leave trip | Member rows, invite panel | AC1, AC8 |
| I2 | **Invite panel** (organizer) | Active link (copy), no active link, revoke confirm, replace confirm ("old link stops working"), rotate timeout | Copy field, confirms | AC1 |
| I3 | **Email invite** (organizer) | Email field, sending, accepted, failed with retry, rate limited | Form, status | AC1 |
| I4 | **Leave trip** (traveler) | Confirm explaining: tasks unassigned, lose shared access, keep personal expenses; after-leave screen linking to personal history | Confirm dialog | AC8 |

### J. Account

| ID | Screen | Key states | Components | AC |
|---|---|---|---|---|
| J1 | **Avatar menu** | Name, Personal expense history, Sign out | Menu | — |

**Count:** about 35 screens, most needing desktop + phone and 2–5 states.

---

## 4. Build order

1. **Foundations** — resolve D1–D4, then the component sheet (§2) and a fixed signed-in header + in-trip tabs.
2. **Fix B1 My Trips** to the agreed nav and wording, then **A2 Sign in, A3 Join, B2 Create trip, B3 Share invite**. This is AC1 end to end.
3. **C1 Overview, D Ideas, E Itinerary, F Tasks.** Covers AC2 and AC7.
4. **G Expenses + PDFs.** Covers AC3–AC5. Design the PDF layouts as their own pages.
5. **H Photos.** Covers AC6.
6. **I People, invites, leaving, B4 personal history.** Covers AC8.
7. **A4 error pages, C2 edit trip conflict, all remaining empty/error states, then phone passes for everything.**

## 5. Generating in Stitch

- Keep the **"Tripnest Weekend Scrapbook (Plum & Oat)"** design system active, and switch the project's default theme to it in Stitch first (the API couldn't).
- Generate each new screen **from the Oat Seamless Header landing** or the fixed My Trips screen as the reference, so header, paper colours, card frames and type stay identical. Use `generate_variants` / `edit_screens` off those, not fresh prompts from scratch.
- Put the same preamble in every prompt: *"Tripnest signed-in app, oat seamless header, in-trip tabs Overview · Ideas · Itinerary · Tasks · Expenses · Photos · People, plum #49283E primary, oat #F9F1E7 canvas, Nunito Sans 800 titles, DM Sans body, 12 px radius, 44 px targets, roles Organizer/Traveler, sample trip Goa Long Weekend 11–14 Dec 2026, INR."*
- Reuse the **PRD sample data** so screens line up with the acceptance tests: kayaking idea, Saturday kayaking item, task "Book four kayaks by Thursday", ₹7,000 personal flight, ₹1,200 → ₹1,350 group breakfast, three uploaded photos.
- Generate **one state per screen** (e.g. "Ideas — empty", "Ideas — organizer"), name them `Section — Screen — State — Desktop/Phone`, and group by flow on the canvas.
- Generate phone versions as separate MOBILE screens from their desktop parent.
- After each batch, hide anything rejected so the canvas only holds approved designs.
- Avoid decorative stickers over controls, neon, overlapping text and continuous motion (DESIGN.md).

## 6. Not designing in the first release

Expense splitting and settlements, multiple currencies, RSVPs, notifications, map view (PRD §8), plus anything left out under D5.
