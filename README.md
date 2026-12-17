# BuildCrew

An installable team-project PWA: plan projects with your crew, assign tasks, confirm finished work together, and stay in sync with real-time project channels and direct messages.

Built with **React 19 + TypeScript + Vite 8**, **Tailwind CSS 4**, **TanStack Query 5**, **React Router 7**, **Supabase** (Postgres + Auth + Realtime), and `vite-plugin-pwa`.

---

## Features

- **My Work dashboard** — assigned tasks, submissions waiting for your confirmation, due-soon items, tasks confirmed this week, your projects, and recently confirmed work.
- **Projects** — create projects with a colour, description, and confirmation mode; board view (To do / In progress / In review / Done), list view, search and assignee filter; project settings for owners/admins.
- **Tasks** — create, edit, assign, set a reviewer, priority, and due date; a task drawer with a full activity timeline, comment thread, and workflow actions.
- **Submit-and-confirm workflow**
  - `todo → in_progress → submitted → done`, plus `submitted → in_progress` when changes are requested.
  - The assignee submits work; **the assignee can never confirm (or reject/review) their own task**, in any mode, enforced in the database.
  - Confirmation modes per project:
    - `reviewer` (default) — the assigned reviewer, or any project owner/admin, can confirm.
    - `any_member` — any project member other than the assignee can confirm.
  - Requesting changes requires a written note and moves the task back to In progress.
  - Done tasks can be reopened by a project owner/admin or by the teammate who confirmed them.
  - Reassigning a task cancels any pending submission and moves `in_progress`/`submitted` work back to `todo`.
- **Roles & membership** — `owner`, `admin`, `member`. Invite links are valid for 1–30 days (default 7), can be revoked, and show a preview page before joining. Owners cannot leave or be removed; admins cannot remove other admins; leaving/removal detaches the member from assigned tasks and review duties.
- **Chat**
  - A `#general` default channel per project (cannot be renamed, archived, or deleted) plus admin-created channels.
  - Direct messages only between people who share a project.
  - Message edit/delete for your own messages, soft-deleting other members' channel messages as an admin, archiving non-default channels, realtime delivery, unread counts per channel/DM, and history pagination.
- **Notifications** — an in-app bell for assignments, submissions, confirmations, change requests, reopenings, task comments, accepted invites, and DMs.
- **PWA** — installable (manifest, maskable icons, shortcuts), standalone display, offline app shell, and an update prompt. **Only the shell is cached** — no project data, messages, or credentials are cached for offline use (V1 excludes offline writes).

### V1 scope

Included: everything listed above.
Excluded (by design): file attachments, voice notes, email/push notifications, offline writes, video.

---

## Quick start

Requirements: Node 20.19+ (or 22+), npm, and a Supabase project.

**Easiest on this machine:** double-click `start.cmd` in the project folder. It uses the portable Node install at `E:\ai\.tools\node-v26.15.0-win-x64`, starts the dev server, and opens `http://localhost:5173`. On a normal machine with Node on PATH:

```bash
npm install
cp .env.example .env.local   # then fill in the two values below
npm run dev
```

`.env.local`:

```ini
VITE_SUPABASE_URL=https://<project-ref>.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
```

Both values are in **Supabase Dashboard → Project Settings → API**. Only the publishable (anon) key is used in the browser; all writes go through Postgres RPCs.

## Live deployment (GitHub Pages)

**Repository:** https://github.com/TLGAmar-bot/buildcrew
**Live app:** https://tlgamar-bot.github.io/buildcrew/

Every push to `main` triggers `.github/workflows/deploy.yml`, which installs dependencies, builds the PWA with `BASE_PATH=/<repo>/` (or `/` for a `<user>.github.io` repo), and publishes `dist/` to GitHub Pages. The build also writes `dist/404.html` (copy of the app shell) and `dist/.nojekyll` via `scripts/copy-404.mjs`, so deep links such as `/buildcrew/projects/<id>` and invite links `/buildcrew/join/<token>` boot the app correctly on Pages.

