'use strict';

const http = require('http');
const { handler } = require('./backend/src/index');

const PORT = Number(process.env.PORT || 3000);

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function toEvent(req, body) {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const query = {};
  for (const [key, value] of url.searchParams.entries()) query[key] = value;
  return {
    version: '2.0',
    rawPath: url.pathname,
    rawQueryString: url.searchParams.toString(),
    queryStringParameters: Object.keys(query).length ? query : undefined,
    headers: req.headers,
    requestContext: {
      stage: '$default',
      http: {
        method: req.method,
        path: url.pathname,
      },
    },
    body: body || null,
    isBase64Encoded: false,
  };
}

const server = http.createServer(async (req, res) => {
  try {
    const body = req.method === 'GET' || req.method === 'HEAD' ? '' : await readBody(req);
    const result = await handler(toEvent(req, body));
    const headers = result.headers || {};
    res.writeHead(result.statusCode || 200, headers);
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    if (result.isBase64Encoded) {
      res.end(Buffer.from(result.body || '', 'base64'));
      return;
    }
    res.end(result.body || '');
  } catch (err) {
    console.error(err);
    res.writeHead(500, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: 'Local server error' }));
  }
});

server.listen(PORT, () => {
  const store = process.env.TABLE_NAME ? `DynamoDB table ${process.env.TABLE_NAME}` : 'in-memory seeded store';
  console.log(`CampusPulse local server running at http://localhost:${PORT}`);
  console.log(`Store: ${store}`);
});
