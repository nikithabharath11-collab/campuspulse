'use strict';

const fs = require('fs');
const path = require('path');
const store = require('./store');
const pulse = require('./pulse-engine');
const auth = require('./auth');
const localAuth = require('./local-auth');
const aiBrief = require('./ai-brief');
const alerts = require('./alerts');
const analytics = require('./analytics');
const { HOSTELS, YEARS, CAB_DESTINATIONS, CAMPUS_PLACES, ZONES } = require('./campus');
const {
  BLOCKS,
  MESSES,
  MEALS,
  BOARD_CATEGORIES,
  TTL,
} = require('./seed-data');

const WIFI_STATUSES = ['Fast', 'Slow', 'Outage'];
const REVIEW_TAGS = ['Must-Try', 'Skip', 'Cold', 'Refill Needed'];
const ISSUE_TAGS = [
  'No connectivity',
  'High latency',
  'Weak signal',
  'Evening congestion',
  'Drops on video calls',
  'Hostel LAN down',
  'Brief drop, recovered',
  'Other',
];
const TICKET_STATUSES = ['open', 'in_progress', 'resolved'];
const EVENT_CATEGORIES = ['notice', 'academic', 'hostel', 'library', 'mess'];

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
  '.txt': 'text/plain; charset=utf-8',
  '.ics': 'text/calendar; charset=utf-8',
};

function json(statusCode, body, extraHeaders = {}) {
  return {
    statusCode,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'access-control-allow-origin': '*',
      'access-control-allow-headers': 'content-type,authorization',
      'access-control-allow-methods': 'GET,POST,OPTIONS',
      'cache-control': 'no-store',
      ...extraHeaders,
    },
    body: JSON.stringify(body),
  };
}

function parseBody(event) {
  if (!event || event.body == null || event.body === '') return {};
  const raw = event.isBase64Encoded
    ? Buffer.from(event.body, 'base64').toString('utf8')
    : event.body;
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      const err = new Error('JSON body must be an object');
      err.statusCode = 400;
      throw err;
    }
    return parsed;
  } catch (err) {
    if (err.statusCode) throw err;
    const bad = new Error('Invalid JSON body');
    bad.statusCode = 400;
    throw bad;
  }
}

function methodOf(event) {
  return (
    event?.requestContext?.http?.method ||
    event?.httpMethod ||
    event?.requestContext?.httpMethod ||
    'GET'
  ).toUpperCase();
}

function pathOf(event) {
  let raw = event?.rawPath || event?.path || event?.requestContext?.http?.path || '/';
  const stage = event?.requestContext?.stage;
  if (stage && stage !== '$default' && raw.startsWith(`/${stage}/`)) {
    raw = raw.slice(stage.length + 1);
  }
  if (raw.length > 1 && raw.endsWith('/')) raw = raw.slice(0, -1);
  return raw || '/';
}

function queryOf(event) {
  return event?.queryStringParameters || {};
}

function cleanString(value, { field, min = 1, max = 240, required = true } = {}) {
  if (value == null || value === '') {
    if (!required) return '';
    const err = new Error(`${field} is required`);
    err.statusCode = 400;
    throw err;
  }
  if (typeof value !== 'string') {
    const err = new Error(`${field} must be a string`);
    err.statusCode = 400;
    throw err;
  }
  const trimmed = value.trim();
  if (required && trimmed.length < min) {
    const err = new Error(`${field} is required`);
    err.statusCode = 400;
    throw err;
  }
  if (trimmed.length > max) {
    const err = new Error(`${field} must be at most ${max} characters`);
    err.statusCode = 400;
    throw err;
  }
  return trimmed;
}

function cleanNumber(value, { field, min, max, integer = false, required = true } = {}) {
  if (value == null || value === '') {
    if (!required) return null;
    const err = new Error(`${field} is required`);
    err.statusCode = 400;
    throw err;
  }
  const num = Number(value);
  if (!Number.isFinite(num)) {
    const err = new Error(`${field} must be a number`);
    err.statusCode = 400;
    throw err;
  }
  if (integer && !Number.isInteger(num)) {
    const err = new Error(`${field} must be an integer`);
    err.statusCode = 400;
    throw err;
  }
  if (min != null && num < min) {
    const err = new Error(`${field} must be at least ${min}`);
    err.statusCode = 400;
    throw err;
  }
  if (max != null && num > max) {
    const err = new Error(`${field} must be at most ${max}`);
    err.statusCode = 400;
    throw err;
  }
  return num;
}

function oneOf(value, allowed, field) {
  const str = cleanString(String(value ?? ''), { field, max: 80 });
  if (!allowed.includes(str)) {
    const err = new Error(`${field} must be one of: ${allowed.join(', ')}`);
    err.statusCode = 400;
    throw err;
  }
  return str;
}

function newId(prefix) {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function ratingAverage(meal) {
  if (!meal.ratingCount) return 0;
  return Math.round((meal.ratingSum / meal.ratingCount) * 10) / 10;
}

function fail(message, statusCode) {
  const err = new Error(message);
  err.statusCode = statusCode;
  throw err;
}

async function loadWifiBlocks() {
  return store.query('WIFI', 'BLOCK#');
}

async function loadWifiReports() {
  const reports = [];
  for (const block of BLOCKS) {
    const rows = await store.query(`WIFI#${block.id}`, 'REPORT#');
    reports.push(...rows);
  }
  return reports;
}

async function loadEscalations() {
  const tickets = [];
  for (const block of BLOCKS) {
    const ticket = await store.get(`WIFI#${block.id}`, 'ESCALATION');
    if (ticket) tickets.push(ticket);
  }
  return tickets;
}

async function loadMesses() {
  return store.query('MESS', 'MESS#');
}

async function loadMeals() {
  const meals = [];
  for (const mess of MESSES) {
    const rows = await store.query(`MESS#${mess.id}`, 'MEAL#');
    meals.push(...rows);
  }
  return meals;
}

async function loadReviews(messId) {
  if (messId) return store.query(`MESS#${messId}`, 'REVIEW#');
  const reviews = [];
  for (const mess of MESSES) {
    reviews.push(...(await store.query(`MESS#${mess.id}`, 'REVIEW#')));
  }
  return reviews;
}

async function zoneView(zone) {
  const checkins = await store.query(`LIBRARY#${zone.zoneId}`, 'CHECKIN#');
  const occupied = Math.min(zone.capacity, Number(zone.baseOccupied || 0) + checkins.length);
  const openSeats = Math.max(0, zone.capacity - occupied);
  return {
    ...zone,
    occupied,
    openSeats,
    occupancyPct: zone.capacity ? Math.round((occupied / zone.capacity) * 100) : 0,
    activeCheckins: checkins.length,
  };
}

async function loadLibraryZones() {
  const zones = await store.query('LIBRARY', 'ZONE#');
  const views = [];
  for (const zone of zones) views.push(await zoneView(zone));
  views.sort((a, b) => String(a.sk).localeCompare(String(b.sk)));
  return views;
}

async function loadBoardPosts() {
  const posts = await store.query('BOARD', 'POST#');
  const nowSec = store.nowSec();
  return posts
    .filter((post) => !post.removed)
    .map((post) => ({
      ...post,
      sample: Boolean(post.sample) || !post.ownerSub,
      expiryLabel: pulse.expiryLabel(post.ttl, nowSec),
      hoursLeft: pulse.hoursUntil(post.ttl, nowSec),
    }))
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
}

async function notify(sub, title, detail) {
  if (!sub) return;
  const createdAt = new Date().toISOString();
  await store.put({
    pk: `USER#${sub}`,
    sk: `NOTIF#${createdAt}#${newId('nt')}`,
    entity: 'notification',
    title,
    detail,
    read: false,
    createdAt,
    ttl: store.ttlFromNow(14 * 24),
  });
}

async function recordUserItem(sub, sk, item) {
  if (!sub) return;
  await store.put({
    pk: `USER#${sub}`,
    sk,
    ...item,
  });
}

async function ensureProfile(user) {
  const existing = await store.get(`USER#${user.sub}`, 'PROFILE');
  if (existing) return existing;
  const profile = {
    pk: `USER#${user.sub}`,
    sk: 'PROFILE',
    entity: 'profile',
    sub: user.sub,
    email: user.email,
    name: user.name,
    hostel: user.hostel || '',
    year: user.year || '',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  await store.put(profile);
  return profile;
}

async function refreshWifiBlock(blockId) {
  const block = await store.get('WIFI', `BLOCK#${blockId}`);
  if (!block) return null;
  const reports = await store.query(`WIFI#${blockId}`, 'REPORT#');
  const windowStart = Date.now() - 2 * 60 * 60 * 1000;
  const recent = reports.filter((r) => Date.parse(r.createdAt) >= windowStart);
  const outages = recent.filter((r) => r.status === 'Outage');
  const latest = [...recent].sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))[0];
  const issueCount = recent.filter((r) => r.status !== 'Fast').length;

  let status = block.status;
  let speedMbps = block.speedMbps;
  if (outages.length >= 3) {
    status = 'Outage';
    speedMbps = 0;
  } else if (latest) {
    status = latest.status;
    speedMbps = latest.speedMbps;
  }

  const updated = {
    ...block,
    status,
    speedMbps,
    issueCount,
    updatedAt: new Date().toISOString(),
  };
  await store.put(updated);

  if (outages.length >= 3) {
    const existing = await store.get(`WIFI#${blockId}`, 'ESCALATION');
    const reporterSubs = [...new Set(outages.map((row) => row.ownerSub).filter(Boolean))];
    const ticketText = pulse.buildEscalationTicket({
      blockId,
      blockName: block.name,
      reports: outages,
    });
    await store.put({
      pk: `WIFI#${blockId}`,
      sk: 'ESCALATION',
      entity: 'wifi-escalation',
      block: blockId,
      blockName: block.name,
      reportCount: outages.length,
      status: existing?.status && existing.status !== 'resolved' ? existing.status : 'open',
      reporterSubs,
      sample: false,
      createdAt: existing?.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      ticket: ticketText,
      ttl: store.ttlFromNow(TTL.wifiReportHours),
    });
  }

  return updated;
}

