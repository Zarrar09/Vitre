# Contributing to Vitre

## Workflow

1. Pick an issue whose dependencies are all closed. Every issue lists what it is blocked by, and GitHub shows the same links in the sidebar.
2. Branch from `dev`. Name the branch after the issue, for example `19-vertical-sidebar`.
3. Keep commits small. Reference the issue in the commit body, for example `Closes #19`.
4. Open a pull request into `dev`. `dev` is merged into `main` for releases.

## Labels

| Group | Values | Meaning |
| --- | --- | --- |
| `type:` | epic, feature, chore, infra, docs, test, research | What kind of work it is |
| `area:` | engine, tabs, sidebar, launcher, design, motion, settings, memory, build, ci, a11y, docs | Which part of Vitre it touches |
| `priority:` | P0 to P3 | P0 blocks the core experience, P3 is nice to have |
| `phase:` | 0 foundation to 5 release | Matches the milestone |

Epics group issues as sub-issues. Milestones track phases.

## Rules that protect memory use

Speed and security come first, and memory right after them. The UI code follows a few hard rules for it:

- No frameworks and no runtime dependencies.
- No polling loops. React to events or use a single scheduled timer.
- Animate only `transform` and `opacity`.
- Update the DOM by key. Never rebuild a whole list.
- Load modules only when a feature is first used.

## Checks

```
npm run lint
npm test
```

Both must pass before a pull request is merged.
