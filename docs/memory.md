# Memory

Low RAM use is a priority for Vitre, but never at the cost of security or speed. Site isolation and sandboxing stay as Firefox ships them, and a pref that saves memory but makes page loads, new tabs or tab switches noticeably slower is not a default. This page explains where memory goes in a Firefox based browser, what Vitre does about each part, and what was measured.

## Where memory goes

| Part | Share in a typical 20 tab session | Vitre lever |
| --- | --- | --- |
| Web content processes | Most of it | Tab unloading, and giving back what is only kept in case |
| Back and forward cache | Grows with browsing | None, Firefox's own sizing (see below) |
| Network and image caches | Tens to hundreds of MB | Cap on decoded images |
| Background services | Small but constant | Turned off |
| Browser chrome (the UI) | Small | No frameworks, lazy surfaces |

With site isolation (Fission) Firefox gives every site its own web content process: the site of each loaded tab, and the site of every third party frame in it, such as an ad or an embedded video. In the measurements below these processes hold about 70 percent of all memory, and their number follows the number of different sites in the loaded tabs. Process limits barely change that. What does is having fewer pages loaded (tab unloading) or fewer third party frames (tracking protection).

## Default prefs

All prefs live in [engine/prefs/vitre.js](../engine/prefs/vitre.js) with a comment on each. In short:

| Pref | Vitre | Firefox default | Why |
| --- | --- | --- | --- |
| `browser.tabs.unloadOnLowMemory` | true | true, but false on Linux | Firefox unloads tabs when the system runs low on memory |
| `browser.sessionhistory.max_entries` | 25 | 50 | Shorter history per tab |
| `browser.sessionstore.max_tabs_undo` | 10 | 25 | Fewer closed tabs held for undo |
| `image.mem.surfacecache.max_size_kb` | 512 MB | 2 GB or a quarter of RAM | Cap on decoded images, only reached on image heavy pages |
| `widget.windows.window_occlusion_tracking_display_state.enabled` | true | false | Nothing is drawn while the display is off, see below |
| Speculative connections and prefetch | off | on | Privacy, see below |
| Telemetry, studies, Pocket, sponsored content | off | on | No background services |

Issue #62 checked every pref in a running Vitre: all of them were in effect. It also removed these, which are back at Firefox's default:

| Pref | Was | Firefox default | Why it went |
| --- | --- | --- | --- |
| `dom.ipc.processCount` | 4 | 8 | It only limits shared web processes, which site isolation does not use. No run had any. |
| `dom.ipc.processCount.webIsolated` | 1 | 4 | Saved about 5 MB for each extra tab of a site that is already open, and nothing measurable once tab unloading is on. In exchange all tabs of a site share one process, so a busy tab slows the others and a crash closes them all. |
| `dom.ipc.processPrelaunch.enabled` | false | true | Saved the spare processes Firefox keeps ready (3, about 26 MB while idle), but every tab on a new site took about 30 ms longer to load: 84 ms instead of 55 here, more on a slower machine. |
| `browser.sessionhistory.max_total_viewers` | 2 | 8 on any machine with 1 GB of RAM or more | Pages not kept for back and forward are loaded again when the user goes back, which is visibly slower. The benchmark never goes back, so the saving was not measured. |
| `browser.cache.memory.capacity` | 32 MB | sized from RAM, at most 32 MB | The same as Firefox's own size on any machine with about 5 GB of RAM or more, and more than it below that. |

The four speculative prefs (`network.predictor.enabled`, `network.prefetch-next`, `browser.urlbar.speculativeConnect.enabled`, `browser.places.speculativeConnect.enabled`) stop Firefox from connecting to a site before the user asks for it. They save only a few sockets and buffers, so they stay as a privacy default, not a memory one. Their cost is speed: a page opened from the address bar or a bookmark waits for its connection to be set up, typically one round trip and a TLS handshake. The benchmark serves pages from the same machine, so it cannot see that cost. Whether privacy is worth it is a decision for the maintainer.

