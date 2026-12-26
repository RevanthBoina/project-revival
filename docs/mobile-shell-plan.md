# EmptyFace — sidebar-first mobile shell: implementation plan

Companion to `EmptyFace_Architecture_and_Mobile_Product_Spec.md` and the 10-screen reference image.
Everything here is written against the code as it is on `arena/2ca7c7c3-project-revival`, not against the
spec's description of the repository.

## 0. What exists today (ground truth)

| Need from the spec | Where it lives now | Verdict |
|---|---|---|
| Chat screen | `expo/app/(tabs)/index.tsx` | Exists; needs the new top bar and a compact composer. |
| Bottom navigation | `expo/app/(tabs)/_layout.tsx` (`NativeTabs`), `(tabs)/_layout.web.tsx`, `components/floating-tab-bar*.tsx`, `lib/tabs.ts` | **Must go.** This is the only thing the spec forbids outright. |
| Library | `expo/app/(tabs)/library.tsx` | Exists as a flat list; needs filters + previews + share/export. |
| Profile/settings | `expo/app/(tabs)/profile.tsx`, `app/account.tsx`, `app/provider.tsx`, `app/privacy.tsx` | Exist as four screens; need a compact Settings hub in front of them. |
| Compute | `expo/app/kaggle.tsx` (connection), `kaggle-run.tsx` (new run), `kaggle-job.tsx` (one run) | Exist as three stack routes; no single Compute screen. |
| Chat history | `expo/app/history.tsx` | Exists as its own screen; the spec puts history in the sidebar. |
| Conversations, jobs, artifacts | `expo/lib/app-state.tsx`, `lib/conversation.ts` | Device-local state (AsyncStorage). No pins, no projects. |
| Agent + Kaggle tools | `expo/lib/agent/*`, `expo/lib/kaggle-api.ts` | Working; the composer must feed it a mode/model. |
| Design tokens | `expo/lib/theme.ts`, `tailwind.config.js` | Match the spec's palette; reuse, do not re-declare. |
| Tests | `src/lib/**` (vitest), `expo/lib/*.test.ts` (bun) | Extend; new shell logic gets tests under `src/lib/`. |

## 1. Target information architecture (one shell, no tabs)

```
expo/app/_layout.tsx                 Stack + providers + <SidebarProvider>  ← mounts the sidebar once
expo/app/(shell)/_layout.tsx         (renamed from (tabs)/_layout.tsx) plain Stack, no tab bar
    index.tsx                        Home: conversation + top bar + composer
    library.tsx                      flat Library
    models.tsx                       Models (My Models / Explore)
    search.tsx                       unified search
    projects.tsx  projects/$id.tsx   Projects list + workspace
    plugins.tsx                      integrations catalogue
    settings.tsx                     compact Settings hub
app/kaggle.tsx, kaggle-run.tsx, kaggle-job.tsx, account.tsx, provider.tsx, privacy.tsx
                                     stay as stack details, reached from Compute/Settings
```

`(tabs)` is renamed to `(shell)` rather than kept: the group name is visible in route ids and would keep
implying a tab bar. The rename is mechanical (five files) and done in one commit with the layout swap.

## 2. Phases, files, and how each change depends on the next

Order matters: every later phase reads state or primitives that the earlier one introduces.

### Phase 1 — Shell and navigation (no new product data)

| File | Change | Depends on / feeds |
|---|---|---|
| `expo/lib/tabs.ts` | delete (no tab list) | nothing else may read it after Phase 1 |
| `expo/components/floating-tab-bar*.tsx` | delete | `useTabBarClearance()` is used by the chat screen and Library for bottom padding → replaced by `useComposerClearance()` in `lib/layout.ts` |
| `expo/app/(tabs)/_layout.tsx`, `_layout.web.tsx` | replaced by `(shell)/_layout.tsx` (Stack, `headerShown:false`) | all five route files move with it |
| `expo/components/navigation/SidebarProvider.tsx` | new: open/close state, Android Back closes it first, remembers scroll/route | `_layout.tsx` mounts it; every screen's `AppBar` calls `useSidebar()` |
| `expo/components/navigation/EmptyFaceSidebar.tsx` | new: New Chat, Search, Projects, Compute, Your Library, Models, Plugins; Pinned; Chats & Tasks; fixed footer | reads conversations from `app-state`, writes pins through it; navigates to the routes created in Phase 2 |
| `expo/components/navigation/AppBar.tsx` | new: `☰` + `EmptyFace` + `✎` for Home; `☰` + title for the other screens | used by every shell screen |
| `expo/lib/pins.ts` | new: pure helpers `pinConversation`, `unpinConversation`, `isPinned`, `groupHistory` (Today / Yesterday / Previous 7 days / Older) | pinned list in the sidebar, `Chats & Tasks` grouping; tested under `src/lib/shell/` |
| `expo/lib/app-state.tsx` | add `pinnedConversationIds: string[]`, `pin()/unpin()`, persist + migrate (default `[]`) | sidebar, history grouping, conversation rows' context menu |
| `expo/lib/layout.ts` | new: `useComposerClearance()` (was `useTabBarClearance`) | Home feed and Library bottom padding |
| `expo/app/(tabs)/index.tsx` → `(shell)/index.tsx` | top bar, remove tab-bar padding, keep `FlatList` + `MessageRow` + `EventCard` | Phase 3 replaces its composer; Phase 4 adds previews to it |

