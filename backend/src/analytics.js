'use strict';

const { BLOCKS, MESSES } = require('./campus');
const { MEALS } = require('./seed-data');

function istParts(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  const pick = (type) => parts.find((part) => part.type === type)?.value;
  return {
    day: `${pick('year')}-${pick('month')}-${pick('day')}`,
    hour: Number(pick('hour')),
  };
}

function lastDays(count) {
  const days = [];
  const now = Date.now();
  for (let i = count - 1; i >= 0; i -= 1) {
    const parts = istParts(new Date(now - i * 86400000).toISOString());
    days.push(parts.day);
  }
  return days;
}

function median(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2) return sorted[mid];
  return Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}

function buildAnalytics({ reports, reviews, tickets, snapshots }) {
  const byBlock = BLOCKS.map((block) => ({
    id: block.id,
    label: block.name,
    shortLabel: block.shortName,
    count: reports.filter((row) => row.block === block.id).length,
  }));

  const byHour = Array.from({ length: 24 }, (_, hour) => ({
    hour,
    count: reports.filter((row) => istParts(row.createdAt)?.hour === hour).length,
  }));

  const days = lastDays(14);
  const byDay = days.map((day) => ({
    day,
    count: reports.filter((row) => istParts(row.createdAt)?.day === day).length,
  }));

  const messByMeal = MEALS.map((meal) => {
    const rows = reviews.filter((row) => row.meal === meal);
    const average = rows.length
      ? Math.round((rows.reduce((sum, row) => sum + Number(row.stars || 0), 0) / rows.length) * 10) / 10
      : null;
    return { meal, count: rows.length, average };
  });

  const occupancy = (snapshots || [])
    .slice()
    .sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)))
    .map((row) => ({
      at: row.createdAt,
      occupied: Number(row.occupied || 0),
      capacity: Number(row.capacity || 0),
    }));

  const resolutionMinutes = [];
  for (const ticket of tickets || []) {
    if (ticket.status !== 'resolved' || !ticket.resolvedAt || !ticket.createdAt) continue;
    const minutes = Math.round((new Date(ticket.resolvedAt) - new Date(ticket.createdAt)) / 60000);
    if (Number.isFinite(minutes) && minutes >= 0) resolutionMinutes.push(minutes);
  }

  const includesSample = [...reports, ...reviews, ...(tickets || []), ...(snapshots || [])].some((row) => row && row.sample);

  return {
    generatedAt: new Date().toISOString(),
    includesSample,
    complaintsByBlock: byBlock,
    complaintsByHour: byHour,
    complaintsByDay: byDay,
    messByMeal,
    occupancy,
    resolution: {
      resolvedCount: resolutionMinutes.length,
      medianMinutes: median(resolutionMinutes),
    },
    totals: {
      reports: reports.length,
      reviews: reviews.length,
      tickets: (tickets || []).length,
    },
    messNames: MESSES.map((mess) => mess.name),
  };
}

function analyticsCsv(data) {
  const lines = ['section,label,value,extra'];
  if (data.includesSample) lines.push('sample,included,yes,labelled sample data');
  for (const row of data.complaintsByBlock) lines.push(`block,${csv(row.label)},${row.count},`);
  for (const row of data.complaintsByHour) lines.push(`hour,${row.hour},${row.count},`);
  for (const row of data.complaintsByDay) lines.push(`day,${row.day},${row.count},`);
  for (const row of data.messByMeal) lines.push(`meal,${row.meal},${row.count},${row.average == null ? '' : row.average}`);
  for (const row of data.occupancy) lines.push(`occupancy,${row.at},${row.occupied},${row.capacity}`);
  lines.push(`resolution,medianMinutes,${data.resolution.medianMinutes == null ? '' : data.resolution.medianMinutes},${data.resolution.resolvedCount}`);
  return `${lines.join('\n')}\n`;
}

function csv(value) {
  const text = String(value ?? '');
  if (/[",\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

module.exports = { buildAnalytics, analyticsCsv, istParts };
