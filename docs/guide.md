# Vitre user guide

Vitre has no tab bar. Your tabs live in a glass sidebar on the left and come to you through the tab launcher.

## The sidebar

![The sidebar docked open](images/sidebar.jpg)

Pinned tabs sit in a grid at the top. Other tabs are listed below them, most recently opened last.

- **Click** a tab to switch to it. **Middle click** or the close button closes it.
- **Drag** a tab to reorder it. Drop it on the pinned grid to pin it, or on the list to unpin it.
- **Right click** a tab to pin it, unload it, unload every other tab, or close it.
- Dimmed tabs with a sleep badge are **unloaded**: they keep their place and history and reload when you select them.

### Hiding to the notch

By default the sidebar hides itself, leaving a small notch at the left edge. Bring it back by:

- moving the pointer over the notch,
- pushing the pointer against the left edge of the window, or
- clicking the notch or pressing its shortcut.

It hides again shortly after the pointer leaves. Press **Mod+B** to keep it docked open instead, and again to go back to the notch.

## The tab launcher

![The tab launcher in circle mode](images/launcher.jpg)

Press **Alt+Space** and your most recently used tabs appear around the pointer. The tab you used before the current one is already highlighted, so Alt+Space then Enter flips between two tabs.

- **Pick** a tab by clicking it, moving the pointer towards it, using the arrow keys or Tab, or pressing its number (1 to 9).
- **Type** to filter. Matching tabs gather around the cursor and the best match is highlighted.
- **Press Alt+Space again** to move to the next tab.
- **Delete** or middle click closes the highlighted tab without leaving the launcher.
- **Click the centre** for a new tab. Hold Shift to open it in the background and keep the launcher open.
- **Escape** or a click outside closes the launcher.

In **hold** mode (Settings, Tab launcher, Trigger), keep Alt held while you aim and release it to switch.

The launcher can also be a **list** next to the pointer instead of a circle. The droplet animation, where tabs flow out of the cursor and merge back like water, can be slowed down or turned off.

## Settings

![Vitre settings](images/settings.jpg)

Open settings with the gear at the bottom of the sidebar or **Mod+,**. Every change applies immediately.

- **Appearance:** presets (Clear, Frost, Midnight, Solid), theme, accent colour, glass blur and tint, corner radius, and reduced transparency for solid surfaces.
- **Motion:** full, reduced or no animation, and overall speed. Your system's reduced motion setting is always respected.
- **Sidebar:** hide to a notch, hide delay, edge reveal, width and notch size.
- **Tab launcher:** circle or list, radius, tabs per ring, most tabs shown, droplet animation and its speed, and toggle or hold trigger.
- **Memory:** unload idle tabs, after how long, the most tabs kept loaded, and whether pinned tabs stay loaded.
- **Shortcuts:** click a shortcut and press the new keys. Clashes are flagged.

Use **Export** and **Import** to move your settings between machines, and **Share theme** and **Load theme** to swap just the look.

## Shortcuts

Mod is Cmd on macOS and Ctrl on Windows and Linux.

| Action | Default |
| --- | --- |
| Open the tab launcher | Alt+Space |
| Show or hide the sidebar | Mod+B |
| Open Vitre settings | Mod+, |
| Unload the current tab | Mod+Shift+U |

Inside the launcher:

| Key | Action |
| --- | --- |
| Arrows, Tab, Shift+Tab | Move the highlight |
| 1 to 9 | Switch to that tab |
| Enter | Switch to the highlighted tab |
| Mod+Enter | New tab (Shift for background) |
| Delete | Close the highlighted tab |
| Escape | Close the launcher |

Inside the sidebar, with a tab focused:

| Key | Action |
| --- | --- |
| Arrows, Home, End | Move focus |
| Enter or Space | Switch to the tab |
| Delete | Close the tab |
| P | Pin or unpin |
| Alt+Up, Alt+Down | Move the tab |
| Escape | Hide the sidebar when it is peeking |

## Memory

Vitre unloads tabs you are not using after 20 minutes, and keeps at most 10 tabs loaded, least recently used first. It never unloads the current tab, pinned tabs, tabs playing audio, tabs using your camera, microphone or screen, or tabs where you have typed into a form. See [memory.md](memory.md) for the details and the prefs behind them.
