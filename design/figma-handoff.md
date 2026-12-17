# BuildCrew — Figma handoff

File: **https://www.figma.com/design/XIEBcNDLKQ3UmqUfKwuS2V**
File key: `XIEBcNDLKQ3UmqUfKwuS2V`
Plan: Figma Starter (3 pages max, variables are local to the file).

## Current state

| Page | Node | Status |
| --- | --- | --- |
| Main (desktop) | `0:1` | **Cover frame only** — `5:2` “BuildCrew — Design System & Product Foundations” at (0, 0), 1440×900 |
| Mobile / Auth / Invite | `2:73` | Empty |
| Components | `2:74` | Library board `3:7` with tokens, type, effects, and 23 components |

Foundations already in the file:

- Variable collection **`BuildCrew Tokens`** (~70 colour variables: paper, ink, muted, line, sidebar, brand indigo ramp, amber accent, emerald/sky/rose/amber/stone scales).
- 17 local text styles and 4 effect styles (card, pop, float, focus ring).
- Components (node IDs in `figma-ids.json`): `Button/Primary/{MD,LG}`, `Button/Secondary/{MD,SM}`, `Button/Dark/MD`, `Button/Success/SM`, `Button/Danger/SM`, `Button/Ghost/SM`, `Badge/Status/{Todo,In progress,In review,Done}`, `Badge/Priority/{Low,Medium,High,Urgent}`, `Avatar/{24,32,40,48,64}`, `Input/{Default,Focus}`.

**Blocker:** the Figma MCP connector returns *“You've reached the Figma MCP tool call limit on the Starter plan”* for `get_metadata`, `use_figma`, etc. (only `whoami` still answers). The product screens below were therefore not built in Figma. They were built in the app instead and captured as reference screenshots in `design/ui-*.png`.

## Resume plan

1. Reconnect the Figma MCP server and call `create_session` for `XIEBcNDLKQ3UmqUfKwuS2V` (verify nodes in `figma-ids.json` still exist — the file may have been edited in the meantime).
2. Build the desktop frames on page `0:1` below the cover (`D1` at about (0, 1040), spacing 120 between frames). Use the existing components by preloading them with `await figma.getNodeByIdAsync(id)` and calling `instance.createInstance()` synchronously; override text layers `Label` / `Initials`.
3. Keep all fills/strokes bound to `BuildCrew Tokens` variables. Bound paints ignore `opacity`, so translucent chips (like the cover highlight pills) must use raw `{ type: 'SOLID', color, opacity }` paints.
4. Plugin API caveats: no Node imports and no `await` inside non-async functions; `counterAxisAlignItems` / box alignment accept only `MIN | MAX | CENTER | BASELINE` (use `justify: 'MAX'` or `'SPACE_BETWEEN'`, never `'END'`); `figma.createPage()` is not needed (3-page limit reached).
5. Verify each frame with a screenshot and update `figma-ids.json` (`frames` map).

## Planned desktop frames (page `0:1`, 1440 wide)

### D1 · My Work — desktop (planned at 0, 1040)

Mirrors `design/ui-dashboard.png`.

- **Sidebar** 272px dark (`sidebar` token): logo + “BuildCrew”, nav items My Work (active pill), Projects, Chat; “YOUR PROJECTS” list with project dots; footer profile row (avatar `MC`, Maya Chen, settings + sign-out icons).
- **Header** 64px, width 1168 at x=272: date “Wednesday, December 16” on the left; bell with unread badge and avatar + name on the right.
- **Main** x=312, y=92, width 1088:
  - Eyebrow `MY WORK`, h1 “Good morning, Maya”, date + “N active tasks assigned to you.”; right-aligned Primary/MD “+ New project”.
  - Four stat cards (Assigned to me 4, Waiting for review 2, Due soon 2, Done this week 3) with tinted icon tiles.
  - Left column 660px: “Assigned to you” card (task rows: status tile, title + priority badge, project dot + status, due date/chevron) and amber-tinted “Waiting for your review” card (rows with assignee/reviewer avatars and a Review button).
  - Right column 404px: “Your projects” card (Website Redesign 62%, Mobile App v2 29%, Q1 Launch 0% — each with ProjectMark, role, progress bar, member avatars), “Recently confirmed” card, dashed workspace strip (“3 projects · 9 teammates in your workspace”).

### D2 · Project board (planned at 1560, 1040)

Mirrors `design/ui-project-board-progress.png`.

