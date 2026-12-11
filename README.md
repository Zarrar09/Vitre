# Vitre

Vitre is a desktop browser built on Firefox ESR for Windows, macOS and Linux. It has no tab bar.

- **Glass sidebar.** Tabs live in a clear, liquid glass sidebar on the left. It hides down to a tiny notch so pages get the whole window.
- **Cursor tab launcher.** Press a hotkey and your tabs appear around the cursor, in a circle or a list. They flow out and merge back like water droplets. The animation can be turned off.
- **Low memory first.** Lean defaults, safe tab unloading, and a measured budget against stock Firefox.
- **Customizable.** Every visual and behavioural choice is a setting.

## Status

Early development. The plan lives in the [issues](https://github.com/Zarrar09/Vitre/issues), grouped into epics and milestones, with each issue linked to the issues it depends on.

| Phase | Focus |
| --- | --- |
| 0 Foundation | Layout, architecture, tests, CI, dev harness |
| 1 UI prototype | Glass design, motion, sidebar, notch, launcher |
| 2 Firefox integration | Dev loader, Firefox adapter, no tab bar, build |
| 3 Memory | Unload policy, lean prefs, benchmark |
| 4 Customization | Settings page, theme editor |
| 5 Release | Installers and user guide |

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
