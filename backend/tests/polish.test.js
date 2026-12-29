'use strict';

const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { reset, api } = require('./helpers');

describe('Search, activity, votes, and inspect APIs', () => {
  beforeEach(async () => {
    await reset();
  });

  it('includes trend, activity, and alert counts on the pulse payload', async () => {
    const res = await api('GET', '/api/pulse');
    assert.equal(res.status, 200);
    assert.ok(Array.isArray(res.json.trend));
    assert.ok(res.json.trend.length >= 1);
    assert.ok(Array.isArray(res.json.activity));
    assert.ok(res.json.activity.length >= 4);
    assert.equal(typeof res.json.alertCounts.total, 'number');
    assert.ok(res.json.alertCounts.total >= 3);
    assert.ok(res.json.skipImpact.pledges >= 1);
  });

  it('searches blocks, messes, library zones, and board posts', async () => {
    const wifi = await api('GET', '/api/search', null, { q: 'Tagore' });
    const mess = await api('GET', '/api/search', null, { q: 'Veg Mess' });
    const library = await api('GET', '/api/search', null, { q: 'Silent' });
    const board = await api('GET', '/api/search', null, { q: 'Katpadi' });
    assert.ok(wifi.json.results.some((hit) => hit.tab === 'wifi'));
    assert.ok(mess.json.results.some((hit) => hit.tab === 'mess'));
    assert.ok(library.json.results.some((hit) => hit.tab === 'library'));
    assert.ok(board.json.results.some((hit) => hit.tab === 'board'));
  });

  it('returns a live activity feed', async () => {
    const res = await api('GET', '/api/activity');
    assert.equal(res.status, 200);
    assert.ok(res.json.items.length >= 5);
    assert.ok(res.json.items.every((item) => item.module && item.title));
  });

  it('inspects a hostel block by floor', async () => {
    const res = await api('GET', '/api/wifi/blocks/C');
    assert.equal(res.status, 200);
    assert.equal(res.json.block.blockId, 'C');
    assert.ok(res.json.reports.length >= 3);
    assert.ok(res.json.floors.length >= 1);
    assert.ok(res.json.escalation);
  });

  it('records dish upvotes and tag votes', async () => {
    const before = await api('GET', '/api/mess', null, { mess: 'south-nonveg', meal: 'lunch' });
    const dish = before.json.meals[0].dishes[0];
    const start = Number(before.json.meals[0].dishVotes[dish] || 0);
    const vote = await api('POST', '/api/mess/south-nonveg/votes', { meal: 'lunch', dish });
    assert.equal(vote.status, 200);
    assert.equal(vote.json.meal.dishVotes[dish], start + 1);
    const tag = await api('POST', '/api/mess/south-nonveg/votes', { meal: 'lunch', tag: 'Must-Try' });
    assert.equal(tag.status, 200);
    assert.ok(tag.json.meal.tagVotes['Must-Try'] >= 1);
  });

  it('returns remaining TTL for an active library check-in', async () => {
    const checkin = await api('POST', '/api/library/2f-silent/checkin', {});
    const status = await api('GET', `/api/library/2f-silent/checkin/${checkin.json.checkin.id}`);
    assert.equal(status.status, 200);
    assert.ok(status.json.checkin.remainingSec > 7000);
    assert.ok(status.json.checkin.remainingSec <= 7200);
  });

  it('rejects invalid votes and unknown blocks', async () => {
    const vote = await api('POST', '/api/mess/north-veg/votes', { meal: 'lunch', dish: 'Unicorn steak' });
    assert.equal(vote.status, 400);
    const block = await api('GET', '/api/wifi/blocks/Z');
    assert.equal(block.status, 400);
  });
});
