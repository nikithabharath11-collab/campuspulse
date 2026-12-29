'use strict';

const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { reset, api, store } = require('./helpers');
const { CAMPUS_PLACES } = require('../src/campus');

describe('Sample data refresh for the judges demo', () => {
  beforeEach(async () => {
    await reset();
  });

  it('seeds labelled events, tickets, and analytics readings', async () => {
    const events = await api('GET', '/api/events');
    assert.equal(events.status, 200);
    const sampleEvents = events.json.events.filter((row) => row.sample);
    assert.ok(sampleEvents.length >= 4 && sampleEvents.length <= 6);
    const horizon = Date.now() + 14 * 86400000;
    for (const event of sampleEvents) {
      assert.equal(CAMPUS_PLACES.includes(event.venue), true);
      assert.ok(Date.parse(event.startsAt) > Date.now());
      assert.ok(Date.parse(event.startsAt) <= horizon);
    }

    const tickets = await api('GET', '/api/wifi/escalations');
    const sampleTickets = tickets.json.escalations.filter((row) => row.sample);
    assert.ok(sampleTickets.length >= 3 && sampleTickets.length <= 4);
    const statuses = new Set(sampleTickets.map((row) => row.status));
    assert.equal(statuses.has('open'), true);
    assert.equal(statuses.has('in_progress'), true);
    assert.equal(statuses.has('resolved'), true);
    assert.equal(sampleTickets.some((row) => row.block === 'A'), false);

    const analytics = await api('GET', '/api/admin/analytics', null, null, { auth: 'admin' });
    assert.equal(analytics.status, 200);
    assert.equal(analytics.json.includesSample, true);
    assert.ok(analytics.json.occupancy.length >= 14);
    assert.ok(analytics.json.complaintsByDay.every((row) => row.count > 0));
    assert.ok(analytics.json.complaintsByHour.some((row) => row.count > 0));
    assert.ok(analytics.json.messByMeal.every((row) => row.count > 0));
    assert.ok(analytics.json.resolution.medianMinutes != null);
  });

  it('refreshes missing sample rows without duplicating them or resetting staff changes', async () => {
    const before = await store.query('EVENT', 'EVENT#');
    await store.del('META', 'SAMPLE_EXTRAS');
    await store.del('EVENT', 'EVENT#sample-ev-2');
    await store.ensureSampleExtras();
    await store.ensureSampleExtras();
    const after = await store.query('EVENT', 'EVENT#');
    assert.equal(after.filter((row) => row.sample).length, before.filter((row) => row.sample).length);
    assert.ok(after.some((row) => row.id === 'sample-ev-2'));

    const ticket = await store.get('WIFI#B', 'ESCALATION');
    await store.put({ ...ticket, status: 'resolved', resolvedAt: new Date().toISOString(), sample: true });
    await store.del('META', 'SAMPLE_EXTRAS');
    await store.ensureSampleExtras();
    const kept = await store.get('WIFI#B', 'ESCALATION');
    assert.equal(kept.status, 'resolved');
  });

  it('lets staff archive a sample notice and keeps it archived after a reseed', async () => {
    const student = await api('POST', '/api/admin/events/sample-ev-1/archive', {});
    assert.equal(student.status, 403);

    const archived = await api('POST', '/api/admin/events/sample-ev-1/archive', {}, null, { auth: 'admin' });
    assert.equal(archived.status, 200);
    const listed = await api('GET', '/api/events');
    assert.equal(listed.json.events.some((row) => row.id === 'sample-ev-1'), false);

    await store.del('META', 'SAMPLE_EXTRAS');
    await store.ensureSampleExtras();
    const again = await api('GET', '/api/events');
    assert.equal(again.json.events.some((row) => row.id === 'sample-ev-1'), false);
  });
});
