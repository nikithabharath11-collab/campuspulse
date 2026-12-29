'use strict';

const { buildSeedItems, buildSampleExtras, SAMPLE_VERSION, istDay } = require('./seed-data');

const memory = new Map();
let seeded = false;
let docClient = null;
let dynamoLib = null;

function tableName() {
  return process.env.TABLE_NAME || '';
}

function isMemory() {
  return !tableName();
}

function memKey(pk, sk) {
  return `${pk}\0${sk}`;
}

function nowSec() {
  return Math.floor(Date.now() / 1000);
}

function isExpired(item) {
  return Boolean(item && item.ttl && Number(item.ttl) <= nowSec());
}

function clone(item) {
  return item ? JSON.parse(JSON.stringify(item)) : null;
}

function loadDynamo() {
  if (!dynamoLib) {
    const { DynamoDBClient } = require('@aws-sdk/client-dynamodb');
    const {
      DynamoDBDocumentClient,
      GetCommand,
      PutCommand,
      DeleteCommand,
      QueryCommand,
      ScanCommand,
    } = require('@aws-sdk/lib-dynamodb');
    dynamoLib = {
      DynamoDBClient,
      DynamoDBDocumentClient,
      GetCommand,
      PutCommand,
      DeleteCommand,
      QueryCommand,
      ScanCommand,
    };
  }
  if (!docClient) {
    const client = new dynamoLib.DynamoDBClient({});
    docClient = dynamoLib.DynamoDBDocumentClient.from(client, {
      marshallOptions: { removeUndefinedValues: true },
    });
  }
  return dynamoLib;
}

async function get(pk, sk) {
  if (isMemory()) {
    const item = memory.get(memKey(pk, sk));
    if (!item || isExpired(item)) {
      if (item) memory.delete(memKey(pk, sk));
      return null;
    }
    return clone(item);
  }

  const lib = loadDynamo();
  const result = await docClient.send(
    new lib.GetCommand({
      TableName: tableName(),
      Key: { pk, sk },
    })
  );
  const item = result.Item || null;
  if (isExpired(item)) return null;
  return item;
}

async function put(item, options = {}) {
  if (!item || !item.pk || !item.sk) {
    throw new Error('Item requires pk and sk');
  }

  if (isMemory()) {
    if (options.ifNotExists && memory.has(memKey(item.pk, item.sk))) {
      const err = new Error('Item already exists');
      err.code = 'ConditionalCheckFailedException';
      throw err;
    }
    memory.set(memKey(item.pk, item.sk), clone(item));
    return clone(item);
  }

  const lib = loadDynamo();
  const params = {
    TableName: tableName(),
    Item: item,
  };
  if (options.ifNotExists) {
    params.ConditionExpression = 'attribute_not_exists(pk) AND attribute_not_exists(sk)';
  }
  await docClient.send(new lib.PutCommand(params));
  return item;
}

async function del(pk, sk) {
  if (isMemory()) {
    memory.delete(memKey(pk, sk));
    return;
  }
  const lib = loadDynamo();
  await docClient.send(
    new lib.DeleteCommand({
      TableName: tableName(),
      Key: { pk, sk },
    })
  );
}

async function query(pk, skPrefix = '') {
  if (isMemory()) {
    const items = [];
    for (const item of memory.values()) {
      if (item.pk !== pk) continue;
      if (skPrefix && !String(item.sk).startsWith(skPrefix)) continue;
      if (isExpired(item)) {
        memory.delete(memKey(item.pk, item.sk));
        continue;
      }
      items.push(clone(item));
    }
    items.sort((a, b) => String(a.sk).localeCompare(String(b.sk)));
    return items;
  }

  const lib = loadDynamo();
  const items = [];
  let ExclusiveStartKey;
  do {
    const params = {
      TableName: tableName(),
      KeyConditionExpression: skPrefix ? 'pk = :pk AND begins_with(sk, :sk)' : 'pk = :pk',
      ExpressionAttributeValues: skPrefix ? { ':pk': pk, ':sk': skPrefix } : { ':pk': pk },
      ExclusiveStartKey,
    };
    const result = await docClient.send(new lib.QueryCommand(params));
    for (const item of result.Items || []) {
      if (!isExpired(item)) items.push(item);
    }
    ExclusiveStartKey = result.LastEvaluatedKey;
  } while (ExclusiveStartKey);
  return items;
}

async function scanAll() {
  if (isMemory()) {
    const items = [];
    for (const item of memory.values()) {
      if (isExpired(item)) {
        memory.delete(memKey(item.pk, item.sk));
        continue;
      }
      items.push(clone(item));
    }
    return items;
  }

  const lib = loadDynamo();
  const items = [];
  let ExclusiveStartKey;
  do {
    const result = await docClient.send(
      new lib.ScanCommand({
        TableName: tableName(),
        ExclusiveStartKey,
      })
    );
    for (const item of result.Items || []) {
      if (!isExpired(item)) items.push(item);
    }
    ExclusiveStartKey = result.LastEvaluatedKey;
  } while (ExclusiveStartKey);
  return items;
}

