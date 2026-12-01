# ADR-011: A more modern look: new design tokens, Inter, a sidebar layout and own icons

- **Status:** Accepted
- **Proposed on:** 2026-11-30
- **Decided on:** 2026-11-30

## Context

- Stubbi works and meets WCAG 2.1 AA, but it looks plain: text links in a top bar, thin boxes that all look the same, underlined links everywhere, the browser's own file and date inputs, long single-column pages, and stat tiles filled with orange that look like warnings.
- The author wants it to look more modern for the defence. A clickable mockup was made and approved by the author on 2026-11-30: [`docs/design/redesign-mockup.html`](../design/redesign-mockup.html) (open it in a browser; it has a dashboard, the ticket list, a ticket page and the login, in light and dark).
- The rules that already hold stay:
  - own components only, no component kits or CSS frameworks ([ADR-002](002-minimal-dependencies.md));
  - SCSS Modules with design tokens as CSS custom properties (architecture.md §6 *Styling*);
  - nothing loaded from other sites: the demo works offline ([ADR-008](008-docker-deployment.md)) and the Content-Security-Policy allows fonts and styles only from Stubbi itself;
  - WCAG 2.1 AA contrast in both themes;
  - the tests find elements by their role and label, not by their look.

## Decision

The look changes; what each page does stays, apart from the three behaviour changes in point 6.

```mermaid
flowchart LR
    subgraph shell["App shell (every page after login)"]
        direction TB
        side["Sidebar<br/>logo, New ticket,<br/>links with icons by role,<br/>active-ticket count"]
        top["Top bar<br/>where you are, bell,<br/>avatar menu: Profile, Theme, Log out"]
        page["Page content<br/>max. 1240 px wide"]
        side ~~~ top --> page
    end
    phone["Phone width<br/>sidebar slides in<br/>from a menu button"] -.-> side
```

