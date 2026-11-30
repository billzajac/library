import test from 'node:test';
import assert from 'node:assert/strict';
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
const book = { title: 'Tao Te Jing', origin: 'https://tao.tensor.group' };

test('drawerContent before the excerpt arrives', () => {
  const c = drawerContent(doc, book, null);
  assert.equal(c.text, 'Water benefits.');
  assert.equal(c.loading, true);
  assert.equal(c.href, 'https://tao.tensor.group/#/p/8');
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
  assert.equal(drawerContent({ ...doc, href: '/x' }, book, null).href, 'https://tao.tensor.group/x');
  assert.equal(drawerContent({ ...doc, href: '#/p/8' }, book, null).href, 'https://tao.tensor.group/#/p/8');
});
