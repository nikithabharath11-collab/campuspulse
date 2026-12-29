'use strict';

const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const pulse = require('../src/pulse-engine');
const { reset, api } = require('./helpers');

describe('Pulse Score and Smart Recommender', () => {
  beforeEach(async () => {
    await reset();
  });

  it('computes a deterministic 0-100 score from wifi, mess, and library', () => {
    const scored = pulse.computePulseScore({
      wifiBlocks: [
        { status: 'Fast' },
        { status: 'Fast' },
        { status: 'Slow' },
        { status: 'Outage' },
      ],
      meals: [{ ratingSum: 40, ratingCount: 10 }],
      libraryZones: [{ capacity: 100, openSeats: 40 }],
    });
    // wifi = (100+100+52+8)/4 = 65
    // mess = 4.0 * 20 = 80
    // library = 40
    // score = 0.4*65 + 0.3*80 + 0.3*40 = 26 + 24 + 12 = 62
    assert.equal(scored.breakdown.wifi, 65);
    assert.equal(scored.breakdown.mess, 80);
    assert.equal(scored.breakdown.library, 40);
    assert.equal(scored.score, 62);
  });

  it('recommends a quiet library floor when a hostel block is in outage', () => {
    const move = pulse.recommendBestMove({
      wifiBlocks: [
        { blockId: 'C', name: "Men's Block C", status: 'Outage' },
        { blockId: 'A', name: "Men's Block A", status: 'Fast' },
        { blockId: 'D', name: "Men's Block D", status: 'Fast' },
        { blockId: 'E', name: "Ladies' Block E", status: 'Fast' },
      ],
      messes: [{ messId: 'south-nonveg', name: 'South Non-Veg' }],
      meals: [{ messId: 'south-nonveg', meal: 'lunch', crowd: 'Low', ratingSum: 40, ratingCount: 10 }],
      libraryZones: [
        { zoneId: '2f-silent', name: '2F Silent Zone', openSeats: 14, noise: 'Silent' },
      ],
      boardPosts: [],
      meal: 'lunch',
    });
    assert.equal(move.module, 'library');
    assert.match(move.reason, /Block C/);
    assert.match(move.title, /2F Silent Zone/);
  });

  it('warns when a mess is at peak and suggests an alternative', () => {
    const move = pulse.recommendBestMove({
      wifiBlocks: [
        { blockId: 'A', name: "Men's Block A", status: 'Fast' },
        { blockId: 'B', name: "Men's Block B", status: 'Fast' },
      ],
      messes: [
        { messId: 'north-veg', name: 'North Veg' },
        { messId: 'special', name: 'Special Mess' },
      ],
      meals: [
        { messId: 'north-veg', meal: 'lunch', crowd: 'Peak', ratingSum: 20, ratingCount: 10 },
        { messId: 'special', meal: 'lunch', crowd: 'Low', ratingSum: 44, ratingCount: 10 },
      ],
      libraryZones: [{ zoneId: '2f-silent', name: '2F Silent Zone', openSeats: 10, noise: 'Silent' }],
      boardPosts: [],
      meal: 'lunch',
    });
    assert.equal(move.module, 'mess');
    assert.match(move.reason, /Special Mess/);
    assert.match(move.reason, /15 minutes/);
  });

  it('fires seeded anomaly alerts on first pulse load', async () => {
    const res = await api('GET', '/api/pulse');
    const ids = res.json.alerts.map((alert) => alert.id);
    assert.ok(ids.includes('wifi-C'));
    assert.ok(ids.includes('lib-3f-group'));
    assert.ok(ids.includes('mess-north-veg'));
  });

  it('updates the live pulse after a library check-in', async () => {
    const before = await api('GET', '/api/pulse');
    await api('POST', '/api/library/2f-silent/checkin', {});
    const after = await api('GET', '/api/pulse');
    assert.ok(after.json.snapshots.library.openSeats < before.json.snapshots.library.openSeats);
  });
});