Acceptance: app opens on Home, no tab bar anywhere (native + web), sidebar opens over any shell screen,
Back closes it first, `history.tsx` content now lives in the sidebar (route kept as a deep link for a week,
then deleted with a note).

### Phase 2 — The destination screens the sidebar points at

| File | Change | Depends on |
|---|---|---|
| `(shell)/search.tsx` | local search over conversations, jobs, artifacts, model names; chips All/Chats/Tasks/Files/Models | `lib/search.ts` (new, pure) which indexes `app-state`; sidebar Search row |
| `lib/search.ts` | pure `searchAll(state, query)` with per-category hits + snippets | tests in `src/lib/shell/search.test.ts` |
| `(shell)/projects.tsx`, `(shell)/projects/$projectId.tsx` | list + workspace (chats, resources, activity) | `lib/projects.ts` (new, pure) + `AppState.projects` + `Conversation.projectId` |
| `lib/projects.ts` | `createProject`, `renameProject`, `deleteProject` (keeps chats), `resourcesOf`, `chatsOf` | tests; `ProjectWorkspace`; "New Project Chat" sets `projectId` |
| `(shell)/plugins.tsx` | catalogue with **real** state only: Kaggle (connected / not, from `state.kaggle.account`), AI provider (from `lib/provider-settings`), and no other card until implemented | `app/kaggle.tsx`, `app/provider.tsx` |
| `(shell)/compute.tsx` | account card → `app/kaggle.tsx`; sessions derived from `state.kaggle.jobs` grouped by accelerator; usage = app-computed elapsed (labelled estimate); recent jobs → `kaggle-job?jobId=`; Start → `kaggle-run` | `lib/compute-summary.ts` (new, pure: sessions/usage/recent from jobs); `kaggle-job`, `kaggle-run` routes |
| `(shell)/models.tsx` | `My Models` (from `state.kaggle.artifacts` with a `model` tag) and `Explore` (from the preset registry, Phase 4) | `lib/models/registry.ts`; `Use Model` writes the composer selection (Phase 3) |
| `(shell)/settings.tsx` | 7 rows → existing screens: Account → `account.tsx`, AI Providers → `provider.tsx`, Compute → `kaggle.tsx`, Appearance → theme control, Notifications & Privacy → `privacy.tsx`, Storage → Library usage, Help & About | `profile.tsx` is absorbed into this hub and deleted |

Acceptance: every sidebar row opens a real screen; no row opens a placeholder; deleting a project keeps its
chats and files.

### Phase 3 — Compact model-aware composer

| File | Change | Depends on |
|---|---|---|
| `expo/components/chat/Composer.tsx` | new: `+`, one-to-four-line input, mode chip, model chip, thinking chip, send; 56–68 dp collapsed | `useComposerClearance`, agent runtime |
| `expo/components/chat/ModePicker.tsx`, `ModelPicker.tsx`, `ThinkingPicker.tsx` | new: bottom sheets, filtered by mode and capability | registry (Phase 4) for the model list; `provider-settings` for capabilities |
| `expo/components/chat/PlusSheet.tsx` | new: Photos, Files, From Library, From Project, task options per mode, Train / Custom | `kaggle-files` for library picks; Phase 4 form for training |
| `expo/lib/composer.ts` | new: `ComposerState` (mode, modelId, effort, attachments, draft), `reducer`, `describeForAgent(state)` | tests; `(shell)/index.tsx` and the agent turn both read it |
| `expo/lib/agent/prompt.ts` | accept the composer state: the chosen mode/model/effort becomes part of the system prompt and the tool call | `tools.ts` gains `taskType` on submissions when Phase 4 lands |
| `expo/components/chat/QueueStrip.tsx` | new: `1 running · 2 queued  View` above the composer, hidden when idle | `lib/compute-summary.ts`; cancel only where `sessionId`/capability allows |
| `expo/lib/app-state.tsx` | store the draft + composer settings per conversation so navigation never loses them | sidebar open/close, mode switch |
| `(shell)/index.tsx` | swap in `Composer`, `QueueStrip`, empty state `How can I help you today?` | everything above |