async function pulsePayload() {
  const [wifiBlocks, wifiReports, messes, meals, libraryZones, boardPosts] = await Promise.all([
    loadWifiBlocks(),
    loadWifiReports(),
    loadMesses(),
    loadMeals(),
    loadLibraryZones(),
    loadBoardPosts(),
  ]);
  const meal = pulse.currentMeal();
  const currentMeals = meals.filter((row) => row.meal === meal);
  const scored = pulse.computePulseScore({
    wifiBlocks,
    meals: currentMeals.length ? currentMeals : meals,
    libraryZones,
  });
  const bestMove = pulse.recommendBestMove({
    wifiBlocks,
    messes,
    meals,
    libraryZones,
    boardPosts,
    meal,
  });
  const alerts = pulse.detectAnomalies({
    wifiReports,
    libraryZones,
    meals,
    messes,
  });
  const trend = await recordTrend(scored);
  const activity = await loadActivity(8);
  const skipPledges = currentMeals.reduce((sum, row) => sum + Number(row.skipCount || 0), 0);
  const alertCounts = {
    wifi: alerts.filter((alert) => alert.module === 'wifi').length,
    mess: alerts.filter((alert) => alert.module === 'mess').length,
    library: alerts.filter((alert) => alert.module === 'library').length,
    board: 0,
    total: alerts.length,
  };

  return {
    score: scored.score,
    breakdown: scored.breakdown,
    meal,
    bestMove,
    alerts,
    alertCounts,
    trend,
    activity,
    skipImpact: {
      pledges: skipPledges,
      kg: pulse.wasteKg(skipPledges),
      note: 'Estimate at about 0.35 kg per skipped meal, from pledges stored for this meal',
    },
    snapshots: {
      wifi: {
        fast: wifiBlocks.filter((b) => b.status === 'Fast').length,
        slow: wifiBlocks.filter((b) => b.status === 'Slow').length,
        outage: wifiBlocks.filter((b) => b.status === 'Outage').length,
      },
      mess: {
        meal,
        peak: currentMeals.filter((m) => m.crowd === 'Peak').map((m) => m.messId),
      },
      library: {
        openSeats: libraryZones.reduce((sum, z) => sum + z.openSeats, 0),
        zones: libraryZones.length,
      },
      board: {
        openPosts: boardPosts.length,
      },
    },
    generatedAt: new Date().toISOString(),
  };
}

async function recordTrend(scored) {
  const item = (await store.get('META', 'TREND')) || { pk: 'META', sk: 'TREND', entity: 'meta', points: [] };
  const points = Array.isArray(item.points) ? [...item.points] : [];
  const last = points[points.length - 1];
  const now = Date.now();
  if (!last || now - Number(last.t) > 15000 || last.score !== scored.score) {
    points.push({
      t: now,
      score: scored.score,
      wifi: scored.breakdown.wifi,
      mess: scored.breakdown.mess,
      library: scored.breakdown.library,
    });
  } else {
    points[points.length - 1] = {
      ...last,
      score: scored.score,
      wifi: scored.breakdown.wifi,
      mess: scored.breakdown.mess,
      library: scored.breakdown.library,
    };
  }
  const next = { ...item, pk: 'META', sk: 'TREND', points: points.slice(-16) };
  await store.put(next);
  return next.points;
}

async function pushActivity({ module, title, detail }) {
  const createdAt = new Date().toISOString();
  await store.put({
    pk: 'ACTIVITY',
    sk: `EVENT#${createdAt}#${newId('ev')}`,
    entity: 'activity',
    module,
    title,
    detail,
    createdAt,
    ttl: store.ttlFromNow(48),
  });
}

async function loadActivity(limit = 12) {
  const [reports, reviews, zones, checkinLists, posts, extras] = await Promise.all([
    loadWifiReports(),
    loadReviews(),
    loadLibraryZones(),
    Promise.all(ZONES_FOR_ACTIVITY.map((zoneId) => store.query(`LIBRARY#${zoneId}`, 'CHECKIN#'))),
    loadBoardPosts(),
    store.query('ACTIVITY', 'EVENT#'),
  ]);
  const zoneNames = Object.fromEntries(zones.map((zone) => [zone.zoneId, zone.name]));
  const items = [];
  for (const report of reports) {
    items.push({
      id: report.id,
      module: 'wifi',
      title: `Wi-Fi ${report.status.toLowerCase()} in ${report.block}`,
      detail: `Floor ${report.floor} · ${report.speedMbps} Mbps · ${report.issueTag}`,
      sample: Boolean(report.sample) || !report.ownerSub,
      createdAt: report.createdAt,
    });
  }
  for (const review of reviews) {
    items.push({
      id: review.id,
      module: 'mess',
      title: `${review.stars}/5 meal note`,
      detail: review.comment || (review.tags || []).join(', ') || review.meal,
      sample: Boolean(review.sample) || !review.ownerSub,
      createdAt: review.createdAt,
    });
  }
  for (const list of checkinLists) {
    for (const checkin of list) {
      items.push({
        id: checkin.id,
        module: 'library',
        title: `Seat check-in · ${zoneNames[checkin.zoneId] || checkin.zoneId}`,
        detail: 'Seat held for 2 hours',
        sample: Boolean(checkin.sample) || !checkin.ownerSub,
        createdAt: checkin.createdAt,
      });
    }
  }
  for (const post of posts) {
    items.push({
      id: post.id,
      module: 'board',
      title: post.title,
      detail: `${post.category} · ${post.expiryLabel || ''}`.trim(),
      sample: Boolean(post.sample),
      createdAt: post.createdAt,
    });
  }
  for (const extra of extras) {
    items.push({
      id: extra.sk,
      module: extra.module,
      title: extra.title,
      detail: extra.detail,
      sample: false,
      createdAt: extra.createdAt,
    });
  }
  return items
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
    .slice(0, limit);
}

