# LEVEL UP

  **A personal self-improvement companion that turns your daily habits, training, nutrition, study and wellbeing into levels, streaks and a GitHub-style activity graph.** One codebase, two apps: a **web app** (Next.js) and an **Android app** (Expo), sharing one TypeScript core and one Supabase (Postgres) backend.

  The web app runs on its own in **demo mode**, with a full sample account stored in your browser, so you can try everything with no backend and no sign-up.

  > **Status.** The web app is built, tested and runs end to end in demo mode. **Nothing has been run against a real Supabase project or on a physical phone yet**; see [What has and has not been verified](#what-has-and-has-not-been-verified) before you rely on it.

  | Dashboard (desktop) | Dashboard (mobile) |
  |---|---|
  | ![Dashboard on desktop](docs/screenshots/dashboard-desktop.png) | ![Dashboard on mobile](docs/screenshots/dashboard-mobile.png) |

  ![Progress page with the contribution graph, weekly challenges and achievements](docs/screenshots/progress-desktop.png)

  ## Contents

  - [Features](#features)
  - [Quick start (demo mode, no backend)](#quick-start-demo-mode-no-backend)
  - [Tech stack](#tech-stack)
  - [Project layout](#project-layout)
  - [Design system](#design-system)
  - [The contribution graph](#the-contribution-graph)
  - [Scripts](#scripts)
  - [Connect Supabase](#connect-supabase-step-by-step)
  - [Verification](#verification)
  - [Security model](#security-model)
  - [Dependency notes](#dependency-notes)
  - [Feature notes by phase](#feature-notes-by-phase)
  - [What has and has not been verified](#what-has-and-has-not-been-verified)
  - [Known limits](#known-limits)
  - [Possible next steps](#possible-next-steps)

  ## Features

  Two separate levels sit at the heart of the app: **LIFE LEVEL** (earned from XP for habits, goals, workouts and focus sessions) and **BODY LEVEL** (earned only from verified weight milestones). They never read each other's data.

  | Area | Web page | What you get |
  |---|---|---|
  | **Dashboard** | `/dashboard` | LIFE LEVEL hero with XP, activity streak and achievements; today's progress; BODY LEVEL; the permanent **NO GOON challenge** with one-tap check-in; steps; the contribution graph; habits, goals, nutrition, weight; study / water / sleep / mood strip; weekly steps. |
  | **Habits** | `/habits` | Daily habits with completion, streak chips, archive, today's completion ring. |
  | **Goals** | `/goals` | Goals with optional target dates (due-in / overdue), complete, delete. |
  | **Fitness** | `/fitness` | Weight log and trend chart with goal line, body measurements (waist, chest, hips, arm, thigh, neck) in **one large chart with a measurement selector**, workouts with weekly totals, 30-day steps. |
  | **Nutrition** | `/nutrition` | Search the **Indian Nutrient Databank** (Anuvaad INDB 2024.11, 1,014 foods, with categories, household portions and extra nutrients; the only searchable food source), log grams per meal (breakfast / lunch / dinner / snacks), calorie ring, macro shares, private meal photos. |
  | **Body Vision** | `/body-vision` | BODY LEVEL, private progress photos (front / side / back) in a dated timeline, **before/after comparison**, measurement trend charts, milestones with weigh-in verification, projected date (always a range), calorie-deficit calculator. | 
  | **Academics** | `/academics` | Pomodoro focus timer (server-timed), study analytics, planner, DSA tracker, placement preparation and applications tracker. |
  | **Lifestyle** | `/lifestyle` | Sleep (averages, 7-night chart), water (ring, 7-day chart, quick add), daily routines. |
  | **Mind** | `/mind` | Mood and energy check-ins, private journal with prompts and search. |
  | **Self-care** | `/selfcare` | Skincare, haircare and grooming schedules with due dates. |
  | **Progress** | `/progress` | Activity streak, last-7-days stats, weekly challenges, the **contribution graph**, 14/30/90-day trends, 24 achievements. |
  | **Settings** | `/settings` | Display name and timezone, data export (JSON), a per-element **Text effects** editor (glow, gradient, animation, typography), a demo-data reset (demo mode only) and type-to-confirm account deletion (with a backend). |

  Responsive from phone to desktop: a compact sidebar on large screens, and a floating tab bar plus a "More" sheet on tablets and phones.

  ## Quick start (demo mode, no backend)

  You need **Node.js** and **npm** (developed and tested on Node 26.1). Nothing else.

  ```bash
  npm install          # once, from the repository root
  npm run web          # development server on http://localhost:3000
  ```

  Open <http://localhost:3000>. There is no sign-in or sign-up screen in demo mode: the browser creates the sample account for you and lands on the **Dashboard**.

  For a production-style run (faster, uses less memory):

  ```bash
  npm run build:web
  npm run start -w @levelup/web     # http://localhost:3000
  ```

  > The production build downloads the **Hanken Grotesk** and **Big Shoulders** fonts from Google Fonts once (via `next/font`) and self-hosts it, so the first build needs internet access. The running site makes no external font request.

  ### What demo mode is (and is not)

  - It is chosen **at build time**: if `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` are **not** both set, the web app uses an in-browser stand-in for Supabase (`apps/web/src/demo`). A build made with those variables never contains a reachable demo path.
  - **All data stays in your browser** (`localStorage`). Nothing is sent anywhere. Clear site data and it starts fresh.
  - The sample account is generated from a fixed random seed relative to *today*, so it always looks the same and always ends today. It holds up to about a year of habit, workout and focus history plus the last month or two of everything else, and uses the **same rules as the real backend** (XP caps, streaks, BODY LEVEL verification, achievements) rather than typed-in numbers. Food entries are real USDA records.
  - There is no demo banner and no sign-in. **Settings > Demo data > Reset demo data** wipes the browser's demo data and recreates the sample account (use it after pulling updates that change the sample data).
  - **Demo sign-in is not real security.** There is no password prompt; there is nothing to protect. Because there is no sign-in screen, there is no Sign out button in demo mode (it appears automatically when Supabase is connected).
  - Android needs a real Supabase project; demo mode is web-only.

  ## Tech stack

  | Layer | Technology |
  |---|---|
  | Web | Next.js 16 (App Router, Turbopack), React 19.3, Tailwind CSS 3, `next/font` (Hanken Grotesk, Big Shoulders), GSAP (the headline text effect) |
  | Android | Expo (React Native 0.88), NativeWind, Health Connect for steps |
  | Shared core | TypeScript package `@levelup/shared`: level maths, validation, data-access functions, types |
  | Data | Supabase: Postgres with row-level security, Auth, private Storage bucket |
  | State | TanStack Query (server data) + Zustand (toasts) |
  | Tests | Vitest (shared logic, web components with jsdom, demo backend), PGlite for the SQL |

  No AI and no external API is used anywhere, and no API key is needed. Nothing analyses photos or journal text.

  ## Project layout

  ```
  apps/web                 Next.js app (App Router, @supabase/ssr, proxy.ts route guard)
    src/app                  routes (one folder per page), globals.css (theme), layout.tsx (fonts)
    src/components           page views, shared UI (ui.tsx, charts.tsx), ContributionGraph, AppShell (navigation),
    src/lib                  hooks, activity.ts (contribution data), format.ts (dates and numbers), Supabase clients
    src/demo                 the in-browser demo backend: query engine, RPC ports, seed data, USDA + Indian foods
  apps/mobile              Expo + NativeWind Android app (uses the same shared package)
  packages/shared          Shared TypeScript: LIFE LEVEL math, validation, data access, types
  supabase/migrations      0001_init.sql (schema + RLS) ... 0008_gamification_analytics.sql
  supabase/seed            build-foods.mjs + foods/*.sql: the USDA food database as 8 idempotent SQL files (generated, committed)
  supabase/tests           rls / phase2 to phase7 tests (local Postgres), live.test.ts (real-project verification)
  docs/screenshots         images used in this README
  ```

  ## Design system

  A gym-scoreboard look on a dark floor-black ramp with one lamp-amber accent. The richness is in the content: the LIFE LEVEL numerals, the lit XP segments and the contribution graph.

  - **Colour:** `neon` (lamp amber `#ffb020`; red in Level Down) is the only accent: primary actions, lit segments, the level numerals and the contribution graph (which ramps from `--neon-700` to `--neon-400`). Surfaces come from floor-black (`#0b0c0d`, `#0f1011`, `#17191a`, `#222526`) and three chalk text roles (`ink`, `ink-2`, `ink-3`). Tokens live in `apps/web/tailwind.config.ts` and `globals.css`.
  - **Surfaces:** `.glass` is an open section: a hairline above it, no box. Lists are ruled rows (`.row`). `.glass-solid` keeps the raised surface for forms, sheets and toasts. **Signature:** progress fills are square lit segments (`.segments`), like a scoreboard, and nothing else uses it.
  - **Type:** Big Shoulders (`.display`) for the level, streak numerals and page titles; Hanken Grotesk for everything else, weights 400 and 500, tabular numerals for figures.
  - **Components:** `Card` (a labelled `<section>`), `ProgressBar` (lit-segment bar), `Ring`, `LineChart` (fills its container, optional goal line), `BarChart`, `Stat` / `MiniStat`.
  - **Accessibility and touch:** 44 px form controls on touch screens, 16 px input text (no iOS zoom), visible focus rings, skip link, reduced-motion support, roles and labels on custom controls.
- **Dates and numbers** go through one formatter (`src/lib/format.ts`), so a day always reads like `Nov 4, 2026`.

  ## The contribution graph

  A GitHub-style graph of **what you actually recorded**, on the Dashboard and the Progress page.

  - **52 weeks x 7 days**, Monday first, with five intensity levels in GitHub's dark-theme greens.
  - **Hover, tap or use the arrow keys** on any day to see its date and exactly what was logged (habits completed, workouts, focus minutes, meals, water, sleep, mood).
  - **Summary tiles:** total contributions, active days, current streak and longest streak.
  - **Year navigation** with the arrows. The current year is the last 52 weeks ending this week; earlier years are whole calendar years (52 or 53 columns). Years before your account existed are not offered.
  - **Responsive:** on a phone the graph scrolls sideways and opens at today.
  - **What counts:** one contribution for each tracked area logged on a day (habits, workouts, a finished focus session, meals, water, sleep, mood), up to 7 a day. This is the same rule the activity streak and the older heatmap used, so the graph, the streak and the colours always agree. Only recorded rows are counted; nothing is estimated.
  - **How it loads:** the server's `get_daily_activity` is capped at 180 days, so the graph reads the user's own rows directly (paged, ordered by day then id) from the existing tables. No migration or Supabase change was needed. The logic is plain functions in `apps/web/src/lib/activity.ts`, covered by unit tests.

  ## Scripts

  Run from the repository root.

  | Command | What it does |
  |---|---|
  | `npm run web` | Web development server (demo mode unless Supabase variables are set) |
  | `npm run build:web` | Production build of the web app |
  | `npm run start -w @levelup/web` | Serve the production build |
  | `npm run mobile` | Start Expo for the Android app (needs Supabase) |
  | `npm test` | Shared-logic unit tests |
  | `npm run test:ui` | Web tests (components, demo backend, contribution-graph maths) |
  | `npm run test:db` | SQL tests on real Postgres (PGlite), no Supabase account needed |
  | `npm run test:all` | `test` + `test:ui` + `test:db` |
  | `npm run typecheck` | TypeScript across shared, web, mobile and the DB tests |
  | `npm run preflight` / `npm run test:live` | Read-only project check / live verification against a real Supabase project (see [Verification](#verification)) |

  ## Connect Supabase (step by step)

  Only needed for the real backend and the Android app. The web app works without it in [demo mode](#quick-start-demo-mode-no-backend). PowerShell: use `Copy-Item` instead of `cp`.

  1. **Create a project** at https://supabase.com/dashboard (New project). Save the database password somewhere safe.
  2. **Apply the migrations, in order.** Dashboard > SQL Editor > New query:
    1. paste all of `supabase/migrations/0001_init.sql`, Run.
    2. paste all of `supabase/migrations/0002_security_hardening.sql`, Run.
    3. paste all of `supabase/migrations/0003_habits_goals_xp.sql`, Run.
    4. paste all of `supabase/migrations/0004_fitness_nutrition.sql`, Run.
    5. paste all of `supabase/migrations/0005_body_vision.sql`, Run. (Import the food database, step 3 below, any time after 0004.)
    6. paste all of `supabase/migrations/0006_academics_lifestyle.sql`, Run.
    7. paste all of `supabase/migrations/0007_health_steps.sql`, Run.
    8. paste all of `supabase/migrations/0008_gamification_analytics.sql`, Run.
    All eight must succeed ("Success. No rows returned"), **in this order**. 0002 is safe on top of 0001 and each later one on top of the
    previous, fresh or already applied. (0003 to 0008 are not re-runnable: they create tables. If one fails midway, fix the error and
    drop the half-created objects, or reset the project, before re-running.)
    (CLI alternative: `supabase link --project-ref <ref>` then `supabase db push`.)
  3. **Import the food database** (one time, after 0004). Run the 8 files `supabase/seed/foods/001_foods.sql` ... `008_foods.sql` in order, one per
    SQL editor query (each is about 160 KB). They are idempotent (`on conflict do nothing`), so re-running is harmless. Then check
    `select count(*) from foods;` returns **7793**. (CLI alternative: `psql "$DATABASE_URL" -f supabase/seed/foods/001_foods.sql` and so on.)
    These older rows are kept only so meals logged before keep their names; the app no longer searches them.
     **Then import the Indian Nutrient Databank** (required to log foods): run `supabase/seed/foods-indian/001_indian_foods.sql` once in the SQL
    editor. It is data only (one `insert`, `on conflict do nothing`, no schema change) and can be re-run. Check
    `select count(*) from foods where fdc_id >= 9000000;` returns **1014**. Until this is done the Nutrition page shows a notice and food search is disabled.
  4. **Check the result.** Table Editor should list `profiles`, `goals`, `xp_events`, `daily_steps`, `habits`, `habit_completions`, `xp_rules`, `foods`, `meal_logs`, `meal_photos`, `weight_logs`, `body_measurements`, `workouts`, `body_photos`, `body_goals`, `body_milestones`, `body_rules`, `subjects`, `study_tasks`, `focus_sessions`, `dsa_problems`, `placement_tasks`, `job_applications`, `sleep_logs`, `water_logs`, `routines`, `routine_steps`, `routine_checks`, `mood_logs`, `journal_entries`, `care_items`, `care_logs`, `challenges`, `challenge_claims`, `achievements`, `user_achievements`, each showing
    "RLS enabled". Storage should list a **private** bucket `private-photos`.
  5. **Auth settings** (Authentication):
    - Providers > Email: enabled. For first-time testing turn **Confirm email OFF** (turn it back ON for production).
    - Sign In / Providers (password settings): set **Minimum password length to 8**. The apps enforce 8
      (letter + number) client-side, but only this setting protects against direct API calls.
    - URL Configuration: Site URL `http://localhost:3000`; add Redirect URL `http://localhost:3000/auth/callback`
      (and your production URL equivalents later). Needed only when Confirm email is ON.
      Note: confirmation links open the web app; mobile-only users confirm via the web, then sign in on the phone.
  6. **Copy keys** (Project Settings > API): the Project URL and the **anon / public** key.
    **Never put the `service_role` key in any app, `.env` file or commit.** Nothing in this repo uses it.
  7. **Env files:**
    - `cp apps/web/.env.example apps/web/.env.local` and fill in `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`
    - `cp apps/mobile/.env.example apps/mobile/.env` and fill in `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY`
  8. `npm install` (repo root), then run:
    - Web: `npm run web` -> http://localhost:3000
    - Android in Expo Go: `npm run mobile`, press `a` for an emulator or scan the QR. Everything works there **except Health Connect**.
    - Android with Health Connect needs a **development build**: install Android Studio (SDK + an emulator or a USB-debugging phone), then
      `npm run android -w @levelup/mobile` (runs `expo run:android`, which generates the native project, builds and installs it).
      Install **Health Connect** on the device (built in on Android 14+, from Google Play before that). The config plugin adds the
      `READ_STEPS` permission, the permission-rationale screen and minimum SDK 26; I verified the generated manifest, not a running build.
      Use `npx expo start --dev-client` afterwards. The generated `android/` folder is git-ignored. Publishing to Google Play also needs
      Google's Health Connect data-use declaration in the Play Console.

  ## Verification

  | Command | What it proves | Needs Supabase? |
  |---|---|---|
  | `npm test` | shared logic unit tests (streaks, timezones and DST day boundaries, nutrition math, projections, validators, ...) | no |
  | `npm run test:ui` | web component tests with jsdom: form validation, habit toggling, challenge-claim button states, a failing dashboard card not affecting the others | no |
  | `npm run test:all` | all three of the above | no |
  | `npm run test:db` | all eight migrations plus the real food seed on real Postgres (PGlite) with an emulated Supabase auth/storage: RLS isolation, signup trigger, XP awards (idempotency, caps, ownership, timezones), nutrition snapshots, food search, BODY LEVEL verification and gaming attempts, server-timed focus sessions, cross-user reference protection, steps sync rules, challenge and badge integrity, analytics, account deletion, privilege locks | no |
  | `npm run typecheck` / `npm run build:web` | types and production build | no |
  | `npm run test:live` | the real thing: sign-up, the apps' own data functions, XP via RPC, food import + search, meal snapshots, photo upload and signed URLs, steps sync, challenges, badges, real account deletion, cross-user isolation, forging blocked, anon access, private bucket | **yes** |

  **Use a dedicated, empty test project for the live check, never your real one.** "Confirm email" must be OFF for the run (a project-wide
  setting), the tests create and then delete their own throwaway users, and nothing else is touched. Use only the **anon / publishable** key:
  `npm run preflight` and `npm run test:live` both refuse a `service_role` or secret key before doing anything.

  1. Check the project is set up correctly (read-only, anon key only; it reads the migration files so it cannot drift from them):

  ```
  # bash                                                                  # PowerShell
  SUPABASE_URL=https://xxxx.supabase.co SUPABASE_ANON_KEY=eyJ... npm run preflight
  $env:SUPABASE_URL="https://xxxx.supabase.co"; $env:SUPABASE_ANON_KEY="eyJ..."; npm run preflight
  ```

    It confirms every table and client function exists, that anonymous access to each is refused, and that email confirmation is off.
    If it reports MISSING right after you applied a migration, run `notify pgrst, 'reload schema';` in the SQL editor and retry.

  2. Run the live check (after steps 1-7 above, and a clean preflight):

  ```
  # bash
  SUPABASE_URL=https://xxxx.supabase.co SUPABASE_ANON_KEY=eyJ... npm run test:live
  # PowerShell
  $env:SUPABASE_URL="https://xxxx.supabase.co"; $env:SUPABASE_ANON_KEY="eyJ..."; npm run test:live
  ```

  It creates throwaway users (`levelup-smoke-*@example.com`), and **deletes them itself** at the end with the app's real account-deletion function. If
  that deletion fails the run fails loudly and names the users to remove in Authentication > Users. If example.com is rejected, set `SMOKE_EMAIL_DOMAIN`. Manual check also worth doing once: sign up in the web app,
  refresh (session persists), sign out (redirected to /login), sign in on the phone with the same account (same data).

  ## Security model

  - RLS on every table; each user reads/writes only their own rows. `anon` has no table privileges.
  - `xp_events` is **read-only for clients**. XP is written only by the internal `award_xp` function, reachable solely through the
    `complete_habit` / `complete_goal` RPCs. Those re-check ownership (security definer bypasses RLS) and compute "today"
    server-side from the user's stored timezone (no backdating). Caps come from the `xp_rules` table
    (habit 10 XP / 200 per 24h, goal 50 XP / 100 per 24h; edit that table to rebalance, no code change).
  - **The XP cap is a rolling 24-hour window, not a calendar day.** It has no timezone input, so changing timezone cannot reset it,
    and it is serialized per user with an advisory lock, so concurrent requests cannot both slip under it.
  - **Timezone** only decides which calendar day a habit completion belongs to. It is validated against Postgres's zone list and can be
    changed at most once per 24 hours (same-zone calls are no-ops). Residual, bounded effect: local dates stay within about a day of
    UTC's, so a determined user can gain at most ~2 extra habit-days of streak in total, never unbounded XP. If a legitimate change is
    blocked (e.g. travelling right after a change), the app keeps the old zone and retries on the next app open once 24h have passed.
  - Awards are idempotent: each XP row links to the completion or goal that earned it through a unique foreign key. Un-completing a habit
    (today only) deletes its XP, so the ledger is *not* strictly append-only any more. Deleting a completed goal keeps its XP.
    Habits are archived, never deleted. Direct writes to `goals.completed_at` and `habit_completions` are blocked.
  - Limits: 20 active habits, 50 active goals. These two counts are best-effort under heavy concurrency (a race could briefly exceed
    them by a row or two); they are usability limits, not the XP guarantee.
  - LIFE LEVEL's total comes from `get_total_xp()` on the server, not a client-side sum (PostgREST truncates responses at 1000 rows).
  - Profiles are created only by the signup trigger; users can edit only `display_name` and `daily_step_goal`.
  - `private-photos` bucket: private, images only (jpeg/png/webp/heic), 10 MB cap, and each user restricted to their own `{user_id}/` folder.
  - **Indian food database.** 1,014 foods from the Anuvaad INDB 2024.11 workbook are bundled in `apps/web/src/demo/indian-foods.json` (`python apps/web/scripts/build-indian-foods.py <workbook.xlsx>`). Search returns INDB foods only (USDA is never searched or suggested; a missing food shows "Food not available in INDB"); category chips browse the Indian foods; a household portion fills in the grams, and calories and macros are always calculated from the per-100 g values. The workbook has no categories, so they are derived from keywords in the food name; servings are derived from its per-serving and per-100 g columns. For a real Supabase database run `supabase/seed/foods-indian/001_indian_foods.sql` once (required to log foods against a real database; additive, re-runnable, ids from 9,100,000). The older USDA rows stay in the database and the demo only so meals logged before keep their names and nutrition; they are not searchable.
  - **Nutrition values can only come from real food entries.** `foods` (USDA FoodData Central SR Legacy, public domain, 7,793 foods, per 100 g) is
    read-only for everyone. A meal log stores only a food id and grams; a database trigger copies calories and macros from the food entry, and
    clients have no write privilege on those columns (a forged `kcal` is rejected; editing grams recomputes). Values are snapshotted, so past
    days do not change if a food entry is later corrected. Custom foods are intentionally not supported.
  - Weight, measurements and workouts are written only through RPCs that bind rows to `auth.uid()` (no direct INSERT/UPDATE privilege), with
    date-range checks (within a year back, at most one day ahead) and per-day row limits so lists never hit PostgREST's 1000-row cap.
  - **Workout XP** reuses the same server-side award path: 20 XP for a workout of 10+ minutes logged for today, capped at 40 per rolling 24h;
    back-dated or short workouts are recorded without XP; deleting a workout removes its XP.
  - **Meal photos** live in the private bucket under `{user_id}/meals/`; the database also enforces that path shape on the `meal_photos` row.
    They are shown via short-lived signed URLs and are never analyzed.
  - **BODY LEVEL is separate from LIFE LEVEL**: it is computed only from weight logs, body photos and your goal, and never reads or writes
    `xp_events` (tests prove both directions). It is a per-goal **ratchet**: milestones are unlocked only by a database trigger, clients cannot
    write them, and deleting the evidence later does not revoke them. A new goal starts again at level 1, and weigh-ins recorded before the goal
    existed never count toward it (so resetting a goal cannot re-farm the same kilograms).
  - **What "verified" means** (a weigh-in W is verified when all hold; every number lives in the select-only `body_rules` table):
    1. W was logged for the day it was actually recorded (within 1 day of the server's record time, in your timezone). Back-dated and
      edited-later entries stay in your history and charts but never count.
    2. A body-photo record for W's day was created within 36 hours of W being recorded (the app always uploads the image first; older
      progress photos are fine to keep, they just do not verify). The database checks that this record exists, not the image file itself,
      because checking storage from inside the database is not something I could test here; nothing checks what the photo shows either.
    3. Another weigh-in was recorded at least 3 days after W and is not above W by more than 0.5 kg for a loss goal (below it for a gain goal),
      so continuing to progress is fine. Editing a weigh-in restarts its clock.
    4. The goal's start weight is taken by the server from your latest weigh-in, never typed in.
    The database function `get_weighin_status()` is the only definition of this logic; the apps just display what it returns. **This is attestation
    plus consistency, not proof.** There is no AI, so nothing checks what a photo shows; the rules make casual shortcuts (back-dating, doing it all
    in one sitting, retro-editing) impossible, not a determined fabrication over several real days.
  - **Weight entries are sanity-checked** against your nearest earlier and later weigh-in (typos like 8.0 for 80.0 are rejected with the neighbour
    named; large changes over long gaps are fine).
  - **Weight-loss safety**: loss goals and the calculator need your height and birth year, adults only, never a target below BMI 18.5; the
    calculator never suggests less than your BMR or 1,200 (women) / 1,500 (men) kcal, caps loss at 1% of body weight per week (max 1 kg), and
    offers nothing if you are already underweight. Everything is labelled an estimate and not medical advice.
  - **Projected dates are estimates**: only shown with 4+ weigh-ins over 14+ days, always as a range, and replaced by an explanation when the trend
    is flat or heading away from the target. They are never presented as a guarantee.
  - Body photos use `{user_id}/body/` in the private bucket (path shape enforced in the database), upload timestamps are set by the server, and the
    gallery loads one page at a time with signed URLs only for the photos shown.
  - **Cross-user references are impossible, not merely unchecked.** Row-level security checks who may write a row, not which rows it may
    *point at*. Every parent that clients can reference (`subjects`, `study_tasks`, `routines`, `routine_steps`, `care_items`) has
    `unique (id, user_id)` and every child uses a composite foreign key `(parent_id, user_id)`, so a task, focus session, routine step, routine
    check or care log can only ever reference the same user's parent. Tests try every parent/child pair.
  - **Study XP is the only new XP, and it is earned in real time.** `start_focus_session` records the server's clock; `complete_focus_session` is
    refused until 95% of the planned time has passed on the server, credits at most the planned minutes, is idempotent, and gives flat XP
    only for sessions of 15+ minutes that are completed within 10 minutes of the timer ending (study: 10 XP, max 100 per rolling 24h, all in
    `xp_rules`). One session can be active at a time; a forgotten one is ended automatically when you next start. Editing your device clock
    changes nothing because the timer is computed from the server's `started_at`.
    **Honest limit:** starting a session and waiting earns XP whether or not you studied. It is friction and consistency, not proof, like BODY LEVEL.
  - Everything else in Phase 5 is self-reported and **earns no XP**: planner tasks, DSA problems, placement items and applications, sleep, water,
    routines, mood, journal and self-care. Dates on those logs are validated (within a year back, at most a day ahead) with per-day row limits so
    lists never hit PostgREST's 1000-row cap; counts and totals (DSA summary, study minutes, water and mood per day, last-done dates) are SQL
    aggregates, and lists page.
  - Sleep is the one log whose times you supply: the server bounds it (15 minutes to 20 hours, not in the future, within 30 days) and files the
    night under the day you woke up in your timezone.
  - **Journal and mood are owner-only** (row-level security, tested against other users and anon). They are stored by Supabase but are **not
    end-to-end encrypted**, and journal text is never shown on the dashboard. Journal search escapes `%` and `_` so they match literally; the API treats `*` as a wildcard, so searching for a literal asterisk is not supported.
  - **Steps** (Phase 6) are written only through two server functions; direct writes to `daily_steps` are closed. Manual entry covers today and
    the previous 6 days and can never overwrite a Health Connect day; a Health Connect sync (at most 31 distinct days inside the last 30)
    replaces typed data for those days. Days where Health Connect had no data are never written, so typing steps for them keeps working.
    The `source` label is reported by the device: it controls which entry wins and what the UI shows, it is not a trust signal. **Steps earn no
    XP and are not used by challenges**, so a wrong or invented number cannot change a level.
  - **Weekly challenges** (Phase 7) count **only activity that already earned XP** (rows linked to `xp_events`), so they can never exceed what the
    per-source daily caps allowed. Each pays 30 XP once per week, so the most challenges can add is **90 XP a week**. Claims are idempotent
    (unique per user, challenge and local Monday-to-Sunday week) and re-checked on the server; the client only asks. Residual edge: changing
    timezone (limited to once per 24 hours) near a week boundary could in principle allow one extra 30 XP claim.
  - **Achievements are badges only (no XP).** The server derives every metric from rows it already holds and unlocks idempotently; clients cannot
    write them, and an unlock survives later deletion of the data that earned it.
  - **Analytics** (`get_daily_activity`) are SQL aggregates bucketed by your local day, so they are exact beyond PostgREST's 1000-row limit.
  - **Account deletion** (`delete_my_account`) takes no user id: it can only delete the caller, and only with the exact confirmation text. The app
    removes your stored photo files first (SQL cannot), then the function deletes the account and everything cascades. Data export (web
    Settings) pages every table; photo files are not included in the export.
  - Web sends `nosniff`, `X-Frame-Options: DENY`, strict referrer policy; the email-confirm callback never honors a user-supplied redirect.

  ## Dependency notes

  - **React is pinned to exactly 19.3.0** in `apps/mobile`, `apps/web` and root `overrides`. React Native requires a
    renderer-matching React version, and a second copy of React in the tree breaks hooks (TanStack Query/Zustand would bind to a
    different React than the app). When upgrading Expo SDK, change all three places together, then run
    `npm ls react react-dom` and confirm everything is `deduped` to one version.
  - `npm audit`: 11 moderate findings remain, all `glob`/`minimatch` inside Expo's CLI/build tooling (dev-time, never shipped in the
    app). npm's suggested "fix" is downgrading Expo to v53, which is wrong; they clear when Expo updates those packages. Everything
    else (vitest/vite/esbuild, Next's bundled postcss) was fixed by upgrading to vitest 5.1 and Next 16.4.4.
  - LIFE LEVEL: XP needed for level n = 100 x (n-1)^2. BODY LEVEL will use separate tables and never read `xp_events`.
  - **Fonts:** the web app uses Hanken Grotesk and Big Shoulders through `next/font/google`. The font is downloaded at **build time** and self-hosted, so `npm run build:web` (and the first `npm run web`) needs internet access once; the running site makes no external font request.
  - **Demo mode vs Supabase** is decided at build time from `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY`. Changing the variables means rebuilding (or restarting `npm run web`).

  ## Feature notes by phase

  The app was built in seven phases. These notes record what each phase added and its known limits; the web UI was later redesigned (see [Design system](#design-system)) without changing any of these behaviours.

  ## Phase 2 features

  - Habits (daily): add, complete/undo today, streaks, archive. Goals: add with optional target date, complete, delete.
  - LIFE LEVEL now moves: +XP toasts show exactly what the server awarded, including "daily cap reached" and "already completed".
  - Web routes `/habits` and `/goals`; mobile bottom tabs (Dashboard, Habits, Goals).
  - The route guard is now deny-by-default: every web route needs a session except `/login`, `/signup`, `/auth/callback`.
  - The device timezone is synced to the profile on sign-in so "today" matches what the user sees.

  Known limits: habits are daily-only (no weekday schedules); a completed goal cannot be reopened; streaks look back 400 days; the dashboard counts completed goals server-side and the Goals page pages through all of them.

  ## Phase 3 features

  - **Fitness:** weight log with trend chart, body measurements (waist, chest, hips, arm, thigh, neck), workouts (type, name, minutes, notes), 30-day steps.
  - **Nutrition:** search the food database, log grams per meal, edit or delete entries, daily calories and macros against an optional calorie goal,
    day navigation, and meal photo upload with a private gallery.
  - Web pages `/fitness` and `/nutrition`; mobile tabs Fitness and Nutrition (photos via the camera or library through `expo-image-picker`).
  - Dashboard shows today's nutrition and the latest weight (or an honest empty state).

  Known limits: amounts are in grams only (no household measures like "1 cup"); no custom foods or barcode scanning; the Android camera/library
  flow has not been run on a device; history views show the last 365 days.

  ### Regenerating the food seed (optional)

  The committed files were built by `node supabase/seed/build-foods.mjs <sr_legacy.zip>` from the USDA SR Legacy CSV archive
  (<https://fdc.nal.usda.gov/download-datasets>). The script reads the zip in memory only (nothing is extracted or executed), finds nutrients by
  name and unit, skips foods missing any of energy/protein/carbs/fat (none are skipped in SR Legacy), never stores a missing value as zero,
  and is deterministic. `supabase/seed/foods/manifest.json` records the archive hash and nutrient ids.

  ## Phase 4 features

  - **Body Vision** (web `/body-vision`, mobile Body tab): private body photo gallery (front/side/back, filter, paged), before/after comparison with the
    weigh-in and measurement changes between the two dates, body goal with milestones and per-weigh-in verification guidance, projected date
    (range), calorie deficit calculator (can set your calorie goal), and an About you form.
  - **BODY LEVEL** on the dashboard next to LIFE LEVEL.

  Known limits: `test:live` cannot perform a real unlock (it needs a weigh-in recorded 3 real days before its confirmation), so it checks the
  negatives, storage, and isolation; the unlock logic itself is covered by the local database tests with simulated time. Sex in the calorie
  formula is limited to the two values the formula defines. Before/after is side by side only (no overlay slider). The mobile photo flow has
  not been run on a device.

  ## Phase 5 features

  - **Academics** (web `/academics`, mobile Grow > Academics): Pomodoro focus timer (presets or 5 to 120 minutes, optional subject and task, local
    breaks that are not recorded), subjects and a planner with overdue/today/upcoming buckets, a DSA tracker (platform, topic, difficulty, status,
    link, notes; progress and least-practised topics), and placement preparation (an opt-in suggested checklist you can add once, your own items,
    and an applications tracker with next-step dates).
  - **Lifestyle** (`/lifestyle`): sleep log with averages and bedtime regularity, water with quick-add buttons, goal and 7-day chart, and daily
    routines with steps you tick off each day.
  - **Mind** (`/mind`): mood and energy check-ins with a 14-day chart, and a private journal with fixed writing prompts, edit, delete, search.
  - **Self-care** (`/selfcare`): skincare, haircare and grooming items with how often and time of day; each shows Due / Done today / In N days.
  - Dashboard "Today" strip: study minutes, water, last sleep and mood. Each card loads independently, so one failing query shows "Unavailable
    right now" on that card only.
  - Mobile navigation is now five tabs (Dashboard, Habits, Goals, Health, Grow); Health and Grow open the module screens.

  Known limits: Pomodoro breaks are local and unrecorded; the sleep form on mobile takes typed times (YYYY-MM-DD HH:MM) because no native
  date-time picker is installed; deleted focus sessions remove their XP; `test:live` cannot complete a real focus session (that needs a real
  24-minute wait), so it checks the rejections, isolation and privacy rules, while the completion path is covered by the local database tests
  with simulated time. The mobile screens have been bundled but not run on a device.

  ## Phase 6 features (Health Connect)

  - Mobile: Health tab > **Steps sync**. Connect (Android permission prompt for reading steps), sync the last 30 days on demand, optional automatic
    sync when the app returns to the foreground (at most every 15 minutes), last-sync time, and a button to Health Connect settings.
  - It asks Health Connect for **one aggregate per local day**, with each day's start and end computed from your stored timezone (DST-aware,
    unit-tested), so a phone plus a watch are de-duplicated by Health Connect and days line up with the server's "today".
  - Google Fit: its steps appear only if Google Fit (or your fitness app or watch app) writes them into Health Connect. Google is retiring the Fit
    APIs, so this app reads Health Connect and nothing else.
  - Web: the dashboard shows when today's steps are synced from Health Connect and hides the manual form for that day.

  ## Phase 7 features (gamification, analytics, polish)

  - **Progress** (web `/progress`, mobile Grow > Progress): activity streak, the last 7 days against the 7 before, the activity heatmap (on web, the [contribution graph](#the-contribution-graph); on Android, the original 12-week map), 14/30/90-day trend
    charts (XP, focus, water, sleep, calories, steps), weekly challenges with a claim button, and 24 achievements with progress.
    New badges are announced once per visit.
  - **Settings** (web `/settings`, mobile Grow > Settings): change your display name, see your timezone, download all your data as JSON (web),
    and permanently delete your account (type-to-confirm).
  - **Polish:** route-level error, loading and not-found pages on web; a root error boundary on mobile; per-page titles; a skip-to-content link;
    visible keyboard focus; reduced-motion support; charts and the contribution graph carry text alternatives; checkboxes and radio-style buttons use
    proper roles and states.

  ## What has and has not been verified

  **Verified in the most recent round (web redesign, contribution graph, no-login demo):**
  - TypeScript passes in all four workspaces (`npm run typecheck`), and the production build succeeds.
  - **99 web tests** and **91 shared tests** pass. The web tests include the contribution-graph maths (grid shape, levels, streaks, year boundaries) and a cross-check that the graph's levels and streak agree with the existing shared `heatLevel` / `activityStreak`.
  - **44 browser checks** pass in real Chrome against the production build (demo mode): opening `/` lands on the Dashboard with no sign-in form; `/login` and `/signup` redirect to it; the graph has 52 columns x 7 days and all five levels; its totals equal the sum of its cells for both the current year and the previous year; hover, tap and keyboard inspection work; year navigation works; the current streak is identical on the Dashboard, the graph and the Progress page; every navigation link, the mobile tab bar and the "More" sheet work; habits and the NO GOON check-in work.
  - No page scrolls horizontally on any page at phone, tablet or desktop width (36 page and size combinations).
- The text effect: **19 browser checks** for the headline and **31** for the app-wide engine (intro, hover, click wave, the page's DOM byte-for-byte unchanged during the effect, nothing left hidden afterwards, live regions and form fields never touched, the Settings switch and its persistence, reduced motion, phones). The earlier 44-check app suite still passes with the effect running.

  **Verified earlier in development** (not re-run for the latest round): the SQL (all eight migrations) on real Postgres via PGlite with an emulated Supabase auth/storage layer; the Android JavaScript bundle; the generated Android manifest for Health Connect (permission, rationale entry point, minimum SDK); that React stays a single copy; and deny-by-default routing against a production server with placeholder credentials. Mutation checks (deliberately breaking each safeguard) confirmed the database tests catch regressions.

  **Never run:** `npm run test:live` against a real Supabase project (storage uploads and signed URLs, PostgREST's own behaviour, real `auth.uid()` paths, the real account-deletion permission on `auth.users`, the unique-violation messages); the web app **with** a real backend (sign-in, sign-up, sign-out); the mobile app on any device or emulator; Health Connect (needs a development build and an Android device or emulator with Health Connect); a real 24-minute focus session and a real 3-day body-level verification (the local tests simulate time). The Android app was **not changed** in the redesign. Treat the first run against a real project as the real test.

  ## Known limits

  - Habits are daily-only; a completed goal cannot be reopened; amounts of food are in grams only; no custom foods or barcode scanning.
  - Focus-session XP and BODY LEVEL verification are friction and consistency, not proof: nothing checks that you studied or what a photo shows.
  - Journal and mood data are protected by row-level security but are **not end-to-end encrypted**.
  - Journal search treats `%` and `_` literally but the API treats `*` as a wildcard.
  - Data export includes records but not photo files; export is web-only.
  - Mobile uses typed date-times for sleep (no native picker); before/after photos are side by side only.
  - Pomodoro breaks are local and not recorded.
  - Demo mode is web-only, keeps data only in one browser, and has no real authentication.
  - The Android app keeps its original look and its 12-week heatmap; the new theme and the contribution graph are web-only so far.
  - **Text effects are per element.** Each styled text element has its own id (for example `dashboard.lifeLevel`, `habits.noGoonCounter`, `nav.sidebar`, or one per card heading and page). Its settings are saved under that id and written as `data-fx-*` attributes on that one element; the CSS matches only those attributes, so an effect on one element cannot reach another. Unstyled text is untouched. Nested elements with their own id start clean.
- On the contribution graph, the ~365 day cells are small touch targets (like GitHub's); tapping works, and the arrow keys and the details panel give an accessible alternative.

  ## Possible next steps

  Run the live suite and fix whatever a real project reveals; bring the new theme and the contribution graph to the Android app; a development build to test Health Connect and the photo flows on a device; push notifications for focus sessions and challenges; an iOS version (HealthKit); end-to-end encryption for the journal.

  ## Credits


Indian food data: **Anuvaad Indian Nutrient Database (INDB 2024.11)**, bundled from the workbook supplied by the project owner; see `apps/web/scripts/build-indian-foods.py` for exactly how it was converted.

Food data: **USDA FoodData Central, SR Legacy (April 2018)**, public domain (CC0), <https://fdc.nal.usda.gov/download-datasets>. This repository does not currently include a software license file.

## Streak engine (Rust) and Level Down

`services/streak-engine` is a small Rust service that decides when a missed streak or goal costs penalty points. Enough points
switch the web app to **Level Down** (red palette, `LEVEL DOWN` logo). The up and down arrow buttons under the logo let you look
at either version at any time, and `Auto` hands control back to the engine.

- Run it: `npm run streak` (listens on `http://127.0.0.1:8787`, set `PORT` to change it). Test it: `npm run test:streak`.
- The web app finds it at `http://127.0.0.1:8787`, or at `NEXT_PUBLIC_STREAK_SERVICE_URL` if you set that.
- It holds no keys and no data and never talks to Supabase. The web app sends the signed-in user's own habits, completions and
  goals, and the engine derives the points on every call over the last 14 days. Nothing is stored, so there is no migration.
- Penalty points never change XP, levels or logs. Level Down is a display mode.
- If the engine is not running, the Dashboard says so and the mode stays as it was. The service only accepts requests from
  `localhost` pages. It is a local companion and is not deployed with the Vercel web app.
- The rules (a streak of 3+ days that is not continued costs 2 + its length up to 5; a goal past its target date costs 10; each
  active day earns 1 back; 28 points is "at risk", 40 is Level Down) are written at the top of `src/engine.rs` and covered by tests.
- The Android app does not show Level Down.
