// The entry of an app in the menu of a Linux desktop, as freedesktop.org describes it (Desktop Entry
// Specification). The desktop takes the icon of a window from it, and finds browsers by the kinds of
// links it names.

// A value is one line, in which a backslash begins something.
export const escape = text => String(text).replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/\r/g, '\\r').replace(/\t/g, '\\t');
const unescape = text => text.replace(/\\([\\nrts])/g, (all, sign) => ({ '\\': '\\', n: '\n', r: '\r', t: '\t', s: ' ' })[sign]);

// One word of a command: in quotes if it has to be, where four signs need a backslash, and with % doubled,
// which stands for what the desktop puts in. xdg-open takes quotes for a part of the name on desktops it
// does not know, such as i3 and Sway.
const NEEDS_QUOTES = /[\s"'`\\<>~|&;$*?#()%]/;
export const quoted = text => `"${String(text).replace(/(["`$\\])/g, '\\$1')}"`;
const word = text => NEEDS_QUOTES.test(text) ? quoted(text).replace(/%/g, '%%') : String(text);

// GLib looks for the program before it makes one % of two, finds none, and leaves the entry out. So env,
// which is always there, starts one with a % in its path.
const command = program => `${program.includes('%') ? 'env ' : ''}${word(program)}`;

export const OPENS = ['text/html', 'text/xml', 'application/xhtml+xml', 'x-scheme-handler/http', 'x-scheme-handler/https'];
const PROGRAM = 'X-Vitre-Program', BUILD = 'X-Vitre-Build';

// id: how its windows are named to the desktop. program, icon: paths. build: the time it was built, as digits.
export function menuEntry({ id, name, about, program, icon, build }) {
  const starts = (...more) => escape([command(program), ...more].join(' '));
  return `${[
    '[Desktop Entry]',
    'Version=1.0',
    'Type=Application',
    `Name=${escape(name)}`,
    'GenericName=Web Browser',
    `Comment=${escape(about)}`,
    `Exec=${starts('%u')}`,
    `Icon=${escape(icon)}`,
    'Terminal=false',
    'StartupNotify=true',
    `StartupWMClass=${escape(id)}`,
    'Categories=Network;WebBrowser;',
    `MimeType=${OPENS.join(';')};`,
    'Actions=window;private;',
    `${PROGRAM}=${escape(program)}`,
    `${BUILD}=${escape(build)}`,
    '',
    '[Desktop Action window]',
    'Name=New Window',
    `Exec=${starts('--new-window')}`,
    '',
    '[Desktop Action private]',
    'Name=New Private Window',
    `Exec=${starts('--private-window')}`,
  ].join('\n')}\n`;
}

// Which copy an entry leads to, or null for one that Vitre did not write.
export function copyIn(entry) {
  const read = key => entry.split('\n').find(line => line.startsWith(`${key}=`))?.slice(key.length + 1);
  const program = read(PROGRAM);
  return program ? { program: unescape(program), build: unescape(read(BUILD) ?? '') } : null;
}

// Whether the copy that runs may write the entry. there: the text that is there now, or null. exists: whether
// the program it leads to is still there. removed: this copy had one, and somebody took it away.
export function mayWrite({ mine, there, exists, removed = false }) {
  if (there === null) return !removed;
  const copy = copyIn(there);
  if (!copy) return false;
  return copy.program === mine.program || !exists || mine.build > copy.build;
}

// Whether the entry of another copy has to go, for one whose entry came with a package of the system: the
// user's own entry hides that one.
export function mayRemove({ mine, there, exists }) {
  const copy = there === null ? null : copyIn(there);
  return !!copy && (!exists || mine.build >= copy.build);
}
