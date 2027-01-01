// Release check. Vitre builds turn off Firefox's updater, because Mozilla's update servers
// only serve Firefox, so Vitre asks at most once a day whether a newer release is out and
// shows a notice. With the setting off it makes no request at all.
//
// The host provides release: { version, file, latest() }. version is this build's version, such
// as "153.9.0", or "153.9.0-1" for a Vitre only release on the same engine. file is the one
// of FILES for how it was installed. latest()
// resolves to GitHub's "latest release" reply, and rejects when the request fails or is
// refused. Hosts without release never check. What is done with one that was found is in
// update-run.mjs.

export const DAY = 24 * 60 * 60 * 1000;
export const RELEASES_API = 'https://api.github.com/repos/Zarrar09/Vitre/releases/latest';
export const RELEASES_PAGE = 'https://github.com/Zarrar09/Vitre/releases/';

// What people download, called the same in every release (scripts/release.mjs).
// linux: for every system. deb: for Ubuntu, Mint and Debian.
export const FILES = { win: 'Vitre-setup.exe', linux: 'Vitre-linux-x64.tar.xz', deb: 'Vitre-linux-x64.deb' };
const TOO_BIG = 2 ** 30;

const CHECKED = 'state.updateCheckedAt';
const FOUND = 'state.updateFound';
const DISMISSED = 'state.updateDismissed';

// "v153.9.0-2" -> { parts: [153, 9, 0], revision: 2 }. Null for anything else.
export function parseVersion(text) {
  const match = /^v?(\d+(?:\.\d+){0,3})(?:esr)?(?:-(\d+))?$/.exec(String(text ?? '').trim());
  return match ? { parts: match[1].split('.').map(Number), revision: Number(match[2] ?? 0) } : null;
}

// True only when both parse and candidate is the later one.
export function isNewer(candidate, current) {
  const a = parseVersion(candidate);
  const b = parseVersion(current);
  if (!a || !b) return false;
  for (let i = 0; i < Math.max(a.parts.length, b.parts.length); i++) {
    const d = (a.parts[i] ?? 0) - (b.parts[i] ?? 0);
    if (d) return d > 0;
  }
  return a.revision > b.revision;
}

// The release in a GitHub "latest release" reply, or null when it is not one Vitre should
// point people to: a draft, a prerelease, an odd tag, or a link outside Vitre's releases.
// name: the file in it that is wanted.
export function releaseFrom(data, name = FILES.win) {
  if (!data || data.draft || data.prerelease) return null;
  const tag = String(data.tag_name ?? '');
  const version = tag.replace(/^v/, '');
  const url = String(data.html_url ?? '');
  if (!parseVersion(version) || !url.startsWith(RELEASES_PAGE)) return null;
  return { version, url, installer: installerFrom(data.assets, tag, name) };
}

// That file among those of a release, called its installer also where nothing is installed, as
// { url, size, sha256 }. Null when it is not where it belongs, or when GitHub does not say what its
// checksum is: without that it is not run.
function installerFrom(assets, tag, name) {
  const file = Array.isArray(assets) ? assets.find(a => a?.name === name) : null;
  const url = `${RELEASES_PAGE}download/${tag}/${name}`, [, sha256] = /^sha256:([0-9a-f]{64})$/.exec(file?.digest ?? '') ?? [];
  if (!sha256 || file.browser_download_url !== url || !Number.isInteger(file.size) || file.size <= 0 || file.size > TOO_BIG) return null;
  return { url, size: file.size, sha256 };
}

// The other way round, for what an earlier check wrote down, which is read with the same care.
const asReply = ({ version, url, installer }, name = FILES.win) => ({
  tag_name: `v${version}`, html_url: url,
  assets: installer ? [{ name, browser_download_url: installer.url, size: installer.size, digest: `sha256:${installer.sha256}` }] : [],
});

export class UpdateChecker {
  #settings; #prefs; #release; #now; #onFound; #timer; #unsub;

  // onFound({ version, url, installer }) is called when a release newer than this build is known
  // and has not been dismissed. timer(fn, ms) repeats fn and returns a function that stops it.
  constructor({ settings, prefs, release = null, now = () => Date.now(), onFound = () => {}, onClear = () => {},
    timer = (fn, ms) => { const id = setInterval(fn, ms); return () => clearInterval(id); } }) {
    this.#settings = settings;
    this.#prefs = prefs;
    this.#release = release;
    this.#now = now;
    this.#onFound = onFound;
    this.#timer = timer;
    this.#unsub = settings.on('updates.check', on => {
      if (on) this.check();
      else onClear();
    });
  }

  get enabled() { return Boolean(this.#release) && this.#settings.get('updates.check'); }

  // Shows what an earlier check found, then checks if a day has passed, and again every
  // hour while the browser stays open.
  start() {
    if (!this.#release) return;
    this.#show(this.#prefs.get(FOUND, null));
    this.check();
    const stop = this.#timer(() => this.check(), 60 * 60 * 1000);
    const unsub = this.#unsub;
    this.#unsub = () => { stop(); unsub(); };
  }

  // Resolves to the newer release it found, or null. No request unless the check is on and
  // a day has passed since the last one (or force).
  async check({ force = false } = {}) {
    if (!this.enabled) return null;
    const now = this.#now();
    const last = this.#prefs.get(CHECKED, 0);
    if (!force && now - last < DAY && now >= last) return null;
    let data;
    // A request that failed or was refused does not count, so the next hourly round tries again.
    try { data = await this.#release.latest(); } catch { return null; }
    return this.#show(this.#keep(data));
  }

  // The user wants to know now, whatever the setting says and whether it was dismissed or not.
  // Resolves as check() does, and rejects when there is no answer.
  async ask() {
    const latest = this.#keep(await this.#release.latest());
    if (latest) this.#onFound(latest);
    return latest;
  }

  // Writes down what GitHub said, and gives the release in it when that is newer.
  #keep(data) {
    this.#prefs.set(CHECKED, this.#now());
    const latest = releaseFrom(data, this.#release.file), newer = latest && isNewer(latest.version, this.#release.version) ? latest : null;
    this.#prefs.set(FOUND, newer ?? undefined);
    return newer;
  }

  dismiss(version) { this.#prefs.set(DISMISSED, version); }

  #show(found) {
    if (!this.enabled || !found) return null;
    const { file } = this.#release, release = releaseFrom(asReply(found, file), file);
    if (!release || !isNewer(release.version, this.#release.version) || this.#prefs.get(DISMISSED) === release.version) return null;
    this.#onFound(release);
    return release;
  }

  dispose() { this.#unsub(); }
}
