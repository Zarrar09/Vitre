// The first row of About in the settings (issue #381): which Vitre this is, whether there is a newer one,
// and the button that gets it.

import { h } from './dom.mjs';
import { icon } from './icon.mjs';

// updates: the UpdateRun. checker: the UpdateChecker. showPage(url): the page of the release.
// Gives { el, dispose() }.
export function updateRow({ updates, checker, version, showPage }) {
  const help = h('div', { class: 'vt-st-help', role: 'status' });
  const button = h('button', { class: 'vt-st-btn', type: 'button', onclick: () => does() });
  let does = () => {};
  const say = (text, action, run) => {
    help.textContent = text;
    button.textContent = action;
    does = run;
  };
  const look = async () => {
    say('Looking for a newer one', 'Check now', () => {});
    button.disabled = true;
    try { if (!await checker.ask()) say('This is the newest one', 'Check now', look); } catch { say('GitHub cannot be reached right now', 'Check now', look); }
    button.disabled = false;
  };
  const words = {
    none: () => say('', 'Check now', look),
    offer: state => (updates.byItself ? say(`Vitre ${state.version} is out`, 'Update', () => updates.get()) : say(`Vitre ${state.version} is out`, 'See release', () => showPage(state.url))),
    getting: state => say(`Downloading Vitre ${state.version}, ${Math.floor(state.part * 100)} %`, 'Stop', () => updates.stop()),
    ready: state => say(state.reason || `Vitre ${state.version} is ready. Your tabs come back.`, 'Restart now', () => updates.restart()),
    closing: state => say(`Vitre ${state.version} takes over`, 'Restart now', () => {}),
    failed: state => say(state.reason, 'Try again', () => updates.get()),
  };
  const show = state => words[state.stage](state);
  show(updates.state);
  const el = h('div', { class: 'vt-st-row', 'data-search': 'version update release newer' },
    h('span', { class: 'vt-st-rowicon', 'aria-hidden': 'true' }, icon('download')),
    h('div', { class: 'vt-st-text' }, h('div', { class: 'vt-st-label', text: `Vitre ${version}` }), help), h('div', { class: 'vt-st-control' }, button));
  return { el, dispose: updates.on(show) };
}
