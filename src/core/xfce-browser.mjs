// The browser of XFCE. That desktop has a choice of its own, under "Default Applications", and xdg-open goes by it
// there: what the app menu's entries say about links does not count. The choice is one line with a name in
// helpers.rc, and the name is that of a file which tells how the program is started.

import { escape, quoted } from './menu-entry.mjs';

const CHOICE = /^WebBrowser=(.*)$/m;

// That file, as XFCE writes one for a program somebody picks by hand. program, icon: paths.
export function xfceHelper({ name, program, icon }) {
  return `${[
    '[Desktop Entry]',
    'NoDisplay=true',
    'Version=1.0',
    'Encoding=UTF-8',
    'Type=X-XFCE-Helper',
    'X-XFCE-Category=WebBrowser',
    `X-XFCE-CommandsWithParameter=${escape(quoted(program))} "%s"`,
    `Icon=${escape(icon)}`,
    `Name=${escape(name)}`,
    `X-XFCE-Commands=${escape(quoted(program))}`,
  ].join('\n')}\n`;
}

// helpers: the text of helpers.rc, or null where there is none.
export const xfceChoice = helpers => CHOICE.exec(helpers ?? '')?.[1].trim() ?? null;

export function withXfceChoice(helpers, id) {
  const line = `WebBrowser=${id}`;
  if (xfceChoice(helpers) !== null) return helpers.replace(CHOICE, () => line);
  return `${helpers ?? ''}${helpers && !helpers.endsWith('\n') ? '\n' : ''}${line}\n`;
}
