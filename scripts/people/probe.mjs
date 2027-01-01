// What hangs when KDE opens a link: with a small program of its own, in a plain folder and in one with a space, and with Vitre.
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { Person, say, siteOf, sleep } from './person.mjs';

export default async function probe({ folder }) {
  const site = await siteOf({ '/': ['text/html', '<title>First</title>'] }), p = new Person({ folder, apps: 'My apps' });
  const sh = (line, more = {}) => { const r = spawnSync('bash', ['-c', line], { env: { ...p.env, ...more }, encoding: 'utf8', timeout: 25000 }); return [r.status, r.signal, (r.stdout + r.stderr).slice(-2500)]; };
  const loud = { QT_LOGGING_RULES: 'kf.*.debug=true;qt.*.debug=false', QT_FORCE_STDERR_LOGGING: '1' };
  console.log(sh('which kde-open kde-open5 kbuildsycoca6 kioclient; dpkg -l | grep -i "kio\\|kf6-service\\|qt6-wayland" | cut -c1-90; ps ax | grep -i "kwin\\|kded\\|portal\\|dbus" | cut -c1-120; env | grep -i "xdg\\|kde\\|wayland\\|display"').join('\n'));
  for (const [name, at] of [['plain', join(p.home, 'plain')], ['space', join(p.home, 'with space')]]) {
    mkdirSync(at, { recursive: true }); const program = join(at, 'probe'), heard = join(p.home, `${name}.txt`);
    writeFileSync(program, `#!/bin/sh\necho "$@" >> ${heard}\n`); chmodSync(program, 0o755);
    const apps = join(p.home, '.local/share/applications'); mkdirSync(apps, { recursive: true });
    writeFileSync(join(apps, `${name}.desktop`), `[Desktop Entry]\nType=Application\nName=${name}\nExec="${program}" %u\nMimeType=x-scheme-handler/http;x-scheme-handler/https;text/html;\n`);
    console.log(name, sh(`xdg-mime default ${name}.desktop x-scheme-handler/http x-scheme-handler/https text/html; cat ~/.config/mimeapps.list; cat ~/.config/kdeglobals`).join('\n'));
    const r = sh(`timeout 15 kde-open ${site}/?${name}`, loud); await sleep(2000);
    say(existsSync(heard), `KDE opens a link with a program in a ${name} folder`, `${existsSync(heard) && readFileSync(heard, 'utf8').trim()} ${r.slice(0, 2)}`); console.log(r[2]);
  }
  await p.open(`${site}/`); await sleep(6000); console.log(await p.run('return v.host.startup.makeDefault();'));
  const r = sh(`timeout 20 kde-open ${site}/?vitre`, loud); await sleep(3000); say((await p.tabs).some(t => t.endsWith('?vitre')), 'KDE opens a link with Vitre', `${await p.tabs} ${r.slice(0, 2)}`); console.log(r[2]);
  await p.close(); p.leave();
}
