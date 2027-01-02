// Where a Linux desktop keeps what belongs to one user. Its variables count only with a whole path.

const PLACES = { data: ['XDG_DATA_HOME', '.local', 'share'], config: ['XDG_CONFIG_HOME', '.config'] };

export function homeFolder(win, kind) {
  const { PathUtils, Services, Ci } = win, [variable, ...usual] = PLACES[kind], own = Services.env.get(variable);
  return own.startsWith('/') ? own : PathUtils.join(Services.dirsvc.get('Home', Ci.nsIFile).path, ...usual);
}
