import { afterEach, test } from 'vitest';
import assert from 'node:assert/strict';
import { HOWTO, HOWTO_SAME, howtoFor } from '../src/i18n/howto';
import { ensureLocale, setLocale } from '../src/i18n';
import { en } from '../src/i18n/en';
import { EXERCISE_MOTION } from '../src/lib/figure';

const ids = Object.keys(HOWTO.en).map(Number);
const langs = ['en', 'de', 'ru'] as const;

afterEach(() => setLocale('en'));

test('30 exercises have a guide, with the same shape in every language', () => {
  assert.equal(ids.length, 30);
  for (const lang of langs) {
    assert.deepEqual(Object.keys(HOWTO[lang]).map(Number), ids, lang);
    for (const id of ids) {
      const h = HOWTO[lang][id];
      const where = `${lang} ${id}`;
      assert.equal(h.setup.length, 3, where);
      assert.equal(h.move.length, 2, where);
      assert.equal(h.mistakes.length, 3, where);
      for (const text of [...h.setup, ...h.move, ...h.mistakes, h.feel, h.start]) {
        assert.ok(text.trim().length > 8, where);
        assert.ok(text.length <= 200, `${where}: too long for a phone: ${text}`);
        assert.doesNotMatch(text, /[—–]/, where);
      }
      // Ein Fehler ohne Korrektur hilft niemandem
      for (const m of h.mistakes) assert.match(m, /[.!] \S/, `${where}: mistake without a fix: ${m}`);
    }
  }
});

test('Russian is Russian and German is not a copy of English', () => {
  for (const id of ids) {
    for (const text of [...HOWTO.ru[id].setup, ...HOWTO.ru[id].move, ...HOWTO.ru[id].mistakes, HOWTO.ru[id].feel, HOWTO.ru[id].start]) assert.match(text, /[а-я]/i);
    assert.notEqual(HOWTO.de[id].feel, HOWTO.en[id].feel);
  }
});

test('every guide belongs to a real exercise that has an animation', () => {
  const names = en.exercises as Record<number, string>;
  for (const id of [...ids, ...Object.keys(HOWTO_SAME).map(Number)]) {
    assert.ok(names[id], `exercise ${id}`);
    assert.ok(EXERCISE_MOTION[id], `motion ${id}`);
  }
  for (const [same, target] of Object.entries(HOWTO_SAME)) {
    assert.ok(!ids.includes(Number(same)), `${same} has its own text`);
    assert.ok(ids.includes(target), `${same} -> ${target}`);
  }
});

test('howtoFor: current language, same exercise under another name, nothing for others and custom ones', async () => {
  assert.equal(howtoFor({ id: 1 }), HOWTO.en[1]);
  assert.equal(howtoFor({ id: 31 }), HOWTO.en[26]);
  await ensureLocale('ru');
  setLocale('ru');
  assert.equal(howtoFor({ id: 1 }), HOWTO.ru[1]);
  assert.equal(howtoFor({ id: 12 }), null);
  assert.equal(howtoFor({ id: 1, isCustom: true }), null);
  assert.equal(howtoFor(null), null);
});
