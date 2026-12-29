'use strict';

const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { reset, api } = require('./helpers');

describe('API routes', () => {
  beforeEach(async () => {
    await reset();
  });

  it('returns health for the in-memory store', async () => {
    const res = await api('GET', '/api/health');
    assert.equal(res.status, 200);
    assert.equal(res.json.ok, true);
    assert.equal(res.json.store, 'memory');
  });

  it('returns a live pulse payload', async () => {
    const res = await api('GET', '/api/pulse');
    assert.equal(res.status, 200);
    assert.equal(typeof res.json.score, 'number');
    assert.ok(res.json.score >= 0 && res.json.score <= 100);
    assert.ok(res.json.bestMove.title);
    assert.ok(Array.isArray(res.json.alerts));
    assert.ok(res.json.snapshots.library.openSeats > 0);
  });

  it('returns architecture mapping for judges', async () => {
    const res = await api('GET', '/api/architecture');
    assert.equal(res.status, 200);
    assert.equal(res.json.region, 'ap-south-1');
    assert.ok(res.json.services.some((svc) => svc.name.includes('Lambda')));
    assert.ok(res.json.features.length >= 5);
  });

  it('lists wifi, mess, library, and board data', async () => {
    const wifi = await api('GET', '/api/wifi');
    const mess = await api('GET', '/api/mess');
    const library = await api('GET', '/api/library');
    const board = await api('GET', '/api/board');
    assert.equal(wifi.status, 200);
    assert.equal(wifi.json.blocks.length, 8);
    assert.equal(mess.status, 200);
    assert.ok(mess.json.meals.length >= 1);
    assert.equal(library.status, 200);
    assert.equal(library.json.zones.length, 5);
    assert.equal(board.status, 200);
    assert.ok(board.json.posts.length >= 6);
  });

  it('serves the frontend shell', async () => {
    const res = await api('GET', '/');
    assert.equal(res.status, 200);
    assert.match(String(res.raw.body), /CampusPulse/);
    assert.match(res.headers['content-type'], /text\/html/);
  });

  it('returns 404 for unknown API routes', async () => {
    const res = await api('GET', '/api/does-not-exist');
    assert.equal(res.status, 404);
  });

  it('handles CORS preflight', async () => {
    const res = await api('OPTIONS', '/api/pulse');
    assert.equal(res.status, 204);
  });
});
