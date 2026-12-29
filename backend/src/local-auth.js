'use strict';

const crypto = require('crypto');
const store = require('./store');

const DEMO_STUDENT = {
  email: 'demo.student@campuspulse.app',
  password: 'CampusPulse#Demo1',
  name: 'Demo Student',
  hostel: 'MH-A Albert Einstein',
  year: '3',
  admin: false,
};

const DEMO_ADMIN = {
  email: 'demo.admin@campuspulse.app',
  password: 'CampusPulse#Admin1',
  name: 'Demo Staff',
  hostel: 'MH-C Rabindranath Tagore',
  year: '4',
  admin: true,
};

function secret() {
  return process.env.LOCAL_AUTH_SECRET || 'campuspulse-local-preview-secret';
}

function b64url(input) {
  return Buffer.from(input).toString('base64url');
}

function sign(payload) {
  const body = b64url(JSON.stringify(payload));
  const sig = crypto.createHmac('sha256', secret()).update(body).digest('base64url');
  return `${body}.${sig}`;
}

function verifyAccessToken(token) {
  const [body, sig] = String(token || '').split('.');
  if (!body || !sig) return null;
  const expected = crypto.createHmac('sha256', secret()).update(body).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (!payload.sub || payload.typ !== 'access' || payload.exp <= Math.floor(Date.now() / 1000)) return null;
    return {
      sub: payload.sub,
      email: payload.email || '',
      name: payload.name || 'Student',
      hostel: payload.hostel || '',
      year: payload.year || '',
      groups: payload.admin ? ['admins'] : [],
      admin: Boolean(payload.admin),
    };
  } catch {
    return null;
  }
}

function passwordHash(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(password, salt, 32).toString('hex');
  return `${salt}:${hash}`;
}