- Pages must be enabled once with **Settings → Pages → Source: GitHub Actions** (already enabled for this repo). If it is not enabled, the workflow's "Setup Pages" step fails with `Resource not accessible by integration`; enable it in settings or via `gh api -X POST repos/<owner>/<repo>/pages -f build_type=workflow`.
- No keys live in the repository. The workflow reads the Supabase URL and publishable key from **Actions secrets** named `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` (Settings → Secrets and variables → Actions → Secrets). Add both before the first deploy; the "Check Supabase configuration" step fails with a clear message if either is missing. The publishable key is delivered to every browser at runtime (it is not a confidential key), but keeping it in secrets means the source tree does not point forks or clones at this Supabase project. Never put a `service_role` / secret key in this repo or in any `VITE_*` variable.
- The app reads its base path from `import.meta.env.BASE_URL` (router `basename`, invite links, and auth redirect URLs via `appUrl()` in `src/lib/utils.ts`), so it works both at `/` locally and under `/buildcrew/` on Pages.
- In **Supabase Dashboard → Authentication → URL Configuration**, add `https://tlgamar-bot.github.io/buildcrew/**` to the allowed Redirect URLs so confirmation and password-reset emails return to the deployed app.
- Any static host works too: run `BASE_PATH=/subpath/ npm run build` and serve `dist/` with an SPA fallback to `index.html` (for Vercel/Netlify/Cloudflare Pages, root `/` needs no `BASE_PATH`).

Verify a deployment with:

```bash
SMOKE_EMAIL=you@example.com SMOKE_PASSWORD='your-password' node scripts/check-live.mjs   # defaults to the GitHub Pages URL
SMOKE_EMAIL=you@example.com SMOKE_PASSWORD='your-password' node scripts/check-live.mjs https://your-host/   # or any other deployment
```

Credentials are read from the environment only; nothing is hardcoded in the scripts or the repository.

### Scripts

| Script | What it does |
| --- | --- |
| `npm run dev` | Start Vite on `http://localhost:5173` |
| `npm run build` | Type-check (`tsc -b`), produce the production PWA build in `dist/`, and write the Pages fallback files (`404.html`, `.nojekyll`) |
| `npm run preview` | Serve the production build locally |
| `npm run lint` | Run `oxlint` |
| `npm test` | Run the Vitest unit tests once |
| `npm run test:watch` | Run the unit tests in watch mode |

Other helpers:

- `node scripts/generate-icons.mjs` — regenerates the PWA icons in `public/` with `sharp`.
- `node scripts/smoke-backend.mjs` — backend end-to-end smoke test against the live Supabase project (145 assertions).
- `node scripts/smoke-ui.mjs` — browser end-to-end smoke test (Playwright + installed Chrome, screenshots into `design/`; requires `npm run dev` to be running).
- `node scripts/check-live.mjs [baseUrl]` — read-only check of a deployed build (loads the app, signs in, checks PWA manifest/service worker and deep links; defaults to the GitHub Pages URL). Needs `SMOKE_EMAIL` and `SMOKE_PASSWORD` in the environment.

---

## Backend (Supabase)

The hosted project this app was built against is already migrated. To point the app at a different Supabase project, apply the migrations in order from `supabase/migrations/`:

1. `20261216000001_buildcrew_core.sql` — tables, enums, helper functions, row-level security, all RPCs, triggers, and the `supabase_realtime` publication.
2. `20261216000002_fix_detach_project_member.sql` — fixes a bug in `private.detach_project_member` (leaving a project or being removed). This fix is also applied on the hosted project.

Apply them with the Supabase CLI (`supabase db push`), the SQL editor, or `psql`. Tables live in the `public` schema; internal helpers live in the `private` schema.

### Security model

- Every mutation is a `SECURITY DEFINER` function in `public` that validates the caller's identity and project role before writing. The client never inserts/updates tables directly.
- Row-level security is enabled on every table and is **read-only** for `authenticated`: you can only `SELECT` projects, memberships, tasks, channels, messages, DMs, notifications, etc. that belong to projects you are a member of (or that belong to you).
- Realtime is enabled for the chat, task, comment, notification, and membership tables; RLS filters what each subscriber receives.

### Core RPCs

| Area | Functions |
| --- | --- |
| Profile | `update_profile` |
| Projects | `create_project`, `update_project`, `delete_project`, `leave_project`, `remove_project_member`, `set_member_role` |
| Invites | `create_invite`, `revoke_invite`, `get_invite_preview`, `accept_invite` |
| Tasks | `create_task`, `update_task`, `delete_task`, `start_task`, `submit_task`, `confirm_task`, `reject_task`, `reopen_task` |
| Task comments | `add_task_comment`, `edit_task_comment`, `delete_task_comment` |
| Channels & chat | `create_channel`, `update_channel`, `archive_channel`, `send_channel_message`, `edit_channel_message`, `delete_channel_message`, `mark_channel_read` |
| Direct messages | `start_dm`, `send_direct_message`, `edit_direct_message`, `delete_direct_message`, `mark_dm_read` |
| Notifications & unread | `get_unread_summary`, `mark_notification_read`, `mark_all_notifications_read` |

The workflow helpers and permission rules mirrored in the client live in `src/lib/workflow.ts` (and are covered by unit tests); the database functions are the source of truth.

