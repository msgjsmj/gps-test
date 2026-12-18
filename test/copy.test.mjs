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