function passwordOk(password, stored) {
  const [salt, hash] = String(stored || '').split(':');
  if (!salt || !hash) return false;
  const next = crypto.scryptSync(password, salt, 32).toString('hex');
  const a = Buffer.from(hash, 'hex');
  const b = Buffer.from(next, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function code() {
  return String(crypto.randomInt(100000, 999999));
}

async function getUserByEmail(email) {
  return store.get('AUTH', `EMAIL#${email.toLowerCase()}`);
}

async function saveUser(user) {
  await store.put(user);
  await store.put({
    pk: 'AUTH',
    sk: `SUB#${user.sub}`,
    entity: 'auth-index',
    email: user.email,
    sub: user.sub,
  });
  return user;
}

function publicUser(user) {
  return {
    sub: user.sub,
    email: user.email,
    name: user.name,
    hostel: user.hostel,
    year: user.year,
    admin: Boolean(user.admin),
    confirmed: Boolean(user.confirmed),
  };
}

function issueSession(user) {
  const now = Math.floor(Date.now() / 1000);
  const accessToken = sign({
    typ: 'access',
    sub: user.sub,
    email: user.email,
    name: user.name,
    hostel: user.hostel,
    year: user.year,
    admin: Boolean(user.admin),
    iat: now,
    exp: now + 60 * 60,
  });
  const refreshToken = sign({
    typ: 'refresh',
    sub: user.sub,
    iat: now,
    exp: now + 30 * 24 * 60 * 60,
  });
  return {
    accessToken,
    idToken: accessToken,
    refreshToken,
    expiresIn: 3600,
    user: publicUser(user),
  };
}

async function ensureDemoUsers() {
  for (const demo of [DEMO_STUDENT, DEMO_ADMIN]) {
    const existing = await getUserByEmail(demo.email);
    if (existing) continue;
    await saveUser({
      pk: 'AUTH',
      sk: `EMAIL#${demo.email}`,
      entity: 'auth-user',
      sub: demo.admin ? 'local-admin' : 'local-student',
      email: demo.email,
      name: demo.name,
      hostel: demo.hostel,
      year: demo.year,
      admin: demo.admin,
      confirmed: true,
      passwordHash: passwordHash(demo.password),
      createdAt: new Date().toISOString(),
    });
  }
}

function assertPassword(password) {
  if (typeof password !== 'string' || password.length < 8) {
    const err = new Error('Password must be at least 8 characters');
    err.statusCode = 400;
    throw err;
  }
  if (!/[A-Z]/.test(password) || !/[a-z]/.test(password) || !/[0-9]/.test(password) || !/[^A-Za-z0-9]/.test(password)) {
    const err = new Error('Password needs upper and lower case letters, a number, and a symbol');
    err.statusCode = 400;
    throw err;
  }
}

async function signup(body) {
  const email = String(body.email || '').trim().toLowerCase();
  const name = String(body.name || '').trim();
  const hostel = String(body.hostel || '').trim();
  const year = String(body.year || '').trim();
  if (!email || !email.includes('@')) {
    const err = new Error('Enter a valid email');
    err.statusCode = 400;
    throw err;
  }
  if (name.length < 2) {
    const err = new Error('Enter your name');
    err.statusCode = 400;
    throw err;
  }
  assertPassword(body.password);
  if (await getUserByEmail(email)) {
    const err = new Error('An account with this email already exists');
    err.statusCode = 409;
    throw err;
  }
  const verifyCode = code();
  const user = await saveUser({
    pk: 'AUTH',
    sk: `EMAIL#${email}`,
    entity: 'auth-user',
    sub: `local-${crypto.randomBytes(6).toString('hex')}`,
    email,
    name,
    hostel,
    year,
    admin: false,
    confirmed: false,
    passwordHash: passwordHash(body.password),
    verifyCode,
    verifyExpires: Date.now() + 15 * 60 * 1000,
    createdAt: new Date().toISOString(),
  });
  return {
    email: user.email,
    needsConfirmation: true,
    previewCode: verifyCode,
    message: 'Enter the verification code to confirm this account.',
  };
}

async function confirm(body) {
  const email = String(body.email || '').trim().toLowerCase();
  const user = await getUserByEmail(email);
  if (!user) {
    const err = new Error('No account found for that email');
    err.statusCode = 404;
    throw err;
  }
  if (user.confirmed) return { confirmed: true };
  if (!user.verifyCode || user.verifyExpires < Date.now() || String(body.code || '').trim() !== user.verifyCode) {
    const err = new Error('That verification code is invalid or expired');
    err.statusCode = 400;
    throw err;
  }
  user.confirmed = true;
  delete user.verifyCode;
  delete user.verifyExpires;
  await saveUser(user);
  return { confirmed: true };
}

async function login(body) {
  const email = String(body.email || '').trim().toLowerCase();
  const user = await getUserByEmail(email);
  if (!user || !passwordOk(body.password || '', user.passwordHash)) {
    const err = new Error('Email or password is incorrect');
    err.statusCode = 401;
    throw err;
  }
  if (!user.confirmed) {
    const err = new Error('Confirm your email before signing in');
    err.statusCode = 403;
    err.code = 'UserNotConfirmedException';
    throw err;
  }
  return issueSession(user);
}

async function refresh(body) {
  const token = String(body.refreshToken || '');
  const [payloadBody, sig] = token.split('.');
  if (!payloadBody || !sig) {
    const err = new Error('Session expired. Sign in again.');
    err.statusCode = 401;
    throw err;
  }
  const expected = crypto.createHmac('sha256', secret()).update(payloadBody).digest('base64url');
  if (sig !== expected) {
    const err = new Error('Session expired. Sign in again.');
    err.statusCode = 401;
    throw err;
  }
  const payload = JSON.parse(Buffer.from(payloadBody, 'base64url').toString('utf8'));
  if (payload.typ !== 'refresh' || payload.exp <= Math.floor(Date.now() / 1000)) {
    const err = new Error('Session expired. Sign in again.');
    err.statusCode = 401;
    throw err;
  }
  const index = await store.get('AUTH', `SUB#${payload.sub}`);
  const user = index ? await getUserByEmail(index.email) : null;
  if (!user) {
    const err = new Error('Session expired. Sign in again.');
    err.statusCode = 401;
    throw err;
  }
  return issueSession(user);
}

async function forgot(body) {
  const email = String(body.email || '').trim().toLowerCase();
  const user = await getUserByEmail(email);
  if (!user) {
    return { message: 'If that account exists, a reset code was issued.' };
  }
  const resetCode = code();
  user.resetCode = resetCode;
  user.resetExpires = Date.now() + 15 * 60 * 1000;
  await saveUser(user);
  return {
    message: 'Enter the reset code and a new password.',
    previewCode: resetCode,
  };
}

async function resetPassword(body) {
  const email = String(body.email || '').trim().toLowerCase();
  const user = await getUserByEmail(email);
  if (!user || !user.resetCode || user.resetExpires < Date.now() || String(body.code || '').trim() !== user.resetCode) {
    const err = new Error('That reset code is invalid or expired');
    err.statusCode = 400;
    throw err;
  }
  assertPassword(body.password);
  user.passwordHash = passwordHash(body.password);
  delete user.resetCode;
  delete user.resetExpires;
  user.confirmed = true;
  await saveUser(user);
  return { reset: true };
}

module.exports = {
  DEMO_STUDENT,
  DEMO_ADMIN,
  verifyAccessToken,
  ensureDemoUsers,
  signup,
  confirm,
  login,
  refresh,
  forgot,
  resetPassword,
};