### Email confirmation

No outbound email service is configured, so BuildCrew does **not** ask new users to confirm their email. The migration `20261217000004_auto_confirm_signups.sql` installs a `before insert` trigger on `auth.users` (`buildcrew_auto_confirm_signups`) that sets `email_confirmed_at` as soon as someone signs up. Sign-up therefore returns a session immediately and the app opens signed in.

- If you later configure SMTP and want real email verification, turn **Confirm email** back on under **Supabase Dashboard → Authentication → Sign In / Providers → Email**, then drop the trigger:
  `drop trigger if exists buildcrew_auto_confirm_signups on auth.users;`
- Email **links** (password reset, confirmation) use the project's **Site URL** and **Redirect URLs** under **Supabase Dashboard → Authentication → URL Configuration**. Set the Site URL to `https://tlgamar-bot.github.io/buildcrew/` and add `https://tlgamar-bot.github.io/buildcrew/**` (and `http://localhost:5173/**` for local dev) to the redirect allow-list. On a fresh Supabase project the Site URL defaults to `http://localhost:3000`, which sends password-reset links to a dead local address.

---

## Testing

```bash
npm test                      # unit tests: workflow rules + date/format helpers (26 tests)
node scripts/smoke-backend.mjs   # live backend: RPCs, RLS isolation, workflow rules (145 checks)
node scripts/smoke-ui.mjs        # browser E2E via installed Chrome (needs `npm run dev`)
```

The smoke scripts use throwaway test accounts that exist only in your Supabase project. **No test emails or passwords are stored in this repository** — create four confirmed users in **Supabase Dashboard → Authentication → Users** (or via sign-up) and export their credentials in your shell before running:

| Variable | Used by | Role in the smoke run |
| --- | --- | --- |
| `SMOKE_MAYA_EMAIL` | backend, UI, live check (`SMOKE_EMAIL`) | Project owner |
| `SMOKE_JORDAN_EMAIL` | backend, UI | Admin / reviewer |
| `SMOKE_PRIYA_EMAIL` | backend, UI | Member / assignee |
| `SMOKE_ALEX_EMAIL` | backend | Outsider for RLS checks |
| `SMOKE_PASSWORD` | all scripts | Shared password of those accounts |

```powershell
# PowerShell example (keep these out of your shell history if you prefer)
$env:SMOKE_MAYA_EMAIL='owner-test@example.com'; $env:SMOKE_JORDAN_EMAIL='admin-test@example.com'
$env:SMOKE_PRIYA_EMAIL='member-test@example.com'; $env:SMOKE_ALEX_EMAIL='outsider-test@example.com'
$env:SMOKE_PASSWORD='...'
```

The scripts exit with a clear "Missing SMOKE_…" message if the variables are not set. The backend and UI scripts clean up the smoke project, DMs, and notifications they create. The UI smoke script writes screenshots to `design/ui-*.png`.

---

## Security notes

