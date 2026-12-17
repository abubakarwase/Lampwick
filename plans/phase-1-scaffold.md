# Phase 1: Scaffold (worker plan)

Repo root: `<repo>` (branch `phase-1-scaffold`).
All app code goes in `app/`. Do the steps in order.

## Rules

- Do not commit, push or switch branches. Do not change `design-mock/`, `plans/` or `.gitignore`.
- Smallest change that solves the task. No extra shadcn components, no routing, no state libs,
  no Rust code beyond the template. No EPUB code (that is Phase 2).
- Fonts are local only. No Google Fonts or any CDN URL anywhere in `app/`.
- Report in 300 words or less: what you changed, the result of each acceptance check, anything
  you could not do.

## Mock values (source: `design-mock/Main.dc.html` inline styles)

| Token | Value | Used for |
|---|---|---|
| text | `#1A1B1F` | body text |
| text-muted | `#5E6066` | secondary text, section labels |
| sidebar link text | `#2B2D33` | sidebar items |
| title text | `#3A3C42` | title bar "Lampwick" |
| accent / primary | `#0F766E` | links, primary |
| accent hover | `#0B5A54` | link/primary hover |
| accent soft bg / fg | `#E6F2F0` / `#0B4F4A` | active sidebar item |
| border | `#E7E7EA` | title bar, sidebar, cards |
| control border | `#E1E1E5` | inputs, buttons, select |
| title bar + sidebar bg | `#F7F7F8` | |
| pressed/muted bg | `#F0F0F2` | toggle pressed |
| background | `#FFFFFF` | main |
| radius | `8px` | controls |
| UI font | Inter 14px, weights 400/500/600 | |
| book font / code font | Literata / JetBrains Mono | |

## Steps

### 1. Scaffold Tauri 2 + React + TS (pnpm)

```sh
cd <repo>
pnpm create tauri-app@latest app --template react-ts --manager pnpm --identifier com.abubakarwase.lampwick --yes
cd app
pnpm install
```

If the flags are rejected, run it interactively-free with the closest equivalents
(project name `app`, frontend TypeScript/React, pnpm). Then make sure `react` and `react-dom`
are 19.x (`pnpm add react@^19 react-dom@^19 && pnpm add -D @types/react@^19 @types/react-dom@^19`
if the template is older).

Delete template leftovers: `src/App.css`, `src/assets/react.svg`, `public/vite.svg`,
`public/tauri.svg` (whatever of these exists). Remove the `greet` command from
`src-tauri/src/lib.rs` (the `#[tauri::command] fn greet` and its entry in
`generate_handler!`; drop `.invoke_handler(...)` entirely if it becomes empty). Keep
`tauri-plugin-opener` (Phase 3 uses it for "Show in Finder").

### 2. Tailwind v4

```sh
pnpm add -D tailwindcss @tailwindcss/vite @types/node
```

`vite.config.ts`: keep the Tauri template settings (port 1420, `strictPort`, `clearScreen`,
`watch.ignored` for `src-tauri`), and add:

```ts
import path from "node:path";
import tailwindcss from "@tailwindcss/vite";
// plugins: [react(), tailwindcss()],
// resolve: { alias: { "@": path.resolve(__dirname, "./src") } },
```

`tsconfig.json` `compilerOptions`: add `"baseUrl": "."` and `"paths": { "@/*": ["./src/*"] }`.

Replace `src/index.css` (create if missing; import it from `src/main.tsx`) with
`@import "tailwindcss";` at the top for now (step 4 fills it).

### 3. shadcn/ui

```sh
pnpm dlx shadcn@latest init --base-color neutral --yes
pnpm dlx shadcn@latest add button --yes
```

This creates `components.json`, `src/lib/utils.ts`, `src/components/ui/button.tsx` and
writes theme variables into `src/index.css`. Add **only** `button`.

### 4. Theme variables (`src/index.css`)

Overwrite the shadcn-generated values with the mock values (hex is fine, oklch not required).
Delete the `.dark { ... }` block (the app UI is light only for now). `:root` must hold:

```css
:root {
  --radius: 0.5rem;               /* 8px */
  --background: #FFFFFF;
  --foreground: #1A1B1F;
  --card: #FFFFFF;
  --card-foreground: #1A1B1F;
  --popover: #FFFFFF;
  --popover-foreground: #1A1B1F;
  --primary: #0F766E;
  --primary-foreground: #FFFFFF;
  --primary-hover: #0B5A54;
  --secondary: #F7F7F8;
  --secondary-foreground: #1A1B1F;
  --muted: #F0F0F2;
  --muted-foreground: #5E6066;
  --accent: #E6F2F0;
  --accent-foreground: #0B4F4A;
  --destructive: #C2410C;
  --border: #E7E7EA;
  --input: #E1E1E5;
  --ring: #0F766E;
  --titlebar: #F7F7F8;
  --titlebar-foreground: #3A3C42;
  --sidebar: #F7F7F8;
  --sidebar-foreground: #2B2D33;
  --sidebar-border: #E7E7EA;
  --sidebar-accent: #E6F2F0;
  --sidebar-accent-foreground: #0B4F4A;
  --sidebar-primary: #0F766E;
  --sidebar-primary-foreground: #FFFFFF;
  --sidebar-ring: #0F766E;
}
```

In the `@theme inline` block keep shadcn's color mappings and add:
`--color-primary-hover: var(--primary-hover);`, `--color-titlebar: var(--titlebar);`,
`--color-titlebar-foreground: var(--titlebar-foreground);`,
`--font-sans: "Inter", system-ui, sans-serif;`, `--font-serif: "Literata", Georgia, serif;`,
`--font-mono: "JetBrains Mono", ui-monospace, monospace;`.
Remove any shadcn `chart-*` vars only if they break nothing; otherwise leave them.

Base layer: `html, body, #root { height: 100%; }`, `body { margin: 0; font-family: var(--font-sans);
font-size: 14px; color: var(--foreground); background: var(--background);
-webkit-font-smoothing: antialiased; }`, `a { color: var(--primary) } a:hover { color: var(--primary-hover) }`.

### 5. Bundle fonts

```sh
mkdir -p src/assets/fonts
cp ../design-mock/vendor/google-fonts/*.woff2 ../design-mock/vendor/google-fonts/fonts.css ../design-mock/vendor/google-fonts/LICENSES.txt src/assets/fonts/
```

`fonts.css` already uses relative `url(N.woff2)` (Inter 400/500/600, Literata 400 + italic,
JetBrains Mono 400). Import it at the very top of `src/index.css`, before `@import "tailwindcss";`:
`@import "./assets/fonts/fonts.css";`. Remove the Google Fonts `<link>` tags from `index.html`
if the template has any. Set `<title>Lampwick</title>` in `index.html`.

### 6. Window config (`src-tauri/tauri.conf.json`)

- `productName`: `"Lampwick"`, `identifier`: `"com.abubakarwase.lampwick"`.
- `app.windows[0]`:
  ```json
  {
    "title": "Lampwick",
    "width": 1440, "height": 900,
    "minWidth": 960, "minHeight": 600,
    "titleBarStyle": "Overlay",
    "hiddenTitle": true,
    "trafficLightPosition": { "x": 16, "y": 19 }
  }
  ```
  If `cargo check` / the config schema rejects `trafficLightPosition`, remove it and say so in
  the report. Final placement of the traffic lights is a user visual check.
- `bundle.targets`: keep the template value.

`src-tauri/capabilities/default.json`: add `"core:window:allow-start-dragging"` to
`permissions` (needed for `data-tauri-drag-region`).

### 7. Placeholder shell (`src/App.tsx`)

Replace the template UI. One file, no new components besides shadcn `Button`. Structure
(Tailwind classes, values from the mock):