Acceptance: mode/model/thinking survive sidebar and screen changes; a selection changes only the next task;
composer height target met on a 360 dp-wide device.

### Phase 4 — Task contract, presets, and the first real task (Image)

| File | Change | Depends on |
|---|---|---|
| `expo/lib/models/registry.ts` | new: typed presets (`id, label, taskType, accelerator, vram, revision, license, status`) with **only** FLUX.1-schnell and Wan2.1 T2V-1.3B, marked `experimental` until a real run passes | Models screen, picker, agent prompt, run form |
| `src/lib/tasks/contract.ts` | new: `TaskKind`, `TaskStage` (`preparing\|running\|finishing\|ready`), mapping from `KaggleJobStatus` | server job routes, `expo/lib/kaggle-api.ts`, task cards |
| `src/lib/tasks/manifest.ts` | new: the JSON manifest a notebook runs from (task, preset, params, outputs) | notebook templates below; validated with zod before push |
| `notebooks/image/flux_schnell.py`, `notebooks/video/wan21_t2v.py`, `notebooks/_runner.py` | new: task-scoped runners that print `EMPTYFACE_STAGE {...}` lines and write `manifest.outputs` | read by `src/lib/kaggle/kaggle-jobs.server.ts` log parser |
| `src/lib/tasks/progress.server.ts` | new: parse stage lines out of a fetched log into `{stage, percent?, metric?}` | `kaggle-jobs.server.ts` returns `stage` alongside status; route + contract + client regenerate via `bun run gen:api` |
| `src/lib/api-schemas/kaggle.ts` | add `stage` to the status report | `expo/lib/api.gen.ts` regenerated — never edited by hand |
| `expo/lib/kaggle-api.ts`, `expo/components/chat/TaskCard.tsx` | new card: label, stage timeline, preview, Download | `(shell)/index.tsx`, `kaggle-job.tsx` |
| `expo/app/kaggle-run.tsx` | launch from a preset instead of raw code by default; code stays behind "Advanced" | registry, manifest |
| `expo/lib/agent/tools.ts` | new tool `kaggle_run_preset` (task + preset + params) that builds the manifest; bounded repair stays 2 attempts | registry, manifest validation |

Acceptance: Image preset end-to-end on a real account, or the phase is explicitly reported as blocked.

### Phase 5 — Media, Library, and downloads

| File | Change | Depends on |
|---|---|---|
| `expo/lib/kaggle-files.ts` | verified download: temp file → size/checksum → atomic move → metadata | Library, task card Download |
| `(shell)/library.tsx` | filters All/Images/Videos/Docs/LoRAs, thumbnails, overflow Share / Export / Rename / Delete, missing-file state | `lib/library.ts` (new: filter + grouping, pure) |
| `expo/components/media/Preview.tsx`, `Viewer.tsx` | inline preview in chat + full viewer | task card, Library |

### Phase 6 — Training

Training configuration screen reached from `+` → Train, reusing `kaggle-job.tsx` for progress, and a
`notebooks/training/lora.py` runner. Same contract as Phase 4; no new history store.

## 3. Cross-cutting rules for these changes

- **One state store.** Pins, projects, composer settings and drafts all live in `lib/app-state.tsx` behind a
  migration that defaults missing fields; no second store, no new database.
- **One registry.** Model names appear in the picker, Models screen, agent prompt and run form from
  `lib/models/registry.ts` only.
- **One status vocabulary.** `KaggleJobStatus` stays the source; `TaskStage` is derived, never stored twice.
- **Contracts.** Any change under `src/routes/api/public/` or `src/lib/api-schemas/` is followed by
  `bun run gen:api`, and the generated files are committed as generated.
- **Honest UI.** A screen shows a number, a state or a file only if the underlying data exists; otherwise it
  shows the empty state. Reference-image elements with no backing data (model sizes, quota) are left out
  rather than mocked.
