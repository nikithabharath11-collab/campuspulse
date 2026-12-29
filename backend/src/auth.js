'use strict';

const crypto = require('crypto');
const localAuth = require('./local-auth');

function authMode() {
  return process.env.USER_POOL_ID ? 'cognito' : 'local';
}

function header(event, name) {
  const headers = event?.headers || {};
  const target = name.toLowerCase();
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === target) return value;
  }
  return '';
}

function bearerToken(event) {
  const raw = header(event, 'authorization');
  const match = String(raw || '').match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : '';
}

function groupsFromClaims(claims) {
  const raw = claims?.['cognito:groups'] ?? claims?.groups ?? [];
  if (Array.isArray(raw)) return raw.map(String).map((part) => part.trim()).filter(Boolean);
  if (typeof raw === 'string' && raw.trim()) {
    const text = raw.trim().replace(/^\[/, '').replace(/\]$/, '').trim();
    if (!text) return [];
    return text.split(/[,\s]+/).map((part) => part.trim()).filter(Boolean);
  }
  return [];
}

function identityFromClaims(claims) {
  if (!claims || typeof claims !== 'object') return null;
  const sub = claims.sub || claims['cognito:username'];
  if (!sub) return null;
  const groups = groupsFromClaims(claims);
  return {
    sub: String(sub),
    email: String(claims.email || ''),
    name: String(claims.name || claims.email || 'Student'),
    hostel: String(claims['custom:hostel'] || claims.hostel || ''),
    year: String(claims['custom:year'] || claims.year || ''),
    groups,
    admin: groups.includes('admins'),
  };
}

function identityFromEvent(event) {
  const claims = event?.requestContext?.authorizer?.jwt?.claims;
  if (claims && (claims.sub || claims['cognito:username'])) {
    return identityFromClaims(claims);
  }
  if (authMode() === 'local') {
    const token = bearerToken(event);
    if (!token) return null;
    return localAuth.verifyAccessToken(token);
  }
  return null;
}

function requireUser(event) {
  const user = identityFromEvent(event);
  if (!user) {
    const err = new Error('Sign in to continue');
    err.statusCode = 401;
    throw err;
  }
  return user;
}

function requireAdmin(event) {
  const user = requireUser(event);
  if (!user.admin) {
    const err = new Error('Campus staff access is required');
    err.statusCode = 403;
    throw err;
  }
  return user;
}

function isProtected(method, pathname) {
  if (method === 'POST' && pathname.startsWith('/api/') && !pathname.startsWith('/api/auth/')) return true;
  if (pathname === '/api/me' || pathname.startsWith('/api/me/')) return true;
  if (pathname === '/api/admin' || pathname.startsWith('/api/admin/')) return true;
  return false;
}

function hashToken(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

module.exports = {
  authMode,
  bearerToken,
  identityFromClaims,
  identityFromEvent,
  requireUser,
  requireAdmin,
  isProtected,
  groupsFromClaims,
  hashToken,
};
