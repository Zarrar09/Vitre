// Release check. Vitre builds turn off Firefox's updater, because Mozilla's update servers
// only serve Firefox, so Vitre asks at most once a day whether a newer release is out and
// shows a notice. With the setting off it makes no request at all.
//
// The host provides release: { version, file, latest() }. version is this build's, such as "1.09".
// file is the one of FILES for how it was installed. latest()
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

// "1.09" -> [1, 9]. Null for anything that is no version of Vitre, such as "153.9.0-8", which is how it was
// called up to there: by its engine, and then a number of its own.
export function parseVersion(text) {
  return /^\d{1,2}\.\d{1,2}(\.\d{1,2})?$/.test(text) ? text.split('.').map(Number) : null;
}

// True only when both parse and candidate is the later one.
export function isNewer(candidate, current) {
  const a = parseVersion(candidate);
  const b = parseVersion(current);
  if (!a || !b) return false;
  const at = [0, 1, 2].find(i => (a[i] ?? 0) !== (b[i] ?? 0));
  return at !== undefined && (a[at] ?? 0) > (b[at] ?? 0);
}

// What a release is called, and the version in that.
export const titleOf = version => `Vitre ${version}`;
const versionIn = title => /^Vitre (\S+)$/.exec(String(title ?? '').trim())?.[1];

// The release in a GitHub "latest release" reply, or null when it is not one Vitre should point
// people to: a draft, a prerelease, an odd title, or a link outside Vitre's releases. The version is
// in the title, as the tag goes on counting for copies from before 1.09 (tagOf in scripts/release.mjs).
// name: the file in it that is wanted.
export function releaseFrom(data, name = FILES.win) {
  if (!data || data.draft || data.prerelease) return null;
  const version = versionIn(data.name), tag = String(data.tag_name ?? ''), url = String(data.html_url ?? '');
  if (!parseVersion(version) || !/^v[\d.-]+$/.test(tag) || !url.startsWith(RELEASES_PAGE)) return null;
  return { version, tag, url, installer: installerFrom(data.assets, tag, name) };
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
const asReply = ({ version, tag, url, installer }, name = FILES.win) => ({
  name: titleOf(version), tag_name: tag, html_url: url,
  assets: installer ? [{ name, browser_download_url: installer.url, size: installer.size, digest: `sha256:${installer.sha256}` }] : [],
});

export class UpdateChecker {
  #settings; #prefs; #release; #now; #onFound; #timer; #unsub;

  // onFound({ version, tag, url, installer }) is called when a release newer than this build is known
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
