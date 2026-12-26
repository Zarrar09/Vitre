<img src="engine/branding/art/vitre.svg" width="96" height="96" alt="The Vitre logo: a window of dark glass with a white notch that throws coloured light">

# Vitre

Vitre is a desktop browser made of glass, built on Firefox ESR. It has no tab bar: the page gets the whole window, and everything else comes when you want it.

### [Download Vitre for Windows](https://github.com/Zarrar09/Vitre/releases/latest/download/Vitre-setup.exe)

Windows 10 or 11, 64-bit. Windows warns about it because it is not signed yet: press **More info**, then **Run anyway**. There is also a [zip, and a checksum for both](https://github.com/Zarrar09/Vitre/releases/latest).

![A home page of misty mountains with the glass sidebar and its tabs over it](docs/images/sidebar.jpg)

> **This is an early trial, not the finished browser.** [Trying Vitre](docs/trying.md) says how to install it, what to try, and what is missing.

| | |
| --- | --- |
| ![The open notch at the edge of the window, with three pinned pages, its tools and a cat on top](docs/images/notch.jpg) | **A notch at the edge.** The sidebar tucks away to a small notch with the pages you pinned, the time, what is playing, a running timer and how far a download is. Point at it and it opens. The cat is optional, and likes fish. |
| ![Two pages side by side, one by day and one by night](docs/images/split.jpg) | **Pages side by side.** Alt+S splits the window for up to four pages, as in a tiling desktop. The one under the pointer is the active one, and Alt with the arrows moves it. |
| ![Seven tabs in a circle around the pointer](docs/images/launcher.jpg) | **Tabs at the cursor.** Alt+Q brings your tabs to where the pointer is, as a circle, a ring, a list or cards. |
| ![Two files coming in, each with its speed drawn behind it, and pictures that came in before](docs/images/downloads.jpg) | **Downloads worth looking at.** How fast, how far and how long, with a line that shows how the speed went. Pause one or all, see your pictures, and drag a file out into a page or a folder. |
| ![A pad with a parabola drawn on it, over a page about quadratic equations](docs/images/notes.jpg) | **Notes.** A pad that floats over the page, to draw and write on. |
| ![The page after a crash: the tabs that were open, and above them a cat in the middle of a jump](docs/images/crash.jpg) | **Even a crash is not so bad.** Your tabs are all there, one key brings them back, and the cat wants to run. |

And also:

- **Spaces.** A set of tabs for work, one for school, and a slide of two fingers over the sidebar between them.
- **uBlock Origin built in**, in private windows too.
- **Yours to change.** Colours, glass, background, icons, the shape of the notch, the pointer, the keys, and who lives on the notch.
- **Easy to move to.** Bookmarks, history and extensions come over from the browser you have now.

Speed and security come first, and memory right after them. Every site has a process of its own, tabs you have not used for a while are unloaded, and Firefox's usage and crash reports are switched off.

The [user guide](docs/guide.md) has all of it. What is planned and what is broken is in the [issues](https://github.com/Zarrar09/Vitre/issues); Linux is next.

## Working on it

You need Node.js 20 or newer. There is nothing to install.

```
npm run dev      # dev harness at http://localhost:5178
npm test         # unit tests
npm run lint     # lint
```

The dev harness runs the real Vitre UI against a mock browser so the interface can be built in any browser. To run it inside Firefox ESR or build the fork, see [docs/building.md](docs/building.md). [docs/architecture.md](docs/architecture.md) explains how the same code runs in both places, [docs/memory.md](docs/memory.md) covers the memory work, and [docs/guide.md](docs/guide.md) is the user guide.

## Repository layout

| Path | Purpose |
| --- | --- |
| `src/core/` | Host independent logic: tabs, settings, hotkeys, motion, layout, memory policy |
| `src/ui/` | Sidebar, notch, launcher and settings UI, plus the glass design tokens |
| `src/hosts/` | Host adapters. `firefox/` runs inside the browser chrome |
| `harness/` | Dev harness with a mock host |
| `engine/` | Firefox layer: ESR pin, prefs, build settings, branding, patches, pages in place of Firefox's, dev loader |
| `scripts/` | Dev server, lint, engine fetch, import and benchmark scripts |
| `docs/` | User guide, notes for testers, architecture, building and memory |
| `test/` | Unit tests run with `node --test` |

## License

[MPL-2.0](LICENSE), the same license as Firefox. Vitre is not made or endorsed by Mozilla. uBlock Origin, which comes with it, is under the GPL-3.0.
