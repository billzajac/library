// The Library's Share button (top right of each page). The menu itself is share-menu.js, shared with the apps.
import { mountShareMenu } from '/share-menu.js';
import '/trail-page.js'; // taps blink; Back brings the reader to the link they left by
import { showBuild } from '/build-stamp.js';
showBuild(); // the commit in the footer

const a = (href, text) => Object.assign(document.createElement('a'), { href, textContent: text });
const after = () => {
  const p = document.createElement('p');
  p.append('The icon opens the Library. Each book has its own icon too: add ', a('https://tao.tensor.group', 'the Tao Te Jing'),
    ' and ', a('https://yijing.tensor.group', 'the Yi Jing'), ' the same way.');
  return p;
};
for (const slot of document.querySelectorAll('[data-share]')) mountShareMenu(slot, { after });
