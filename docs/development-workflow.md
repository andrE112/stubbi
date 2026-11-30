# Stubbi — Development Workflow

How changes get from an idea to `main`. The same rules are written briefly in [`CLAUDE.md`](../CLAUDE.md), so every Claude session follows them.

## 1. Principles

- `main` is always releasable and only changes through reviewed pull requests.
- Documentation is updated in the **same PR** as the code it describes.
- Small, focused PRs: one feature, fix or chore per branch.
- Automated checks (lint, typecheck, tests, build) must pass before merging.
- Architecture decisions are written as ADRs with status `Proposed`. **Only the author accepts or rejects them** ([review process](adr/README.md#review-process)).

## 2. Branching model

```mermaid
gitGraph
    commit id: "initial commit"
    branch docs/project-plan
    checkout docs/project-plan
    commit id: "docs: project plan"
    checkout main
    merge docs/project-plan
    branch chore/boilerplate
    checkout chore/boilerplate
    commit id: "chore: monorepo"
    commit id: "ci: github actions"
    checkout main
    merge chore/boilerplate
    branch feature/auth
    checkout feature/auth
    commit id: "feat(auth): login"
    commit id: "feat(auth): rbac"
    checkout main
    merge feature/auth
```

| Prefix | Use for | Example |
|---|---|---|
| `feature/` | New functionality | `feature/ticket-assignment` |
| `fix/` | Bug fixes | `fix/refresh-token-rotation` |
| `docs/` | Documentation only | `docs/api-conventions` |
| `chore/` | Tooling, dependencies, config | `chore/boilerplate` |
| `refactor/` | Code restructuring without behaviour change | `refactor/ticket-policies` |
| `test/` | Tests only | `test/e2e-requester-flow` |

Branch names are lowercase kebab-case after the prefix.

## 3. Commits and pull requests

**Commits** follow [Conventional Commits](https://www.conventionalcommits.org/): `type(scope): summary`

- Types: `feat`, `fix`, `docs`, `chore`, `refactor`, `test`, `ci`, `build`, `perf`
- Scopes (optional): `auth`, `users`, `tickets`, `comments`, `notifications`, `reports`, `frontend`, `backend`, `shared`, `infra`

**Pull requests**

- Target: `main`
- Title: Conventional Commit style, e.g. `feat(tickets): assignment and reassignment`
- Merge strategy: **squash merge**, so `main` gets one clean commit per PR
- The author reviews and merges

**After a PR is merged, its branch is deleted:**

- **On GitHub:** automatically. The repository setting *Automatically delete head branches* is enabled (since 2026-09-18). Open PRs that were based on the deleted branch are retargeted to `main` by GitHub.
- **Locally:** Claude cleans up as soon as it notices the merge:

  ```bash
  git switch main
  git pull
  git branch -d <merged-branch>
  git fetch --prune
  ```

  `git branch -d` refuses to delete a branch with unmerged work, so nothing is lost by accident.
- Unmerged branches are only deleted when the author asks for it.

PR description template:

```markdown
## Summary
What this PR does and why (link the roadmap step / feature ID).

## Changes
- …

## Docs updated
- [ ] vision-and-features.md / architecture.md / roadmap.md / ADR / n/a

## How to test
1. …

## Screenshots
(UI changes only)
```

## 4. Feature workflow

```mermaid
flowchart TD
    A["Author describes the feature"] --> B["Clarify open questions"]
    B --> C["Write or refine the spec in vision-and-features.md"]
    C --> D["Plan the implementation<br/>Plan agent for large features"]
    D --> E["Create a feature branch"]
    E --> F["Define the API contract in shared/"]
    F --> G1["Backend: module, migration, tests"]
    F --> G2["Frontend: pages, components, tests"]
    G1 --> H["Integrate and verify in the running app"]
    G2 --> H
    H --> I["Run code review, plus security review if sensitive"]
    I --> J["Update architecture docs and roadmap status"]
    J --> K["Commit, push, open PR to main"]
    K --> L["Author reviews and merges"]
```

## 5. Definition of Done

A change is done when:

- [ ] It meets the agreed spec for the feature
- [ ] Every ADR it relies on has been accepted by the author
- [ ] Permissions are enforced in the API and covered by tests
- [ ] Unit/integration tests are added or updated, and the full suite passes locally and in CI
- [ ] Lint and typecheck pass
- [ ] No new dependency unless it meets [ADR-002](adr/002-minimal-dependencies.md) and is listed in the dependency table
- [ ] Code stays beginner-readable: plain names, small functions, a short comment where a concept is new
- [ ] It was verified in the running app (not only through tests)
- [ ] `/code-review` findings are resolved (and `/security-review` for sensitive areas)
- [ ] Docs are updated per the table below
- [ ] It was merged into `main` through a PR

## 6. Which document to update

| Kind of change | Update |
|---|---|
| New or changed feature, role or permission | `docs/vision-and-features.md`, and `docs/user-guide.md` when users see it |
| New module, infrastructure piece or pattern | `docs/architecture.md` |
| Change to installing, starting, the demo data, backup or restore | `docs/operations-guide.md` |
| New dependency | Dependency table in `docs/architecture.md` §3 (must satisfy ADR-002) |
| Significant technical decision, or a change to one | New ADR in `docs/adr/` with status `Proposed` + index in `docs/adr/README.md`; the author decides |
| Database schema change | ER diagram in `docs/architecture.md` §7 |
| New or changed endpoint conventions | `docs/api-conventions.md` |
| Progress on a roadmap step | Status and checkboxes in `docs/roadmap.md` |
| Workflow or tooling change | This file and `CLAUDE.md` |

## 7. Working with Claude: agents and skills

### When to use subagents

| Use a subagent | Do it inline |
|---|---|
| Backend and frontend of a feature in parallel worktrees, once the shared contract is committed | Small features or fixes touching a few files |
| `Plan` agent to design a large feature (e.g. core tickets) | Work where every step depends on the previous one |
| `Explore` agent for broad searches across a grown codebase | Looking up something in a known file |
| Independent reviews in parallel (security, accessibility, performance) | Writing or updating documentation for the current change |

Rule of thumb: a subagent starts without context, so it's only worth it when the work is large enough, or parallel enough, to outweigh re-reading the codebase.

### Skills

| Skill | When |
|---|---|
| `/code-review` | Before opening every PR |
| `/security-review` | Auth, permissions, file uploads, anything handling untrusted input |
| `/run` | Verifying a change works in the running app |
| `/simplify` | Cleanup passes on complex modules (Step 10) |
| `dataviz` | Designing dashboard charts (Step 8) |
| `docx` / `pptx` | Thesis document and defence presentation (Step 11) |