### While the display is off

Firefox on Windows stops drawing a window that is covered, minimised or behind the lock screen. When only the display goes off, the page in front keeps drawing. Measured for issue #464 with a page that fills the window with one moving canvas, on an NVIDIA RTX 5070: each picture stayed in the card's memory, in stock Firefox as in Vitre, and closing the page did not give it back.

| Display off for 3 seconds | Pictures drawn | Graphics memory |
| --- | --- | --- |
| Firefox's default | 283 | 1421 to 4042 MB |
| Vitre's | 3 | 977 to 977 MB |

With Vitre's default the window counts as hidden until the display is back, as in Chrome. The page learns it the way it does when its window is minimised, and its sound plays on. A page that keeps the display on, such as a film, is not touched.

## Tab unloading

Prefs alone cannot stop memory growing with every open tab. Vitre unloads tabs the user is not using ([src/core/unload.mjs](../src/core/unload.mjs)):

- A tab idle longer than **Unload after** (20 minutes by default) is unloaded.
- When more tabs are loaded than there is room for, the least recently used ones are unloaded first. The room goes by the computer's memory, ten tabs for each 4 GB, and a tab used in the last five minutes stays in any case. A number of your own for **Most loaded tabs** (`vitre.memory.maxLoaded`) holds to the letter.
- Never unloaded: the active tab, pinned tabs (unless turned off), tabs playing audio, tabs using the camera, microphone or screen sharing, and tabs whose page is still loading (until it has loaded).
- When a tab's turn has come, its page is looked at once more, and it stays when somebody would miss it ([src/hosts/firefox/unsaved.mjs](../src/hosts/firefox/unsaved.mjs)): when text somebody typed is still in it, when the page itself objects to being closed, and when its site may show messages, since a chat can only tell of one while its page is there. Another tab goes in its place, and it is not asked again until it has been used again.

Until issue #380 every page that listens for being closed (`beforeunload`) counted as unsaved. Many web apps always listen and hardly ever object, so they stayed loaded for good, while a comment half written on a page that does not listen was lost. Now the page is asked, which nobody sees, and what was typed is known from the typing. One field of one line is not enough to keep a page: that is most often a search that was made.

An unloaded tab keeps its place, title and history and reloads when selected. It is shown dimmed in the sidebar and the launcher.

Until issue #226 the limit was 10 tabs on every computer. With more than that in use, each switch loaded a page again, which is the one thing a limit must not do. The results below are from that time.

This is where Vitre's saving comes from (see the results below). Its cost is the reload: in the runs below, switching to an unloaded tab took 90 to 170 ms for a local test page and about 240 ms for a live one, against under 10 ms for a loaded tab. Both settings can be changed or turned off.

## Giving back what is only kept in case

