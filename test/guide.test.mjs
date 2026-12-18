import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const read = (name) => JSON.parse(readFileSync(new URL(`../data/${name}`, import.meta.url)));
const area = read('deoksugung.json');
const buildings = read('building-guide.json');
const english = read('building-guide-en.json');

test('every building has its own sourced description', () => {
  const summaries = new Set();
  for (const b of area.buildings) {
    const description = buildings[b.id];
    assert.ok(description?.summary.trim(), `${b.id} has no summary`);
    assert.ok(!summaries.has(description.summary), `${b.id} reuses another building's summary`);
    summaries.add(description.summary);
    assert.ok(description.paragraphs.length && description.paragraphs.every((text) => text.trim()), `${b.id} has no full text`);
    assert.ok(english[b.id]?.name && english[b.id].summary && english[b.id].paragraphs.length, `${b.id} has no English guide`);
    assert.ok(description.sources.length && description.sources.every(({ label, url }) => label.trim() && new URL(url).protocol === 'https:'), `${b.id} lacks source links`);
  }
});

test('every building has a credited photo that exists', () => {
  const photos = read('building-photos.json');
  for (const b of area.buildings) {
    const photo = photos[b.id];
    assert.ok(photo, `${b.id} has no photo`);
    assert.ok(existsSync(new URL(`../${photo.file}`, import.meta.url)), `${photo.file} is missing`);
    assert.ok(photo.author && photo.license && photo.page, `${b.id} lacks its credit`);
  }
});

test('the palace story exists in Korean and English with matching paragraphs', () => {
  const story = read('palace-story.json');
  for (const language of ['ko', 'en']) {
    const entry = story[language];
    assert.ok(entry?.title.trim() && entry.summary.trim(), `${language} story lacks title or summary`);
    assert.ok(entry.paragraphs.length && entry.paragraphs.every((text) => text.trim()), `${language} story has no full text`);
  }
  assert.equal(story.en.paragraphs.length, story.ko.paragraphs.length);
});
