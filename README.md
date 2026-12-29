# CampusPulse

CampusPulse is one place for everyday campus life at VIT Vellore. It was built for the AWS ShipIt Challenge by Techfest IIT Bombay.

Students sign in, then use the same app for hostel Wi-Fi, mess notes, library seats, events, and the Quick-Board. Staff accounts can resolve Wi-Fi tickets, post official notices, print library QR codes, and open analytics.

Live app: [https://ks0rm2ki50.execute-api.ap-south-1.amazonaws.com](https://ks0rm2ki50.execute-api.ap-south-1.amazonaws.com)

The deployed stack is `campuspulse` in `ap-south-1`. A new deploy updates that stack in place, so the API URL stays the same.

## Features

These are the features implemented in this repository.

1. **Live Campus Pulse** — a 0–100 score from stored Wi-Fi, mess, and library data, plus a Best Move Right Now suggestion.
2. **Hostel Wi-Fi** — reports for MH-A to MH-D and Ladies' Hostel A–D, with automatic IT escalation.
3. **Mess Pulse** — meal notes, ratings, dish tags, and skip-meal pledges.
4. **Library seats** — Periyar EVR Central Library zones with a 2-hour check-in. Each zone has a client-side QR code that opens `/checkin/:zoneId`. Scanning with the phone camera, or opening that link, checks the signed-in student in. Manual check-in still works. One active seat per student.
5. **Quick-Board** — lost and found, cab splits, and study pods.
6. **Events and notices** — staff post a title, verified venue, IST date and time, category, and optional link. Students filter, mark Interested, and download an `.ics` file. Notices hide two hours after the start time.
7. **My activity** — your reports, tickets, check-ins, ratings, and posts.
8. **Email alerts** — optional Profile opt-in. CampusPulse subscribes the student email to the SNS topic with a filter on that student's id. Confirm the Amazon SNS subscription email before ticket mail can arrive. In-app notifications stay on either way.
9. **AI Campus Brief** — sentiment and complaint themes from stored mess comments and Wi-Fi notes. If Comprehend is unavailable, the brief uses a local keyword fallback and labels that source on the card.
10. **Staff dashboard** — ticket status, board moderation, analytics charts with CSV export, a printable QR sheet, system health links, and an email preview.

Sample rows are labelled **Sample data**. Counts on screen come from the store. This README does not claim real campus usage totals.

## Architecture

```mermaid
flowchart LR
  Browser["Browser PWA"] --> APIGW["API Gateway HTTP API"]
  Browser --> Cognito["Amazon Cognito"]
  APIGW --> Lambda["Lambda campuspulse-api"]
  Lambda --> DDB["DynamoDB campuspulse-prod"]
  Lambda --> S3["S3 frontend bucket"]
  Lambda --> Comprehend["Amazon Comprehend"]
  Lambda --> SNS["Amazon SNS"]
  Cognito --> APIGW
  CloudWatch["CloudWatch dashboard and alarms"] --> SNS
  Budgets["AWS Budgets"] --> AlertMail["Alert email"]
```

| Service | Role |
| --- | --- |
| Amazon API Gateway HTTP API | Public URL. JWT authorizer on writes and personal routes |
| AWS Lambda `nodejs22.x` | API, Pulse Engine, AI brief, and S3 frontend reads |
| Amazon DynamoDB | Single table, on-demand, TTL. Keys are `pk`, `sk`, and `ttl` |
| Amazon S3 | Zero-build HTML, CSS, and JavaScript frontend |
| Amazon Cognito | Sign-up, email verification, login, password reset, `admins` group |
| Amazon SNS | Ticket-status email to opted-in students, and ops mail for alarms |
| Amazon CloudWatch | Dashboard `campuspulse`, plus alarms on Lambda errors and API 5xx |
| AWS Budgets | Monthly budget with actual and forecast notices |
| Amazon Comprehend | `DetectSentiment` and `DetectKeyPhrases` in `ap-south-1` |
| Amazon CloudWatch Logs | 7-day Lambda logs |

Public reads stay open. `POST /api/*` (except `/api/auth/*`), `/api/me`, and `/api/admin` require a Cognito ID token. Lambda takes identity from the verified JWT claims.

Briefs are cached in DynamoDB.

## Campus names

Display names come from public VIT pages. Internal ids stay stable so the live table can be updated in place.

- Men's hostel blocks MH-A Albert Einstein, MH-B Swami Vivekananda, MH-C Rabindranath Tagore, MH-D Nelson Mandela, and ladies' hostel letter codes LH A–D: [https://vit.ac.in/campuslife/hostels](https://vit.ac.in/campuslife/hostels). The same page lists night canteens from 10:30 PM to 12:30 AM.
- Periyar EVR Central Library floors: [https://vit.ac.in/academics/library](https://vit.ac.in/academics/library)
- Silver Jubilee Tower: [https://vit.ac.in/about/infrastructure/silver-jubilee-tower](https://vit.ac.in/about/infrastructure/silver-jubilee-tower)
- Technology Tower: [https://vit.ac.in/about/infrastructure/technology-tower](https://vit.ac.in/about/infrastructure/technology-tower)
- Pearl Research Park: [https://vit.ac.in/about/infrastructure/prp-block](https://vit.ac.in/about/infrastructure/prp-block)
- G.D. Naidu Block, and the GDN canteen opposite it: [https://vit.ac.in/about/infrastructure/gdnaidu-block](https://vit.ac.in/about/infrastructure/gdnaidu-block)
- Food Court: [https://vit.ac.in/campuslife/hostels](https://vit.ac.in/campuslife/hostels)

Mess labels stay generic: Veg Mess, Non-Veg Mess, Special Mess, Night Canteen. Ladies' hostel personal names are not mapped to letter codes on the official hostel page, so the app uses Ladies' Hostel A–D.

## Run locally

Requires Node.js 22 or newer.

```bash
node server.js
```

Open [http://localhost:3000](http://localhost:3000). With `USER_POOL_ID` unset, the same handler uses an in-memory store and local auth. The verify and reset screens show the preview code.

Demo accounts used by the live app and the local preview:

- Student: `demo.student@campuspulse.app` / `CampusPulse#Demo1`
- Staff: `demo.admin@campuspulse.app` / `CampusPulse#Admin1`

## Tests

```bash
node --test backend/tests/*.test.js
```

Or:

```bash
npm test
```

## Deploy with SAM

This updates the existing stack. Do not create a second stack and do not rename the HTTP API.

You need the AWS CLI, the AWS SAM CLI, and Node.js. Set `ALERT_EMAIL` to the address that should receive budget and alarm mail. The template has no default alert address.

```bash
ALERT_EMAIL=you@example.com bash infra/deploy.sh
```

`infra/deploy.sh` runs `sam build` and `sam deploy` for stack `campuspulse` in `ap-south-1`, syncs the frontend, creates the two demo users if needed, sets permanent passwords, adds the staff user to `admins`, seeds sample data, refreshes labelled sample rows with `infra/seed-samples.sh`, and prints the stack URL.

The printed URL for the current stack is:

```text
CAMPUSPULSE_URL=https://ks0rm2ki50.execute-api.ap-south-1.amazonaws.com
```

Re-running the script updates the same stack.

To refresh labelled sample events, tickets, and analytics readings on the existing table without redeploying:

```bash
bash infra/seed-samples.sh
```

That script calls the live API. The API inserts any missing sample rows and leaves real student posts, staff edits, and archived sample notices alone.

### Console notes

- Cognito sends verification and reset codes by email. The default Cognito mailer has a low daily cap. If a new account never receives a code, check the user pool message delivery settings in the Cognito console.
- No extra console click is required for the demo users. `deploy.sh` creates them with `admin-create-user` and `admin-set-user-password --permanent`.
- Comprehend must be available in `ap-south-1`. If a call fails, the brief falls back to local keywords and says so.
- After deploy, open the SNS subscription email sent to the alert address and confirm it. Until that confirmation, CloudWatch alarm mail cannot arrive.
- AWS Budgets may send its own confirmation or first-budget notice to the same address. Open it if AWS asks you to confirm the budget contact.
- A student who turns on email alerts in Profile receives a separate SNS subscription email. Ticket mail starts only after that student confirms it. SNS filter-policy changes can take a few minutes to apply.
- Staff can open the CloudWatch dashboard named `campuspulse` in `ap-south-1` from the System health card. The dashboard shows Lambda invocations, errors, and duration p95; API 4xx, 5xx, and latency; and DynamoDB consumed capacity and throttles.
- SNS publish or subscribe failures are logged and do not block the ticket update. In-app notifications still go out.

## API

| Method | Path | Auth | Purpose |
| --- | --- | --- | --- |
| GET | `/api/health` | Public | Liveness and store mode |
| GET | `/api/config` | Public | Auth mode, hostels, demo labels |
| GET | `/api/pulse` | Public | Score, Best Move, alerts |
| GET | `/api/brief` | Public | AI Campus Brief |
| GET | `/api/wifi` | Public | Heatmap and tickets |
| POST | `/api/wifi/reports` | Signed in | Wi-Fi report |
| GET | `/api/mess` | Public | Mess pulse |
| POST | `/api/mess/:id/ratings` | Signed in | Rating and comment |
| GET | `/api/library` | Public | Zone occupancy |
| POST | `/api/library/:zoneId/checkin` | Signed in | 2-hour check-in, including QR deep links |
| GET | `/api/board` | Public | Quick-Board |
| POST | `/api/board` | Signed in | Create a post |
| GET | `/api/events` | Public | Upcoming notices |
| GET | `/api/events/:id/ics` | Public | Calendar file |
| POST | `/api/events/:id/rsvp` | Signed in | Mark or clear Interested |
| POST | `/api/events` | Signed in | Rejected. Students cannot post official notices |
| GET | `/api/me` | Signed in | Profile, check-in, notifications |
| GET | `/api/me/activity` | Signed in | Your campus activity |
| GET | `/api/me/events` | Signed in | Upcoming notices with your Interested state |
| POST | `/api/me/alerts` | Signed in | Opt in or out of ticket email |
| GET | `/api/admin` | Staff | Tickets and board moderation |
| GET | `/api/admin/analytics` | Staff | Charts from stored rows |
| GET | `/api/admin/analytics.csv` | Staff | CSV export |
| GET | `/api/admin/health` | Staff | Dashboard and budget links |
| GET | `/api/admin/email-preview` | Staff | Ticket email preview |
| POST | `/api/admin/events` | Staff | Post a notice or event |
| POST | `/api/admin/events/:id/archive` | Staff | Archive a notice or event |
| POST | `/api/auth/*` | Local preview only | Local signup, login, reset |

## Pulse Engine

`backend/src/pulse-engine.js` is deterministic:

- **Score** = 40% Wi-Fi health + 30% mess satisfaction + 30% library availability
- **Best Move** cross-reads outages, quiet library seats, mess crowd, and open study pods
- **Alerts** fire on 3+ Wi-Fi outages in one block within 2 hours, library zones above 85% capacity, and repeated mess flags
- **Escalation** writes an IT ticket at the same 3-report threshold

Skip pledges estimate waste prevented at about 0.35 kg per meal. That figure is an estimate used by the app, not a measured campus total.

## Project layout

```
backend/src/index.js          Lambda handler and routes
backend/src/auth.js           JWT claims and local identity
backend/src/ai-brief.js       Comprehend brief with keyword fallback
backend/src/campus.js         Verified campus display names
backend/src/alerts.js         SNS ticket email, subscribe, and local outbox
backend/src/analytics.js      Staff charts and CSV from stored rows
backend/src/store.js          DynamoDB or in-memory store
backend/tests/*.test.js       node:test coverage
frontend/                     PWA shell, logo, icons, and vendored QR libraries
infra/template.yaml           AWS SAM
infra/deploy.sh               In-place deploy and demo users
infra/seed-samples.sh         Idempotent labelled sample refresh
server.js                     Local preview on port 3000
```

## Author

Nikitha Bharath ([nikithabharath11-collab](https://github.com/nikithabharath11-collab))
