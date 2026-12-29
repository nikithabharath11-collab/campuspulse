'use strict';

const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { reset, api } = require('./helpers');

describe('Mess skip-pledge and ratings', () => {
  beforeEach(async () => {
    await reset();
  });

  it('filters mess meals and includes waste estimates', async () => {
    const res = await api('GET', '/api/mess', null, { mess: 'south-nonveg', meal: 'lunch' });
    assert.equal(res.status, 200);
    assert.equal(res.json.meals.length, 1);
    assert.equal(res.json.meals[0].messId, 'south-nonveg');
    assert.equal(res.json.meals[0].wasteKgPrevented, Math.round(res.json.meals[0].skipCount * 0.35 * 100) / 100);
    assert.match(res.json.meals[0].wasteNote, /0.35 kg/);
  });

  it('records a skip pledge and updates the waste estimate', async () => {
    const before = await api('GET', '/api/mess', null, { mess: 'special', meal: 'lunch' });
    const skipCount = before.json.meals[0].skipCount;
    const res = await api('POST', '/api/mess/special/skip', { meal: 'lunch' });
    assert.equal(res.status, 200);
    assert.equal(res.json.meal.skipCount, skipCount + 1);
    assert.equal(res.json.meal.wasteKgPrevented, Math.round((skipCount + 1) * 0.35 * 100) / 100);
  });

  it('accepts a 1-5 star rating and stores a review', async () => {
    const before = await api('GET', '/api/mess', null, { mess: 'night-canteen', meal: 'dinner' });
    const count = before.json.meals[0].ratingCount;
    const res = await api('POST', '/api/mess/night-canteen/ratings', {
      meal: 'dinner',
      stars: 5,
      tags: ['Must-Try'],
      comment: 'Parotta was hot and the coffee was fresh.',
    });
    assert.equal(res.status, 201);
    assert.equal(res.json.meal.ratingCount, count + 1);
    assert.equal(res.json.review.stars, 5);
    const after = await api('GET', '/api/mess', null, { mess: 'night-canteen', meal: 'dinner' });
    assert.ok(after.json.reviews.some((review) => review.comment.includes('Parotta')));
  });
});