const ZONES_FOR_ACTIVITY = ['1f-reference', '2f-silent', '3f-group', '4f-power', 'reading-247'];

function matchesQuery(haystack, q) {
  return String(haystack || '')
    .toLowerCase()
    .includes(q);
}

async function handleSearch(query) {
  const q = cleanString(query.q || '', { field: 'q', required: false, max: 80 }).toLowerCase();
  if (!q) return json(200, { q: '', results: [] });
  const [blocks, messes, zones, posts] = await Promise.all([
    loadWifiBlocks(),
    loadMesses(),
    loadLibraryZones(),
    loadBoardPosts(),
  ]);
  const results = [];
  for (const block of blocks) {
    if (matchesQuery(`${block.name} ${block.blockId} ${block.shortName || ''} ${block.status} wifi hostel`, q)) {
      results.push({
        type: 'wifi',
        id: block.blockId,
        title: block.name,
        detail: `${block.status} · ${block.speedMbps} Mbps`,
        tab: 'wifi',
      });
    }
  }
  for (const mess of messes) {
    if (matchesQuery(`${mess.name} ${mess.cuisine} mess food`, q)) {
      results.push({
        type: 'mess',
        id: mess.messId,
        title: mess.name,
        detail: mess.cuisine,
        tab: 'mess',
      });
    }
  }
  for (const zone of zones) {
    if (matchesQuery(`${zone.name} ${zone.floor} library seat ${zone.noise}`, q)) {
      results.push({
        type: 'library',
        id: zone.zoneId,
        title: zone.name,
        detail: `${zone.openSeats} seats open · ${zone.noise}`,
        tab: 'library',
      });
    }
  }
  for (const post of posts) {
    if (matchesQuery(`${post.title} ${post.details} ${post.location} ${post.destination || ''} ${post.subject || ''}`, q)) {
      results.push({
        type: 'board',
        id: post.id,
        title: post.title,
        detail: `${post.category} · ${post.expiryLabel || ''}`,
        tab: 'board',
      });
    }
  }
  return json(200, { q, results: results.slice(0, 12) });
}

async function handleWifiBlock(blockId) {
  const id = oneOf(blockId, BLOCKS.map((b) => b.id), 'block');
  const block = await store.get('WIFI', `BLOCK#${id}`);
  if (!block) fail('Unknown hostel block', 404);
  const reports = (await store.query(`WIFI#${id}`, 'REPORT#')).sort((a, b) =>
    String(b.createdAt).localeCompare(String(a.createdAt))
  );
  const floors = {};
  for (const report of reports) {
    const key = String(report.floor);
    if (!floors[key]) floors[key] = { floor: report.floor, reports: 0, latestStatus: report.status, latestSpeed: report.speedMbps };
    floors[key].reports += 1;
  }
  const escalation = await store.get(`WIFI#${id}`, 'ESCALATION');
  return json(200, {
    block,
    reports: reports.map((report) => ({ ...report, sample: Boolean(report.sample) || !report.ownerSub })),
    floors: Object.values(floors).sort((a, b) => a.floor - b.floor),
    escalation,
  });
}

async function handleCheckinStatus(zoneId, checkinId) {
  const checkin = await store.get(`LIBRARY#${zoneId}`, `CHECKIN#${checkinId}`);
  if (!checkin) fail('Check-in not found or already expired', 404);
  const remainingSec = Math.max(0, Number(checkin.ttl) - store.nowSec());
  return json(200, {
    checkin: {
      ...checkin,
      remainingSec,
      expiryLabel: pulse.expiryLabel(checkin.ttl),
    },
  });
}

function architecturePayload() {
  return {
    title: 'CampusPulse on AWS Free Tier',
    region: 'ap-south-1',
    services: [
      { name: 'Amazon Cognito', role: 'Sign-up, email verification, login, password reset, and the admins group' },
      { name: 'Amazon API Gateway HTTP API', role: 'Public HTTPS entry, with a JWT authorizer on writes and personal routes' },
      { name: 'AWS Lambda (Node.js 22)', role: 'One function serves API routes, Pulse Engine, AI brief, and S3 frontend reads' },
      { name: 'Amazon DynamoDB', role: 'Single-table store with on-demand billing and TTL expiry' },
      { name: 'DynamoDB Time-To-Live', role: 'Auto-expires seat check-ins (2h), cab splits (24h), study pods (12h), lost and found (7d)' },
      { name: 'Amazon Comprehend', role: 'Sentiment and key phrases for the AI Campus Brief, cached in DynamoDB' },
      { name: 'Amazon S3', role: 'Hosts the zero-build HTML/CSS/JS frontend' },
      { name: 'Amazon SNS', role: 'Email alerts when a Wi-Fi ticket changes status, after the student opts in' },
      { name: 'Amazon CloudWatch', role: 'Dashboard and alarms for Lambda errors and API 5xx' },
      { name: 'AWS Budgets', role: 'Monthly cost budget with actual and forecast alerts' },
      { name: 'Amazon CloudWatch Logs', role: 'Lambda logs with 7-day retention' },
    ],
    features: [
      { feature: 'Accounts and roles', aws: 'Cognito user pool, app client, admins group' },
      { feature: 'Live Campus Pulse', aws: 'API Gateway + Lambda + DynamoDB' },
      { feature: 'Wi-Fi heatmap and auto-escalation', aws: 'Lambda + DynamoDB TTL (2h reports)' },
      { feature: 'Mess Pulse and skip pledges', aws: 'Lambda + DynamoDB' },
      { feature: 'Library seat check-in and QR deep links', aws: 'DynamoDB TTL (2h)' },
      { feature: 'Quick-Board posts', aws: 'DynamoDB TTL (12h / 24h / 7d)' },
      { feature: 'Events and notices', aws: 'DynamoDB TTL after the event window' },
      { feature: 'Wi-Fi ticket email alerts', aws: 'SNS topic with a per-student filter policy' },
      { feature: 'Staff analytics', aws: 'Lambda reads stored DynamoDB rows' },
      { feature: 'System health', aws: 'CloudWatch dashboard, alarms, and AWS Budgets' },
      { feature: 'AI Campus Brief', aws: 'Comprehend DetectSentiment and DetectKeyPhrases, cached in DynamoDB' },
      { feature: 'Installable PWA shell', aws: 'S3 + API Gateway' },
    ],
  };
}

async function handleWifiGet() {
  const blocks = await loadWifiBlocks();
  const reports = await loadWifiReports();
  const escalations = await loadEscalations();
  return json(200, {
    blocks: blocks.sort((a, b) => a.blockId.localeCompare(b.blockId)),
    reports: reports
      .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
      .map((report) => ({ ...report, sample: Boolean(report.sample) || !report.ownerSub })),
    escalations,
  });
}

async function enforceWifiLimits(user, block, floor, status) {
  const rows = await store.query(`USER#${user.sub}`, 'WIFI#');
  const now = Date.now();
  const recent = rows.filter((row) => now - Date.parse(row.createdAt) < 10 * 60 * 1000);
  if (recent.length >= 5) fail('You can send 5 Wi-Fi reports every 10 minutes. Try again shortly.', 429);
  const duplicate = recent.find(
    (row) => row.block === block && Number(row.floor) === Number(floor) && row.status === status && now - Date.parse(row.createdAt) < 3 * 60 * 1000
  );
  if (duplicate) fail('That same Wi-Fi report was already saved a moment ago.', 409);
}

