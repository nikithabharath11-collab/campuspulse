'use strict';

const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { reset, api, store } = require('./helpers');

describe('Library seat check-in/out and TTL math', () => {
  beforeEach(async () => {
    await reset();
  });

  it('checks in, occupies a seat, and sets a 2-hour TTL', async () => {
    const before = await api('GET', '/api/library');
    const zone = before.json.zones.find((row) => row.zoneId === '2f-silent');
    const now = store.nowSec();
    const res = await api('POST', '/api/library/2f-silent/checkin', {});
    assert.equal(res.status, 201);
    assert.equal(res.json.zone.occupied, zone.occupied + 1);
    assert.equal(res.json.zone.openSeats, zone.openSeats - 1);
    const ttl = res.json.checkin.ttl;
    assert.ok(ttl >= now + 2 * 3600 - 2);
    assert.ok(ttl <= now + 2 * 3600 + 2);
    assert.match(res.json.checkin.expiryLabel, /Expires in/);
  });

  it('releases a seat on leave', async () => {
    const checkin = await api('POST', '/api/library/4f-power/checkin', {});
    const occupied = checkin.json.zone.occupied;
    const left = await api('POST', '/api/library/4f-power/leave', {
      checkinId: checkin.json.checkin.id,
    });
    assert.equal(left.status, 200);
    assert.equal(left.json.zone.occupied, occupied - 1);
  });

  it('drops expired check-ins from occupancy', async () => {
    const checkin = await api('POST', '/api/library/1f-reference/checkin', {});
    const stored = await store.get('LIBRARY#1f-reference', `CHECKIN#${checkin.json.checkin.id}`);
    stored.ttl = store.nowSec() - 5;
    await store.put(stored);
    const after = await api('GET', '/api/library');
    const zone = after.json.zones.find((row) => row.zoneId === '1f-reference');
    const live = await store.get('LIBRARY#1f-reference', `CHECKIN#${checkin.json.checkin.id}`);
    assert.equal(live, null);
    assert.ok(zone.occupied >= 41);
  });

  it('returns 404 for an unknown zone', async () => {
    const res = await api('POST', '/api/library/roof/checkin', {});
    assert.equal(res.status, 404);
  });
});