- **Authorization lives in Postgres.** All 14 tables in `public` have RLS enabled, `authenticated` has `SELECT` only (no direct insert/update/delete), `anon` has no table privileges, and every mutation is a `SECURITY DEFINER` RPC with `set search_path = ''` that checks `auth.uid()` and project roles. No public function is executable by `anon`.
- **Publishable key is public by design.** The `sb_publishable_…` key (and the Supabase URL) are visible in the browser bundle of any Supabase app. Security does not depend on hiding them — keep RLS and the RPC checks intact, and never put a `service_role`/secret key in the repo, the client, or Actions logs. If the publishable key is ever abused, rotate it in Supabase Dashboard → Project Settings → API and update the `VITE_SUPABASE_PUBLISHABLE_KEY` secret.
- **No credentials in the repo.** `.env.local` is gitignored, workflows use Actions secrets, and scripts read credentials from environment variables. If you fork or share the repo, set your own `VITE_SUPABASE_*` secrets.
- **Supabase Auth settings:** new sign-ups are confirmed immediately by the `buildcrew_auto_confirm_signups` trigger because this project has no email delivery (the dashboard "Confirm email" toggle is still on, so any email link would otherwise block sign-in). Disable anonymous sign-ins, set **Site URL** to `https://tlgamar-bot.github.io/buildcrew/` and add `https://tlgamar-bot.github.io/buildcrew/**` to **Redirect URLs** (the default `http://localhost:3000` breaks password-reset links), consider enabling leaked-password protection (HaveIBeenPwned) and CAPTCHA, and turn "Confirm email" on + drop the trigger together only if you configure SMTP.
- **Residual risks to know about:** there is no per-user rate limiting on RPCs (a signed-in user could spam projects/messages; Supabase's platform limits apply), a DM thread keeps working for its two participants even if they later stop sharing a project, and the repo is public so anyone can create an account on the live Supabase project if sign-ups are open. Close sign-ups or add CAPTCHA/rate limits before treating the deployment as production.

---

## Design system & Figma

Visual language: **Manrope** typeface, warm paper `#F4F2ED`, ink `#1B1917`, muted `#746E66`, hairline `#E6E1D8`, and a dark sidebar `#17151F` with a brand-indigo ramp (`brand-600 #5140EC`) plus amber accent `#FFB35C`/`#F79335`, emerald/sky/rose/amber/stone scales. Tokens are defined in `src/index.css` under `@theme`.

### Figma file

**https://www.figma.com/design/XIEBcNDLKQ3UmqUfKwuS2V** — an editable Figma Design file (Starter plan, 3 pages):

| Page | Node | Contents |
| --- | --- | --- |
| Main | `0:1` | Cover frame `5:2` (“BuildCrew — Design System & Product Foundations”) |
| Mobile / Auth / Invite | `2:73` | Reserved for mobile, auth, and invite frames |
| Components | `2:74` | Component library board `3:7` |

What exists in the file:

- **`BuildCrew Tokens`** variable collection (~70 colour variables across the paper/ink/brand/accent/status scales) — on the Starter plan variables are local to the file, so the collection is the canonical token source.
- **17 local text styles** (display, headings, body, labels, eyebrow, mono-ish captions) and **4 effect styles** (card, pop, float, focus ring).
- **23 reusable components** on the Components page: buttons (`Primary` MD/LG, `Secondary` MD/SM, `Dark` MD, `Success` SM, `Danger` SM, `Ghost` SM), status badges (`Todo`, `In progress`, `In review`, `Done`), priority badges (`Low`, `Medium`, `High`, `Urgent`), avatars (24/32/40/48/64), and input fields (`Default`, `Focus`). Node IDs are recorded in `design/figma-ids.json`.
- Cover frame (1440×900).

**Pending:** the product screens themselves (the “My Work” desktop dashboard, project board, task drawer, chat, mobile screens, auth, and invite pages) are **not yet drawn in Figma**. The Figma MCP connector hit its tool-call limit on the Starter plan while creating the file, so authoring stopped after the foundations. The finished app UI has been captured instead as reference screenshots in `design/ui-*.png` (`ui-dashboard.png`, `ui-project-board-progress.png`, `ui-task-drawer-review.png`, `ui-chat-channel.png`, `ui-chat-dm.png`, `ui-mobile-*.png`, etc.) and the intended desktop frames are specified in `design/figma-handoff.md` so the screens can be assembled from the existing components and tokens once tool calls are available (or edited by hand in Figma).

---

## Project structure

```text
buildcrew/
├─ public/                     # PWA icons, favicon, icons.svg
├─ scripts/                    # icon generation, smoke tests (backend, UI), live deployment check
├─ design/                     # Figma IDs, handoff notes, app + Figma screenshots
├─ supabase/migrations/        # SQL migrations (schema, RLS, RPCs, realtime)
├─ src/
│  ├─ components/              # AppShell, TaskDrawer, TaskFormModal, ProjectFormModal,
│  │                           # ProjectMembers, ProjectMark, PWAStatus, ui primitives
│  ├─ contexts/                # AuthContext, InstallContext
│  ├─ lib/                     # supabase client, React Query hooks, workflow rules, utils
│  ├─ pages/                   # Dashboard, Projects, Project, Chat, Join, Auth, Settings
│  ├─ index.css                # Tailwind 4 theme + BuildCrew tokens
│  ├─ App.tsx                  # Routes, providers, auth guards
│  └─ types.ts                 # Shared database types
├─ vite.config.ts              # React, Tailwind, PWA config (manifest, Workbox)
└─ vitest.config.ts            # Unit test config
```

## Routes

| Path | Description |
| --- | --- |
| `/login`, `/signup`, `/forgot-password`, `/reset-password` | Auth screens |
| `/` | My Work dashboard (protected) |
| `/projects` | All projects |
| `/projects/:id` | Project board / list / members / settings (`?task=` opens a task) |
| `/chat` | Channels & direct messages (`?channel=`, `?dm=`, `?project=`) |
| `/join/:token` | Invite preview & accept |
| `/settings` | Profile settings and PWA install status |

## Notes

- The app uses a publishable key and relies on RLS + `SECURITY DEFINER` RPCs for authorization, so it is safe to deploy `dist/` to any static host that serves `index.html` for unknown routes (SPA fallback).
- Offline support is intentionally limited to the app shell; data requests fail fast when offline and the UI shows reconnect states.