1. **Design tokens** (`_tokens.scss`), so the change reaches every page at once:
   - **Accent:** indigo, `#4f46e5` in the light theme and `#8b8cf8` in the dark one, with a hover step, a soft tint for selected items and a text step for links. It replaces today's blue `--color-primary`.
   - **Neutrals:** cool slate greys with a little blue in each, instead of plain grey.
   - **Shapes:** corner radii 6, 10 and 14 px; two layered shadows; more space inside cards.
   - **Type scale:** page titles at 24 px instead of 28 px, section titles at 15 px; numbers in tables and tiles use tabular figures.
   - **Status colours:** one fixed colour per status, shown as a badge with a dot: *New* blue, *In progress* violet, *Waiting on requester* amber, *Resolved* green, *Closed* grey. Priority shows an arrow icon beside its word (*Urgent* two arrows up, *Low* one down).
   - Every new colour pair is checked by computing its contrast, in both themes, like today.
   - *Added during the build (2026-11-30, chosen by the author):* in the dark theme the main buttons, *New ticket* and the login panel get indigo gradients instead of the flat light indigo (an indigo-to-violet fill, and an indigo glow from the panel's top left corner), with white text.
2. **Font: Inter**, as a font file in the frontend, not from Google Fonts:
   - The variable `InterVariable.woff2` (one file for every weight) and its italic, from the official Inter release ([github.com/rsms/inter](https://github.com/rsms/inter)), with the licence file next to them (SIL Open Font License 1.1, which allows bundling).
   - `global.scss` declares it with `@font-face`; Vite copies the files into the build. The Content-Security-Policy (`font-src 'self'`) needs no change.
   - The system font stays as the fallback, so text shows at once while the file loads (`font-display: swap`).
   - It is not an npm package, so ADR-002's dependency table doesn't change; architecture.md §3 lists it under *Assets*.
3. **App shell** (`AppLayout`):
   - A **sidebar** on the left: the logo, a prominent *New ticket* button, and the links with icons. The links are the same as today's per role (Dashboard, Tickets or My tickets, Groups for Support and Admin, the four admin pages for admins under an *Admin* heading, Help).
   - A **top bar**: where you are (for example *Tickets › #115*), the notification bell, and an **avatar** with initials that opens a menu with *Profile*, the theme choice and *Log out*.
   - At phone width the sidebar is hidden and slides in from a menu button. The menu and the sidebar close with Escape and by clicking outside, and keep focus inside while open.
4. **Own icons:** one `Icon` component with about 30 inline SVG drawings in one style (24 × 24, 2 px lines). Icons beside a word are hidden from screen readers; an icon-only button gets an `aria-label`. No icon package.
5. **Pages:**
   - **Shared components:** buttons in three kinds (primary, normal, quiet), badges, stat tiles with an icon and a small label instead of a filled background, a file drop zone instead of the browser's file button, and avatars with initials in a colour picked from the person's id.
   - **Dashboard:** the new tiles; queue rows with the title on one line and the badges and time on the next.
   - **Ticket list:** tabs with counts, a search box with an icon, filters as chips (point 6), rows that are clickable as a whole, the category under the title, people as avatars and groups as chips.
   - **Ticket page:** two columns. The description, files, activity and the comment box on the left; status, priority, category, requester, assignees and the deadlines (with a bar for the time used) on the right. *Close as…* moves into a "more" menu. The activity becomes a timeline: status changes and assignments are short grey lines, comments are cards, internal notes are amber with a lock. Below 1100 px the right column moves above the conversation.
   - **Login:** the indigo brand panel with the headline *Every request, from first message to solved.*, the line *Log in to raise a ticket or follow one you already have.* and three ticket stubs as decoration, next to the form.
6. **Behaviour changes** that came with the design (chosen by the author):
   - **Filters apply at once** (F-07): a filter applies as soon as it is chosen; the *Apply filters* button goes away. The search applies on Enter or after a short pause in typing. Filters stay in the address, as today.
   - **Relative times in lists:** lists show *2 hours ago* or *yesterday* (the browser's `Intl.RelativeTimeFormat`), inside a `<time>` element whose `title` and `dateTime` carry the full date and time. The ticket page keeps full dates.
   - **Active-ticket count in the sidebar:** next to *Tickets* (all active tickets the person may see) or *My tickets* (their own active ones). The layout's loader reads it from `GET /api/tickets` with the *Active* filter and one item per page, so the API decides what is counted; live updates refresh it with the page.

The work is done in this order, each part its own pull request with its tests and docs: tokens and font → shell and icons → shared components → dashboard and ticket list → ticket page → login.

## Consequences

- ✅ The app looks current and consistent, in both themes and at phone width.
- ✅ The rules stay the same: own components, SCSS Modules, tokens, no outside requests, AA contrast. A theme change is still a token change.
- ✅ The two-column ticket page shows everything about a ticket next to its conversation, without scrolling past the details.
- ❌ Almost every `*.module.scss` changes, and the navigation moves, so some component tests and end-to-end tests change with it. Tests that look for a link or a button by name keep working.
- ❌ The font adds a few hundred KB to the first load. The demo runs on the same laptop and the browser keeps the file, so it costs little.
- ❌ Screenshots made before the change show the old look.

## Alternatives considered

| Alternative | Why it was not chosen |
|---|---|
| A component kit or CSS framework (MUI, Tailwind) | ADR-002: own components and SCSS; a kit would also replace most of the existing, tested components |
| An icon package (`lucide-react`) | About 30 drawings are simple to keep as one own component; a package would be a dependency for very little |
| Inter from Google Fonts | Loaded from another site: breaks the offline demo and the Content-Security-Policy |
| Inter as an npm package (`@fontsource-variable/inter`) | A dependency only to deliver two files; copying them from the official release is simpler |
| Keep the system font | Looks different on each operating system; the author chose Inter |
| Keep the top bar and only restyle it | With the admin pages the top bar is already full; the sidebar has room for the links, their icons and the count |
| Keep the *Apply filters* button | The author chose filters that apply at once |
