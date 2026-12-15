import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { queryFromHash, hashFor } from '../site/search/page.js';
import { drawerContent } from '../site/search/drawer.js';

test('queryFromHash reads #q=', () => {
  assert.equal(queryFromHash('#q=letting%20go'), 'letting go');
  assert.equal(queryFromHash(''), '');
  assert.equal(queryFromHash('#q=%E0'), '%E0');
  assert.equal(queryFromHash('#other'), '');
});

test('hashFor writes #q=', () => {
  assert.equal(hashFor(''), '');
  assert.equal(hashFor('a b'), '#q=a%20b');
});

const doc = { type: 'passage', title: 'Passage 8', snippet: 'Water benefits.', href: '#/p/8', context: 'Chapter 8', label: 'Passage' };
const books = JSON.parse(readFileSync(new URL('../site/search/books.json', import.meta.url), 'utf8'));
const book = books.find(({ id }) => id === 'tao');

test('drawerContent before the excerpt arrives', () => {
  const c = drawerContent(doc, book, null);
  assert.equal(c.text, 'Water benefits.');
  assert.equal(c.loading, true);
  assert.equal(c.href, 'https://tao.windupworkshop.com/#/p/8');
  assert.equal(c.linkText, 'Read it in Tao Te Jing →');
  assert.equal(c.title, 'Passage 8');
  assert.equal(c.context, 'Chapter 8');
  assert.equal(c.kind, 'Tao Te Jing · Passage');
});

test('drawerContent when the excerpt will not come', () => {
  const c = drawerContent(doc, book, null, false);
  assert.equal(c.text, 'Water benefits.');
  assert.equal(c.loading, false);
});

test('drawerContent with the excerpt', () => {
  const c = drawerContent(doc, book, 'The long text.');
  assert.equal(c.text, 'The long text.');
  assert.equal(c.loading, false);
});

test('drawerContent: an href with a leading slash gives one slash after the origin', () => {
  assert.equal(drawerContent({ ...doc, href: '/x' }, book, null).href, 'https://tao.windupworkshop.com/x');
  assert.equal(drawerContent({ ...doc, href: '#/p/8' }, book, null).href, 'https://tao.windupworkshop.com/#/p/8');
});

test('The Diamond Sutra is on the shelf and search opens a section', () => {
  const sutra = books.find(b => b.id === 'diamond');
  assert.equal(sutra?.title, 'The Diamond Sutra');
  const home = readFileSync(new URL('../site/index.html', import.meta.url), 'utf8');
  assert.ok(home.includes(`class="book" href="${sutra.origin}"`));
  assert.ok(!home.includes('<li>The Diamond Sutra</li>'));
  const result = drawerContent({ ...doc, href: '#/p/32' }, sutra, null);
  assert.equal(result.href, 'https://diamond.windupworkshop.com/#/p/32');
});
