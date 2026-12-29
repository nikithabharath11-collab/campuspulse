'use strict';

const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { reset, api, store } = require('./helpers');

describe('Quick-Board posting and claiming', () => {
  beforeEach(async () => {
    await reset();
  });

  it('filters the unified feed by category', async () => {
    const res = await api('GET', '/api/board', null, { category: 'cab-split' });
    assert.equal(res.status, 200);
    assert.ok(res.json.posts.length >= 3);
    assert.ok(res.json.posts.every((post) => post.category === 'cab-split'));
    assert.ok(res.json.posts.every((post) => /Expires in/.test(post.expiryLabel)));
  });

  it('posts a lost-and-found item with a 7-day TTL', async () => {
    const now = store.nowSec();
    const res = await api('POST', '/api/board', {
      category: 'lost-found',
      title: 'Calculator near LHC 301',
      details: 'Casio fx-991, initials RK on the cover.',
      location: 'LHC 301',
    });
    assert.equal(res.status, 201);
    assert.ok(res.json.post.ttl >= now + 7 * 24 * 3600 - 3);
    assert.ok(res.json.post.ttl <= now + 7 * 24 * 3600 + 3);
  });

  it('posts a cab split with a 24-hour TTL and lets a student join', async () => {
    const now = store.nowSec();
    const created = await api('POST', '/api/board', {
      category: 'cab-split',
      title: 'Need one more for Katpadi',
      details: 'Leaving after tutorial.',
      location: 'Main Gate',
      destination: 'Katpadi Junction',
      departure: '19:15',
      openSeats: 1,
      fareSplit: 180,
    });
    assert.equal(created.status, 201);
    assert.ok(created.json.post.ttl >= now + 24 * 3600 - 3);
    const joined = await api('POST', `/api/board/${created.json.post.id}/join`, {});
    assert.equal(joined.status, 200);
    assert.equal(joined.json.post.openSeats, 0);
    const again = await api('POST', `/api/board/${created.json.post.id}/join`, {});
    assert.equal(again.status, 409);
  });

  it('posts a study pod with a 12-hour TTL and claims a lost item', async () => {
    const now = store.nowSec();
    const pod = await api('POST', '/api/board', {
      category: 'study-pod',
      title: 'PH 107 quiz pod',
      details: 'Optics numericals.',
      location: '4F Power-Outlet Desks',
      subject: 'PH 107',
      zone: '4F Power-Outlet Desks',
      openSpots: 2,
    });
    assert.equal(pod.status, 201);
    assert.ok(pod.json.post.ttl >= now + 12 * 3600 - 3);

    const claimed = await api('POST', '/api/board/lf-1/join', {});
    assert.equal(claimed.status, 200);
    assert.equal(claimed.json.post.claimed, true);
    const again = await api('POST', '/api/board/lf-1/join', {});
    assert.equal(again.status, 409);
  });
});