async function seedIfEmpty() {
  const marker = await get('META', 'SEED');
  if (marker) {
    seeded = true;
    return false;
  }

  const items = buildSeedItems();
  if (isMemory()) {
    for (const item of items) {
      memory.set(memKey(item.pk, item.sk), clone(item));
    }
    seeded = true;
    return true;
  }

  try {
    await put(
      {
        pk: 'META',
        sk: 'SEEDLOCK',
        entity: 'meta',
        createdAt: new Date().toISOString(),
        ttl: nowSec() + 60,
      },
      { ifNotExists: true }
    );
  } catch (err) {
    if (err.name === 'ConditionalCheckFailedException' || err.code === 'ConditionalCheckFailedException') {
      return false;
    }
    throw err;
  }

  const again = await get('META', 'SEED');
  if (again) {
    seeded = true;
    return false;
  }

  for (const item of items) {
    await put(item);
  }
  seeded = true;
  return true;
}

async function syncCatalog() {
  const { BLOCKS, MESSES, ZONES } = require('./campus');
  for (const block of BLOCKS) {
    const existing = await get('WIFI', `BLOCK#${block.id}`);
    if (!existing) continue;
    if (existing.name === block.name && existing.shortName === block.shortName) continue;
    await put({
      ...existing,
      name: block.name,
      shortName: block.shortName,
      wing: block.wing,
      sample: true,
    });
  }
  for (const mess of MESSES) {
    const existing = await get('MESS', `MESS#${mess.id}`);
    if (!existing) continue;
    if (existing.name === mess.name && existing.cuisine === mess.cuisine) continue;
    await put({ ...existing, name: mess.name, cuisine: mess.cuisine, sample: true });
  }
  for (const zone of ZONES) {
    const existing = await get('LIBRARY', `ZONE#${zone.id}`);
    if (!existing) continue;
    if (existing.name === zone.name && existing.floor === zone.floor) continue;
    await put({
      ...existing,
      name: zone.name,
      floor: zone.floor,
      ac: zone.ac,
      noise: zone.noise,
      outlets: zone.outlets,
      wifiHint: zone.wifiHint,
      sample: true,
    });
  }
  const ticket = await get('WIFI#C', 'ESCALATION');
  if (ticket && ticket.sample !== false && ticket.blockName !== 'MH-C Rabindranath Tagore') {
    await put({
      ...ticket,
      blockName: 'MH-C Rabindranath Tagore',
      status: ticket.status || 'open',
      sample: true,
      ticket: String(ticket.ticket || '').replace(/Men's Block C/g, 'MH-C Rabindranath Tagore'),
    });
  }
}

function eventStillUpcoming(item, nowMs = Date.now()) {
  return Boolean(item && !item.removed && Date.parse(item.startsAt) + 2 * 3600000 >= nowMs);
}

async function ensureSampleExtras() {
  const nowMs = Date.now();
  const today = istDay(nowMs);
  const marker = await get('META', 'SAMPLE_EXTRAS');
  const probe = await get('EVENT', 'EVENT#sample-ev-1');
  const probeEnded = Boolean(probe && !probe.removed && !eventStillUpcoming(probe, nowMs));
  if (marker && marker.version === SAMPLE_VERSION && marker.day === today && probe && !probeEnded) {
    return false;
  }

  const items = buildSampleExtras(nowMs);
  for (const item of items) {
    const existing = await get(item.pk, item.sk);
    if (!existing) {
      await put(item);
      continue;
    }
    if (!existing.sample) continue;
    if (item.entity === 'event') {
      if (existing.removed) continue;
      if (!eventStillUpcoming(existing, nowMs)) {
        await put({ ...item, removed: false });
      }
      continue;
    }
    if (item.entity === 'wifi-escalation') {
      await put({
        ...existing,
        blockName: item.blockName,
        sample: true,
        ticket: existing.ticket || item.ticket,
        ttl: item.ttl,
      });
    }
  }

  await put({
    pk: 'META',
    sk: 'SAMPLE_EXTRAS',
    entity: 'meta',
    version: SAMPLE_VERSION,
    day: today,
    updatedAt: new Date(nowMs).toISOString(),
  });
  return true;
}

async function ensureSeeded() {
  if (!(seeded && isMemory() && memory.size > 0)) {
    await seedIfEmpty();
  }
  await syncCatalog();
  await ensureSampleExtras();
  if (isMemory() || !process.env.USER_POOL_ID) {
    const localAuth = require('./local-auth');
    await localAuth.ensureDemoUsers();
  }
}

async function resetForTests() {
  memory.clear();
  seeded = false;
  if (isMemory()) {
    await seedIfEmpty();
    await ensureSampleExtras();
  }
}

function ttlFromNow(hours) {
  return nowSec() + Math.round(hours * 3600);
}

module.exports = {
  isMemory,
  get,
  put,
  del,
  query,
  scanAll,
  ensureSeeded,
  ensureSampleExtras,
  resetForTests,
  ttlFromNow,
  nowSec,
};
