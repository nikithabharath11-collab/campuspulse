'use strict';

const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { reset, api, localAuth } = require('./helpers');

describe('Auth claims, ownership, admin routes, and rate limits', () => {
  beforeEach(async () => {
    await reset();
  });

  it('rejects writes without a verified identity', async () => {
    const res = await api('POST', '/api/wifi/reports', {
      block: 'A',
      floor: 1,
      status: 'Slow',
      speedMbps: 8,
    }, null, { auth: null });
    assert.equal(res.status, 401);
  });

  it('takes identity from JWT claims and ignores a spoofed body owner', async () => {
    const res = await api(
      'POST',
      '/api/board',
      {
        category: 'lost-found',
        title: 'Keys near TT',
        details: 'Found beside the Technology Tower steps.',
        location: 'Technology Tower',
        ownerSub: 'someone-else',
        ownerName: 'Spoofed',
      },
      null,
      {
        claims: {
          sub: 'claim-user-1',
          email: 'asha@example.com',
          name: 'Asha Rao',
          'cognito:groups': '',
        },
      }
    );
    assert.equal(res.status, 201);
    assert.equal(res.json.post.ownerSub, 'claim-user-1');
    assert.equal(res.json.post.ownerName, 'Asha Rao');
  });

  it('lets only the owner edit or delete a post', async () => {
    const created = await api('POST', '/api/board', {
      category: 'lost-found',
      title: 'Bottle near library',
      details: 'Steel bottle on the first floor.',
      location: 'Periyar EVR Central Library',
    });
    const id = created.json.post.id;
    const stranger = await api(
      'POST',
      `/api/board/${id}/update`,
      { title: 'Hijacked', details: 'Nope', location: 'Campus' },
      null,
      { claims: { sub: 'other-user', name: 'Other', email: 'other@example.com' } }
    );
    assert.equal(stranger.status, 403);
    const edited = await api('POST', `/api/board/${id}/update`, {
      title: 'Bottle near the library desk',
      details: 'Steel bottle on the first floor.',
      location: 'Periyar EVR Central Library',
    });
    assert.equal(edited.status, 200);
    assert.equal(edited.json.post.title, 'Bottle near the library desk');
    const removed = await api('POST', `/api/board/${id}/delete`, {});
    assert.equal(removed.status, 200);
  });

  it('recognises the HTTP API cognito:groups string "[admins]"', async () => {
    const auth = require('../src/auth');
    const identity = auth.identityFromClaims({
      sub: 'staff-claim-1',
      email: 'staff@example.com',
      name: 'Campus Staff',
      'cognito:groups': '[admins]',
    });
    assert.equal(identity.admin, true);
    assert.deepEqual(identity.groups, ['admins']);
    const spaced = auth.identityFromClaims({
      sub: 'staff-claim-2',
      'cognito:groups': '[admins staff]',
    });
    assert.equal(spaced.admin, true);
    assert.deepEqual(spaced.groups, ['admins', 'staff']);
    const allowed = await api('GET', '/api/admin', null, null, {
      claims: {
        sub: 'staff-claim-1',
        email: 'staff@example.com',
        name: 'Campus Staff',
        'cognito:groups': '[admins]',
      },
    });
    assert.equal(allowed.status, 200);
  });

  it('blocks admin routes for a student and allows staff', async () => {
    const denied = await api('GET', '/api/admin');
    assert.equal(denied.status, 403);
    const allowed = await api('GET', '/api/admin', null, null, { auth: 'admin' });
    assert.equal(allowed.status, 200);
    const updated = await api('POST', '/api/admin/tickets/C', { status: 'in_progress' }, null, { auth: 'admin' });
    assert.equal(updated.status, 200);
    assert.equal(updated.json.ticket.status, 'in_progress');
  });

  it('allows one active library seat per user', async () => {
    const first = await api('POST', '/api/library/2f-silent/checkin', {});
    assert.equal(first.status, 201);
    const second = await api('POST', '/api/library/4f-power/checkin', {});
    assert.equal(second.status, 409);
    const left = await api('POST', '/api/library/2f-silent/leave', { checkinId: first.json.checkin.id });
    assert.equal(left.status, 200);
  });

  it('rate-limits duplicate Wi-Fi reports', async () => {
    const payload = { block: 'B', floor: 2, status: 'Slow', speedMbps: 7, issueTag: 'High latency' };
    const first = await api('POST', '/api/wifi/reports', payload);
    assert.equal(first.status, 201);
    const duplicate = await api('POST', '/api/wifi/reports', payload);
    assert.equal(duplicate.status, 409);
  });

  it('returns a local AI brief fallback labelled by source', async () => {
    const res = await api('GET', '/api/brief');
    assert.equal(res.status, 200);
    assert.equal(res.json.source, 'local-fallback');
    assert.match(res.json.sourceLabel, /Local keyword fallback/);
    assert.ok(res.json.summary.length > 20);
    assert.ok(Array.isArray(res.json.meals));
    assert.ok(res.json.sampleCount >= 1);
  });

  it('supports local signup, verification, and login', async () => {
    const signup = await api('POST', '/api/auth/signup', {
      name: 'Nikhil',
      email: 'nikhil@example.com',
      password: 'CampusPulse#New1',
      hostel: 'MH-B Swami Vivekananda',
      year: '2',
    }, null, { auth: null });
    assert.equal(signup.status, 201);
    assert.ok(signup.json.previewCode);
    const confirm = await api('POST', '/api/auth/confirm', {
      email: 'nikhil@example.com',
      code: signup.json.previewCode,
    }, null, { auth: null });
    assert.equal(confirm.status, 200);
    const login = await api('POST', '/api/auth/login', {
      email: 'nikhil@example.com',
      password: 'CampusPulse#New1',
    }, null, { auth: null });
    assert.equal(login.status, 200);
    assert.ok(login.json.idToken);
    const me = await api('GET', '/api/me', null, null, {
      headers: { authorization: `Bearer ${login.json.idToken}` },
      auth: null,
    });
    assert.equal(me.status, 200);
    assert.equal(me.json.profile.email, 'nikhil@example.com');
  });

  it('exposes demo credentials from config', async () => {
    const res = await api('GET', '/api/config');
    assert.equal(res.status, 200);
    assert.equal(res.json.demo.student.email, localAuth.DEMO_STUDENT.email);
    assert.equal(res.json.demo.admin.email, localAuth.DEMO_ADMIN.email);
  });
});
