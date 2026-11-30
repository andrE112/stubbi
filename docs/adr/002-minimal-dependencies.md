# ADR-002: Minimal-dependency policy and own UI components

- **Status:** Accepted
- **Proposed on:** 2026-09-15
- **Decided on:** 2026-09-18
- **Revised:** 2026-09-18: styling changed from plain CSS Modules to SCSS Modules at the author's request

## Context

- The author is new to React and Node.js. Every library adds concepts to learn and code that is hard to explain in a thesis.
- npm packages can be abandoned, change APIs between major versions, or be compromised (supply-chain attacks). Each dependency is a long-term cost.
- The author wants to build their own UI components instead of using a component kit.
- Node.js 24, modern browsers and React 19 already cover many needs that used to require libraries: `fetch`, `node:crypto`, `.env` loading, `EventSource`, the `<dialog>` element, `Intl` date formatting.

## Decision

**A package may be added only when all three conditions hold:**

1. **Necessary.** It solves a problem that would otherwise need a lot of code, or security-sensitive code, and no built-in of Node.js, the browser, React or an existing dependency covers it.
2. **Large and well maintained.** It is an official project of a framework we use, or widely adopted (roughly a million weekly downloads or more), with releases in the last 6 months and an organisation or several maintainers behind it.
3. **Documented.** It is listed with its reason in the dependency table in [architecture.md §3](../architecture.md#3-technology-stack), and the PR that adds it explains why.

**UI is built in-house:**

- No component libraries (MUI, Ant Design, shadcn/ui, …) and no CSS frameworks (Tailwind, Bootstrap, …).
- Own components live in `frontend/src/components/` (Button, TextField, Select, Table, Badge, Dialog, …).
- Styling uses **SCSS** (Sass) at the author's request. Each component gets its own **SCSS Module** (`Button.module.scss`), so class names are scoped to that component. Vite compiles SCSS with the official Dart Sass package `sass`. It's a development-only dependency: the browser receives plain CSS.
- Design tokens (colours, spacing, fonts, radii) are **CSS custom properties**, defined in SCSS. They can change at runtime (e.g. a dark theme) and are visible in the browser's dev tools. SCSS variables are used only for build-time values such as breakpoints.
- Fonts and icons are bundled locally (system font stack, inline SVG icons), so the app works offline.

**Prefer built-ins:**

| Need | Built-in used instead of a library |
|---|---|
| HTTP requests in the browser | `fetch` |
| Reading `.env` files | Node.js `--env-file-if-exists` |
| Password hashing, random tokens, two-factor codes (TOTP), encrypting the two-factor secrets | `node:crypto` |
| Live updates | Server-Sent Events: a plain Express response on the server, read with `fetch` in the browser ([ADR-009](009-live-updates.md); first planned with `EventSource`, which can't send the login token) |
| Modals | HTML `<dialog>` element |
| Date formatting | `Intl.DateTimeFormat` / `Intl.RelativeTimeFormat` |
| Global client state | React context |
| Forms | Plain `<form>` elements sent to React Router actions, validated with the shared Zod schemas |
| Charts on the dashboards and reports | Own components (bars in HTML and CSS, a line chart in SVG), each with its numbers printed or as a table |

Development-only tools (TypeScript, Vite, ESLint, Prettier, Vitest, Playwright, type packages) must also be large and well maintained, but are less restricted because they aren't part of the running app.

## Consequences

- ✅ Fewer upgrades, breaking changes and security advisories to deal with.
- ✅ Nearly all code in the repo can be read and explained. Own components are also thesis material.
- ✅ The app keeps working offline for the laptop demo.
- ❌ UI components take longer to build than using a kit, and accessibility (focus handling, ARIA) is our responsibility.
- ❌ Some conveniences, like a form library or a data-fetching cache, are missing, so a little more code is written by hand.
- ❌ SCSS adds one development dependency (`sass`) and a small extra syntax to learn on top of CSS.

## Alternatives considered

| Alternative | Why it was not chosen |
|---|---|
| Component kit (MUI, shadcn/ui) | The author wants own components; a kit adds large dependencies and hides how components work |
| Tailwind CSS | Utility classes in the markup instead of stylesheets; the author prefers writing SCSS |
| Plain CSS Modules | The first proposal (no extra dependency). The author chose SCSS for nesting, mixins and partials |
| TanStack Query for data fetching | Useful, but React Router's loaders and actions already cover loading, mutations and revalidation |
| React Hook Form | Not needed for forms of this size; plain React state is simpler to learn |
| Socket.IO for realtime | Stubbi only pushes updates from server to browser, which Server-Sent Events handle without any library |
