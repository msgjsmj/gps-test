import test from 'node:test';
import assert from 'node:assert/strict';
import { languageCopy, locationCopy } from '../src/copy.js';

// A string added in one language and forgotten in another shows up as missing UI, not as an error.
for (const [name, table] of Object.entries({ languageCopy, locationCopy })) {
  test(`${name} has the same filled-in strings in every language`, () => {
    const [base, ...others] = Object.keys(table);
    assert.ok(others.length, 'only one language');
    const keys = Object.keys(table[base]).sort();
    for (const language of [base, ...others]) {
      assert.deepEqual(Object.keys(table[language]).sort(), keys, `${language} keys differ from ${base}`);
      for (const key of keys) {
        const value = table[language][key];
        const parts = Array.isArray(value) ? value : [value];
        assert.ok(parts.every((text) => typeof text === 'string' && text.trim()), `${language}.${key} is empty`);
        if (Array.isArray(table[base][key])) assert.equal(parts.length, table[base][key].length, `${language}.${key} length`);
      }
    }
  });
}

// A data-copy key with no string leaves its element showing "undefined" after a language switch.
test('every data-copy key in index.html has a string', async () => {
  const { readFile } = await import('node:fs/promises');
  const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
  const keys = [...html.matchAll(/data-copy="([^"]+)"/g)].map((match) => match[1]);
  assert.ok(keys.length);
  for (const key of keys) assert.ok(key in languageCopy.ko, `missing copy key ${key}`);
});