async function handleWifiReport(body, user) {
  const block = oneOf(body.block, BLOCKS.map((b) => b.id), 'block');
  const floor = cleanNumber(body.floor, { field: 'floor', min: 0, max: 20, integer: true });
  const status = oneOf(body.status, WIFI_STATUSES, 'status');
  const speedMbps = cleanNumber(body.speedMbps, { field: 'speedMbps', min: 0, max: 200 });
  const issueTag = body.issueTag
    ? oneOf(body.issueTag, ISSUE_TAGS, 'issueTag')
    : status === 'Fast'
      ? 'Other'
      : 'No connectivity';
  const note = cleanString(body.note || '', { field: 'note', required: false, max: 280 });
  await enforceWifiLimits(user, block, floor, status);

  const id = newId('wr');
  const createdAt = new Date().toISOString();
  const report = {
    pk: `WIFI#${block}`,
    sk: `REPORT#${id}`,
    entity: 'wifi-report',
    id,
    block,
    floor,
    status,
    speedMbps,
    issueTag,
    note,
    ownerSub: user.sub,
    ownerName: user.name,
    sample: false,
    createdAt,
    ttl: store.ttlFromNow(TTL.wifiReportHours),
  };
  await store.put(report);
  await recordUserItem(user.sub, `WIFI#${createdAt}#${id}`, {
    entity: 'my-wifi',
    id,
    block,
    floor,
    status,
    issueTag,
    note,
    createdAt,
    ttl: report.ttl,
  });
  const updated = await refreshWifiBlock(block);
  const escalation = await store.get(`WIFI#${block}`, 'ESCALATION');
  await pushActivity({
    module: 'wifi',
    title: `New Wi-Fi report · ${updated?.name || block}`,
    detail: `${status} · Floor ${floor} · ${speedMbps} Mbps`,
  });
  return json(201, { report, block: updated, escalation });
}

async function handleMessGet(query) {
  const messFilter = query.mess ? oneOf(query.mess, MESSES.map((m) => m.id), 'mess') : null;
  const mealFilter = query.meal ? oneOf(query.meal, MEALS, 'meal') : pulse.currentMeal();
  const messes = await loadMesses();
  const meals = await loadMeals();
  const reviews = await loadReviews(messFilter);
  const selected = meals
    .filter((meal) => meal.meal === mealFilter)
    .filter((meal) => !messFilter || meal.messId === messFilter)
    .map((meal) => ({
      ...meal,
      averageRating: ratingAverage(meal),
      wasteKgPrevented: pulse.wasteKg(meal.skipCount),
      wasteNote: 'Estimate at about 0.35 kg per skipped meal',
      dishVotes: meal.dishVotes || {},
      tagVotes: meal.tagVotes || {},
    }));

  return json(200, {
    meal: mealFilter,
    messes,
    meals: selected,
    reviews: reviews
      .filter((review) => review.meal === mealFilter)
      .filter((review) => !messFilter || review.messId === messFilter)
      .map((review) => ({ ...review, sample: Boolean(review.sample) || !review.ownerSub }))
      .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))),
  });
}

async function requireMeal(messId, meal) {
  const mess = MESSES.find((m) => m.id === messId);
  if (!mess) fail('Unknown mess', 404);
  const mealName = oneOf(meal, MEALS, 'meal');
  const item = await store.get(`MESS#${messId}`, `MEAL#${mealName}`);
  if (!item) fail('Meal not found', 404);
  return item;
}

async function handleMessRating(messId, body, user) {
  const meal = await requireMeal(messId, body.meal);
  const stars = cleanNumber(body.stars, { field: 'stars', min: 1, max: 5, integer: true });
  const tags = Array.isArray(body.tags) ? body.tags : [];
  const cleanTags = tags.map((tag) => oneOf(tag, REVIEW_TAGS, 'tags'));
  const comment = cleanString(body.comment || '', { field: 'comment', required: false, max: 280 });

  const flags = new Set(meal.flags || []);
  if (stars <= 2) flags.add('quality');
  if (cleanTags.includes('Cold') || cleanTags.includes('Skip')) flags.add('quality');
  if (cleanTags.includes('Refill Needed')) flags.add('hygiene');

  const updated = {
    ...meal,
    ratingSum: meal.ratingSum + stars,
    ratingCount: meal.ratingCount + 1,
    flags: [...flags],
  };
  if (updated.crowd === 'Low' && updated.ratingCount % 7 === 0) updated.crowd = 'Moderate';
  await store.put(updated);

  const id = newId('rv');
  const createdAt = new Date().toISOString();
  const review = {
    pk: `MESS#${messId}`,
    sk: `REVIEW#${id}`,
    entity: 'mess-review',
    id,
    messId,
    meal: meal.meal,
    stars,
    tags: cleanTags,
    comment,
    ownerSub: user.sub,
    ownerName: user.name,
    sample: false,
    createdAt,
  };
  await store.put(review);
  await recordUserItem(user.sub, `MESS#${createdAt}#${id}`, {
    entity: 'my-mess',
    id,
    messId,
    meal: meal.meal,
    stars,
    comment,
    createdAt,
  });
  await store.del('META', 'AI_BRIEF');
  await pushActivity({
    module: 'mess',
    title: `${stars}/5 rating saved`,
    detail: comment || `${meal.meal} review`,
  });

  return json(201, {
    meal: { ...updated, averageRating: ratingAverage(updated), wasteKgPrevented: pulse.wasteKg(updated.skipCount) },
    review,
  });
}

async function handleMessSkip(messId, body, user) {
  const meal = await requireMeal(messId, body.meal);
  const updated = {
    ...meal,
    skipCount: Number(meal.skipCount || 0) + 1,
  };
  if (updated.crowd === 'Peak' && updated.skipCount % 5 === 0) updated.crowd = 'Moderate';
  await store.put(updated);
  await recordUserItem(user.sub, `SKIP#${new Date().toISOString()}#${messId}`, {
    entity: 'my-skip',
    messId,
    meal: meal.meal,
    createdAt: new Date().toISOString(),
  });
  await pushActivity({
    module: 'mess',
    title: `Skip pledge at ${MESSES.find((m) => m.id === messId).name}`,
    detail: `${updated.meal} · about ${pulse.wasteKg(updated.skipCount)} kg estimated waste prevented`,
  });
  return json(200, {
    meal: {
      ...updated,
      averageRating: ratingAverage(updated),
      wasteKgPrevented: pulse.wasteKg(updated.skipCount),
      wasteNote: 'Estimate at about 0.35 kg per skipped meal',
    },
  });
}

async function handleMessVote(messId, body) {
  const meal = await requireMeal(messId, body.meal);
  const dish = body.dish ? cleanString(body.dish, { field: 'dish', max: 80 }) : '';
  const tag = body.tag ? oneOf(body.tag, REVIEW_TAGS, 'tag') : '';
  if (!dish && !tag) fail('dish or tag is required', 400);
  if (dish && !(meal.dishes || []).includes(dish)) fail('Unknown dish for this meal', 400);
  const dishVotes = { ...(meal.dishVotes || {}) };
  const tagVotes = { ...(meal.tagVotes || {}) };
  if (dish) dishVotes[dish] = Number(dishVotes[dish] || 0) + 1;
  if (tag) tagVotes[tag] = Number(tagVotes[tag] || 0) + 1;
  const updated = { ...meal, dishVotes, tagVotes };
  await store.put(updated);
  return json(200, {
    meal: {
      ...updated,
      averageRating: ratingAverage(updated),
      wasteKgPrevented: pulse.wasteKg(updated.skipCount),
    },
  });
}

async function handleLibraryGet() {
  const zones = await loadLibraryZones();
  return json(200, { zones });
}

async function activeCheckin(sub) {
  const pointer = await store.get(`USER#${sub}`, 'CHECKIN');
  if (!pointer) return null;
  const checkin = await store.get(`LIBRARY#${pointer.zoneId}`, `CHECKIN#${pointer.checkinId}`);
  if (!checkin) {
    await store.del(`USER#${sub}`, 'CHECKIN');
    return null;
  }
  return checkin;
}

