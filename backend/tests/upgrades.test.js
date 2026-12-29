'use strict';

const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { reset, api, store } = require('./helpers');
const alerts = require('../src/alerts');

describe('QR check-in, alerts, analytics, and events', () => {
  beforeEach(async () => {
    await reset();
  });

  it('requires a signed-in student for QR check-in', async () => {
    const denied = await api('POST', '/api/library/2f-silent/checkin', { source: 'qr' }, null, { auth: null });
    assert.equal(denied.status, 401);
    const ok = await api('POST', '/api/library/2f-silent/checkin', { source: 'qr' });
    assert.equal(ok.status, 201);
    assert.equal(ok.json.checkin.zoneId, '2f-silent');
    const again = await api('POST', '/api/library/3f-group/checkin', { source: 'qr' });
    assert.equal(again.status, 409);
  });

  it('keeps analytics and notice posting on staff routes', async () => {
    const studentAnalytics = await api('GET', '/api/admin/analytics');
    assert.equal(studentAnalytics.status, 403);
    const staffAnalytics = await api('GET', '/api/admin/analytics', null, null, { auth: 'admin' });
    assert.equal(staffAnalytics.status, 200);
    assert.ok(staffAnalytics.json.complaintsByBlock.length >= 8);
    assert.equal(staffAnalytics.json.complaintsByHour.length, 24);
    assert.equal(staffAnalytics.json.complaintsByDay.length, 14);
    assert.ok(staffAnalytics.json.messByMeal.length >= 4);

    const studentPost = await api('POST', '/api/events', {
      title: 'Unofficial',
      venue: 'Technology Tower',
      category: 'notice',
      startsAt: new Date(Date.now() + 86400000).toISOString(),
    });
    assert.equal(studentPost.status, 403);

    const created = await api(
      'POST',
      '/api/admin/events',
      {
        title: 'Library desk hours',
        venue: 'Periyar EVR Central Library',
        category: 'library',
        startsAt: new Date(Date.now() + 86400000).toISOString(),
      },
      null,
      { auth: 'admin' }
    );
    assert.equal(created.status, 201);
    assert.equal(created.json.event.postedByName, 'Demo Staff');

    const listed = await api('GET', '/api/me/events');
    assert.equal(listed.status, 200);
    assert.ok(listed.json.events.some((row) => row.id === created.json.event.id));

    const rsvp = await api('POST', `/api/events/${created.json.event.id}/rsvp`, {});
    assert.equal(rsvp.status, 200);
    assert.equal(rsvp.json.interested, true);
  });

  it('hides events after their TTL', async () => {
    const created = await api(
      'POST',
      '/api/admin/events',
      {
        title: 'Ended notice',
        venue: 'Silver Jubilee Tower',
        category: 'notice',
        startsAt: new Date(Date.now() - 3 * 3600000).toISOString(),
      },
      null,
      { auth: 'admin' }
    );
    assert.equal(created.status, 201);
    const stored = await store.get('EVENT', `EVENT#${created.json.event.id}`);
    assert.equal(stored, null);
    const listed = await api('GET', '/api/events');
    assert.equal(listed.json.events.some((row) => row.id === created.json.event.id), false);
  });

  it('publishes a ticket email when staff change status and the student opted in', async () => {
    await api('POST', '/api/me/alerts', { enabled: true });
    for (const floor of [1, 2, 3]) {
      const report = await api('POST', '/api/wifi/reports', {
        block: 'A',
        floor,
        status: 'Outage',
        speedMbps: 0,
        note: 'No link on this floor.',
      });
      assert.equal(report.status, 201);
    }
    const updated = await api(
      'POST',
      '/api/admin/tickets/A',
      { status: 'resolved' },
      null,
      { auth: 'admin' }
    );
    assert.equal(updated.status, 200);
    const sent = alerts.published();
    assert.equal(sent.length, 1);
    assert.match(sent[0].subject, /MH-A Albert Einstein/);
    assert.match(sent[0].body, /resolved/);
    assert.equal(sent[0].email, 'demo.student@campuspulse.app');
  });
});
