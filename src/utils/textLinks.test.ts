import test from 'node:test';
import assert from 'node:assert/strict';
import { parseTextLinks } from './textLinks';

test('parseTextLinks detects https URLs in comments', () => {
  const segments = parseTextLinks('Hi Dirk, ich könnte dir nur einen DJ empfehlen https://djfreu.de/');
  assert.deepEqual(segments, [
    { type: 'text', value: 'Hi Dirk, ich könnte dir nur einen DJ empfehlen ' },
    { type: 'link', value: 'https://djfreu.de/', href: 'https://djfreu.de/' },
  ]);
});

test('parseTextLinks detects www URLs and trims trailing punctuation', () => {
  const segments = parseTextLinks('Siehe www.example.de/info, oder (https://example.org/a).');
  assert.deepEqual(segments, [
    { type: 'text', value: 'Siehe ' },
    { type: 'link', value: 'www.example.de/info', href: 'https://www.example.de/info' },
    { type: 'text', value: ', oder (' },
    { type: 'link', value: 'https://example.org/a', href: 'https://example.org/a' },
    { type: 'text', value: ').' },
  ]);
});

test('parseTextLinks leaves plain text and unsafe schemes untouched', () => {
  assert.deepEqual(parseTextLinks('javascript:alert(1) und normaler Text'), [
    { type: 'text', value: 'javascript:alert(1) und normaler Text' },
  ]);
});