- **Verification.** Each phase: `cd expo && npx tsc --noEmit && bun run lint`, root `bun run test`,
  `npx tsc --noEmit`, `bun run build`, `bun run gen:api --check`; new pure logic gets tests under
  `src/lib/shell/` and `src/lib/tasks/`.

## 4. What cannot be proven from here

- Real Kaggle execution of the presets (no egress to kaggle.com from the sandbox, no GPU): Phase 4's
  acceptance needs one real run by you.
- Android foreground download behaviour and notification actions: needs a device build.
- Anything the reference image implies but the account API does not expose (remaining quota, session lists).

## 5. Risks

| Risk | Mitigation |
|---|---|
| Route rename `(tabs)` → `(shell)` breaks deep links and `unstable_settings` anchors in `app/_layout.tsx` | one commit, update `findHomeRoute` prefixes, keep `history.tsx` redirect for one release |
| Sidebar history + pins touch the state shape users already have | additive fields, migration defaults, a load-time sanitiser like `isChatEvent` already uses |
| Composer + agent prompt diverge (chip says Image, agent runs Chat) | composer state is a single object passed to `buildSystemPrompt` and to the tool arguments |
| Deleting `lib/tabs.ts` / floating tab bar leaves padding imports | `useComposerClearance` lands in the same commit |

---

## 6. Phase 1 — what shipped, and what deliberately did not

Delivered (this branch):

- `(tabs)` → `(shell)`: a plain `Stack`, no tab bar. Removed with it: `components/floating-tab-bar*.tsx`,
  `lib/tabs.ts`, `components/tab-action*.tsx`, `app/history.tsx`.
- `components/navigation/SidebarProvider.tsx` — one drawer mounted by `app/_layout.tsx`, opened from any shell
  screen, closed by Android Back (`use-sidebar-dismiss.ts`) or Escape (`use-sidebar-dismiss.web.ts`).
- `components/navigation/EmptyFaceSidebar.tsx` — New Chat, Compute, Your Library; Pinned (collapse, pin/unpin
  per row); Chats & Tasks (Today / Yesterday / Previous 7 days / Older, plus active Kaggle runs that open the
  run screen); pinned account footer with Settings.
- `components/navigation/AppBar.tsx` — `☰` + title + one screen action, used by Home, Library and Profile.
- `expo/lib/pins.ts` — `historySections`, `pinnedConversations`, `sanitizePins`, `togglePin`, `daysAgo`; tested in
  `src/lib/shell/pins.test.ts` (day boundaries, ordering, stale pins, saved-data sanitising).
- `expo/lib/layout.ts` — `useComposerClearance()` replaces `useTabBarClearance()` in the three shell screens.
- `expo/lib/app-state.tsx` — `pinnedConversationIds` with `togglePinnedConversation`, sanitised on load.
- `src/lib/agent/agent-routes.test.ts` — now also asserts every path the sidebar navigates to is a real route.

Deliberately not yet, because their screens land in Phase 2 (a sidebar row must never lead nowhere):

- Search, Projects, Plugins and Models rows. Compute points at `app/kaggle.tsx` and Settings at
  `app/(shell)/profile.tsx` until `compute.tsx` and `settings.tsx` exist.
- Composer chips, `+` sheet, queue strip (Phase 3); presets and task stages (Phase 4).

Device checks still owed: drawer feel on Android (back, scrim, gesture), keyboard behaviour with the drawer
open, and the sidebar with a long history (300+ chats).

## 7. Fix after the first Phase 1 review: the drawer showed the screen through it

The drawer was a `Modal`. On web the Home screen still painted above that modal's window, so the drawer looked
translucent: Home's title, prompt and composer sat over the panel, and both `EmptyFace` headers overlapped.

- The drawer is now an overlay inside the app, rendered after the navigator by `SidebarProvider`, with
  `StyleSheet.absoluteFill` and `zIndex`/`elevation` — the same shape `ToastHost` already uses.
- The panel gets its surface colour from `useThemeColors()` in `style`, not only from `bg-background`, so it is
  opaque whatever a platform resolves the class to.
- Android Back moved to `use-sidebar-dismiss.ts`; Escape to its `.web.ts` sibling (shared files keep out of the DOM).
- `src/lib/shell/sidebar-overlay.test.ts` pins the shape: drawer after `{children}`, no `Modal`, overlay fill.

## 8. Phase 2 — what shipped

Every row the sidebar shows now opens a real screen; `profile.tsx` is gone, absorbed into `settings.tsx`.

