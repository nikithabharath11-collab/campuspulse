'use strict';

const { handler } = require('../src/index');
const store = require('../src/store');
const localAuth = require('../src/local-auth');
const alerts = require('../src/alerts');

async function reset() {
  delete process.env.TABLE_NAME;
  delete process.env.FRONTEND_BUCKET;
  delete process.env.USER_POOL_ID;
  delete process.env.COMPREHEND_ENABLED;
  await store.resetForTests();
  await localAuth.ensureDemoUsers();
  alerts.resetOutbox();
  delete process.env.SNS_TOPIC_ARN;
}

async function tokenFor(kind = 'student') {
  const demo = kind === 'admin' ? localAuth.DEMO_ADMIN : localAuth.DEMO_STUDENT;
  const session = await localAuth.login({ email: demo.email, password: demo.password });
  return session.idToken;
}

async function api(method, path, body, query, options = {}) {
  const url = new URL(path, 'http://localhost');
  if (query) {
    for (const [key, value] of Object.entries(query)) url.searchParams.set(key, value);
  }
  const headers = { ...(options.headers || {}) };
  const needsAuth =
    options.auth !== null &&
    ((method === 'POST' && url.pathname.startsWith('/api/') && !url.pathname.startsWith('/api/auth/')) ||
      url.pathname === '/api/me' ||
      url.pathname.startsWith('/api/me/') ||
      url.pathname.startsWith('/api/admin'));
  if (needsAuth && !headers.authorization) {
    headers.authorization = `Bearer ${await tokenFor(options.auth || 'student')}`;
  }
  const event = {
    version: '2.0',
    rawPath: url.pathname,
    rawQueryString: url.searchParams.toString(),
    queryStringParameters: [...url.searchParams.keys()].length
      ? Object.fromEntries(url.searchParams.entries())
      : undefined,
    headers,
    requestContext: {
      stage: '$default',
      http: { method, path: url.pathname },
      ...(options.claims
        ? { authorizer: { jwt: { claims: options.claims } } }
        : {}),
    },
    body: body == null ? null : JSON.stringify(body),
    isBase64Encoded: false,
  };
  const result = await handler(event);
  let json = null;
  try {
    json = result.body ? JSON.parse(result.body) : null;
  } catch {
    json = result.body;
  }
  return { status: result.statusCode, json, headers: result.headers, raw: result };
}

module.exports = { reset, api, handler, store, tokenFor, localAuth };
