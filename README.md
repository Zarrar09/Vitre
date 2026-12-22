<img src="engine/branding/art/vitre.svg" width="96" height="96" alt="The Vitre logo: a window of dark glass with a white notch that throws coloured light">

# Vitre

Vitre is a desktop browser made of glass, built on Firefox ESR. It has no tab bar: the page gets the whole window, and everything else comes when you want it.

- **A sidebar that tucks away.** Your tabs live in a glass sidebar at the edge of the window. Away, it is a small notch, which shows the time, your pinned tabs, what is playing, a running timer and how far a download is.
- **Tabs at the cursor.** Press Alt+Space and your tabs come up where the pointer is, as a circle, a ring, a list or cards.
- **Pages side by side.** Alt+S splits the window for up to four pages, as in a tiling desktop. The one under the pointer is the active one.
- **Spaces.** A set of tabs for work, one for school, and a slide of two fingers over the sidebar between them.
- **Notes.** A pad that floats over the page, to draw and write on.
- **uBlock Origin built in**, in private windows too.
- **Yours to change.** Colours, glass, background, icons, the shape of the notch, the keys, and a pet that lives on the notch if you want one.

Speed and security come first, and memory right after them. Every site has a process of its own, tabs you have not used for a while are unloaded, and Firefox's usage and crash reports are switched off.

The [user guide](docs/guide.md) has all of it.

## Status

Vitre is not released yet. It runs on Windows, and Linux is next. What is planned and what is broken is in the [issues](https://github.com/Zarrar09/Vitre/issues).

## Quick start

You need Node.js 20 or newer. There is nothing to install.

```
npm run dev      # dev harness at http://localhost:5178
npm test         # unit tests
npm run lint     # lint
```

The dev harness runs the real Vitre UI against a mock browser so the interface can be built in any browser. To run it inside Firefox ESR or build the fork, see [docs/building.md](docs/building.md). [docs/architecture.md](docs/architecture.md) explains how the same code runs in both places, [docs/memory.md](docs/memory.md) covers the memory work, and [docs/guide.md](docs/guide.md) is the user guide.

![The Vitre tab launcher](docs/images/launcher.jpg)

## Repository layout

| Path | Purpose |
| --- | --- |
| `src/core/` | Host independent logic: tabs, settings, hotkeys, motion, layout, memory policy |
| `src/ui/` | Sidebar, notch, launcher and settings UI, plus the glass design tokens |
| `src/hosts/` | Host adapters. `firefox/` runs inside the browser chrome |
| `harness/` | Dev harness with a mock host |
| `engine/` | Firefox layer: ESR pin, prefs, mozconfigs, branding, patches, dev loader |
| `scripts/` | Dev server, lint, engine fetch, import and benchmark scripts |
| `docs/` | Architecture, memory notes and user guide |
| `test/` | Unit tests run with `node --test` |

## License

[MPL-2.0](LICENSE), the same license as Firefox.
