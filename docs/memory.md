# Memory

Low RAM use is Vitre's top priority. This page explains where memory goes in a Firefox based browser and what Vitre does about each part.

## Where memory goes

| Part | Share in a typical 20 tab session | Vitre lever |
| --- | --- | --- |
| Web content processes | Most of it | Fewer processes, tab unloading |
| Back and forward cache | Grows with browsing | Smaller cache |
| Network and image caches | Tens to hundreds of MB | Fixed caps |
| Background services | Small but constant | Turned off |
| Browser chrome (the UI) | Small | No frameworks, lazy surfaces |

## Default prefs

All prefs live in [engine/prefs/vitre.js](../engine/prefs/vitre.js) with a comment on each. In short:

| Pref | Vitre | Firefox default | Why |
| --- | --- | --- | --- |
| `dom.ipc.processCount` | 4 | 8 | Each content process has its own JS heap and caches |
| `dom.ipc.processCount.webIsolated` | 1 | more than 1 | One process per site under site isolation |
| `dom.ipc.processPrelaunch.enabled` | false | true | No idle spare process |
| `browser.tabs.unloadOnLowMemory` | true | false on Linux | Last line of defence |
| `browser.sessionhistory.max_total_viewers` | 2 | up to 8 | Fewer fully rendered pages kept for back and forward |
| `browser.sessionhistory.max_entries` | 25 | 50 | Shorter history per tab |
| `browser.sessionstore.max_tabs_undo` | 10 | 25 | Fewer closed tabs held for undo |
| `browser.cache.memory.capacity` | 32 MB | sized from RAM | Fixed network cache |
| `image.mem.surfacecache.max_size_kb` | 512 MB | larger | Cap on decoded images |
| Speculative connections and prefetch | off | on | No work the user did not ask for |
| Telemetry, studies, Pocket, sponsored content | off | on | No background services |

Process counts trade isolation and parallelism for memory. Site isolation itself stays on: it is a security boundary.

## Tab unloading

Prefs alone cannot stop memory growing with every open tab. Vitre unloads tabs the user is not using ([src/core/unload.mjs](../src/core/unload.mjs)):

- A tab idle longer than **Unload after** (20 minutes by default) is unloaded.
- When more than **Most loaded tabs** (10 by default) are loaded, the least recently used ones are unloaded first.
- Never unloaded: the active tab, pinned tabs (unless turned off), tabs playing audio, tabs using the camera, microphone or screen sharing, and tabs with unsaved form input.

An unloaded tab keeps its place, title and history and reloads when selected. It is shown dimmed in the sidebar and the launcher.

## The UI budget

The Vitre chrome must add under 5 MB over stock Firefox. The rules that keep it there are in [architecture.md](architecture.md#memory-budget).

## Measuring

`npm run bench:memory` (issue #39) opens a fixed set of pages in stock Firefox ESR and in Vitre with the same profile shape and reports the memory of the whole Firefox process tree, as the median of several samples. It counts memory each process does not share with the others, so shared libraries are not counted once per process: the private working set on Windows (the figure Task Manager shows) and proportional set size on Linux. macOS falls back to resident memory. Results are recorded here once the benchmark runs on real hardware.
