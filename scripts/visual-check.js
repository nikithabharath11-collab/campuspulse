'use strict';

const { chromium } = require('playwright');

const BASE = process.env.CAMPUSPULSE_URL || 'http://localhost:3000';
const VIEWPORTS = [
  { name: '1280x720', width: 1280, height: 720 },
  { name: '1440x900', width: 1440, height: 900 },
  { name: '390x844', width: 390, height: 844 },
  { name: '360x740', width: 360, height: 740 },
];

function overlaps(a, b) {
  return a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
}

async function overflowingText(page) {
  return page.evaluate(() => {
    const bad = [];
    const nodes = [...document.querySelectorAll('body *')];
    for (const el of nodes) {
      if (el.closest('[hidden]')) continue;
      const style = getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') continue;
      if (el.children.length) continue;
      if (el.classList.contains('badge') || el.classList.contains('nav-badge')) continue;
      const text = (el.textContent || '').trim();
      if (!text) continue;
      const parent = el.parentElement;
      if (!parent || parent === document.body) continue;
      const box = el.getBoundingClientRect();
      const outer = parent.getBoundingClientRect();
      if (box.width < 1 || box.height < 1) continue;
      if (box.right > outer.right + 1.5 || box.left < outer.left - 1.5) {
        bad.push(`${text.slice(0, 40)} overflows ${parent.className || parent.tagName}`);
      }
    }
    return bad;
  });
}

async function overlappingTicks(page) {
  return page.evaluate(() => {
    const bad = [];
    for (const svg of document.querySelectorAll('svg.chart')) {
      const ticks = [...svg.querySelectorAll('text.tick')].filter((tick) => tick.getAttribute('visibility') !== 'hidden');
      const boxes = ticks.map((tick) => {
        const box = tick.getBoundingClientRect();
        return { text: tick.textContent, left: box.left, right: box.right, top: box.top, bottom: box.bottom };
      });
      for (let i = 0; i < boxes.length; i += 1) {
        for (let j = i + 1; j < boxes.length; j += 1) {
          const a = boxes[i];
          const b = boxes[j];
          if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) {
            bad.push(`${a.text} overlaps ${b.text}`);
          }
        }
      }
      const svgBox = svg.getBoundingClientRect();
      for (const box of boxes) {
        if (box.left < svgBox.left - 2 || box.right > svgBox.right + 2) {
          bad.push(`${box.text} sits outside its chart`);
        }
      }
    }
    return bad;
  });
}

async function checkViewport(browser, viewport) {
  const context = await browser.newContext({
    viewport: { width: viewport.width, height: viewport.height },
    isMobile: viewport.width < 900,
    hasTouch: viewport.width < 900,
  });
  const page = await context.newPage();
  await page.goto(`${BASE}/`);
  await page.waitForSelector('#demo-student-email');
  await page.waitForFunction(() => document.getElementById('demo-student-email').textContent.includes('@'));
  const judgesOverflow = await overflowingText(page);
  if (judgesOverflow.length) throw new Error(`${viewport.name} landing overflow: ${judgesOverflow.join('; ')}`);
  const email = await page.locator('#demo-student-email').evaluate((el) => {
    const box = el.getBoundingClientRect();
    const outer = el.closest('.demo-cred').getBoundingClientRect();
    return { text: el.textContent, right: box.right, outer: outer.right };
  });
  if (!email.text.includes('demo.student@campuspulse.app')) throw new Error(`${viewport.name} student email missing`);
  if (email.right > email.outer + 1) throw new Error(`${viewport.name} student email overflows the judges card`);

  await page.click('#demo-admin');
  await page.waitForSelector('#app-shell:not([hidden])');
  await page.waitForSelector('.gauge');
  const nav = viewport.width < 900 ? '#bottom-nav' : '#side-nav';
  const started = Date.now();
  await page.locator(`${nav} [data-tab="admin"]`).click();
  await page.waitForSelector('#view .skeleton, #view .admin-nav', { timeout: 300 });
  const shellMs = Date.now() - started;
  if (shellMs > 300) throw new Error(`${viewport.name} staff view stayed empty for ${shellMs}ms`);
  await page.waitForSelector('[data-ticket]');
  const staffOverflow = await overflowingText(page);
  if (staffOverflow.length) throw new Error(`${viewport.name} staff overflow: ${staffOverflow.join('; ')}`);

  await page.click('[data-admin-view="analytics"]');
  await page.waitForSelector('svg.chart');
  await page.waitForTimeout(100);
  const chartOverflow = await overflowingText(page);
  if (chartOverflow.length) throw new Error(`${viewport.name} analytics overflow: ${chartOverflow.join('; ')}`);
  const tickProblems = await overlappingTicks(page);
  if (tickProblems.length) throw new Error(`${viewport.name} chart labels: ${tickProblems.join('; ')}`);
  const meal = await page.locator('svg.chart text.tick', { hasText: 'breakfast' }).count();
  if (!meal) throw new Error(`${viewport.name} breakfast label was truncated or hidden`);
  console.log(`${viewport.name}: judges, staff shell, and chart labels ok`);
  await context.close();
}

(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || '/usr/local/bin/google-chrome',
    headless: true,
    args: ['--no-sandbox'],
  });
  try {
    for (const viewport of VIEWPORTS) await checkViewport(browser, viewport);
  } finally {
    await browser.close();
  }
})().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});
