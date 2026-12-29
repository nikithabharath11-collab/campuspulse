'use strict';

const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { reset, api } = require('./helpers');

describe('Input validation', () => {
  beforeEach(async () => {
    await reset();
  });

  it('rejects an invalid wifi report', async () => {
    const missing = await api('POST', '/api/wifi/reports', { block: 'A' });
    assert.equal(missing.status, 400);
    const badBlock = await api('POST', '/api/wifi/reports', {
      block: 'Z',
      floor: 1,
      status: 'Outage',
      speedMbps: 0,
    });
    assert.equal(badBlock.status, 400);
    const badSpeed = await api('POST', '/api/wifi/reports', {
      block: 'A',
      floor: 1,
      status: 'Slow',
      speedMbps: 900,
    });
    assert.equal(badSpeed.status, 400);
  });

  it('rejects invalid mess ratings and unknown messes', async () => {
    const stars = await api('POST', '/api/mess/north-veg/ratings', { meal: 'lunch', stars: 9 });
    assert.equal(stars.status, 400);
    const mess = await api('POST', '/api/mess/rooftop/ratings', { meal: 'lunch', stars: 4 });
    assert.equal(mess.status, 404);
    const meal = await api('POST', '/api/mess/north-veg/skip', { meal: 'brunch' });
    assert.equal(meal.status, 400);
  });

  it('rejects incomplete board posts and bad JSON', async () => {
    const post = await api('POST', '/api/board', { category: 'lost-found', title: 'Keys' });
    assert.equal(post.status, 400);
    const cab = await api('POST', '/api/board', {
      category: 'cab-split',
      title: 'Ride',
      details: 'Need seats',
      destination: 'Pune',
      departure: '10:00',
      openSeats: 1,
      fareSplit: 100,
    });
    assert.equal(cab.status, 400);

    const { handler, tokenFor } = require('./helpers');
    const raw = await handler({
      requestContext: { http: { method: 'POST', path: '/api/board' } },
      rawPath: '/api/board',
      headers: { authorization: `Bearer ${await tokenFor()}` },
      body: '{not-json',
    });
    assert.equal(raw.statusCode, 400);
  });

  it('requires a checkinId to leave a seat', async () => {
    const res = await api('POST', '/api/library/2f-silent/leave', {});
    assert.equal(res.status, 400);
  });
});