- Same sidebar/header shell.
- Back link “← All projects”, ProjectMark 64, project name + role pill, description, meta row (members, confirm mode, confirmed progress + bar + percent); actions: Secondary “Project chat”, Secondary “Invite”, Primary “+ New task”.
- Tabs: Board (active), List, Members, Settings; right side search input + assignee filter select.
- 2×2 board columns (To do, In progress, In review, Done) each with tinted dot, count chip, hint line, add-task `+` button, and task cards: priority badge + due chip, title, 2-line description, divider, assignee avatar+name, right-side shield/confirmed marker for submitted/done cards.
- Optionally show a submitted card with amber border and a “Needs review” chip.

### D3 · Task drawer (overlay on D2)

Mirrors `design/ui-task-drawer-review.png` and `ui-task-drawer-*.png`.

- 600px right-side sheet over a dimmed board (ink 45% + 2px blur), header: project dot + project name + status badge, close `×`.
- Priority label + “Created … ago by Maya Chen”, task title.
- Action panel by state: brand panel “Ready to get started?” with Start task; brand panel “Finished the work?” with Submit for review (and optional note textarea); amber panel “Ready for your confirmation” with Confirm done + Request changes (note textarea required on reject); amber “Waiting for a teammate to confirm” for the assignee; emerald “Confirmed complete” with Reopen task for admins/confirmer.
- Secondary “Edit task” + Danger-ghost “Delete task” row.
- Description block, details card (Assignee, Reviewer, Due date, Created by, Submitted, Confirmed), Activity timeline (icon tiles + actor + event + relative time), Comments thread with textarea + Comment button.
- Show a second state variant: submitted → assignee view (no Confirm button) to communicate the core rule.

### D4 · Chat (planned on `0:1` or page `2:73` if only product-board frames go on Main)

Mirrors `design/ui-chat-channel.png`, `ui-chat-new-dm.png`, `ui-chat-dm.png`.

- Shell: rounded 3xl white card, split at 320px: left list (header “Chat”, icon buttons New DM / New channel, search input, “DIRECT MESSAGES” section, project-grouped channel sections with `#` tiles, default pill, unread count pill); right thread.
- Thread header: channel tile, `# general` + topic + project name, actions edit / archive / open; message list with day divider, grouped bubbles (own = brand-600 right-aligned, others = stone-100), deleted tombstone, edited tag; composer with send button, hint line.
- DM variant: avatar + name header, private hint.
- New direct message modal: teammate list with shared-project subtitles.

### D5 · Projects index (optional, mirrors `design/ui-projects-active.png`)

Header eyebrow `PROJECTS`, h1 “Everything your crew is building”, summary line, Primary “+ New project”, search field, 3-column project cards (ProjectMark, name, description, progress, member avatars, “Open board” and chat buttons).

## Planned mobile / auth / invite frames (page `2:73`, 390×844)

Mirrors `design/ui-mobile-*.png`, `ui-login.png`, `ui-projects.png`, `ui-join-preview.png`.

- **M1 · Mobile My Work** — compact top bar (logo, bell with badge, avatar), stacked header, full-width Primary “+ New project”, 2×2 stat cards, task cards, bottom navigation (My Work, Projects, Chat with unread badge, Settings).
- **M2 · Mobile Project board** — back link, title + role pill, description, meta rows, wrapped action pair + full-width “+ New task”, horizontally scrollable tabs and board columns, bottom navigation.
- **M3 · Mobile Chat thread** — conversation list (active channel list) and thread view with back button, header, bubbles, composer.
- **A1 · Sign in** — split desktop layout: dark brand panel on the left with logo, headline and highlight pills (as on the cover), white auth card on the right; mobile single column.
- **A2 · Create account** — same shell with name/email/password fields.
- **J1 · Invite preview (Join)** — “Project invitation” card with ProjectMark, project name gradient header, “Maya Chen invited you to join as a member.”, two benefit rows, full-width Primary “Join {project}”, “Signed in as …” footer.

## Reference screenshots (from the running app)

All in `design/`: `ui-login.png`, `ui-dashboard-empty.png`, `ui-dashboard.png`, `ui-projects.png`, `ui-projects-active.png`, `ui-project-form.png`, `ui-project-board-empty.png`, `ui-project-board.png`, `ui-project-board-progress.png`, `ui-task-form.png`, `ui-members-invites.png`, `ui-join-signedout.png`, `ui-join-preview.png`, `ui-task-drawer-todo.png`, `ui-task-drawer-submit.png`, `ui-task-drawer-waiting.png`, `ui-task-drawer-review.png`, `ui-task-drawer-done.png`, `ui-chat-channel.png`, `ui-chat-new-dm.png`, `ui-chat-dm.png`, `ui-chat-unread.png`, `ui-notifications.png`, `ui-mobile-login.png`, `ui-mobile-dashboard.png`, `ui-mobile-project.png`, `ui-mobile-drawer.png`, `ui-mobile-chat-list.png`, `ui-mobile-chat.png`; Figma checks: `cover-check.png`, `components-check.png`.
