// What a tab shows whose page crashed, in place of Firefox's about:tabcrashed (issue #333). It is a
// page as a website is, without any rights: what it asks for goes to AboutTabCrashedParent by the
// RPM functions Firefox gives to this address, and the colours come from own-pages.mjs.

import { h } from '../../../ui/dom.mjs';
import { PETS } from '../../../ui/pet-sprites.mjs';
import { petImage } from '../../../ui/pet-sheet.mjs';

// The tab's title is still the page's own: Firefox puts it in the address.
document.title = new URLSearchParams(document.documentURI.split('?')[1]).get('d') ?? '';

const ask = what => () => RPMSendAsyncMessage(what, {});
const line = h('p'), all = h('button', { type: 'button', hidden: true, text: 'Load all of them', onclick: ask('restoreAll') });
document.body.append(h('main', {},
  h('span', { class: 'ghost', style: { backgroundImage: petImage(PETS.ghost) } }),
  h('h1', { text: 'This tab fell over' }), line,
  h('div', {}, h('button', { class: 'main', type: 'button', text: 'Load it again', onclick: ask('restoreTab') }), all, h('button', { type: 'button', text: 'Close it', onclick: ask('closeTab') }))));

function tell(count) {
  all.hidden = count < 2;
  line.textContent = count < 2 ? 'The others are fine.' : `So did ${count === 2 ? 'one other' : `${count - 1} others`}.`;
}
tell(1);
RPMAddMessageListener('UpdateCount', ({ data }) => tell(data.count));
// Error pages get no load event, and Firefox's own code waits for this one.
document.dispatchEvent(new CustomEvent('AboutTabCrashedLoad', { bubbles: true }));
RPMSendAsyncMessage('Load');
