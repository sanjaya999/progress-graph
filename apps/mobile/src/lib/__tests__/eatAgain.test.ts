import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';

import type { ServerCalorieLog } from '../api.ts';
import { copyId, mealNamed, notYet, portionOf } from '../eatAgain.ts';
import { md5 } from '../md5.ts';

const node = (text: string) => createHash('md5').update(text).digest('hex');

test('md5 is the one the server uses, for every length around its blocks', () => {
  for (let length = 0; length < 140; length++) {
    const text = Array.from({ length }, (_, index) => String.fromCharCode(33 + ((index * 7 + length) % 90))).join('');
    assert.equal(md5(text), node(text), `${length} characters`);
  }
  assert.equal(md5('Crème brûlée 🍮'), node('Crème brûlée 🍮'));
});

test('a copy has the id the server would give it', () => {
  // overlay(overlay(md5 placing '3' from 13) placing '8' from 17)::uuid
  const digest = node('copy-yesterday:log-1:2027-01-01').split('');
  digest[12] = '3';
  digest[16] = '8';
  const id = copyId('log-1', '2027-01-01');
  assert.equal(id.replaceAll('-', ''), digest.join(''));
  assert.match(id, /^[0-9a-f]{8}-[0-9a-f]{4}-3[0-9a-f]{3}-8[0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.notEqual(id, copyId('log-1', '2027-01-02'));
});

const log = (id: string, name: string, calories = 100, mealType: ServerCalorieLog['mealType'] = 'lunch', dateKey = '2026-12-31'): ServerCalorieLog =>
  ({ id, name, calories, mealType, dateKey, protein: 1, carbs: 2, fat: 3 });
const DAY = '2027-01-01';

test('yesterday is done once each of its foods is here, copied or logged by hand', () => {
  const before = [log('a', 'Oats'), log('b', 'Eggs'), log('c', 'Eggs')];
  assert.deepEqual(notYet(before, [], DAY), before);
  assert.deepEqual(notYet(before, [log(copyId('b', DAY), 'Eggs')], DAY).map(({ id }) => id), ['a', 'c'], 'one copy stands for one food');
  assert.deepEqual(notYet(before, [log('x', 'Oats'), log('y', 'Eggs'), log(copyId('c', DAY), 'Eggs')], DAY), []);
  assert.deepEqual(notYet(before, [log('x', 'Oats', 100, 'dinner'), log('y', 'Eggs', 180)], DAY).length, 3, 'another meal or size is another food');
  assert.deepEqual(notYet([], [log('x', 'Oats')], DAY), []);
});

test('a saved meal is logged as whole portions', () => {
  const egg = { name: 'Boiled egg', servingLabel: '1 egg', foodItemId: 'egg', quantity: 2, calories: 77.5, protein: 6.3, carbs: 0.56, fat: 5.3 };
  assert.deepEqual(portionOf(egg), { name: 'Boiled egg', servingLabel: '2 × 1 egg', foodItemId: 'egg', calories: 155, protein: 12.6, carbs: 1.1, fat: 10.6 });
  assert.deepEqual(portionOf({ name: 'Rice', quantity: 1, calories: 200, protein: 4, carbs: 44, fat: 0.4 }), { name: 'Rice', calories: 200, protein: 4, carbs: 44, fat: 0.4 });
});

test('a saved meal goes to the meal it is named after', () => {
  assert.equal(mealNamed('Usual Breakfast', 'dinner'), 'breakfast');
  assert.equal(mealNamed('Gym day', 'dinner'), 'dinner');
});