A process holds on to memory it is done with: a page to what it took to load, the ad blocker to what it took to build its lists. Firefox takes that back when the whole computer runs out of memory. Vitre asks for it before that ([src/core/tidy.mjs](../src/core/tidy.mjs), issue #380):

- The first time 75 seconds after the start, and then every four minutes while the computer is in use, but only a process that has grown by a fifth since it was last asked.
- Never one with a page that is on the screen, plays something, uses the camera, the microphone or the screen, or is loading. Once nobody has touched the computer for a minute, those that are only seen are asked as well, and the browser's own process.
- Nothing is lost and nothing loads again. The browser's own process only cleans up after itself: to ask it for all it has would also throw away the pages that Back shows at once.

Six live pages, each opened, scrolled and left (video, forum, code, news, encyclopedia and a drawing app), a new profile on its first start, in a real window with the graphics card:

| | All | Pages | Ad blocker | Browser process |
| --- | --- | --- | --- | --- |
| Before | 1373 MB | 718 MB | 245 MB | 287 MB |
| Asked while in use | 1165 MB | 608 MB | 158 MB | 287 MB |
| With nobody there | 1125 MB | 607 MB | 158 MB | 248 MB |
| Each page looked at again | 1170 MB | 629 MB | 161 MB | 248 MB |

Asking takes the processes about 140 ms, away from the window, and the browser's own 33 ms. Going back to each of the pages took 6 to 15 ms, as before.

## Measured, not defaults

These levers were measured in issue #62 so their saving is known. None of them is a default.

- **Isolating only some sites** (`fission.webContentIsolationStrategy` 2 instead of 1). Firefox then gives its own process only to sites the user has logged in to and sites that ask for isolation, and puts every other site into a few shared processes. On the local page set it saved 160 to 180 MB of content process memory and 16 to 19 of 32 processes, and tabs on new sites opened as fast as in stock Firefox. It weakens the security boundary site isolation exists for: sites that share a process are open to Spectre style attacks on each other, and a compromised process can read the data of every site in it. Vitre keeps full site isolation and does not offer this as a setting.
- **No preloaded new tab page** (`browser.newtab.preload` false and `dom.ipc.keepProcessesAlive.privilegedabout` 0). Saves the process that holds Firefox's own pages, about 40 MB. A new tab then has to build its page after the click instead of before; the benchmark could not time it (the step did not finish within its 20 seconds, which points at how it detects the page rather than a real wait). Not a default, as new tabs would be slower.
- **Strict tracking protection** (`browser.contentblocking.category` strict). Recommended. It blocks trackers from loading in every window, not only in private ones, and on live pages most third party frames are trackers: the sites with their own process fell from 35 to 12, and memory from 2048 to 1603 MB (445 MB or 22 percent less than Vitre, 37 percent less than stock Firefox). Tabs on new sites opened as fast as without it, and site isolation is untouched. Firefox's own settings describe it as "Stronger protection, but may cause some sites or content to break". All 12 live pages loaded, but the benchmark cannot see a missing embed or a button that does nothing, so common sites still need checking by hand; on a site that breaks, the user can turn protection off for that site from the shield in the address bar. It is not a default yet because of that, and because Firefox ignores a default value of the category pref: at start it works the category out from the individual prefs and writes it back. Making strict Vitre's default therefore means setting each strict feature pref in vitre.js (the list is in `browser.contentblocking.features.strict`), or an enterprise policy (`EnableTrackingProtection` with `Category` strict).

## The UI budget

The Vitre chrome must add under 5 MB over stock Firefox. The rules that keep it there are in [architecture.md](architecture.md#memory-budget).

## Measuring

`npm run bench:memory` (issue #39) opens a fixed set of pages in stock Firefox ESR and in Vitre with the same profile shape and reports the memory of the whole Firefox process tree, as the median of several samples. It counts memory each process does not share with the others, so shared libraries are not counted once per process: the private working set on Windows (the figure Task Manager shows) and proportional set size on Linux. macOS falls back to resident memory. Each run also checks that the process tree holds the web content processes, that Vitre started in the Vitre run and not in the stock run, and that no process of the run is left once it is closed.

Options added in issue #62:

- `--pages local` serves 12 generated pages from loopback addresses instead of 12 live websites. Firefox treats each address as its own site, so site isolation splits them into processes as it would real sites, with shared and unique third party frames, and every run loads the same bytes. Live websites show different ads to each run, so two live runs of the same build differ by more than most prefs save.
- `--tabs 4` opens only the first four pages, which is how most people use a browser (issue #380). There the browser's own processes weigh more than the pages do, so it shows other things than twelve pages.
- `--breakdown` asks the running browser, through Marionette, which process is which (web content per site, GPU, extensions and so on), how many tabs are still loaded, how many origins tracking protection blocked, and whether every pref of the run is in effect.
- `--speed`, with `--breakdown`, times a tab on a new site, a new empty tab and switching back to the second page, after the memory is read.
- `--variant <label>:<pref>=<value>,...` adds a Vitre run with extra prefs, to measure one lever at a time.
- Before the runs, Firefox downloads its tracking protection and Safe Browsing lists once, and every run's new profile starts with a copy, as a profile in daily use has them. Without this, a new profile fetched them some seconds into the run, so whether a run's pages loaded with tracking protection was down to timing. `--cold` skips it.

Graphics memory has to be read with the display on. With the display asleep the numbers say nothing about a browser in use, and Marionette's recommended settings turn off the tracking of covered windows, so a run needs `remote.prefs.recommended` false to draw as a browser of a person does (issue #464).

Two things make runs noisy even on the local page set. The browser process grows by up to a few hundred MB for some seconds after the pages load and again while Marionette talks to it, so samples taken 30 seconds after start caught it anywhere between 170 and 340 MB; the default wait of 60 seconds avoids most of that, and the lever results below also give the memory of every process except the browser process. And when more than 10 tabs are loaded, Vitre unloads the oldest, so a Vitre run has fewer pages loaded than a stock run with the same pages: that is the saving tab unloading gives, not a difference in how pages are measured.

## Results

Machine for all results: AMD Ryzen 7 7800X3D (8 cores, 16 threads), 32 GB RAM, Windows 11 Pro 26H2 (build 26300), Firefox ESR 153.9.0.

Until 2027-01-01 the benchmark left out the first page of every run on Windows, in both browsers alike: Firefox ignores what follows an option it does not know, and that was the launcher's. So where the results below say 12 pages, 11 were open. A run with a page missing now fails.

### Four tabs, 2027-01-01

4 local pages, median of 5 samples taken 5 seconds apart after 60 seconds.

| Build | Memory (private working set) | Samples | Processes |
| --- | --- | --- | --- |
| Stock Firefox ESR | 737 MB | 722 to 737 MB | 23 |
| Vitre | 682 MB | 682 to 751 MB | 22 |

All four pages were loaded in both, and took the same: 305 and 302 MB. What Vitre saves here is the process of Firefox's own start page, 39 MB.

### Issue #39, 2026-12-11

12 live pages open, median of 5 samples taken 5 seconds apart after 60 seconds.

| Build | Memory (private working set) | Samples | Processes |
| --- | --- | --- | --- |
| Stock Firefox ESR | 2831 MB | 2686 to 2917 MB | 55 |
| Vitre | 2904 MB | 2810 to 2976 MB | 57 |
| Difference | 73 MB more for Vitre (2.6 percent) | | 2 more |

Vitre was not lighter than stock Firefox, and kept 2 more processes. Issue #62 found why.

### Why Vitre was not lighter (issue #62)

Broken down by process type, from a run with live pages before any change (12 pages, median of 5 samples after 60 seconds; the counts and memory per type were read at the end of the run, after the benchmark had queried the browser, which inflates the browser process):

| Process | Stock Firefox ESR | Vitre before #62 |
| --- | --- | --- |
| Web content, one per site (webIsolated) | 42, 1742 MB | 38, 1542 MB |
| Browser | 1, 461 MB | 1, 396 MB |
| GPU | 1, 180 MB | 1, 187 MB |
| Firefox's own pages (privilegedabout) | 1, 39 MB | 1, 39 MB |
| Extensions | 1, 25 MB | 1, 24 MB |
| Service workers | 2, 23 MB | 2, 23 MB |
| Spare, ready for the next site (preallocated) | 2, 17 MB | 0 |
| Media decoding, network, utility, crash helper, launcher | 6, 27 MB | 6, 27 MB |

What it showed:

- **No process kind exists only in Vitre.** Every kind came in the same number in both builds except two: the spare processes, which Vitre had turned off, and the web content processes. Those follow the sites in the loaded pages, including every third party frame, and on live pages that is mostly ads: about 25 of the 42 sites with their own process in the stock run were ad and tracking domains. Each run gets different ads, so stock alone used between 53 and 65 processes for the same 12 pages on the same day. Vitre's 2 extra processes in the #39 run, and its 73 MB, were within that noise, not something Vitre adds.
- **Every pref of vitre.js was in effect**, read back from the running browser. They just did little: `dom.ipc.processCount` limits a kind of process no run had, and the other process prefs are measured above.
- **A bug lost pages.** Vitre unloads the least recently used tabs when more than 10 are loaded. With 12 pages opened at start it unloaded two tabs while they were still loading their first page, and Firefox keeps nothing for a tab that has not loaded yet, so they came back blank (MDN and GitHub in the run above). Vitre now leaves a tab alone until its page has loaded and unloads it after.
- **The benchmark itself could not tell the builds apart.** Live pages differ from run to run by more than any pref saves; a new profile downloaded the tracking protection lists at some random point during the run; and Marionette, used for the breakdown, turns tracking protection off unless told not to. Issue #62 added the local page set, gives every run the same lists, and keeps Marionette from changing prefs.

So the prefs were never where the saving is. Tab unloading is, and with the levers below measured one at a time, Vitre now keeps Firefox's process defaults.

### Levers, one at a time

12 local pages open, median of 3 samples taken 5 seconds apart after 30 seconds. Each run is Vitre as it was before issue #62 with one change. Content processes means every process except the browser process. Tab on a new site is the time to load a page on a site that has no process yet; the stock run took 55 ms.

| Change | Total | Content processes | Processes | Tab on a new site | Other speed |
| --- | --- | --- | --- | --- | --- |
| None (Vitre before #62) | 1120 MB | 894 MB | 32 | 84 ms | Back to an unloaded tab 148 ms |
| Spare processes on (`dom.ipc.processPrelaunch.enabled` true) | 1239 MB | +4 MB | +2 | 60 to 73 ms | Back to an unloaded tab 89 ms |
| Up to 4 processes per site (`dom.ipc.processCount.webIsolated` 4) | 1206 MB | -1 MB | +1 | 86 to 96 ms | |
| Tab unloading off | 1291 MB | +125 MB | +3 | 86 to 162 ms | Back to the tab 5 ms, as it stayed loaded |
| No preloaded new tab page | 1112 MB | -49 MB | -1 | 85 to 93 ms | New empty tab not timed (see above) |
| Isolate only high value sites (`fission.webContentIsolationStrategy` 2) | 1081 MB | -162 MB | -19 | 60 to 65 ms | |
| The same with `dom.ipc.processCount` 8 | 972 MB | -183 MB | -16 | 56 to 94 ms | |

The spare processes cost 26 MB when idle, but once a page needs a new process Firefox uses a spare instead of starting one, so with them on the content processes came out only 4 MB larger. Two sites of the page set have two tabs each. With up to 4 processes per site the second tab of a site gets its own process, which cost 5 to 7 MB a tab here; after unloading only one such site was left, hence one more process. Tab unloading is the one lever that saves a lot without touching security. Isolating only some sites saves as much, but gives up site isolation.

### After issue #62

With live pages: 12 live pages open, median of 5 samples taken 5 seconds apart after 60 seconds, every profile started with the tracking protection lists. Tab on a new site is the time to load a page on a site that has no process yet.

| Build | Memory (private working set) | Samples | Processes | Compared with stock | Tab on a new site |
| --- | --- | --- | --- | --- | --- |
| Stock Firefox ESR | 2528 MB | 2431 to 2576 MB | 53 | | 55 to 58 ms |
| Vitre | 2048 MB | 1977 to 2063 MB | 48 | 480 MB (19.0 percent) and 5 processes fewer | 59 to 69 ms |
| Vitre before #62 | 1976 MB | 1932 to 2014 MB | 41 | 552 MB (21.8 percent) and 12 processes fewer | 84 to 88 ms |
| Vitre with strict tracking protection | 1603 MB | 1531 to 1787 MB | 26 | 925 MB (36.6 percent) and 27 processes fewer | 58 to 70 ms |

| Process | Stock Firefox ESR | Vitre | Vitre before #62 | Vitre with strict |
| --- | --- | --- | --- | --- |
| Web content, one per site | 40, 1703 MB | 35, 1311 MB | 33, 1289 MB | 12, 878 MB |
| Browser | 1, 416 MB | 1, 349 MB | 1, 363 MB | 1, 333 MB |
| GPU | 1, 185 MB | 1, 187 MB | 1, 183 MB | 1, 186 MB |
| Firefox's own pages | 1, 39 MB | 1, 39 MB | 1, 39 MB | 1, 39 MB |
| Spare, ready for the next site | 3, 26 MB | 3, 27 MB | 0 | 3, 26 MB |
| Everything else | 8, 65 MB | 8, 62 MB | 10, 85 MB | 8, 62 MB |

Everything else is the extension process, service workers, media decoding, network, two utility processes, the crash helper and the launcher; Vitre before #62 also had 2 processes Firefox did not list, most likely starting or exiting at that moment. The browser process figures in this table were read just after the benchmark had queried the browser, which inflates them (see below); the benchmark now reads them at the last memory sample instead.

Vitre used 480 MB less than stock Firefox and 5 fewer processes, well outside the spread of samples. Nearly all of it is in the web content processes: Vitre unloaded the two least recently used of its 12 tabs, and with them went the sites of their frames. Against Vitre before #62, keeping Firefox's process defaults costs about 70 MB, mostly the 3 spare processes, and makes every tab on a new site 15 to 30 ms faster. With strict tracking protection the third party frames that are trackers never load, which removed 23 of the 35 web content processes.

With the local page set: median of 5 samples taken 5 seconds apart after 60 seconds. The tracking protection lists did not download in time for this run, which makes no difference here: the local pages have no trackers.

| Build | Total | Samples | Content processes | Processes | Tab on a new site | Back to the second page |
| --- | --- | --- | --- | --- | --- | --- |
| Stock Firefox ESR | 1292 MB | 1265 to 1357 MB | 1017 MB | 40 | 72 to 119 ms | 6 ms, loaded |
| Vitre | 1165 MB | 1142 to 1190 MB | 892 MB | 36 | 78 to 90 ms | 119 ms, unloaded |
| Vitre before #62 | 1142 MB | 1077 to 1164 MB | 844 MB | 31 | 105 to 110 ms | 174 ms, unloaded |
| Vitre with tab unloading off | 1278 MB | 1255 to 1307 MB | 1017 MB | 40 | 70 to 78 ms | 5 ms, loaded |

Vitre used 127 MB (9.8 percent) less than stock Firefox and 4 fewer processes, outside the spread of samples. With tab unloading off its content processes used exactly as much as stock's, 1017 MB in the same 40 processes: the whole saving is tab unloading. The browser process was 233 to 249 MB in all four runs, as these figures were read at the last memory sample.

Timings move by tens of milliseconds from run to run. Across the final runs Vitre's tab on a new site was between 17 ms slower and 30 ms faster than stock Firefox's, and 15 to 30 ms faster than Vitre before #62 in every run.

The browser process is the noisiest part of every run. Watched every 3 seconds with the local page set, it sat at about 210 MB in both builds for the first 20 seconds, grew by 100 to 280 MB for 10 to 20 seconds after that, then settled at 290 to 310 MB for stock Firefox and 250 to 275 MB for Vitre. A Marionette session adds a spike of its own, up to 270 MB in stock Firefox. That is why runs that wait only 30 seconds, as the lever runs above did, show a browser process anywhere between 170 and 340 MB, and why the lever results also give the content processes alone. Vitre's UI did not make the browser process larger in this test.
