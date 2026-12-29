'use strict';

const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { reset, api } = require('./helpers');

describe('Wi-Fi heatmap and 3-report auto-escalation', () => {
  beforeEach(async () => {
    await reset();
  });

  it('seeds an escalation ticket for Block C', async () => {
    const res = await api('GET', '/api/wifi/escalations');
    assert.equal(res.status, 200);
    const ticket = res.json.escalations.find((row) => row.block === 'C');
    assert.ok(ticket);
    assert.match(ticket.ticket, /IT HELPDESK ESCALATION TICKET/);
    assert.match(ticket.ticket, /MH-C Rabindranath Tagore/);
  });

  it('creates an escalation after 3 outage reports in the same block', async () => {
    const before = await api('GET', '/api/wifi/escalations');
    assert.equal(before.json.escalations.some((row) => row.block === 'A'), false);

    for (let i = 0; i < 3; i += 1) {
      const report = await api('POST', '/api/wifi/reports', {
        block: 'A',
        floor: i,
        status: 'Outage',
        speedMbps: 0,
        issueTag: 'No connectivity',
      });
      assert.equal(report.status, 201);
    }

    const after = await api('GET', '/api/wifi');
    const block = after.json.blocks.find((row) => row.blockId === 'A');
    assert.equal(block.status, 'Outage');
    const ticket = after.json.escalations.find((row) => row.block === 'A');
    assert.ok(ticket);
    assert.equal(ticket.reportCount >= 3, true);
    assert.match(ticket.ticket, /3 student outage reports/);
  });

  it('does not escalate after only two outage reports', async () => {
    await api('POST', '/api/wifi/reports', {
      block: 'D',
      floor: 1,
      status: 'Outage',
      speedMbps: 0,
      issueTag: 'No connectivity',
    });
    await api('POST', '/api/wifi/reports', {
      block: 'D',
      floor: 2,
      status: 'Outage',
      speedMbps: 0,
      issueTag: 'Hostel LAN down',
    });
    const res = await api('GET', '/api/wifi/escalations');
    assert.equal(res.json.escalations.some((row) => row.block === 'D'), false);
  });
});