async function handleLibraryCheckin(zoneId, user) {
  const zone = await store.get('LIBRARY', `ZONE#${zoneId}`);
  if (!zone) fail('Unknown library zone', 404);
  const current = await activeCheckin(user.sub);
  if (current) fail('You already have an active seat. Leave it before checking in again.', 409);
  const view = await zoneView(zone);
  if (view.openSeats <= 0) fail('No open seats in this zone', 409);
  const id = newId('ck');
  const createdAt = new Date().toISOString();
  const checkin = {
    pk: `LIBRARY#${zoneId}`,
    sk: `CHECKIN#${id}`,
    entity: 'library-checkin',
    id,
    zoneId,
    ownerSub: user.sub,
    ownerName: user.name,
    sample: false,
    createdAt,
    ttl: store.ttlFromNow(TTL.libraryCheckinHours),
  };
  await store.put(checkin);
  await recordOccupancySnapshot();
  await store.put({
    pk: `USER#${user.sub}`,
    sk: 'CHECKIN',
    entity: 'active-checkin',
    zoneId,
    checkinId: id,
    ttl: checkin.ttl,
  });
  await recordUserItem(user.sub, `LIB#${createdAt}#${id}`, {
    entity: 'my-checkin',
    id,
    zoneId,
    zoneName: zone.name,
    createdAt,
    ttl: checkin.ttl,
  });
  await pushActivity({
    module: 'library',
    title: `Checked in · ${zone.name}`,
    detail: 'Seat held for 2 hours',
  });
  const updated = await zoneView(zone);
  return json(201, {
    checkin: {
      ...checkin,
      remainingSec: Math.max(0, Number(checkin.ttl) - store.nowSec()),
      expiryLabel: pulse.expiryLabel(checkin.ttl),
    },
    zone: updated,
  });
}

async function handleLibraryLeave(zoneId, body, user) {
  const zone = await store.get('LIBRARY', `ZONE#${zoneId}`);
  if (!zone) fail('Unknown library zone', 404);
  const checkinId = cleanString(body.checkinId, { field: 'checkinId', max: 80 });
  const existing = await store.get(`LIBRARY#${zoneId}`, `CHECKIN#${checkinId}`);
  if (!existing) fail('Check-in not found or already expired', 404);
  if (existing.ownerSub && existing.ownerSub !== user.sub && !user.admin) {
    fail('Only the student who checked in can leave this seat', 403);
  }
  if (!existing.ownerSub && !user.admin) {
    fail('Sample check-ins stay in place. Check in to hold your own seat.', 403);
  }
  await store.del(`LIBRARY#${zoneId}`, `CHECKIN#${checkinId}`);
  await recordOccupancySnapshot();
  const pointer = await store.get(`USER#${user.sub}`, 'CHECKIN');
  if (pointer && pointer.checkinId === checkinId) await store.del(`USER#${user.sub}`, 'CHECKIN');
  const updated = await zoneView(zone);
  return json(200, { left: checkinId, zone: updated });
}

async function handleBoardGet(query) {
  const category = query.category ? oneOf(query.category, BOARD_CATEGORIES, 'category') : null;
  const posts = (await loadBoardPosts()).filter((post) => !category || post.category === category);
  return json(200, { posts });
}

function ttlForCategory(category) {
  if (category === 'lost-found') return store.ttlFromNow(TTL.lostFoundDays * 24);
  if (category === 'cab-split') return store.ttlFromNow(TTL.cabSplitHours);
  return store.ttlFromNow(TTL.studyPodHours);
}

function applyBoardFields(post, body, category) {
  post.category = category;
  post.title = cleanString(body.title, { field: 'title', max: 80 });
  post.details = cleanString(body.details, { field: 'details', max: 280 });
  post.location = cleanString(body.location || 'Campus', { field: 'location', max: 80 });
  if (category === 'cab-split') {
    post.destination = oneOf(body.destination, CAB_DESTINATIONS, 'destination');
    post.departure = cleanString(body.departure, { field: 'departure', max: 40 });
    post.openSeats = cleanNumber(body.openSeats, { field: 'openSeats', min: 1, max: 6, integer: true });
    post.fareSplit = cleanNumber(body.fareSplit, { field: 'fareSplit', min: 20, max: 5000 });
  }
  if (category === 'study-pod') {
    post.subject = cleanString(body.subject, { field: 'subject', max: 40 });
    post.zone = cleanString(body.zone, { field: 'zone', max: 80 });
    post.openSpots = cleanNumber(body.openSpots, { field: 'openSpots', min: 1, max: 8, integer: true });
  }
  return post;
}

async function findPost(postId) {
  const posts = await store.query('BOARD', 'POST#');
  return posts.find((row) => row.id === postId && !row.removed) || null;
}

async function handleBoardPost(body, user) {
  const category = oneOf(body.category, BOARD_CATEGORIES, 'category');
  const id = newId(category.slice(0, 3));
  const createdAt = new Date().toISOString();
  const post = applyBoardFields(
    {
      pk: 'BOARD',
      sk: `POST#${category}#${id}`,
      entity: 'board-post',
      id,
      claimed: false,
      joins: 0,
      ownerSub: user.sub,
      ownerName: user.name,
      sample: false,
      createdAt,
      updatedAt: createdAt,
      ttl: ttlForCategory(category),
    },
    body,
    category
  );
  await store.put(post);
  await recordUserItem(user.sub, `BOARD#${createdAt}#${id}`, {
    entity: 'my-board',
    id,
    category,
    title: post.title,
    createdAt,
    ttl: post.ttl,
  });
  await pushActivity({
    module: 'board',
    title: post.title,
    detail: `New ${category} post`,
  });
  return json(201, {
    post: {
      ...post,
      expiryLabel: pulse.expiryLabel(post.ttl),
      hoursLeft: pulse.hoursUntil(post.ttl),
    },
  });
}

async function handleBoardUpdate(postId, body, user) {
  const post = await findPost(postId);
  if (!post) fail('Post not found or expired', 404);
  if (post.ownerSub !== user.sub) fail('Only the author can edit this post', 403);
  const updated = applyBoardFields({ ...post, updatedAt: new Date().toISOString() }, { ...post, ...body }, post.category);
  await store.put(updated);
  return json(200, {
    post: {
      ...updated,
      expiryLabel: pulse.expiryLabel(updated.ttl),
      hoursLeft: pulse.hoursUntil(updated.ttl),
    },
  });
}

async function handleBoardDelete(postId, user) {
  const post = await findPost(postId);
  if (!post) fail('Post not found or expired', 404);
  if (post.ownerSub !== user.sub && !user.admin) fail('Only the author can delete this post', 403);
  await store.del('BOARD', post.sk);
  return json(200, { deleted: postId });
}

async function handleBoardJoin(postId, user) {
  const post = await findPost(postId);
  if (!post) fail('Post not found or expired', 404);
  const already = await store.get(`USER#${user.sub}`, `JOIN#${postId}`);
  if (already) fail('You already joined this post', 409);

  const updated = { ...post, joins: Number(post.joins || 0) + 1 };
  if (post.category === 'lost-found') {
    if (post.claimed) fail('This item is already claimed', 409);
    updated.claimed = true;
    updated.claimedBy = user.sub;
  } else if (post.category === 'cab-split') {
    if (Number(post.openSeats) <= 0) fail('No open seats left on this cab', 409);
    updated.openSeats = Number(post.openSeats) - 1;
  } else if (post.category === 'study-pod') {
    if (Number(post.openSpots) <= 0) fail('No open spots left in this pod', 409);
    updated.openSpots = Number(post.openSpots) - 1;
  }

  await store.put(updated);
  await store.put({
    pk: `USER#${user.sub}`,
    sk: `JOIN#${postId}`,
    entity: 'board-join',
    postId,
    createdAt: new Date().toISOString(),
    ttl: post.ttl,
  });
  if (post.ownerSub && post.ownerSub !== user.sub) {
    await notify(post.ownerSub, 'Someone joined your post', post.title);
  }
  return json(200, {
    post: {
      ...updated,
      expiryLabel: pulse.expiryLabel(updated.ttl),
      hoursLeft: pulse.hoursUntil(updated.ttl),
    },
  });
}