- `(shell)/search.tsx` over `lib/search.ts`: chats (title and message text, with a snippet and the five chips),
  Kaggle runs, saved files, and the presets. Device-local only; an empty query shows an explanation, not a list.
- `(shell)/projects/index.tsx`, `(shell)/projects/[projectId].tsx` over `lib/projects.ts`: a project holds **many**
  chats. Its screen starts a chat inside it, adopts an existing one, renames it, and deletes it after a second tap.
  Deleting keeps the chats — they return to the plain history — and files stay in Library.
- `lib/app-state.tsx`: `projects: Project[]` (`addProject`, `renameProject`, `deleteProject`,
  `setConversationProject`) and `Conversation.projectId`. Additive; a saved state without projects loads empty.
- `lib/sync-merge.ts`: when the account's copy of a chat is newer, the local `projectId` is carried over — projects
  stay on the device without being uploaded.
- `(shell)/compute.tsx` over `lib/compute-summary.ts`: the connected account, runs in progress, recent runs, and a
  line saying why session lists and remaining quota are absent (the account API does not report them).
- `(shell)/plugins.tsx`: two rows, Kaggle compute and the AI provider, each reading real state.
- `(shell)/models.tsx` over `lib/models/registry.ts`: the two verified presets (FLUX.1-schnell, Wan2.1 T2V-1.3B),
  both marked experimental until a real run passes. No other model is listed.
- `(shell)/settings.tsx`: Account, Connections (provider + Kaggle), Appearance, Storage & privacy, About.
- `components/navigation/EmptyFaceSidebar.tsx`: Search, Projects, Compute, Plugins, Your Library, Models;
  Settings now points at `/settings`.
- Tests: `src/lib/shell/{projects,search,compute-summary,models-registry}.test.ts`, plus the sidebar route test
  now also reads the `go("…")` helper, so all seven destinations are checked against the route tree.

Still deferred: the composer (Phase 3), presets as runnable tasks and task stages (Phase 4), media/Library
filters (Phase 5), training (Phase 6). A project shows its chats only — linking a run to the chat that started it
arrives with the task contract.

## 9. Phase 3 — the compact composer

`components/chat/Composer.tsx` replaces the old three-row input block on Home: one line of message (44 dp, growing
to about three lines before it scrolls), a send arrow, and one row of chips — a total of roughly 80 dp against the
old block's ~130 dp. `components/chat/QueueStrip.tsx` sits above it and appears only while a run is queued or
running; it opens Compute.

- `lib/composer.ts` holds `ComposerSettings` (`mode`, `modelId`, `null` = Auto), `sanitizeComposerSettings`,
  `describeForAgent`, and the per-chat drafts. Tested in `src/lib/shell/composer.test.ts`.
- Home stores a draft per chat (`AppState.drafts`, keyed by conversation id with `new` before a chat exists): it is
  written 600 ms after typing stops, immediately on send, when the chat changes, and when Home unmounts.
- `AppState.composer` keeps the chosen model across launches; the next request uses it
  (`modelId: composer.modelId ?? provider.modelId`) and the choice is appended to the system prompt through
  `buildComposedPrompt` — only when it differs from the default, so the prompt never restates the obvious.
- `components/chat/PickerSheet.tsx` is the small bottom sheet the chips open: scrim, slide-up card, Android Back
  and the ✕ close it before anything else. The model chip opens it with `Auto`, the provider's model, and
  `Manage models` → the Models screen.
- The empty conversation now reads `How can I help you today?`.

Deliberately absent, with reasons rather than placeholders:

- **Mode chip (Chat / Image / Video).** Only Chat can run today; Image and Video arrive with their presets in
  Phase 4. A one-option chip would be a control that changes nothing.
- **Thinking chip.** `chat-api.ts` sends no reasoning-effort parameter, so there is nothing to choose.
- **`+` sheet.** The chat request is text-only: a photo or file attached in v1 could not reach the model, and an
  attachment that silently does nothing is worse than no button. It lands with the task contract in Phase 4.
- **Queue sheet.** Runs are not linked to the chat that started them yet, so the strip opens Compute instead of
  pretending to group a queue by conversation.

## 10. Phase 4, first half — the task contract and the presets

A preset run is now a first-class thing the app builds, submits and reads back.

- `lib/tasks/contract.ts` — `TaskKind`, `TaskStage` (`preparing/running/finishing/ready`, plus `stopped` and
  `failed` for the endings Kaggle reports), `taskStage(status, reportedStage)` and `TaskRef`. Kaggle's own state
  decides a stage until the notebook prints a finer one, and the notebook is believed only while the run is running.
