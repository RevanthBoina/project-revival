# Routes

TanStack Start uses **file-based routing**. Every `.tsx` file in this directory
defines a route. Do **not** create `src/pages/`, `src/routes/_app/index.tsx`, or
`app/layout.tsx` — those are Next.js / Remix conventions. The only root layout
is `src/routes/__root.tsx`.

## Conventions

| File | URL |
| --- | --- |
| `index.tsx` | `/` |
| `about.tsx` | `/about` |
| `users/index.tsx` | `/users` |
| `users/$id.tsx` | `/users/:id` (dynamic — bare `$`, no curly braces) |
| `posts/{-$category}.tsx` | `/posts/:category?` (optional segment) |
| `files/$.tsx` | `/files/*` (splat — read via `_splat` param, never `*`) |
| `_layout.tsx` | layout route (renders children via `<Outlet />`) |
| `__root.tsx` | app shell — wraps every page; preserve `<Outlet />` |

`routeTree.gen.ts` is auto-generated. Don't edit it by hand.

## This app is the phone app's backend

The phone app in this project reads and writes its data through operations
declared in server routes under `api/public/`, with zod input and output
schemas through the `expo-backend-api` skill's `apiHandlers` helper; the
phone calls them through the typed client generated from those schemas and
keeps the Supabase client that Lovable Cloud generates inside its folder for
sign-in. Server-only work, such as calls that need a secret key, email or
push, AI calls, and writes the server must check first, is an operation too.
The published site serves only that prefix without a Lovable login, which the
phone never has; the helper verifies the caller's Supabase session token on
every operation that is not marked public, and a free public read such as the
version route needs none. The skill has the helper, the generator and the
rules for changing an operation while builds are installed. `index.tsx` is a
status page and renders no app data; build web pages here only when the user
asks for a website.

| File | URL |
| --- | --- |
| `api/public/version.ts` | `/api/public/version` (server route: handlers, no component) |
| `api/public/notes/$id.ts` | `/api/public/notes/:id` (dynamic — bare `$`, no curly braces) |
