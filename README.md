# FocusLens

**Most task apps tell you what you planned. FocusLens tells you what actually happened.**

You estimate a task at 45 minutes. It takes two hours. You do this every week and never
find out, because nothing you use measures the gap. FocusLens runs focus sessions against
your tasks, asks one five-second question afterwards, and turns the answers into plain
sentences: *"Coding tasks took 1.46x longer than you planned."*

> **Live demo:** <https://focuslens-two.vercel.app> — create an account in a few seconds, or
> sign in with Google.
>
> Running locally, `python -m app.seed` builds a demo account with four weeks of realistic
> history (`demo@focuslens.app` / `demo-focus-2024`), which is what the screenshots below show.

---

## Contents

- [What it does](#what-it-does)
- [Screenshots](#screenshots)
- [Notes and projects](#notes-and-projects)
- [Architecture](#architecture)
- [How the insights are calculated](#how-the-insights-are-calculated)
- [Running it locally](#running-it-locally)
- [Testing](#testing)
- [Project layout](#project-layout)
- [Design and accessibility decisions](#design-and-accessibility-decisions)
- [What I would improve next](#what-i-would-improve-next)

---

## What it does

| | |
|---|---|
| **Plan** | Quick-add parses one line: `Write the API docs #focuslens ~45m !today` creates the task, assigns the project, sets a 45-minute estimate and a due date. |
| **Focus** | Pomodoro, countdown or flow timer with looping focus sounds and an optional browser notification. The timer survives a backgrounded tab and a page refresh. |
| **Check in** | After each session: *did you finish?*, *energy 1–5*, *what distracted you?* Three taps, under five seconds. |
| **Learn** | Best-hours heatmap, estimate accuracy per project, top distractions, and which sound actually helps. |
| **Reality check** | Compares today's planned minutes against what you really manage on this weekday, and offers to move the overflow to tomorrow. |
| **Weekly report** | Generated every Sunday night: three to five sentences about the week, built from rules, not adjectives. |
| **Write it down** | Notes live beside the work: filed under a project, searchable, pinnable, autosaving, with a choice of backgrounds. |
| **Step away** | Recurring break reminders — water, stretch, eyes, posture — that ring until you answer them. Separate from the focus timer. |
| **Boards** | A canvas for the thinking that will not fit in a list: sticky notes, text and shapes, with pan, zoom and undo. |
| **Seven palettes** | Light, Dark, Nature, Cozy, Ocean, Dusk and Paper, plus "follow my system". One switch in the top bar, the full set in Settings. |

---

## Screenshots

### Today
The greeting, summary chips, quick-add with inline parsing hints, and the reality-check bar
when the plan is bigger than the day.

![Sign in](docs/screenshots/login.png)

![Today screen](docs/screenshots/today.png)

### Focus timer
A side panel on desktop, a popover under the top bar on phones.

![Focus timer](docs/screenshots/timer.png)

### Insights
Every chart title states the finding in words, so the chart confirms a sentence rather than
asking you to infer one.

![Insights screen](docs/screenshots/insights.png)

### Weekly report
![Weekly report](docs/screenshots/reports.png)

### On a phone
The sidebar becomes a drawer; the timer becomes a popover.

<p>
  <img src="docs/screenshots/today-phone.png" alt="Today on a phone" width="300">
  <img src="docs/screenshots/timer-phone.png" alt="Timer popover on a phone" width="300">
</p>

---

## Notes and projects

**Notes** are free-form and may optionally be filed under a project. The list is ordered
pinned-first, then most recently edited, and `?search=` matches the title and the body.
Edits save on a short debounce rather than behind a Save button, so a note is never lost by
navigating away; the list deliberately reorders only on reload, so a note does not jump out
from under the cursor while it is being typed in. Deleting a project keeps its notes and
tasks — they simply lose the label — which is why the foreign key is `ON DELETE SET NULL`
rather than a cascade.

**Projects** are created, renamed, recoloured and deleted from the sidebar. The six colours
offered are the same validated set the API assigns automatically, so a hand-picked project
sits beside a generated one without clashing, and adjacent pairs stay distinguishable under
the common forms of colour blindness.

---

## Architecture

```mermaid
flowchart LR
    subgraph Browser
        UI["React 18 + TypeScript<br/>Vite · Tailwind · TanStack Query"]
        A["HTML Audio<br/>looping focus sounds"]
        N["Notification API"]
    end

    subgraph Server["FastAPI (Python 3.11)"]
        R["Routers<br/>auth · tasks · sessions · insights · reports"]
        S["Services<br/>quick_add · sessions · capacity · insights · reports"]
        J["APScheduler<br/>weekly report job"]
    end

    subgraph Postgres
        T[("Tables<br/>users · projects · tasks<br/>focus_sessions · check_ins")]
        V[["View: session_quality<br/>the one scoring rule"]]
    end

    UI -- "JSON + JWT" --> R
    UI --> A
    UI --> N
    R --> S
    S -- "SQL, not Python loops" --> V
    V --> T
    S --> T
    J --> S
```

**Three decisions worth calling out.**

**1. The timer stores timestamps, never tick counts.** A countdown that decrements a
variable every second is wrong the moment the tab is backgrounded, the laptop sleeps, or
the page reloads. Instead the server stores `started_at`, `paused_seconds` and
`extended_minutes`, and derives:

```
elapsed   = (now - started_at) - paused_seconds - current_pause
remaining = (planned_minutes + extended_minutes) * 60 - elapsed
```

The client re-anchors on every server reply, recording the local clock reading at the
moment it arrived, then recomputes from `Date.now()`. That is immune both to tab throttling
and to clock skew between browser and server. A one-second interval exists only to trigger
re-renders — it never holds the value.

**2. The scoring rule is defined exactly once, in SQL.** `session_quality` is a view, so the
API, the weekly report and any ad-hoc query cannot disagree about what a "good session" is.

**3. Every time is stored in UTC and read back in the user's timezone.** "Best hours" means
the hours *you* lived through. The queries do the conversion in the database
(`started_at AT TIME ZONE :tz`), which is also what makes "due today" and the daily focus
total line up with your actual day rather than the server's.

---

## How the insights are calculated

### Focus quality (0–100)

One score per checked-in session, defined in the `session_quality` view:

```sql
GREATEST(0, LEAST(100,
      (energy - 1) * 25                                  -- energy 1..5 mapped onto 0..100
    - CASE WHEN finished = 'no' THEN 15 ELSE 0 END       -- nothing planned got done
    - 10 * distraction_count                             -- 'nothing' is not a distraction
))
```

Energy 1 maps to 0 and energy 5 to 100, so the whole 0–100 range is used. Only `completed`
sessions with a check-in appear in the view; stopped and abandoned sessions are kept as
history but never scored.

### Capacity and the reality check

Capacity is **the average total focus minutes on the same weekday over the last four weeks**.
Someone who reliably manages 90 minutes on a Friday should not be told that a six-hour
Friday plan is fine. The average is taken over *daily totals*, not sessions, so a day of
many short sessions and a day of one long one count equally:

```sql
WITH daily AS (
    SELECT (started_at AT TIME ZONE :tz)::date AS local_day, SUM(actual_minutes) AS minutes
    FROM focus_sessions
    WHERE user_id = :user_id AND status = 'completed'
    GROUP BY local_day
)
SELECT AVG(minutes) FROM daily WHERE EXTRACT(ISODOW FROM local_day) = :isodow
```

With fewer than two matching weekdays it falls back to the overall daily average; with no
history at all it reports nothing rather than guessing. When the plan exceeds capacity,
the trim suggestion picks the **largest** estimates first — moving one big task beats
moving four small ones.

### Estimate accuracy

Per task, `SUM(actual_minutes) / estimate_minutes`, aggregated per project. Only tasks that
were both estimated *and* actually worked on are counted, so an untouched backlog cannot
flatter the ratio.

### Best hours

Sessions grouped by `ISODOW` and `HOUR` of the local timestamp, averaged. The headline picks
the best **two-hour** window; a window needs at least two sessions behind it before the app
will make a claim about it.

### Sound vs focus

Average quality per sound — but the headline only names a winner once a sound has **at least
five sessions** behind it. Below that it says so instead, rather than drawing a conclusion
from three data points.

### Weekly report

Six rules, each of which stays silent without enough evidence; at most five sentences are
kept. Example output from the seeded demo account:

> - You focused for 17h 55m across 28 sessions, 21% more than the week before.
> - Your sharpest stretch was 9 am to 11 am, scoring 90.4 out of 100 across 12 sessions.
> - Phone was your most common distraction, affecting 8 of 28 sessions.
> - You focused best with brown noise playing (69.0 out of 100 across 5 sessions).
> - You finished 13 tasks, the same as last week.

---

## Running it locally

**Requirements:** Docker and Docker Compose. Nothing else.

```bash
git clone <your-fork-url> FocusLens
cd FocusLens
cp .env.example .env          # defaults work as-is for local development
docker compose up --build
```

| Service | URL |
|---|---|
| Web app | <http://localhost:5173> |
| API docs (Swagger) | <http://localhost:8000/docs> |
| Postgres | `localhost:5433` |

Migrations run automatically on API start. To load the demo account:

```bash
docker compose exec api python -m app.seed          # create it
docker compose exec api python -m app.seed --reset  # rebuild it from scratch
```

> **Ports already in use?** `API_PORT` and `WEB_PORT` in `.env` set the published host
> ports; change them and re-run `docker compose up -d`. Remember to point `VITE_API_URL`
> at the new API port.

### Running without Docker

```bash
# API
cd api
python -m venv .venv && source .venv/bin/activate   # Windows: .venv\Scripts\activate
pip install -r requirements.txt
export DATABASE_URL=postgresql+psycopg://focuslens:focuslens@localhost:5432/focuslens
alembic upgrade head
uvicorn app.main:app --reload

# Web
cd web
npm install
npm run dev
```

> **Note for Windows machines with Smart App Control / WDAC enabled:** Vite's bundler
> (Rollup) ships an unsigned native binary that such a policy blocks, so `npm run dev`
> fails locally with `ERR_DLOPEN_FAILED`. Running the web service through Docker avoids it
> entirely, which is why Compose is the documented path.

### Enabling "Continue with Google"

Google sign-in is **off by default**: with no client id configured, the API reports the
provider as unavailable and the button is not rendered at all, so there is no dead control
to click. To switch it on:

1. Create an **OAuth 2.0 Client ID** of type *Web application* in the
   [Google Cloud console](https://console.cloud.google.com/apis/credentials).
2. Add your site to **Authorised JavaScript origins** — `http://localhost:5173` for local
   development.
3. Put the client id in `.env` and restart the API:

```bash
GOOGLE_CLIENT_ID=your-client-id.apps.googleusercontent.com
```

No client *secret* is needed. The browser completes the sign-in with Google and receives an
ID token; `POST /api/auth/google` then verifies that token's signature, audience, issuer and
expiry against Google's public keys before trusting a single claim in it. Only the `sub` and
a **verified** email are acted on — an unverified address is rejected, because anyone can
put an arbitrary unverified address on a Google account and it would otherwise be a way to
claim somebody else's FocusLens account.

An account is matched on Google's `sub` first, since that survives an email change. Failing
that it falls back to the verified email, which links a Google sign-in to an account that was
originally created with a password rather than creating a duplicate. Accounts created through
Google store no password hash at all, and the password form refuses them.

### Regenerating the focus sounds

The five looping sounds are synthesised, not sampled, so the repository carries no
third-party audio licensing. Each is a 6-second mono WAV that crossfades its own tail into
its head, so looping it is inaudible:

```bash
python scripts/generate_sounds.py
```

---

## Testing

```bash
docker compose exec -e DATABASE_URL=postgresql+psycopg://focuslens:focuslens@db:5432/focuslens_test \
  api python -m pytest
```

**54 tests**, covering auth and cross-user isolation, quick-add parsing, task filters,
session timing, the check-in, the `session_quality` view, capacity, the insight endpoints,
weekly reports and the CSV export.

They run against **real PostgreSQL**, not SQLite — the insight logic lives in SQL views and
timezone-aware queries, so a SQLite suite would be testing something the app never runs.
Each test gets a clean schema built from the actual migrations.

The timing tests are the ones worth reading. This one asserts that a laptop asleep for an
hour does not consume an hour of focus time:

```python
def test_elapsed_time_ignores_wall_clock_gaps_while_paused() -> None:
    start = datetime(2026, 12, 18, 9, 0, tzinfo=UTC)
    session = FocusSession(..., started_at=start, status="paused",
                           paused_at=start + timedelta(minutes=5))
    much_later = start + timedelta(minutes=65)       # five minutes of work, an hour asleep
    assert elapsed_seconds(session, at=much_later) == 5 * 60
    assert remaining_seconds(session, at=much_later) == 20 * 60
```

**CI** (GitHub Actions) runs on every push and pull request: the API suite against a
Postgres service container, `alembic check` to prove the migrations and the ORM models have
not drifted apart, plus a TypeScript typecheck and production build of the frontend.

---

## Project layout

```
FocusLens/
├── api/
│   ├── app/
│   │   ├── models.py          # SQLAlchemy 2.0 ORM, every row scoped by user_id
│   │   ├── routers/           # auth, projects, tasks, sessions, today, insights, reports, export
│   │   ├── schemas/           # Pydantic v2 request/response models
│   │   ├── services/
│   │   │   ├── quick_add.py   # the one-line task parser
│   │   │   ├── sessions.py    # timing derived from timestamps
│   │   │   ├── capacity.py    # weekday capacity, in SQL
│   │   │   ├── insights.py    # every insight query
│   │   │   ├── reports.py     # rule-based weekly sentences
│   │   │   └── scheduler.py   # APScheduler, Mondays 00:15 UTC
│   │   └── seed.py            # four weeks of demo data with planted patterns
│   ├── alembic/versions/      # 0001 tables · 0002 session_quality view
│   └── tests/
├── web/
│   └── src/
│       ├── components/        # AppShell, TimerPanel, CheckInCard, charts/
│       ├── hooks/             # useFocusSession, useTicker
│       ├── lib/               # api client, auth, sounds, formatting
│       └── pages/             # Today, Tasks, Insights, Reports, Settings, Login
├── scripts/generate_sounds.py
├── docker-compose.yml
└── .github/workflows/ci.yml
```

---

## Design and accessibility decisions

- **The design system lives in `tailwind.config.js`**, not scattered hex literals. Screens
  say `bg-card text-ink-soft`, so the palette is changed in one place.
- **A theme is one token swap.** Every colour is a CSS variable holding an RGB triple, so
  Tailwind's opacity modifiers still work (`bg-ink/25` compiles to `rgb(var(--ink) / 0.25)`).
  Switching theme rewrites one block of variables; no component names a colour or knows
  which theme is on. Adding Nature, Cozy, Ocean, Dusk and Paper was six short CSS blocks and
  no component changes, because each only states what differs from the light default.
  Dark is a deliberate set of steps, not an inverted light palette — on a dark surface depth
  comes from a lit top edge rather than a drop shadow, which would otherwise read as mud.
- **A board is stored as one document, not a table of items.** A canvas is edited as a
  whole — drag one sticky and several items' z-order can change — so saving it as a single
  JSONB document keeps an edit atomic and avoids a fan-out of row updates. Undo is a stack
  of snapshots for the same reason: at 300 items a snapshot is cheap, and far less
  error-prone than inverting every edit.
- **Break reminders are anchored on the server.** `due_at` is `last_fired_at + interval`, so
  the countdown is the same after a reload and in a second tab instead of each one starting
  its own — the same reasoning as the focus timer.
- **The reminder rings until it is answered.** The whole premise is that you were absorbed
  in something, so a toast that fades after five seconds is a toast you will never see.
- **No flash of the wrong theme.** A nine-line inline script in `index.html` sets
  `data-theme` before first paint; `lib/theme.tsx` owns the choice from then on.
- **The week strip on Today is real data**, not seven decorative letters — completed focus
  minutes per day, bucketed in the user's own timezone.
- **Charts are captioned with their finding.** A chart titled *"Estimate accuracy"* makes the
  reader do the work; *"Coding tasks took 1.46x longer than you planned"* does not.
- **Every chart has a table view.** The categorical palette's contrast against white is
  below 3:1, so a text alternative is a requirement, not a nicety.
- **The heatmap uses one hue, light to dark.** It encodes magnitude, so a sequential ramp is
  correct and a rainbow would imply categories that do not exist.
- **The project palette was validated, not eyeballed.** My first palette put `#3355E8` (blue)
  next to `#7C3AED` (purple); under protanopia those are ΔE 1.5 apart — effectively the same
  colour — and only 10.8 apart with full colour vision. It was replaced with a palette that
  passes adjacent-pair CVD separation.
- **44px minimum touch targets, visible keyboard focus rings**, `aria-pressed` on every
  toggle chip, and `aria-live` on the heatmap readout.
- **Every note background carries its own ink**, because a tinted surface needs its own
  contrast; all of them clear 4.5:1 for body text. The default background is the exception
  — it points at the app's own tokens, so it follows light and dark with everything else.
- **Errors say what to do.** `"That line has no task title — add some words describing the
  task."` rather than `400 Bad Request`.
- Login returns the same message for an unknown email and a wrong password, so the endpoint
  does not reveal which addresses are registered.

---

## What I would improve next

1. **Breaks are configured but not enforced.** The panel collects break and long-break
   lengths and states the four-session rule, but the app does not yet run the break timer
   itself. That is the most visible gap.
3. **Confidence intervals on the claims.** "You focus best at 9 am" from eleven sessions
   deserves a hedge. I gate claims on minimum sample sizes, but I would rather show the
   uncertainty than hide thin data.
4. **Refresh tokens.** Access tokens currently last a week, which is a usability-over-
   security trade I would not make for a real deployment.
5. **Idle detection.** A session left running while you go to lunch records lunch as deep
   work. Watching for input idleness and prompting would make `actual_minutes` more honest.
6. **Server-driven insight caching.** The insight queries are fast at demo scale but scan
   every session in range; at a year of history they want a materialised view refreshed
   nightly.
7. **End-to-end tests.** The backend is well covered and the frontend typechecks, but there
   is no Playwright suite driving the real timer through pause, refresh and check-in.

---

## Tech stack

**Backend** — Python 3.11, FastAPI, SQLAlchemy 2.0, Alembic, Pydantic v2, PostgreSQL 16,
JWT (python-jose) with bcrypt password hashing, APScheduler.

**Frontend** — React 18, TypeScript, Vite, Tailwind CSS, React Router, TanStack Query,
Chart.js via react-chartjs-2, lucide-react icons.

**Infrastructure** — Docker Compose (api, db, web) for local work, GitHub Actions for
CI, and two Vercel projects in production: `web/` as a static Vite build and `api/` on
Vercel's Python runtime, with Postgres on Neon.

### Deploying your own copy

Both Vercel projects build from this one repository, each with its own root directory:

| Project | Root directory | Framework |
| --- | --- | --- |
| web | `web` | Vite |
| api | `api` | FastAPI (Python 3.12) |

The API reads its configuration from the environment, so set these on the api project:

| Variable | Notes |
| --- | --- |
| `DATABASE_URL` | Injected by the Neon integration. Any `postgresql://` URL works — the app rewrites the scheme to psycopg 3 itself. |
| `SECRET_KEY` | `python -c "import secrets; print(secrets.token_urlsafe(48))"` |
| `CORS_ORIGINS` | The web project's URL, exactly, with no trailing slash. |
| `GOOGLE_CLIENT_ID` | Optional. Leave blank to hide the Google button. |
| `RUN_SCHEDULER` | `false` — serverless functions are frozen between requests, so the weekly-report scheduler cannot run in-process there. |

Set `VITE_API_URL` on the web project to the api project's URL. Vite reads it at build
time, so changing it needs a redeploy, not just a restart.

Migrations do not run on deploy. Point Alembic at the unpooled connection string and
run `alembic upgrade head` once against the hosted database before first use.