- `lib/tasks/progress.ts` — reads `EMPTYFACE_STAGE {json}` lines out of the log tail the app already stores. The
  last balanced object wins; a truncated tail or an unknown stage is skipped, never guessed.
- `lib/tasks/manifest.ts` — the record a run is made of (task, preset, repository, prompt, params, output name),
  with the parameters the form actually offers clamped: 1–4 images, 2–5 seconds of video, five aspect ratios. The
  manifest reaches Python as base64, so a prompt full of quotes cannot break the notebook.
- `lib/tasks/runner.ts` — generates the notebook: installs the stack, loads the preset's repository, prints stage
  lines, and writes `/kaggle/working/emptyface.png|mp4`. Generated rather than kept as a `.py` file because the app
  sends source text to Kaggle and Metro cannot bundle Python: one generator, no second copy to drift.
- `lib/agent/tools.ts` — new `kaggle_run_preset` command: takes a preset id and a prompt, refuses anything outside
  the registry, always uses one accelerator, and tells the model in its own reply that the preset is experimental.
  The job keeps the `TaskRef`, so `components/kaggle/TaskCard.tsx` can name the preset and draw its stages on the
  run screen without asking Kaggle anything.
- The system prompt now points the agent at the preset tool for images and videos instead of writing diffusion
  code itself.

Deviations from the plan, and why:

- **No `stage` on the status report.** The app already fetches and stores the log tail on the run screen; parsing it
  there costs one fewer Kaggle call per poll and leaves `gen:api` alone. The contract and the parser are the same
  either way.
- **No `notebooks/*.py`.** See the runner above.

Still to come in Phase 4: launching a preset from `kaggle-run.tsx` and from the Models screen, and the mode chip in
the composer that becomes useful once Image and Video exist. The acceptance test for this phase — one real preset
run end to end — needs a live Kaggle account and a GPU; nothing in this environment can prove the generated
notebooks run, which is why both presets stay marked experimental.

## 11. Phase 4, second half — starting a preset from the UI

- `app/kaggle-preset.tsx` — the task screen: pick one of the two presets, write the prompt, choose frame and count
  (or length), and start it. It shows the preset's status and the one accelerator it will use, and links to
  `kaggle-run` for anyone who wants to write the notebook by hand.
- Compute's action, Library's action and the Models screen (`Run` on each preset row) all lead there; the raw
  editor links back the other way.
- The composer's mode chip is now real: `Chat`, `Image`, `Video`. In Image or Video the second chip lists the
  presets for that task instead of chat models, and `describeForAgent` tells the agent to start it with
  `kaggle_run_preset`. A chat model choice no longer leaks into an image request.

## 12. Phase 5 — what shipped

- `lib/library.ts` — `fileKind`, `artifactsIn(filter)`, `availableFilters`, `librarySummary`; tested in
  `src/lib/shell/library.test.ts`.
- `components/media/Preview.tsx` — a thumbnail: the picture itself for images (from a saved file or a signed Kaggle
  link), an icon for everything else. Used by Library rows, the run screen's output list and the saved result.
- Library filters (All / Images / Videos / Data / Docs) appear only for kinds that exist, with a summary line
  (`3 images · 1 video`), and an empty filter has its own empty state.
- The run screen shows the saved image result above its file list.

Not shipped, and why:

- **Share / Export / Rename in Library.** None of the three exists in this build's dependencies (`expo-sharing`,
  a document picker). Adding a dependency is a decision for you, not a side effect of a phase.
- **Video playback.** Same reason: no video player dependency. A video renders as a file tile and opens in the
  system viewer.
- **In-chat previews.** The chat shows the task card and the run link; the picture itself is on the run screen and
  in Library. Linking a run to the chat that started it is the missing piece, and it belongs with the task card
  work in Phase 4's contract rather than being faked here.
- **Registering a saved file as a reusable local model.** Needs the same registry change as training.

## 13. Phase 6 — training: not started, and why

Training needs three things this repository cannot settle on its own: a dataset the person owns (attached
read-only), a base model that actually fits one accelerator, and a verified run to prove the result. Writing a
LoRA notebook and a configuration screen that nothing here can execute would be exactly the kind of placeholder the
spec forbids. To start it I need one decision from you: which base model and dataset the first training run should
use. Everything else — the contract, the stage lines, the job screen, the queue strip — is already in place and will
take the training task unchanged.