async function handleMe(user) {
  const profile = await ensureProfile(user);
  const checkin = await activeCheckin(user.sub);
  const joins = await store.query(`USER#${user.sub}`, 'JOIN#');
  const notifications = (await store.query(`USER#${user.sub}`, 'NOTIF#')).sort((a, b) =>
    String(b.createdAt).localeCompare(String(a.createdAt))
  );
  return json(200, {
    profile: {
      ...profile,
      admin: user.admin,
      initials: String(profile.name || 'S')
        .split(/\s+/)
        .slice(0, 2)
        .map((part) => part[0])
        .join('')
        .toUpperCase(),
    },
    checkin: checkin
      ? {
          ...checkin,
          remainingSec: Math.max(0, Number(checkin.ttl) - store.nowSec()),
        }
      : null,
    joins: joins.map((row) => row.postId),
    notifications,
    unread: notifications.filter((row) => !row.read).length,
  });
}

async function handleMeUpdate(body, user) {
  const profile = await ensureProfile(user);
  const name = cleanString(body.name || profile.name, { field: 'name', max: 80 });
  const hostel = body.hostel ? oneOf(body.hostel, HOSTELS, 'hostel') : profile.hostel;
  const year = body.year ? oneOf(String(body.year), YEARS, 'year') : profile.year;
  const updated = {
    ...profile,
    name,
    hostel,
    year,
    updatedAt: new Date().toISOString(),
  };
  await store.put(updated);
  return json(200, { profile: updated });
}

async function handleMyActivity(user) {
  const [wifi, mess, library, board, skips] = await Promise.all([
    store.query(`USER#${user.sub}`, 'WIFI#'),
    store.query(`USER#${user.sub}`, 'MESS#'),
    store.query(`USER#${user.sub}`, 'LIB#'),
    store.query(`USER#${user.sub}`, 'BOARD#'),
    store.query(`USER#${user.sub}`, 'SKIP#'),
  ]);
  const tickets = [];
  for (const block of BLOCKS) {
    const ticket = await store.get(`WIFI#${block.id}`, 'ESCALATION');
    if (ticket && (ticket.reporterSubs || []).includes(user.sub)) tickets.push(ticket);
  }
  return json(200, {
    wifi: wifi.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))),
    tickets,
    library: library.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))),
    mess: mess.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))),
    skips,
    board: board.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))),
  });
}

async function handleNotificationsRead(user) {
  const rows = await store.query(`USER#${user.sub}`, 'NOTIF#');
  for (const row of rows) {
    if (!row.read) await store.put({ ...row, read: true });
  }
  return json(200, { read: rows.length });
}

async function handleAdminOverview() {
  const escalations = await loadEscalations();
  const posts = await loadBoardPosts();
  return json(200, {
    escalations: escalations.sort((a, b) => String(b.updatedAt || b.createdAt).localeCompare(String(a.updatedAt || a.createdAt))),
    posts,
  });
}

async function handleAdminTicket(blockId, body) {
  const id = oneOf(blockId, BLOCKS.map((b) => b.id), 'block');
  const status = oneOf(body.status, TICKET_STATUSES, 'status');
  const ticket = await store.get(`WIFI#${id}`, 'ESCALATION');
  if (!ticket) fail('No escalation ticket for this block', 404);
  const updated = {
    ...ticket,
    status,
    updatedAt: new Date().toISOString(),
    resolvedAt: status === 'resolved' ? new Date().toISOString() : ticket.resolvedAt || null,
  };
  await store.put(updated);
  if (status === 'resolved') {
    for (const sub of ticket.reporterSubs || []) {
      await notify(sub, 'Your Wi-Fi ticket was resolved', `${ticket.blockName} is marked resolved by campus staff.`);
    }
  } else {
    for (const sub of ticket.reporterSubs || []) {
      await notify(sub, 'Your Wi-Fi ticket was updated', `${ticket.blockName} is now ${status.replace('_', ' ')}.`);
    }
  }
  await alerts.publishTicketUpdate(updated);
  return json(200, { ticket: updated });
}

async function handleBrief() {
  const [reviews, reports] = await Promise.all([loadReviews(), loadWifiReports()]);
  const brief = await aiBrief.buildBrief({ reviews, reports });
  return json(200, brief);
}

function configPayload() {
  const mode = auth.authMode();
  return {
    authMode: mode,
    region: process.env.AWS_REGION || 'ap-south-1',
    userPoolId: process.env.USER_POOL_ID || '',
    userPoolClientId: process.env.USER_POOL_CLIENT_ID || '',
    campus: 'VIT Vellore',
    hostels: HOSTELS,
    years: YEARS,
    destinations: CAB_DESTINATIONS,
    places: CAMPUS_PLACES,
    zones: ZONES.map((zone) => ({ id: zone.id, name: zone.name })),
    eventCategories: EVENT_CATEGORIES,
    demo: {
      student: { email: localAuth.DEMO_STUDENT.email, password: localAuth.DEMO_STUDENT.password },
      admin: { email: localAuth.DEMO_ADMIN.email, password: localAuth.DEMO_ADMIN.password },
    },
  };
}

async function handleLocalAuth(pathname, body) {
  if (auth.authMode() !== 'local') fail('Use Amazon Cognito for this deployment', 400);
  if (pathname === '/api/auth/signup') return json(201, await localAuth.signup(body));
  if (pathname === '/api/auth/confirm') return json(200, await localAuth.confirm(body));
  if (pathname === '/api/auth/login') return json(200, await localAuth.login(body));
  if (pathname === '/api/auth/refresh') return json(200, await localAuth.refresh(body));
  if (pathname === '/api/auth/forgot') return json(200, await localAuth.forgot(body));
  if (pathname === '/api/auth/reset') return json(200, await localAuth.resetPassword(body));
  fail('Route not found', 404);
}

async function recordOccupancySnapshot() {
  const zones = await loadLibraryZones();
  const occupied = zones.reduce((sum, zone) => sum + Number(zone.occupied || 0), 0);
  const capacity = zones.reduce((sum, zone) => sum + Number(zone.capacity || 0), 0);
  const createdAt = new Date().toISOString();
  await store.put({
    pk: 'ANALYTICS',
    sk: `OCC#${createdAt}`,
    entity: 'occupancy-snapshot',
    occupied,
    capacity,
    createdAt,
    ttl: store.ttlFromNow(14 * 24),
  });
}

async function loadEvents() {
  const rows = await store.query('EVENT', 'EVENT#');
  const now = Date.now();
  return rows
    .filter((row) => !row.removed && new Date(row.startsAt).getTime() + 2 * 3600000 >= now)
    .sort((a, b) => String(a.startsAt).localeCompare(String(b.startsAt)));
}

async function eventView(row, user) {
  const rsvps = await store.query(`EVENT#${row.id}`, 'RSVP#');
  return {
    ...row,
    rsvpCount: rsvps.length,
    interested: Boolean(user && rsvps.some((item) => item.sub === user.sub)),
  };
}

function eventIcs(row) {
  const stamp = new Date(row.startsAt);
  const end = new Date(stamp.getTime() + 2 * 3600000);
  const fmt = (date) => date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
  const escape = (value) => String(value || '').replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\\;');
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//CampusPulse//Events//EN',
    'BEGIN:VEVENT',
    `UID:${row.id}@campuspulse`,
    `DTSTAMP:${fmt(new Date())}`,
    `DTSTART:${fmt(stamp)}`,
    `DTEND:${fmt(end)}`,
    `SUMMARY:${escape(row.title)}`,
    `LOCATION:${escape(row.venue)}`,
    `DESCRIPTION:${escape(row.category)}`,
    'END:VEVENT',
    'END:VCALENDAR',
    '',
  ].join('\r\n');
}