```
<div class="flex h-screen flex-col overflow-hidden bg-background text-foreground">
  <!-- title bar: drag area; native traffic lights sit on top-left -->
  <div data-tauri-drag-region
       class="relative flex h-[38px] flex-none items-center border-b border-border bg-titlebar px-4 select-none">
    <div class="pointer-events-none absolute inset-x-0 text-center text-[13px] font-semibold text-titlebar-foreground">Lampwick</div>
  </div>
  <div class="flex min-h-0 flex-1">
    <nav aria-label="Library sections"
         class="w-[232px] flex-none border-r border-sidebar-border bg-sidebar px-3 py-4 flex flex-col gap-5">
      <div class="px-2.5 pb-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">Library</div>
    </nav>
    <main class="min-w-0 flex-1 overflow-auto px-10 pt-7 pb-10">
      <header class="flex items-end justify-between gap-4">
        <div class="flex flex-col gap-1.5">
          <h1 class="m-0 text-[28px] font-semibold tracking-[-0.01em]">Library</h1>
          <p class="m-0 text-muted-foreground">Your books will show up here.</p>
        </div>
        <Button variant="outline" class="h-9 rounded-lg border-input px-3.5 text-[13px] font-medium" disabled>Show in Finder</Button>
      </header>
    </main>
  </div>
</div>
```

Do not draw fake traffic-light dots (the native ones show). Use `className` in JSX.
`src/main.tsx` renders `<App />` and imports `./index.css`; nothing else.

### 8. Build and check

Run every acceptance check below and paste the pass/fail lines into the report.

## Files (expected)

New under `app/`: `package.json`, `pnpm-lock.yaml`, `index.html`, `vite.config.ts`,
`tsconfig.json`, `tsconfig.node.json`, `components.json`, `src/main.tsx`, `src/App.tsx`,
`src/index.css`, `src/vite-env.d.ts`, `src/lib/utils.ts`, `src/components/ui/button.tsx`,
`src/assets/fonts/{1..27}.woff2`, `src/assets/fonts/fonts.css`,
`src/assets/fonts/LICENSES.txt`, `src-tauri/**` (template: `Cargo.toml`, `build.rs`,
`src/main.rs`, `src/lib.rs`, `tauri.conf.json`, `capabilities/default.json`, `icons/`).
Anything else from the template that is not removed in step 1 may stay.

## Acceptance checks (reviewer, non-interactive, run from `app/`)

1. `pnpm install --frozen-lockfile && pnpm build` exits 0.
2. `(cd src-tauri && cargo check)` exits 0.
3. `pnpm tauri build --debug --bundles app` exits 0 and
   `src-tauri/target/debug/bundle/macos/Lampwick.app` exists.
4. Fonts local: `ls src/assets/fonts/*.woff2 | wc -l` → `27`;
   `ls dist/assets/*.woff2 | head -1` prints a file;
   `grep -rnE "fonts\.(googleapis|gstatic)\.com" index.html src dist` → no output.
5. Theme: each of these prints a line:
   `grep -n -- "--primary: #0F766E" src/index.css`,
   `grep -n -- "--primary-hover: #0B5A54" src/index.css`,
   `grep -n -- "--foreground: #1A1B1F" src/index.css`,
   `grep -n -- "--muted-foreground: #5E6066" src/index.css`,
   `grep -n -- "--border: #E7E7EA" src/index.css`,
   `grep -n -- "--titlebar: #F7F7F8" src/index.css`,
   `grep -n -- '--font-sans: "Inter"' src/index.css`.
   `grep -c "^\.dark" src/index.css` → `0`.
6. Window: `jq '.app.windows[0] | {width,height,minWidth,minHeight,titleBarStyle,hiddenTitle}' src-tauri/tauri.conf.json`
   → `1440, 900, 960, 600, "Overlay", true`.
   `grep -n "core:window:allow-start-dragging" src-tauri/capabilities/default.json` prints a line.
7. Shell: `grep -c "data-tauri-drag-region" src/App.tsx` ≥ 1;
   `grep -nE "h-\[38px\]|w-\[232px\]|>Library<" src/App.tsx` shows all three.
8. shadcn scope: `ls src/components/ui` → only `button.tsx`.
9. No greet: `grep -rn greet src src-tauri/src` → no output.
10. Repo hygiene (from repo root): `git log -1 --format=%h` unchanged from before the task;
    `git status --porcelain` shows only `app/` (plus the planner's `plans/` files);
    `git check-ignore app/node_modules app/src-tauri/target` prints both.

## User check (not for the reviewer)

`cd app && pnpm tauri dev`: window opens at 1440×900 with native traffic lights inside the
38px `#F7F7F8` bar, the window drags by the bar, 232px gray sidebar, "Library" heading in
Inter. Compare with `design-mock/Main.dc.html` frame.