async function handleEventsGet(query, user) {
  const category = query.category ? oneOf(query.category, EVENT_CATEGORIES, 'category') : null;
  const rows = (await loadEvents()).filter((row) => !category || row.category === category);
  const events = [];
  for (const row of rows) events.push(await eventView(row, user));
  return json(200, { events, categories: EVENT_CATEGORIES, places: CAMPUS_PLACES });
}

async function handleEventCreate(body, user) {
  const title = cleanString(body.title, { field: 'title', max: 120 });
  const venue = oneOf(body.venue, CAMPUS_PLACES, 'venue');
  const category = oneOf(body.category, EVENT_CATEGORIES, 'category');
  const startsAtRaw = cleanString(body.startsAt, { field: 'startsAt', max: 40 });
  const starts = new Date(startsAtRaw);
  if (Number.isNaN(starts.getTime())) fail('startsAt must be a valid date and time', 400);
  const link = cleanString(body.link || '', { field: 'link', required: false, max: 300 });
  if (link && !/^https?:\/\//i.test(link)) fail('Link must start with http:// or https://', 400);
  const id = newId('ev');
  const createdAt = new Date().toISOString();
  const ttl = Math.floor(starts.getTime() / 1000) + 2 * 3600;
  const event = {
    pk: 'EVENT',
    sk: `EVENT#${id}`,
    entity: 'event',
    id,
    title,
    venue,
    category,
    startsAt: starts.toISOString(),
    link,
    postedBy: user.sub,
    postedByName: user.name,
    createdAt,
    ttl,
  };
  await store.put(event);
  return json(201, { event });
}

async function handleEventRsvp(eventId, user) {
  const row = await store.get('EVENT', `EVENT#${eventId}`);
  if (!row || row.removed) fail('That notice is no longer posted', 404);
  if (new Date(row.startsAt).getTime() + 2 * 3600000 < Date.now()) fail('That notice has ended', 410);
  const existing = await store.get(`EVENT#${eventId}`, `RSVP#${user.sub}`);
  if (existing) {
    await store.del(`EVENT#${eventId}`, `RSVP#${user.sub}`);
    return json(200, { interested: false, event: await eventView(row, user) });
  }
  await store.put({
    pk: `EVENT#${eventId}`,
    sk: `RSVP#${user.sub}`,
    entity: 'event-rsvp',
    eventId,
    sub: user.sub,
    createdAt: new Date().toISOString(),
    ttl: row.ttl,
  });
  return json(200, { interested: true, event: await eventView(row, { sub: user.sub }) });
}

async function handleEventIcs(eventId) {
  const row = await store.get('EVENT', `EVENT#${eventId}`);
  if (!row || row.removed) fail('That notice is no longer posted', 404);
  return {
    statusCode: 200,
    headers: {
      'content-type': 'text/calendar; charset=utf-8',
      'content-disposition': `attachment; filename="campuspulse-${row.id}.ics"`,
      'access-control-allow-origin': '*',
      'cache-control': 'no-store',
    },
    body: eventIcs(row),
  };
}

async function handleAlertPreference(body, user) {
  const profile = await ensureProfile(user);
  const enabled = Boolean(body.enabled);
  if (!enabled) {
    await alerts.unsubscribeEmail(profile);
    const updated = { ...profile, emailAlerts: false, alertStatus: 'off', subscriptionArn: '', updatedAt: new Date().toISOString() };
    await store.put(updated);
    return json(200, { profile: updated });
  }
  if (!profile.email) fail('Add an email to this account before turning on alerts', 400);
  const subscription = await alerts.subscribeEmail({ ...profile, sub: user.sub });
  const updated = {
    ...profile,
    emailAlerts: true,
    alertStatus: subscription.alertStatus,
    subscriptionArn: subscription.subscriptionArn,
    updatedAt: new Date().toISOString(),
  };
  await store.put(updated);
  return json(200, {
    profile: updated,
    note: 'Confirm the subscription email from Amazon SNS before ticket emails can arrive.',
  });
}

async function handleAdminAnalytics() {
  const [reports, sampleReports, reviews, tickets, snapshots] = await Promise.all([
    loadWifiReports(),
    store.query('ANALYTICS', 'SAMPLE#WIFI#'),
    loadReviews(),
    loadEscalations(),
    store.query('ANALYTICS', 'OCC#'),
  ]);
  const liveReports = reports.filter((row) => row.ownerSub && !row.sample);
  return json(200, analytics.buildAnalytics({
    reports: liveReports.concat(sampleReports),
    reviews,
    tickets,
    snapshots,
  }));
}

async function handleEventArchive(eventId, admin) {
  const row = await store.get('EVENT', `EVENT#${eventId}`);
  if (!row || row.removed) fail('That notice is no longer posted', 404);
  const updated = {
    ...row,
    removed: true,
    removedAt: new Date().toISOString(),
    removedBy: admin.sub,
  };
  await store.put(updated);
  return json(200, { archived: true, id: row.id });
}

async function handleAdminAnalyticsCsv() {
  const payload = await handleAdminAnalytics();
  const data = JSON.parse(payload.body);
  return {
    statusCode: 200,
    headers: {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': 'attachment; filename="campuspulse-analytics.csv"',
      'access-control-allow-origin': '*',
      'cache-control': 'no-store',
    },
    body: analytics.analyticsCsv(data),
  };
}

function handleAdminHealth() {
  const region = process.env.AWS_REGION || 'ap-south-1';
  const dashboard = process.env.DASHBOARD_NAME || 'campuspulse';
  return json(200, {
    dashboardName: dashboard,
    dashboardUrl: `https://${region}.console.aws.amazon.com/cloudwatch/home?region=${region}#dashboards:name=${dashboard}`,
    alarms: ['campuspulse-lambda-errors', 'campuspulse-api-5xx'],
    budgetName: 'campuspulse-monthly',
    budgetUrl: 'https://console.aws.amazon.com/billing/home#/budgets',
  });
}

async function handleAdminEmailPreview() {
  const tickets = await loadEscalations();
  const ticket = tickets[0];
  if (!ticket) return json(200, { preview: null });
  return json(200, { preview: { ...alerts.ticketEmail(ticket), blockName: ticket.blockName, status: ticket.status || 'open' } });
}

async function handleApi(method, pathname, event) {
  const query = queryOf(event);
  const user = auth.identityFromEvent(event);

  if (method === 'GET' && pathname === '/api/health') {
    return json(200, {
      ok: true,
      service: 'campuspulse',
      store: store.isMemory() ? 'memory' : 'dynamodb',
      authMode: auth.authMode(),
      time: new Date().toISOString(),
    });
  }
  if (method === 'GET' && pathname === '/api/config') return json(200, configPayload());
  if (method === 'GET' && pathname === '/api/pulse') return json(200, await pulsePayload());
  if (method === 'GET' && pathname === '/api/activity') return json(200, { items: await loadActivity(20) });
  if (method === 'GET' && pathname === '/api/search') return handleSearch(query);
  if (method === 'GET' && pathname === '/api/architecture') return json(200, architecturePayload());
  if (method === 'GET' && pathname === '/api/brief') return handleBrief();
  if (method === 'GET' && pathname === '/api/wifi') return handleWifiGet();
  const wifiBlock = pathname.match(/^\/api\/wifi\/blocks\/([^/]+)$/);
  if (method === 'GET' && wifiBlock) return handleWifiBlock(decodeURIComponent(wifiBlock[1]));
  if (method === 'GET' && pathname === '/api/wifi/escalations') {
    return json(200, { escalations: await loadEscalations() });
  }
  if (method === 'GET' && pathname === '/api/mess') return handleMessGet(query);
  if (method === 'GET' && pathname === '/api/library') return handleLibraryGet();
  const libCheckinStatus = pathname.match(/^\/api\/library\/([^/]+)\/checkin\/([^/]+)$/);
  if (method === 'GET' && libCheckinStatus) {
    return handleCheckinStatus(decodeURIComponent(libCheckinStatus[1]), decodeURIComponent(libCheckinStatus[2]));
  }
  if (method === 'GET' && pathname === '/api/board') return handleBoardGet(query);
  if (method === 'GET' && pathname === '/api/events') return handleEventsGet(query, user);
  const eventIcsRoute = pathname.match(/^\/api\/events\/([^/]+)\/ics$/);
  if (method === 'GET' && eventIcsRoute) return handleEventIcs(decodeURIComponent(eventIcsRoute[1]));

  if (method === 'POST' && pathname.startsWith('/api/auth/')) {
    return handleLocalAuth(pathname, parseBody(event));
  }

  if (auth.isProtected(method, pathname) && !user) fail('Sign in to continue', 401);

  if (method === 'POST' && pathname === '/api/wifi/reports') {
    return handleWifiReport(parseBody(event), user);
  }
  const messRating = pathname.match(/^\/api\/mess\/([^/]+)\/ratings$/);
  if (method === 'POST' && messRating) {
    return handleMessRating(decodeURIComponent(messRating[1]), parseBody(event), user);
  }
  const messSkip = pathname.match(/^\/api\/mess\/([^/]+)\/skip$/);
  if (method === 'POST' && messSkip) {
    return handleMessSkip(decodeURIComponent(messSkip[1]), parseBody(event), user);
  }
  const messVote = pathname.match(/^\/api\/mess\/([^/]+)\/votes$/);
  if (method === 'POST' && messVote) {
    auth.requireUser(event);
    return handleMessVote(decodeURIComponent(messVote[1]), parseBody(event));
  }
  const libCheckin = pathname.match(/^\/api\/library\/([^/]+)\/checkin$/);
  if (method === 'POST' && libCheckin) {
    return handleLibraryCheckin(decodeURIComponent(libCheckin[1]), user);
  }
  const libLeave = pathname.match(/^\/api\/library\/([^/]+)\/leave$/);
  if (method === 'POST' && libLeave) {
    return handleLibraryLeave(decodeURIComponent(libLeave[1]), parseBody(event), user);
  }
  if (method === 'POST' && pathname === '/api/board') {
    return handleBoardPost(parseBody(event), user);
  }
  const boardUpdate = pathname.match(/^\/api\/board\/([^/]+)\/update$/);
  if (method === 'POST' && boardUpdate) {
    return handleBoardUpdate(decodeURIComponent(boardUpdate[1]), parseBody(event), user);
  }
  const boardDelete = pathname.match(/^\/api\/board\/([^/]+)\/delete$/);
  if (method === 'POST' && boardDelete) {
    return handleBoardDelete(decodeURIComponent(boardDelete[1]), user);
  }
  const boardJoin = pathname.match(/^\/api\/board\/([^/]+)\/join$/);
  if (method === 'POST' && boardJoin) {
    return handleBoardJoin(decodeURIComponent(boardJoin[1]), user);
  }

  if (method === 'GET' && pathname === '/api/me') return handleMe(user);
  if (method === 'POST' && pathname === '/api/me') return handleMeUpdate(parseBody(event), user);
  if (method === 'GET' && pathname === '/api/me/activity') return handleMyActivity(user);
  if (method === 'GET' && pathname === '/api/me/events') return handleEventsGet(query, user);
  if (method === 'POST' && pathname === '/api/me/notifications/read') return handleNotificationsRead(user);
  if (method === 'POST' && pathname === '/api/me/alerts') return handleAlertPreference(parseBody(event), user);
  const eventRsvp = pathname.match(/^\/api\/events\/([^/]+)\/rsvp$/);
  if (method === 'POST' && eventRsvp) return handleEventRsvp(decodeURIComponent(eventRsvp[1]), user);
  if (method === 'POST' && pathname === '/api/events') fail('Only campus staff can post official notices', 403);

  if (pathname.startsWith('/api/admin')) {
    const admin = auth.requireAdmin(event);
    if (method === 'GET' && pathname === '/api/admin') return handleAdminOverview();
    if (method === 'GET' && pathname === '/api/admin/analytics') return handleAdminAnalytics();
    if (method === 'GET' && pathname === '/api/admin/analytics.csv') return handleAdminAnalyticsCsv();
    if (method === 'GET' && pathname === '/api/admin/health') return handleAdminHealth();
    if (method === 'GET' && pathname === '/api/admin/email-preview') return handleAdminEmailPreview();
    if (method === 'POST' && pathname === '/api/admin/events') return handleEventCreate(parseBody(event), admin);
    const archiveEvent = pathname.match(/^\/api\/admin\/events\/([^/]+)\/archive$/);
    if (method === 'POST' && archiveEvent) return handleEventArchive(decodeURIComponent(archiveEvent[1]), admin);
    const ticket = pathname.match(/^\/api\/admin\/tickets\/([^/]+)$/);
    if (method === 'POST' && ticket) return handleAdminTicket(decodeURIComponent(ticket[1]), parseBody(event));
    const remove = pathname.match(/^\/api\/admin\/board\/([^/]+)\/remove$/);
    if (method === 'POST' && remove) return handleBoardDelete(decodeURIComponent(remove[1]), admin);
  }

  return json(404, { error: 'Route not found' });
}

function frontendDir() {
  return process.env.FRONTEND_DIR || path.join(__dirname, '../../frontend');
}

async function readS3Object(key) {
  const bucket = process.env.FRONTEND_BUCKET;
  const { S3Client, GetObjectCommand } = require('@aws-sdk/client-s3');
  const client = new S3Client({});
  const result = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
  const bytes = await result.Body.transformToByteArray();
  return Buffer.from(bytes);
}

async function serveStatic(pathname) {
  let relative = pathname === '/' ? '/index.html' : pathname;
  if (relative.includes('..')) return json(400, { error: 'Invalid path' });
  const ext = path.extname(relative) || '.html';
  const contentType = MIME[ext] || 'application/octet-stream';
  const key = relative.replace(/^\//, '');

  try {
    let buffer;
    if (process.env.FRONTEND_BUCKET) {
      buffer = await readS3Object(key);
    } else {
      const filePath = path.join(frontendDir(), key);
      buffer = fs.readFileSync(filePath);
    }
    const binary = ['.png', '.ico'].includes(ext);
    return {
      statusCode: 200,
      headers: {
        'content-type': contentType,
        'cache-control': ext === '.html' ? 'no-cache' : 'public, max-age=60',
      },
      body: binary ? buffer.toString('base64') : buffer.toString('utf8'),
      isBase64Encoded: binary,
    };
  } catch (err) {
    if (pathname !== '/' && !path.extname(pathname)) {
      return serveStatic('/');
    }
    return json(404, { error: 'Not found' });
  }
}

async function handler(event = {}) {
  try {
    const method = methodOf(event);
    const pathname = pathOf(event);

    if (method === 'OPTIONS') {
      return {
        statusCode: 204,
        headers: {
          'access-control-allow-origin': '*',
          'access-control-allow-headers': 'content-type,authorization',
          'access-control-allow-methods': 'GET,POST,OPTIONS',
        },
        body: '',
      };
    }

    if (pathname.startsWith('/api/')) {
      await store.ensureSeeded();
      return await handleApi(method, pathname, event);
    }

    if (method !== 'GET' && method !== 'HEAD') {
      return json(405, { error: 'Method not allowed' });
    }

    return await serveStatic(pathname);
  } catch (err) {
    const status = err.statusCode || 500;
    if (status >= 500) console.error(err);
    return json(status, { error: err.message || 'Internal error', code: err.code });
  }
}

module.exports = {
  handler,
  pulsePayload,
};
