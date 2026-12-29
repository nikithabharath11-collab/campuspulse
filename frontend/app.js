(() => {
  const TABS = [
    { id: 'pulse', label: 'Pulse', title: 'Live Campus Pulse' },
    { id: 'wifi', label: 'Wi-Fi', title: 'Hostel Wi-Fi Map' },
    { id: 'mess', label: 'Mess', title: 'Mess Pulse' },
    { id: 'library', label: 'Library', title: 'Library Seat Finder' },
    { id: 'board', label: 'Board', title: 'Campus Quick-Board' },
    { id: 'events', label: 'Events', title: 'Events and notices' },
    { id: 'profile', label: 'Me', title: 'My Profile' },
  ];

  const ICONS = {
    pulse: '<svg viewBox="0 0 24 24"><path d="M3 12h4l2-6 4 12 2-6h6"/></svg>',
    wifi: '<svg viewBox="0 0 24 24"><path d="M5 12.5a9 9 0 0 1 14 0"/><path d="M8 15.5a5 5 0 0 1 8 0"/><circle cx="12" cy="19" r="1"/></svg>',
    mess: '<svg viewBox="0 0 24 24"><path d="M4 11h16v2a6 6 0 0 1-6 6h-4a6 6 0 0 1-6-6v-2z"/><path d="M8 11V6M12 11V5M16 11V7"/></svg>',
    library: '<svg viewBox="0 0 24 24"><path d="M5 5h6v14H5zM13 5h6v14h-6z"/></svg>',
    board: '<svg viewBox="0 0 24 24"><path d="M5 6h14v12H5z"/><path d="M8 10h8M8 14h5"/></svg>',
    events: '<svg viewBox="0 0 24 24"><rect x="4" y="5" width="16" height="15" rx="1.5"/><path d="M8 3v4M16 3v4M4 10h16"/></svg>',
    profile: '<svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="3.2"/><path d="M5 19c1.6-3 4-4.5 7-4.5S17.4 16 19 19"/></svg>',
    admin: '<svg viewBox="0 0 24 24"><path d="M12 3 4 7v5c0 5 3.4 8.4 8 9 4.6-.6 8-4 8-9V7z"/></svg>',
  };

  const state = {
    config: null,
    me: null,
    tab: 'pulse',
    pulse: null,
    wifi: null,
    mess: null,
    library: null,
    board: null,
    brief: null,
    activity: null,
    admin: null,
    analytics: null,
    health: null,
    emailPreview: null,
    events: null,
    eventFilter: '',
    adminView: 'desk',
    architecture: null,
    scanStream: null,
    messFilter: '',
    mealFilter: '',
    boardFilter: '',
    boardQuery: '',
    highlight: null,
    latencyMs: null,
    latencyRunning: false,
    editingPost: null,
  };

  const view = document.getElementById('view');
  const title = document.getElementById('page-title');
  const toastEl = document.getElementById('toast');
  const searchInput = document.getElementById('global-search');
  const authScreen = document.getElementById('auth-screen');
  const appShell = document.getElementById('app-shell');
  const bottomNav = document.getElementById('bottom-nav');

  function escapeHtml(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function toast(message) {
    toastEl.hidden = false;
    toastEl.textContent = message;
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => {
      toastEl.hidden = true;
    }, 2800);
  }

  function showError(id, message) {
    const el = document.getElementById(id);
    if (!el) return;
    el.hidden = !message;
    el.textContent = message || '';
  }

  function timeAgo(iso) {
    const delta = Math.max(0, Date.now() - Date.parse(iso || Date.now()));
    const mins = Math.round(delta / 60000);
    if (mins < 1) return 'just now';
    if (mins < 60) return `${mins} min ago`;
    const hours = Math.round(mins / 60);
    if (hours < 24) return `${hours} hr ago`;
    return `${Math.round(hours / 24)} d ago`;
  }

  function formatIst(iso) {
    if (!iso) return '';
    return new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date(iso));
  }

  function formatCountdown(sec) {
    const s = Math.max(0, Number(sec) || 0);
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const r = s % 60;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
  }

  function sampleBadge(item) {
    return item?.sample ? '<span class="sample-chip">Sample data</span>' : '<span class="live-chip">Student post</span>';
  }

  async function api(path, options = {}, retried = false) {
    const session = CampusAuth.readSession();
    const headers = { 'content-type': 'application/json', ...(options.headers || {}) };
    if (session?.idToken && !headers.authorization) headers.authorization = `Bearer ${session.idToken}`;
    let response;
    try {
      response = await fetch(path, { ...options, headers });
    } catch {
      throw new Error('Network unavailable. Check your connection and try again.');
    }
    const data = await response.json().catch(() => ({}));
    if (response.status === 401 && session && !retried && !path.startsWith('/api/auth/')) {
      try {
        await CampusAuth.refresh(state.config);
        return api(path, options, true);
      } catch {
        CampusAuth.logout();
        showAuth('login');
        throw new Error('Your session expired. Sign in again.');
      }
    }
    if (!response.ok) throw new Error(data.error || `Request failed (${response.status})`);
    return data;
  }

  function sparkline(points, key = 'score') {
    const values = (points || []).map((p) => Number(p[key] || 0));
    if (values.length < 2) return '<p class="muted">Trend appears after more live readings.</p>';
    const max = Math.max(...values);
    const min = Math.min(...values);
    const span = Math.max(8, max - min);
    const mid = (max + min) / 2;
    const d = values
      .map((value, i) => {
        const x = (i / (values.length - 1)) * 160;
        const y = 28 - ((value - mid) / span) * 22;
        return `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`;
      })
      .join(' ');
    return `<svg class="spark" viewBox="0 0 160 56" aria-hidden="true"><path d="${d}" fill="none" stroke="#C85A32" stroke-width="2.4"/></svg>`;
  }

  function gauge(score) {
    const r = 68;
    const c = 2 * Math.PI * r;
    const pct = Math.max(0, Math.min(100, Number(score) || 0));
    const offset = c * (1 - pct / 100);
    return `
      <svg class="gauge" viewBox="0 0 180 180" role="img" aria-label="Campus Pulse score ${pct}">
        <circle cx="90" cy="90" r="${r}" fill="none" stroke="#E6E0D6" stroke-width="10"/>
        <circle cx="90" cy="90" r="${r}" fill="none" stroke="#C85A32" stroke-width="10"
          stroke-linecap="round" stroke-dasharray="${c}" stroke-dashoffset="${offset}"
          transform="rotate(-90 90 90)"/>
        <text class="gauge-score" x="90" y="98" text-anchor="middle">${pct}</text>
      </svg>`;
  }

  function ring(occupied, capacity) {
    const pct = capacity ? Math.round((occupied / capacity) * 100) : 0;
    const r = 34;
    const c = 2 * Math.PI * r;
    const color = pct > 85 ? '#B91C1C' : pct > 60 ? '#C27803' : '#1F7A5A';
    return `
      <svg class="ring" viewBox="0 0 100 100" aria-hidden="true">
        <circle cx="50" cy="50" r="${r}" fill="none" stroke="#E6E0D6" stroke-width="5"/>
        <circle cx="50" cy="50" r="${r}" fill="none" stroke="${color}" stroke-width="5"
          stroke-dasharray="${c}" stroke-dashoffset="${c * (1 - pct / 100)}" transform="rotate(-90 50 50)"/>
        <text x="50" y="50" text-anchor="middle" dominant-baseline="central">${pct}%</text>
      </svg>`;
  }

  function navItems() {
    const items = [...TABS];
    if (state.me?.profile?.admin) items.push({ id: 'admin', label: 'Staff', title: 'Staff dashboard' });
    return items;
  }

  function navMarkup() {
    const counts = state.pulse?.alertCounts || {};
    return navItems()
      .map((tab) => {
        const badge = counts[tab.id] ? `<span class="nav-badge">${counts[tab.id]}</span>` : '';
        return `
        <button class="nav-btn ${state.tab === tab.id ? 'active' : ''}" data-tab="${tab.id}" type="button">
          ${ICONS[tab.id]}
          <span>${tab.label}</span>
          ${badge}
        </button>`;
      })
      .join('');
  }

  function renderChrome() {
    document.getElementById('side-nav').innerHTML = navMarkup();
    bottomNav.innerHTML = navMarkup();
    const current = navItems().find((tab) => tab.id === state.tab);
    title.textContent = current ? current.title : 'CampusPulse';
    const score = state.pulse?.score;
    document.getElementById('pulse-mini-score').textContent = score == null ? '—' : score;
    const unread = state.me?.unread || 0;
    const alerts = state.pulse?.alertCounts?.total || 0;
    const total = unread + alerts;
    const badge = document.getElementById('alert-badge');
    badge.hidden = !total;
    badge.textContent = String(total);
    renderCheckinBanner();
  }

  function renderCheckinBanner() {
    const banner = document.getElementById('checkin-banner');
    const checkin = state.me?.checkin;
    if (!checkin) {
      banner.hidden = true;
      banner.innerHTML = '';
      return;
    }
    const zone = state.library?.zones?.find((z) => z.zoneId === checkin.zoneId);
    const remaining = Math.max(0, Number(checkin.ttl) - Math.floor(Date.now() / 1000));
    banner.hidden = false;
    banner.innerHTML = `
      <div>
        <p class="eyebrow">You're checked in</p>
        <strong>${escapeHtml(zone ? zone.name : checkin.zoneId)}</strong>
        <div class="muted">This seat is held for 2 hours.</div>
      </div>
      <div class="countdown" id="checkin-countdown">${formatCountdown(remaining)}</div>
      <button class="amber-btn" data-leave="${escapeHtml(checkin.zoneId)}" type="button">Leave seat</button>
    `;
  }

  function renderPulse() {
    const pulse = state.pulse;
    if (!pulse) {
      view.innerHTML = '<div class="skeleton" aria-hidden="true"></div>';
      return;
    }
    const b = pulse.breakdown;
    const brief = state.brief;
    view.innerHTML = `
      <section class="hero">
        <article class="card">
          <p class="eyebrow">Campus Pulse Score</p>
          <div class="gauge-wrap">
            ${gauge(pulse.score)}
            <div>
              <p class="muted">0–100 from Wi-Fi health, mess satisfaction, and library availability stored for this campus.</p>
              <div class="bars">
                <div class="bar-row"><span>Wi-Fi</span><div class="bar"><span style="width:${b.wifi}%"></span></div><span class="mono">${b.wifi}</span></div>
                <div class="bar-row"><span>Mess</span><div class="bar"><span style="width:${b.mess}%"></span></div><span class="mono">${b.mess}</span></div>
                <div class="bar-row"><span>Library</span><div class="bar"><span style="width:${b.library}%"></span></div><span class="mono">${b.library}</span></div>
              </div>
              ${sparkline(pulse.trend)}
            </div>
          </div>
        </article>
        <article class="card best-move">
          <p class="eyebrow">Best move right now</p>
          <h3>${escapeHtml(pulse.bestMove.title)}</h3>
          <p>${escapeHtml(pulse.bestMove.reason)}</p>
          <div class="actions">
            <button class="primary-btn" data-goto="${escapeHtml(pulse.bestMove.module)}" data-target="${escapeHtml(pulse.bestMove.target || '')}" type="button">${escapeHtml(pulse.bestMove.action)}</button>
          </div>
        </article>
      </section>
      <section class="card" id="ai-brief">
        <p class="eyebrow">AI Campus Brief</p>
        <h3>${brief ? escapeHtml(brief.sourceLabel) : 'Loading brief…'}</h3>
        <p>${brief ? escapeHtml(brief.summary) : ''}</p>
        ${
          brief
            ? `<div class="tag-row">${(brief.themes || []).map((theme) => `<span class="tag">${escapeHtml(theme.label)} · ${theme.count}</span>`).join('')}</div>
               <div class="activity">${(brief.meals || [])
                 .map((meal) => `<div class="activity-row"><span class="chip">${escapeHtml(meal.meal)}</span><div><strong>${escapeHtml(meal.sentiment)}</strong><div class="muted">${meal.comments} stored comments</div></div></div>`)
                 .join('')}</div>
               <p class="muted">Generated ${escapeHtml(formatIst(brief.generatedAt))} IST from ${brief.sampleCount} stored comments and notes.</p>`
            : ''
        }
      </section>
      <section class="hero">
        <article class="card">
          <p class="eyebrow">Wi-Fi now</p>
          <h3>${pulse.snapshots.wifi.fast} fast · ${pulse.snapshots.wifi.slow} slow · ${pulse.snapshots.wifi.outage} outage</h3>
          ${sparkline(pulse.trend, 'wifi')}
        </article>
        <article class="card">
          <p class="eyebrow">Library seats open</p>
          <h3 class="metric">${pulse.snapshots.library.openSeats}</h3>
          ${sparkline(pulse.trend, 'library')}
        </article>
      </section>
      <section class="card">
        <p class="eyebrow">Campus activity</p>
        <h3>Reports, check-ins, and posts</h3>
        <div class="activity">
          ${(pulse.activity || []).length
            ? pulse.activity
                .map(
                  (item) => `
              <div class="activity-row">
                <span class="chip">${escapeHtml(item.module)}</span>
                <div>
                  <strong>${escapeHtml(item.title)}</strong>
                  <div class="muted">${escapeHtml(item.detail || '')}</div>
                  ${sampleBadge(item)}
                </div>
                <span class="mono muted" title="${escapeHtml(formatIst(item.createdAt))} IST">${escapeHtml(timeAgo(item.createdAt))}</span>
              </div>`
                )
                .join('')
            : '<p class="empty">No campus activity yet.</p>'}
        </div>
      </section>
    `;
  }

  function wingBlocks(wing) {
    return (state.wifi?.blocks || []).filter((block) => block.wing === wing);
  }

  function renderWifi() {
    const data = state.wifi;
    if (!data) {
      view.innerHTML = '<div class="skeleton"></div>';
      return;
    }
    const tickets = data.escalations || [];
    view.innerHTML = `
      <section class="card">
        <div class="gauge-wrap" style="grid-template-columns: 1fr auto;">
          <div>
            <p class="eyebrow">Latency check</p>
            <h3>${state.latencyMs == null ? 'Measure round-trip to CampusPulse' : `${state.latencyMs} ms to the campus API`}</h3>
          </div>
          <div class="actions">
            <button class="ghost-btn" id="latency-btn" type="button">Run ping check</button>
            <button class="primary-btn" id="open-report" type="button">Report Wi-Fi</button>
          </div>
        </div>
      </section>
      <section class="campus-map">
        <article class="wing">
          <p class="eyebrow">Men's Hostel</p>
          <h3>MH-A to MH-D</h3>
          <div class="block-grid">${wingBlocks('mens').map(blockTile).join('')}</div>
        </article>
        <article class="wing">
          <p class="eyebrow">Ladies' Hostel</p>
          <h3>LH-A to LH-D</h3>
          <div class="block-grid">${wingBlocks('ladies').map(blockTile).join('')}</div>
        </article>
      </section>
      <section class="card ticket-card">
        <p class="eyebrow">IT service desk</p>
        <h3>Auto-escalation tickets</h3>
        <p class="muted">A ticket opens when 3 or more outage reports land in the same block within 2 hours.</p>
        ${
          tickets.length
            ? tickets
                .map(
                  (ticket) => `
              <div class="activity-row" style="grid-template-columns: 1fr;">
                <strong>${escapeHtml(ticket.blockName)} · ${ticket.reportCount} reports · ${escapeHtml(ticket.status || 'open')}</strong>
                ${sampleBadge(ticket)}
                <pre class="ticket">${escapeHtml(ticket.ticket)}</pre>
                <button class="ghost-btn" data-copy="${escapeHtml(ticket.ticket)}" type="button">Copy ticket</button>
              </div>`
                )
                .join('')
            : '<p class="empty">No escalation threshold crossed yet.</p>'
        }
      </section>
    `;
  }

  function blockTile(block) {
    return `
      <button class="block-tile ${escapeHtml(block.status)} ${state.highlight === block.blockId ? 'active' : ''}" data-inspect="${block.blockId}" type="button">
        <p class="eyebrow">${escapeHtml(block.shortName || block.blockId)}</p>
        <strong>${escapeHtml(block.name)}</strong>
        <div class="status-${block.status.toLowerCase()}">${escapeHtml(block.status)} · <span class="mono">${escapeHtml(block.speedMbps)} Mbps</span></div>
        <div class="muted">${block.issueCount} recent issue${block.issueCount === 1 ? '' : 's'}</div>
      </button>`;
  }

  function fillReportForm() {
    const blocks = state.wifi?.blocks || [];
    document.getElementById('wifi-form').innerHTML = `
      <label>Block
        <select name="block">${blocks.map((b) => `<option value="${b.blockId}">${escapeHtml(b.name)}</option>`).join('')}</select>
      </label>
      <label>Floor <input name="floor" type="number" min="0" max="20" value="1" required /></label>
      <label>Status
        <select name="status"><option>Fast</option><option>Slow</option><option selected>Outage</option></select>
      </label>
      <label>Speed (Mbps) <input name="speedMbps" type="number" min="0" max="200" value="0" required /></label>
      <label>Issue tag
        <select name="issueTag">
          <option>No connectivity</option><option>High latency</option><option>Weak signal</option>
          <option>Evening congestion</option><option>Drops on video calls</option><option>Hostel LAN down</option><option>Other</option>
        </select>
      </label>
      <label>Note <input name="note" maxlength="280" /></label>
      <p class="form-error" id="wifi-error" hidden></p>
      <button class="primary-btn" type="submit">Submit report</button>
    `;
  }

  function renderMess() {
    const data = state.mess;
    if (!data) {
      view.innerHTML = '<div class="skeleton"></div>';
      return;
    }
    const meals = ['breakfast', 'lunch', 'snacks', 'dinner'];
    const pledges = data.meals.reduce((sum, meal) => sum + Number(meal.skipCount || 0), 0);
    const kg = Math.round(pledges * 0.35 * 100) / 100;
    view.innerHTML = `
      <section class="card">
        <div class="filter-row">
          <button class="filter-btn ${!state.messFilter ? 'active' : ''}" data-mess="" type="button">All messes</button>
          ${data.messes.map((mess) => `<button class="filter-btn ${state.messFilter === mess.messId ? 'active' : ''}" data-mess="${mess.messId}" type="button">${escapeHtml(mess.name)}</button>`).join('')}
        </div>
        <div class="filter-row" style="margin-top:10px">
          ${meals.map((meal) => `<button class="filter-btn ${data.meal === meal ? 'active' : ''}" data-meal="${meal}" type="button">${meal}</button>`).join('')}
        </div>
        <p class="muted">Meal ratings and skip counts include labelled sample baseline rows plus live student entries.</p>
      </section>
      <section class="card impact-card">
        <div>
          <p class="eyebrow">Skip pledges</p>
          <p class="impact-num metric">${pledges}</p>
          <p class="muted">stored pledges for ${escapeHtml(data.meal)}</p>
        </div>
        <div>
          <p class="eyebrow">Estimated food saved</p>
          <p class="impact-num metric">${kg.toFixed(2)} kg</p>
          <p class="muted">Estimate at about 0.35 kg per skipped meal</p>
        </div>
      </section>
      <section class="mess-grid">
        ${data.meals
          .map((meal) => {
            const mess = data.messes.find((row) => row.messId === meal.messId);
            const reviews = data.reviews.filter((review) => review.messId === meal.messId);
            return `
              <article class="card ${state.highlight === meal.messId ? 'best-move' : ''}">
                <p class="eyebrow">${escapeHtml(mess ? mess.cuisine : '')}</p>
                <h3>${escapeHtml(mess ? mess.name : meal.messId)}</h3>
                <div class="crowd ${escapeHtml(meal.crowd)}"><span></span></div>
                <p>${escapeHtml(meal.crowd)} crowd · ${Number(meal.averageRating || 0).toFixed(1)} / 5 from ${meal.ratingCount} ratings</p>
                <div class="form-grid">
                  ${(meal.dishes || [])
                    .map(
                      (dish) => `
                    <button class="dish-pill" data-vote-dish="${escapeHtml(dish)}" data-mess="${meal.messId}" type="button">
                      <span>${escapeHtml(dish)}</span>
                      <span class="mono">${Number((meal.dishVotes || {})[dish] || 0)} upvotes</span>
                    </button>`
                    )
                    .join('')}
                </div>
                <div class="actions">
                  <button class="sage-btn" data-skip="${meal.messId}" type="button">I'm skipping this meal</button>
                </div>
                <form class="form-grid rating-form" data-mess="${meal.messId}" style="margin-top:12px">
                  <label>Rate this meal
                    <select name="stars"><option>5</option><option selected>4</option><option>3</option><option>2</option><option>1</option></select>
                  </label>
                  <label>Review <input name="comment" maxlength="280" /></label>
                  <p class="form-error" hidden></p>
                  <button class="primary-btn" type="submit">Submit rating</button>
                </form>
                ${
                  reviews.length
                    ? reviews
                        .map(
                          (review) => `
                    <div class="activity-row" style="grid-template-columns: 1fr;">
                      <strong>${review.stars}/5 · ${escapeHtml(review.ownerName || 'Sample')}</strong>
                      <div class="muted">${escapeHtml(review.comment || 'No comment')}</div>
                      ${sampleBadge(review)}
                      <span class="muted">${escapeHtml(timeAgo(review.createdAt))}</span>
                    </div>`
                        )
                        .join('')
                    : '<p class="empty">No reviews for this meal yet.</p>'
                }
              </article>`;
          })
          .join('')}
      </section>
    `;
  }

  function checkinUrl(zoneId) {
    return `${location.origin}/checkin/${encodeURIComponent(zoneId)}`;
  }

  function qrMarkup(text) {
    if (typeof qrcode !== 'function') return '';
    const qr = qrcode(0, 'M');
    qr.addData(text);
    qr.make();
    return qr.createSvgTag(4, 1);
  }

  function istLocalToIso(local) {
    const value = String(local || '').trim();
    const withSeconds = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value) ? `${value}:00` : value;
    const date = new Date(`${withSeconds}+05:30`);
    if (Number.isNaN(date.getTime())) throw new Error('Enter a valid date and time');
    return date.toISOString();
  }

  function niceMax(value) {
    const raw = Math.max(1, Number(value) || 1);
    if (raw <= 4) return 4;
    const pow = 10 ** Math.floor(Math.log10(raw));
    return Math.ceil(raw / pow) * pow;
  }

  function chartShell({ yMax, yLabel, xLabel, legend, legendColor, body, xTicks }) {
    const width = 360;
    const height = 250;
    const left = 58;
    const right = 16;
    const top = 16;
    const bottom = 72;
    const plotW = width - left - right;
    const plotH = height - top - bottom;
    const ticks = [0, Math.round(yMax / 2), yMax];
    const grid = ticks.map((tick) => {
      const y = top + plotH - (tick / yMax) * plotH;
      return `<line class="grid" x1="${left}" y1="${y}" x2="${left + plotW}" y2="${y}"></line>
        <text x="${left - 6}" y="${y + 3}" text-anchor="end">${tick}</text>`;
    }).join('');
    const labels = xTicks.map((tick) => `<text class="tick" x="${tick.x}" y="${top + plotH + 16}" text-anchor="middle">${escapeHtml(tick.label)}</text>`).join('');
    return `<div class="chart-wrap">
      <svg class="chart" viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeHtml(yLabel)} by ${escapeHtml(xLabel)}">
        ${grid}
        <line class="axis" x1="${left}" y1="${top}" x2="${left}" y2="${top + plotH}"></line>
        <line class="axis" x1="${left}" y1="${top + plotH}" x2="${left + plotW}" y2="${top + plotH}"></line>
        ${body({ left, top, plotW, plotH, yMax })}
        ${labels}
        <text class="axis-title" x="${left + plotW / 2}" y="${height - 8}" text-anchor="middle">${escapeHtml(xLabel)}</text>
        <text class="axis-title" transform="translate(16 ${top + plotH / 2}) rotate(-90)" text-anchor="middle">${escapeHtml(yLabel)}</text>
      </svg>
      <p class="chart-legend"><span><i style="background:${legendColor}"></i>${escapeHtml(legend)}</span></p>
      <div class="chart-tip" hidden></div>
    </div>`;
  }

  function barChart(rows, labelKey, valueKey, options = {}) {
    if (!rows.length || rows.every((row) => !Number(row[valueKey]))) {
      return '<p class="empty">No stored readings for this chart yet.</p>';
    }
    const yMax = niceMax(Math.max(...rows.map((row) => Number(row[valueKey] || 0)), 1));
    return chartShell({
      yMax,
      yLabel: options.yLabel || 'Count',
      xLabel: options.xLabel || 'Category',
      legend: options.legend || 'Count',
      legendColor: options.color || '#C85A32',
      xTicks: [],
      body: ({ left, top, plotW, plotH, yMax: max }) => {
        const gap = rows.length > 16 ? 2 : 4;
        const barW = Math.max(3, (plotW - gap * rows.length) / rows.length);
        return rows.map((row, index) => {
          const value = Number(row[valueKey] || 0);
          const h = Math.round((value / max) * plotH);
          const x = left + index * (barW + gap);
          const y = top + plotH - h;
          const label = String(row[labelKey]);
          const tip = `${label}: ${value}`;
          return `<rect x="${x}" y="${y}" width="${barW}" height="${Math.max(h, value ? 1 : 0)}" fill="${options.color || '#C85A32'}" data-tip="${escapeHtml(tip)}"><title>${escapeHtml(tip)}</title></rect>
            <text class="tick" x="${x + barW / 2}" y="${top + plotH + 16}" text-anchor="middle">${escapeHtml(label)}</text>`;
        }).join('');
      },
    });
  }

  function lineChart(points, options = {}) {
    if (!points.length) return '<p class="empty">Occupancy history starts after the next check-in or seat release.</p>';
    const yMax = niceMax(Math.max(...points.map((point) => point.occupied), 1));
    const dayKey = (iso) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));
    const dayCounts = points.reduce((map, point) => {
      const key = dayKey(point.at);
      map[key] = (map[key] || 0) + 1;
      return map;
    }, {});
    return chartShell({
      yMax,
      yLabel: options.yLabel || 'Occupied seats',
      xLabel: options.xLabel || 'Time (IST)',
      legend: options.legend || 'Occupied seats',
      legendColor: '#1F7A5A',
      xTicks: [],
      body: ({ left, top, plotW, plotH, yMax: max }) => {
        const coords = points.map((point, index) => {
          const x = points.length === 1 ? left + plotW / 2 : left + (index / (points.length - 1)) * plotW;
          const y = top + plotH - (point.occupied / max) * plotH;
          return { x, y, point, index };
        });
        const d = coords.map((row, index) => `${index ? 'L' : 'M'}${row.x} ${row.y}`).join(' ');
        const dots = coords.map((row) => {
          const stamp = formatIst(row.point.at);
          const shortStamp = dayCounts[dayKey(row.point.at)] > 1
            ? new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(row.point.at))
            : new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short' }).format(new Date(row.point.at));
          const tip = `${stamp} IST · ${row.point.occupied} occupied`;
          return `<circle cx="${row.x}" cy="${row.y}" r="3.4" fill="#1F7A5A" data-tip="${escapeHtml(tip)}"><title>${escapeHtml(tip)}</title></circle>
            <text class="tick" x="${row.x}" y="${top + plotH + 16}" text-anchor="middle">${escapeHtml(shortStamp)}</text>`;
        }).join('');
        return `<path d="${d}" fill="none" stroke="#1F7A5A" stroke-width="2.4"></path>${dots}`;
      },
    });
  }

  function renderLibrary() {
    const data = state.library;
    if (!data) {
      view.innerHTML = '<div class="skeleton"></div>';
      return;
    }
    const floors = [...new Set(data.zones.map((zone) => zone.floor))];
    const mine = state.me?.checkin?.zoneId;
    view.innerHTML = `
      <div class="actions no-print">
        <button class="primary-btn" id="scan-qr" type="button">Scan seat QR</button>
      </div>
      <p class="muted">Occupancy includes a labelled sample baseline plus live check-ins. Periyar EVR Central Library. Each zone QR opens a signed-in check-in.</p>
      ${floors
        .map((floor) => {
          const zones = data.zones.filter((zone) => zone.floor === floor);
          return `
          <section class="card">
            <p class="eyebrow">Floor ${escapeHtml(floor)}</p>
            <div class="zone-grid">
              ${zones
                .map((zone) => `
                    <article class="${state.highlight === zone.zoneId ? 'best-move' : ''}">
                      <div class="zone-head">
                        ${ring(zone.occupied, zone.capacity)}
                        <div>
                          <h3>${escapeHtml(zone.name)}</h3>
                          <p>${zone.openSeats} open · ${zone.occupied}/${zone.capacity} seated</p>
                        </div>
                      </div>
                      <div class="qr-card">${qrMarkup(checkinUrl(zone.zoneId))}</div>
                      <div class="actions">
                        ${
                          mine === zone.zoneId
                            ? `<button class="amber-btn" data-leave="${zone.zoneId}" type="button">Leave seat</button>`
                            : `<button class="sage-btn" data-checkin="${zone.zoneId}" type="button" ${zone.openSeats && !mine ? '' : 'disabled'}>Check in</button>`
                        }
                      </div>
                    </article>`)
                .join('')}
            </div>
          </section>`;
        })
        .join('')}
    `;
  }

  function renderBoard() {
    const data = state.board;
    if (!data) {
      view.innerHTML = '<div class="skeleton"></div>';
      return;
    }
    const q = state.boardQuery.trim().toLowerCase();
    const posts = data.posts.filter((post) => {
      if (state.boardFilter && post.category !== state.boardFilter) return false;
      if (!q) return true;
      return `${post.title} ${post.details} ${post.location} ${post.destination || ''} ${post.subject || ''}`.toLowerCase().includes(q);
    });
    const joins = state.me?.joins || [];
    const mySub = state.me?.profile?.sub;
    view.innerHTML = `
      <section class="card">
        <div class="filter-row">
          <button class="filter-btn ${!state.boardFilter ? 'active' : ''}" data-board="" type="button">All</button>
          <button class="filter-btn ${state.boardFilter === 'lost-found' ? 'active' : ''}" data-board="lost-found" type="button">Lost & Found</button>
          <button class="filter-btn ${state.boardFilter === 'cab-split' ? 'active' : ''}" data-board="cab-split" type="button">Split-a-Cab</button>
          <button class="filter-btn ${state.boardFilter === 'study-pod' ? 'active' : ''}" data-board="study-pod" type="button">Study Pods</button>
          <button class="primary-btn" id="open-post" type="button">Post new item</button>
        </div>
        <label style="margin-top:12px">Search this board
          <input id="board-search" value="${escapeHtml(state.boardQuery)}" />
        </label>
      </section>
      <section class="board-grid">
        ${
          posts.length
            ? posts
                .map((post) => {
                  const meta =
                    post.category === 'cab-split'
                      ? `${post.destination} · ${post.departure} · ${post.openSeats} seats · ₹${post.fareSplit} split`
                      : post.category === 'study-pod'
                        ? `${post.subject} · ${post.zone} · ${post.openSpots} spots`
                        : post.location;
                  const joined = joins.includes(post.id);
                  const disabled =
                    joined ||
                    (post.category === 'lost-found' && post.claimed) ||
                    (post.category === 'cab-split' && post.openSeats <= 0) ||
                    (post.category === 'study-pod' && post.openSpots <= 0);
                  const action = post.category === 'lost-found' ? (post.claimed || joined ? 'Claimed' : 'Claim') : joined ? 'Joined' : 'Join';
                  const mine = post.ownerSub && post.ownerSub === mySub;
                  return `
                    <article class="card ${state.highlight === post.id ? 'best-move' : ''}">
                      <p class="eyebrow">${escapeHtml(post.category.replace('-', ' '))} · ${escapeHtml(post.expiryLabel || '')}</p>
                      <h3>${escapeHtml(post.title)}</h3>
                      <p>${escapeHtml(post.details)}</p>
                      <p class="muted">${escapeHtml(meta)}</p>
                      ${sampleBadge(post)}
                      <p class="muted">${escapeHtml(post.ownerName || 'Sample')} · ${escapeHtml(timeAgo(post.createdAt))}</p>
                      <div class="actions">
                        <button class="primary-btn" data-join="${escapeHtml(post.id)}" type="button" ${disabled ? 'disabled' : ''}>${action}</button>
                        ${mine ? `<button class="ghost-btn" data-edit="${escapeHtml(post.id)}" type="button">Edit</button><button class="ghost-btn" data-delete="${escapeHtml(post.id)}" type="button">Delete</button>` : ''}
                      </div>
                    </article>`;
                })
                .join('')
            : '<p class="empty">No posts match this filter.</p>'
        }
      </section>
    `;
  }

  function fillBoardForm(post) {
    const destinations = state.config?.destinations || [];
    document.getElementById('post-title').textContent = post ? 'Edit Quick-Board post' : 'Post to Quick-Board';
    document.getElementById('board-form').innerHTML = `
      <input type="hidden" name="postId" value="${escapeHtml(post?.id || '')}" />
      <label>Category
        <select name="category" id="board-category" ${post ? 'disabled' : ''}>
          <option value="lost-found">Lost & Found</option>
          <option value="cab-split">Split-a-Cab</option>
          <option value="study-pod">Study Pod</option>
        </select>
      </label>
      <label>Title <input name="title" maxlength="80" required value="${escapeHtml(post?.title || '')}" /></label>
      <label>Details <textarea name="details" maxlength="280" required>${escapeHtml(post?.details || '')}</textarea></label>
      <label>Location <input name="location" maxlength="80" value="${escapeHtml(post?.location || 'Campus')}" /></label>
      <div id="cab-fields" hidden>
        <label>Destination
          <select name="destination">${destinations.map((item) => `<option>${escapeHtml(item)}</option>`).join('')}</select>
        </label>
        <label>Departure <input name="departure" value="${escapeHtml(post?.departure || '')}" /></label>
        <label>Open seats <input name="openSeats" type="number" min="1" max="6" value="${escapeHtml(post?.openSeats || 2)}" /></label>
        <label>Fare split (₹) <input name="fareSplit" type="number" min="20" max="5000" value="${escapeHtml(post?.fareSplit || 180)}" /></label>
      </div>
      <div id="pod-fields" hidden>
        <label>Subject <input name="subject" value="${escapeHtml(post?.subject || '')}" /></label>
        <label>Library zone <input name="zone" value="${escapeHtml(post?.zone || '')}" /></label>
        <label>Open spots <input name="openSpots" type="number" min="1" max="8" value="${escapeHtml(post?.openSpots || 3)}" /></label>
      </div>
      <p class="form-error" id="board-error" hidden></p>
      <button class="primary-btn" type="submit">${post ? 'Save changes' : 'Publish post'}</button>
    `;
    if (post) {
      document.getElementById('board-category').value = post.category;
      document.getElementById('cab-fields').hidden = post.category !== 'cab-split';
      document.getElementById('pod-fields').hidden = post.category !== 'study-pod';
      if (post.destination) document.querySelector('#board-form [name="destination"]').value = post.destination;
    }
  }

  function renderProfile() {
    const profile = state.me?.profile;
    const activity = state.activity;
    if (!profile) {
      view.innerHTML = '<div class="skeleton"></div>';
      return;
    }
    const list = (rows, empty, render) =>
      rows?.length ? rows.map(render).join('') : `<p class="empty">${empty}</p>`;
    view.innerHTML = `
      <section class="card">
        <div class="zone-head">
          <div class="avatar" aria-hidden="true">${escapeHtml(profile.initials || 'S')}</div>
          <div>
            <h3>${escapeHtml(profile.name)}</h3>
            <p class="muted">${escapeHtml(profile.email)}</p>
            <p>${escapeHtml(profile.hostel || 'Hostel not set')} · Year ${escapeHtml(profile.year || '—')}</p>
          </div>
        </div>
        <form id="profile-form" class="form-grid" style="margin-top:14px">
          <label>Name <input name="name" value="${escapeHtml(profile.name)}" required /></label>
          <label>Hostel
            <select name="hostel">${(state.config.hostels || []).map((hostel) => `<option ${hostel === profile.hostel ? 'selected' : ''}>${escapeHtml(hostel)}</option>`).join('')}</select>
          </label>
          <label>Year
            <select name="year">${(state.config.years || []).map((year) => `<option ${year === profile.year ? 'selected' : ''}>${escapeHtml(year)}</option>`).join('')}</select>
          </label>
          <button class="primary-btn" type="submit">Save profile</button>
        </form>
        <div class="actions" style="margin-top:12px">
          <button class="ghost-btn" id="logout-btn" type="button">Sign out</button>
        </div>
      </section>
      <section class="card">
        <p class="eyebrow">Email alerts</p>
        <h3>Wi-Fi ticket updates</h3>
        <p class="muted">Optional. CampusPulse emails ${escapeHtml(profile.email)} when a ticket you reported changes status. Confirm the subscription email from Amazon SNS before messages can arrive. In-app notifications stay on either way.</p>
        <p>Status: ${escapeHtml(profile.emailAlerts ? (profile.alertStatus || 'pending') : 'off')}</p>
        <button class="${profile.emailAlerts ? 'ghost-btn' : 'sage-btn'}" id="alert-toggle" type="button">${profile.emailAlerts ? 'Turn off email alerts' : 'Turn on email alerts'}</button>
      </section>
      <section class="card">
        <p class="eyebrow">My activity</p>
        <h3>Wi-Fi reports</h3>
        ${list(activity?.wifi, 'You have not filed a Wi-Fi report yet.', (row) => `<p>${escapeHtml(row.block)} floor ${row.floor} · ${escapeHtml(row.status)} · ${escapeHtml(timeAgo(row.createdAt))}</p>`)}
        <h3>Tickets</h3>
        ${list(activity?.tickets, 'None of your reports are on an escalation ticket.', (row) => `<p>${escapeHtml(row.blockName)} · ${escapeHtml(row.status || 'open')}</p>`)}
        <h3>Seat check-ins</h3>
        ${list(activity?.library, 'No seat check-ins yet.', (row) => `<p>${escapeHtml(row.zoneName || row.zoneId)} · ${escapeHtml(timeAgo(row.createdAt))}</p>`)}
        <h3>Mess ratings</h3>
        ${list(activity?.mess, 'No mess ratings yet.', (row) => `<p>${row.stars}/5 · ${escapeHtml(row.comment || row.meal)} · ${escapeHtml(timeAgo(row.createdAt))}</p>`)}
        <h3>Quick-Board posts</h3>
        ${list(activity?.board, 'You have not posted yet.', (row) => `<p>${escapeHtml(row.title)} · ${escapeHtml(timeAgo(row.createdAt))}</p>`)}
      </section>
    `;
  }

  function adminNav() {
    const views = [
      ['desk', 'Desk'],
      ['analytics', 'Analytics'],
      ['qr', 'QR sheet'],
      ['health', 'System health'],
      ['email', 'Email preview'],
    ];
    return `<div class="admin-nav no-print">${views.map(([id, label]) => `<button class="filter-btn ${state.adminView === id ? 'active' : ''}" data-admin-view="${id}" type="button">${label}</button>`).join('')}</div>`;
  }

  function renderAnalytics() {
    const data = state.analytics;
    if (!data) {
      view.innerHTML = `${adminNav()}<div class="skeleton"></div>`;
      return;
    }
    view.innerHTML = `
      ${adminNav()}
      <div class="actions no-print"><button class="primary-btn" id="export-csv" type="button">Export CSV</button></div>
      ${data.includesSample ? '<p class="muted" id="analytics-sample-note">These charts include labelled sample data.</p>' : ''}
      <section class="card"><p class="eyebrow">Complaints by hostel block</p>${barChart(data.complaintsByBlock.map((row) => ({ label: row.shortLabel || row.label, count: row.count })), 'label', 'count', { xLabel: 'Hostel block', yLabel: 'Complaints', legend: 'Wi-Fi complaints' })}</section>
      <section class="card"><p class="eyebrow">Complaints by hour of day, IST</p>${barChart(data.complaintsByHour.map((row) => ({ label: `${String(row.hour).padStart(2, '0')}:00`, count: row.count })), 'label', 'count', { xLabel: 'Hour of day (IST)', yLabel: 'Complaints', legend: 'Wi-Fi complaints' })}</section>
      <section class="card"><p class="eyebrow">Complaints by day, last 14 days</p>${barChart(data.complaintsByDay.map((row) => ({ label: new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short' }).format(new Date(`${row.day}T12:00:00+05:30`)), count: row.count })), 'label', 'count', { xLabel: 'Day', yLabel: 'Complaints', legend: 'Wi-Fi complaints' })}</section>
      <section class="card"><p class="eyebrow">Mess ratings by meal</p>${
        data.messByMeal.some((row) => row.count)
          ? `${barChart(data.messByMeal.map((row) => ({ label: row.meal, count: row.average || 0 })), 'label', 'count', { xLabel: 'Meal', yLabel: 'Average stars', legend: 'Average rating', color: '#C27803' })}
             <div class="chart-grid">${data.messByMeal.map((row) => `<article><strong>${escapeHtml(row.meal)}</strong><p>${row.count} ratings${row.average == null ? '' : ` · average ${row.average}`}</p></article>`).join('')}</div>`
          : '<p class="empty">No mess ratings stored yet.</p>'
      }</section>
      <section class="card"><p class="eyebrow">Library occupancy over time</p>${lineChart(data.occupancy, { xLabel: 'Time (IST)', yLabel: 'Occupied seats', legend: 'Occupied seats' })}</section>
      <section class="card"><p class="eyebrow">Ticket resolution time</p>${
        data.resolution.medianMinutes == null
          ? '<p class="empty">Median resolution time appears after a ticket is resolved.</p>'
          : `<p class="metric">${data.resolution.medianMinutes} min median · ${data.resolution.resolvedCount} resolved</p>`
      }</section>
    `;
  }

  function renderQrSheet() {
    const zones = state.library?.zones || [];
    view.innerHTML = `
      ${adminNav()}
      <div class="actions no-print"><button class="primary-btn" id="print-qr" type="button">Print QR sheet</button></div>
      <section class="card">
        <p class="eyebrow">Periyar EVR Central Library</p>
        <h3>Seat check-in QR codes</h3>
        <div class="qr-grid">
          ${zones.map((zone) => `<article class="qr-card">${qrMarkup(checkinUrl(zone.zoneId))}<strong>${escapeHtml(zone.name)}</strong><span class="muted">${escapeHtml(checkinUrl(zone.zoneId))}</span></article>`).join('')}
        </div>
      </section>
    `;
  }

  function renderHealth() {
    const data = state.health;
    view.innerHTML = `
      ${adminNav()}
      <section class="card">
        <p class="eyebrow">System health</p>
        <h3>CloudWatch and budget</h3>
        ${data ? `
          <p>Dashboard <span class="mono">${escapeHtml(data.dashboardName)}</span></p>
          <p><a href="${escapeHtml(data.dashboardUrl)}" target="_blank" rel="noreferrer">Open the CloudWatch dashboard</a></p>
          <p>Alarms: ${data.alarms.map((name) => escapeHtml(name)).join(', ')}</p>
          <p><a href="${escapeHtml(data.budgetUrl)}" target="_blank" rel="noreferrer">Open AWS Budgets</a> · ${escapeHtml(data.budgetName)}</p>
        ` : '<div class="skeleton"></div>'}
      </section>
    `;
  }

  function renderEmailPreview() {
    const preview = state.emailPreview;
    view.innerHTML = `
      ${adminNav()}
      <section class="card">
        <p class="eyebrow">Email alert preview</p>
        <h3>Ticket status email</h3>
        ${preview ? `<p><strong>${escapeHtml(preview.subject)}</strong></p><div class="email-preview">${escapeHtml(preview.body)}</div>` : '<p class="empty">No ticket is stored, so there is no email preview yet.</p>'}
      </section>
    `;
  }

  function renderEvents() {
    const data = state.events;
    if (!data) {
      view.innerHTML = '<div class="skeleton"></div>';
      return;
    }
    const admin = state.me?.profile?.admin;
    view.innerHTML = `
      <div class="filter-row">
        <button class="filter-btn ${state.eventFilter ? '' : 'active'}" data-event-filter="" type="button">All</button>
        ${(data.categories || []).map((category) => `<button class="filter-btn ${state.eventFilter === category ? 'active' : ''}" data-event-filter="${category}" type="button">${escapeHtml(category)}</button>`).join('')}
      </div>
      ${admin ? `
        <section class="card">
          <p class="eyebrow">Staff</p>
          <h3>Post a notice or event</h3>
          <form id="event-form" class="form-grid">
            <label>Title <input name="title" maxlength="120" required /></label>
            <label>Venue <select name="venue">${(state.config.places || []).map((place) => `<option>${escapeHtml(place)}</option>`).join('')}</select></label>
            <label>Date and time (IST) <input name="startsAt" type="datetime-local" required /></label>
            <label>Category <select name="category">${(data.categories || []).map((category) => `<option>${escapeHtml(category)}</option>`).join('')}</select></label>
            <label>Optional link <input name="link" type="url" placeholder="https://" /></label>
            <button class="primary-btn" type="submit">Post notice</button>
          </form>
        </section>` : '<p class="muted">Official notices are posted by campus staff.</p>'}
      <section class="board-grid">
        ${data.events.length ? data.events.map((event) => `
          <article class="card event-card">
            <p class="eyebrow">${escapeHtml(event.category)}</p>
            <h3>${escapeHtml(event.title)}</h3>
            <p>${escapeHtml(event.venue)}</p>
            <p class="muted">${escapeHtml(formatIst(event.startsAt))} IST</p>
            <p class="muted">Posted by ${escapeHtml(event.postedByName || 'Campus staff')}</p>
            ${event.sample ? '<span class="sample-chip">Sample data</span>' : ''}
            ${event.link ? `<p><a href="${escapeHtml(event.link)}" target="_blank" rel="noreferrer">Open link</a></p>` : ''}
            <div class="actions">
              <button class="${event.interested ? 'sage-btn' : 'ghost-btn'}" data-rsvp="${escapeHtml(event.id)}" type="button">${event.interested ? 'Interested' : 'Mark interested'}</button>
              <button class="ghost-btn" data-ics="${escapeHtml(event.id)}" type="button">Add to calendar</button>
              ${admin ? `<button class="ghost-btn" data-archive-event="${escapeHtml(event.id)}" type="button">Archive notice</button>` : ''}
            </div>
            <p class="muted">${event.rsvpCount} interested</p>
          </article>`).join('') : '<p class="empty">No upcoming notices right now.</p>'}
      </section>
    `;
  }

  function renderAdmin() {
    if (state.adminView === 'analytics') return renderAnalytics();
    if (state.adminView === 'qr') return renderQrSheet();
    if (state.adminView === 'health') return renderHealth();
    if (state.adminView === 'email') return renderEmailPreview();
    const data = state.admin;
    if (!data) {
      view.innerHTML = `${adminNav()}<div class="skeleton"></div>`;
      return;
    }
    view.innerHTML = `
      ${adminNav()}
      <section class="card">
        <p class="eyebrow">Wi-Fi tickets</p>
        ${
          data.escalations.length
            ? data.escalations
                .map(
                  (ticket) => `
              <article class="activity-row" style="grid-template-columns: 1fr;">
                <strong>${escapeHtml(ticket.blockName)} · ${escapeHtml(ticket.status || 'open')}</strong>
                ${ticket.sample ? '<span class="sample-chip">Sample data</span>' : ''}
                <div class="actions">
                  <button class="ghost-btn" data-ticket="${ticket.block}" data-status="open" type="button">Open</button>
                  <button class="ghost-btn" data-ticket="${ticket.block}" data-status="in_progress" type="button">In progress</button>
                  <button class="sage-btn" data-ticket="${ticket.block}" data-status="resolved" type="button">Resolved</button>
                </div>
              </article>`
                )
                .join('')
            : '<p class="empty">No escalation tickets right now.</p>'
        }
      </section>
      <section class="card">
        <p class="eyebrow">Board moderation</p>
        ${
          data.posts.length
            ? data.posts
                .map(
                  (post) => `
              <article class="activity-row" style="grid-template-columns: 1fr auto;">
                <div><strong>${escapeHtml(post.title)}</strong><div class="muted">${escapeHtml(post.details)}</div>${sampleBadge(post)}</div>
                <button class="ghost-btn" data-admin-remove="${escapeHtml(post.id)}" type="button">Remove</button>
              </article>`
                )
                .join('')
            : '<p class="empty">No board posts.</p>'
        }
      </section>
    `;
  }

  function renderNotFound() {
    view.innerHTML = `
      <section class="card">
        <p class="eyebrow">404</p>
        <h3>That page is not on this campus desk.</h3>
        <button class="primary-btn" data-tab="pulse" type="button">Back to Pulse</button>
      </section>`;
  }

  function render() {
    renderChrome();
    if (state.tab === 'pulse') renderPulse();
    if (state.tab === 'wifi') renderWifi();
    if (state.tab === 'mess') renderMess();
    if (state.tab === 'library') renderLibrary();
    if (state.tab === 'board') renderBoard();
    if (state.tab === 'events') renderEvents();
    if (state.tab === 'profile') renderProfile();
    if (state.tab === 'admin') renderAdmin();
    if (state.tab === 'missing') renderNotFound();
    layoutCharts();
  }

  function boxesOverlap(a, b) {
    return a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
  }

  function layoutCharts() {
    for (const svg of view.querySelectorAll('svg.chart')) {
      const ticks = [...svg.querySelectorAll('text.tick')];
      if (!ticks.length) continue;
      ticks.forEach((tick) => {
        tick.removeAttribute('visibility');
        tick.removeAttribute('transform');
        tick.setAttribute('text-anchor', 'middle');
      });
      const plot = svg.getBoundingClientRect();
      const slot = ticks.length > 1 ? plot.width / ticks.length : plot.width;
      const boxes = ticks.map((tick) => tick.getBoundingClientRect());
      const tooWide = boxes.some((box) => box.width > slot - 4);
      const overlapping = boxes.some((box, index) => index > 0 && boxesOverlap(boxes[index - 1], box));
      if (tooWide || overlapping) {
        ticks.forEach((tick) => {
          const x = tick.getAttribute('x');
          const y = tick.getAttribute('y');
          tick.setAttribute('text-anchor', 'end');
          tick.setAttribute('transform', `rotate(-40 ${x} ${y})`);
        });
      }
      let previous = null;
      ticks.forEach((tick, index) => {
        const box = tick.getBoundingClientRect();
        const crowded = previous && boxesOverlap(previous, box);
        const outside = box.left < plot.left - 1 || box.right > plot.right + 1;
        if ((crowded || outside) && index !== 0) {
          tick.setAttribute('visibility', 'hidden');
          return;
        }
        previous = box;
      });
      const visible = ticks.filter((tick) => tick.getAttribute('visibility') !== 'hidden');
      const last = ticks[ticks.length - 1];
      if (last.getAttribute('visibility') === 'hidden' && visible.length) {
        const lastBox = last.getBoundingClientRect();
        last.removeAttribute('visibility');
        const shown = last.getBoundingClientRect();
        const prev = visible[visible.length - 1].getBoundingClientRect();
        if (boxesOverlap(prev, shown) || shown.right > plot.right + 1) last.setAttribute('visibility', 'hidden');
        void lastBox;
      }
    }
  }

  async function refreshMe() {
    state.me = await api('/api/me');
  }

  async function refreshPulse() {
    state.pulse = await api('/api/pulse');
    state.brief = await api('/api/brief');
    renderChrome();
    if (state.tab === 'pulse') renderPulse();
  }

  async function loadTab() {
    if (state.tab === 'pulse') await refreshPulse();
    if (state.tab === 'wifi') state.wifi = await api('/api/wifi');
    if (state.tab === 'mess') {
      const params = new URLSearchParams();
      if (state.messFilter) params.set('mess', state.messFilter);
      if (state.mealFilter) params.set('meal', state.mealFilter);
      state.mess = await api(`/api/mess?${params.toString()}`);
      state.mealFilter = state.mess.meal;
    }
    if (state.tab === 'library') state.library = await api('/api/library');
    if (state.tab === 'board') state.board = await api('/api/board');
    if (state.tab === 'events') {
      const query = state.eventFilter ? `?category=${encodeURIComponent(state.eventFilter)}` : '';
      state.events = await api(`/api/me/events${query}`);
    }
    if (state.tab === 'profile') {
      await refreshMe();
      state.activity = await api('/api/me/activity');
    }
    if (state.tab === 'admin') {
      if (state.adminView === 'analytics') state.analytics = await api('/api/admin/analytics');
      else if (state.adminView === 'qr') state.library = await api('/api/library');
      else if (state.adminView === 'health') state.health = await api('/api/admin/health');
      else if (state.adminView === 'email') state.emailPreview = (await api('/api/admin/email-preview')).preview;
      else state.admin = await api('/api/admin');
    }
    render();
  }

  function closeOverlays() {
    document.getElementById('arch-drawer').hidden = true;
    document.getElementById('inspect-drawer').hidden = true;
    document.getElementById('report-modal').hidden = true;
    document.getElementById('post-modal').hidden = true;
    stopScan();
    const scanModal = document.getElementById('scan-modal');
    if (scanModal) scanModal.hidden = true;
    document.getElementById('overlay-backdrop').hidden = true;
    document.getElementById('alert-popover').hidden = true;
    document.getElementById('search-panel').hidden = true;
  }

  function showAuth(viewName) {
    document.documentElement.classList.remove('boot-app');
    authScreen.hidden = false;
    appShell.hidden = true;
    bottomNav.hidden = true;
    document.getElementById('side-nav').innerHTML = '';
    bottomNav.innerHTML = '';
    state.me = null;
    for (const id of ['login-form', 'signup-form', 'verify-form', 'forgot-form', 'reset-form']) {
      document.getElementById(id).hidden = true;
    }
    const map = { login: 'login-form', signup: 'signup-form', verify: 'verify-form', forgot: 'forgot-form', reset: 'reset-form' };
    document.getElementById(map[viewName] || 'login-form').hidden = false;
    document.querySelectorAll('[data-auth-view]').forEach((btn) => {
      if (btn.classList.contains('filter-btn')) btn.classList.toggle('active', btn.dataset.authView === viewName);
    });
  }

  function showApp() {
    document.documentElement.classList.remove('boot-app');
    authScreen.hidden = true;
    appShell.hidden = false;
    bottomNav.hidden = false;
    if (!view.innerHTML.trim() || view.querySelector('.skeleton')) {
      view.innerHTML = '<div class="skeleton"></div><div class="skeleton"></div>';
    }
  }

  function showAppShell() {
    showApp();
    renderChrome();
    view.innerHTML = state.tab === 'admin'
      ? `${adminNav()}<div class="skeleton"></div><div class="skeleton"></div>`
      : '<div class="skeleton"></div><div class="skeleton"></div>';
  }

  function showTabSkeleton() {
    renderChrome();
    view.innerHTML = state.tab === 'admin'
      ? `${adminNav()}<div class="skeleton"></div><div class="skeleton"></div>`
      : '<div class="skeleton"></div><div class="skeleton"></div>';
  }

  function routeFromPath() {
    const path = location.pathname.replace(/\/+$/, '') || '/';
    if (path === '/' || path === '/login') return CampusAuth.readSession() ? 'pulse' : 'login';
    if (path === '/signup') return 'signup';
    if (path === '/verify') return 'verify';
    if (path === '/forgot') return 'forgot';
    if (path === '/profile') return 'profile';
    if (path === '/admin') return 'admin';
    if (path === '/wifi') return 'wifi';
    if (path === '/mess') return 'mess';
    if (path === '/library') return 'library';
    if (path === '/board') return 'board';
    if (path === '/events') return 'events';
    if (path.startsWith('/checkin/')) return 'library';
    if (path === '/app' || path === '/pulse') return 'pulse';
    return 'missing';
  }

  async function openArch() {
    if (!state.architecture) state.architecture = await api('/api/architecture');
    const data = state.architecture;
    document.getElementById('arch-body').innerHTML = `
      <p class="muted">Region ${escapeHtml(data.region)}. Every live feature maps to a Free Tier AWS service.</p>
      <ul class="service-list">${data.services.map((svc) => `<li><strong>${escapeHtml(svc.name)}</strong><div class="muted">${escapeHtml(svc.role)}</div></li>`).join('')}</ul>
      <ul class="feature-list">${data.features.map((row) => `<li><strong>${escapeHtml(row.feature)}</strong><div class="muted">${escapeHtml(row.aws)}</div></li>`).join('')}</ul>
    `;
    document.getElementById('arch-drawer').hidden = false;
    document.getElementById('overlay-backdrop').hidden = false;
  }

  async function openInspect(blockId) {
    const data = await api(`/api/wifi/blocks/${blockId}`);
    document.getElementById('inspect-title').textContent = data.block.name;
    document.getElementById('inspect-body').innerHTML = `
      <p class="status-${data.block.status.toLowerCase()}">${escapeHtml(data.block.status)} · <span class="mono">${data.block.speedMbps} Mbps</span></p>
      <h3>Floors</h3>
      ${data.floors.length ? data.floors.map((floor) => `<p>Floor ${floor.floor}: ${floor.reports} reports · latest ${escapeHtml(floor.latestStatus)} at ${floor.latestSpeed} Mbps</p>`).join('') : '<p class="muted">No floor reports in the last 2 hours.</p>'}
      <h3>Recent reports</h3>
      ${data.reports.map((report) => `<p class="muted">Floor ${report.floor} · ${escapeHtml(report.status)} · ${escapeHtml(report.issueTag)} ${report.sample ? '· Sample data' : ''}</p>`).join('') || '<p class="muted">No recent reports.</p>'}
      <div class="actions"><button class="primary-btn" id="inspect-report" data-block="${blockId}" type="button">Report this block</button></div>
    `;
    document.getElementById('inspect-drawer').hidden = false;
    document.getElementById('overlay-backdrop').hidden = false;
  }

  function openAlerts() {
    const notes = state.me?.notifications || [];
    const alerts = state.pulse?.alerts || [];
    const panel = document.getElementById('alert-popover');
    panel.hidden = false;
    panel.innerHTML = `
      ${notes.map((note) => `<div class="alert-item"><strong>${escapeHtml(note.title)}</strong><span class="muted">${escapeHtml(note.detail)} · ${escapeHtml(timeAgo(note.createdAt))}</span></div>`).join('')}
      ${alerts.map((alert) => `<button class="alert-item" data-goto="${escapeHtml(alert.module)}" type="button"><strong>${escapeHtml(alert.title)}</strong><span class="muted">${escapeHtml(alert.detail)}</span></button>`).join('')}
      ${!notes.length && !alerts.length ? '<p class="empty" style="padding:10px">No notifications.</p>' : ''}
    `;
    if (notes.some((note) => !note.read)) {
      api('/api/me/notifications/read', { method: 'POST', body: '{}' }).then(refreshMe).catch(() => {});
    }
  }

  async function runSearch(query) {
    const panel = document.getElementById('search-panel');
    if (!query.trim()) {
      panel.hidden = true;
      panel.innerHTML = '';
      return;
    }
    const data = await api(`/api/search?q=${encodeURIComponent(query.trim())}`);
    panel.hidden = false;
    panel.innerHTML = data.results.length
      ? data.results.map((hit) => `<button class="search-hit" data-goto="${hit.tab}" data-target="${escapeHtml(hit.id)}" data-mess="${hit.type === 'mess' ? hit.id : ''}" type="button"><strong>${escapeHtml(hit.title)}</strong><span class="muted">${escapeHtml(hit.detail)}</span></button>`).join('')
      : '<p class="empty" style="padding:10px">No campus matches.</p>';
  }

  function fillAuthOptions() {
    const hostel = document.getElementById('signup-hostel');
    const year = document.getElementById('signup-year');
    hostel.innerHTML = (state.config.hostels || []).map((item) => `<option>${escapeHtml(item)}</option>`).join('');
    year.innerHTML = (state.config.years || []).map((item) => `<option value="${escapeHtml(item)}">Year ${escapeHtml(item)}</option>`).join('');
    const demo = state.config.demo;
    document.getElementById('demo-student-email').textContent = demo.student.email;
    document.getElementById('demo-student-password').textContent = demo.student.password;
    document.getElementById('demo-staff-email').textContent = demo.admin.email;
    document.getElementById('demo-staff-password').textContent = demo.admin.password;
  }

  async function enterApp() {
    showAppShell();
    await refreshMe();
    renderChrome();
    state.library = await api('/api/library');
    const route = routeFromPath();
    state.tab = route === 'login' || route === 'signup' ? 'pulse' : route;
    if (state.tab === 'admin' && !state.me.profile.admin) state.tab = 'missing';
    await loadTab();
    await completePendingCheckin();
  }

  document.body.addEventListener('click', async (event) => {
    try {
      const authView = event.target.closest('[data-auth-view]');
      if (authView) {
        showAuth(authView.dataset.authView);
        return;
      }
      if (event.target.id === 'demo-student' || event.target.id === 'demo-admin') {
        const demo = event.target.id === 'demo-admin' ? state.config.demo.admin : state.config.demo.student;
        await CampusAuth.login(state.config, demo.email, demo.password);
        history.replaceState({}, '', checkinZoneFromPath() ? location.pathname : '/app');
        showAppShell();
        await enterApp();
        toast(event.target.id === 'demo-admin' ? 'Signed in as demo staff' : 'Signed in as demo student');
        return;
      }
      if (event.target.id === 'theme-toggle' || event.target.id === 'theme-toggle-auth') {
        const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
        document.documentElement.dataset.theme = next;
        localStorage.setItem('campuspulse-theme', next);
        return;
      }
      if (event.target.id === 'logout-btn') {
        CampusAuth.logout();
        state.me = null;
        history.replaceState({}, '', '/');
        showAuth('login');
        toast('Signed out');
        return;
      }
      const tabBtn = event.target.closest('[data-tab]');
      if (tabBtn) {
        state.tab = tabBtn.dataset.tab;
        state.highlight = null;
        closeOverlays();
        history.replaceState({}, '', state.tab === 'pulse' ? '/app' : `/${state.tab}`);
        showTabSkeleton();
        await loadTab();
        return;
      }
      const goto = event.target.closest('[data-goto]');
      if (goto) {
        state.tab = goto.dataset.goto === 'pulse' ? 'pulse' : goto.dataset.goto;
        state.highlight = goto.dataset.target || null;
        if (goto.dataset.mess) state.messFilter = goto.dataset.mess;
        searchInput.value = '';
        closeOverlays();
        await loadTab();
        return;
      }
      if (event.target.id === 'open-arch' || event.target.id === 'open-arch-side') {
        await openArch();
        return;
      }
      if (event.target.id === 'close-arch' || event.target.id === 'close-inspect' || event.target.id === 'overlay-backdrop' || event.target.closest('[data-close-modal]')) {
        closeOverlays();
        return;
      }
      if (event.target.closest('#alerts-bell')) {
        openAlerts();
        return;
      }
      if (event.target.id === 'latency-btn') {
        const start = performance.now();
        await api('/api/health');
        state.latencyMs = Math.max(1, Math.round(performance.now() - start));
        renderWifi();
        toast(`Ping ${state.latencyMs} ms`);
        return;
      }
      if (event.target.id === 'open-report' || event.target.id === 'inspect-report') {
        if (!state.wifi) state.wifi = await api('/api/wifi');
        fillReportForm();
        if (event.target.dataset.block) document.querySelector('#wifi-form [name="block"]').value = event.target.dataset.block;
        document.getElementById('inspect-drawer').hidden = true;
        document.getElementById('report-modal').hidden = false;
        document.getElementById('overlay-backdrop').hidden = false;
        return;
      }
      if (event.target.id === 'open-post') {
        state.editingPost = null;
        fillBoardForm();
        document.getElementById('post-modal').hidden = false;
        document.getElementById('overlay-backdrop').hidden = false;
        return;
      }
      const editBtn = event.target.closest('[data-edit]');
      if (editBtn) {
        const post = state.board.posts.find((row) => row.id === editBtn.dataset.edit);
        state.editingPost = post;
        fillBoardForm(post);
        document.getElementById('post-modal').hidden = false;
        document.getElementById('overlay-backdrop').hidden = false;
        return;
      }
      const deleteBtn = event.target.closest('[data-delete]');
      if (deleteBtn) {
        await api(`/api/board/${deleteBtn.dataset.delete}/delete`, { method: 'POST', body: '{}' });
        toast('Post deleted');
        await loadTab();
        return;
      }
      const inspect = event.target.closest('[data-inspect]');
      if (inspect) {
        await openInspect(inspect.dataset.inspect);
        return;
      }
      const copyBtn = event.target.closest('[data-copy]');
      if (copyBtn) {
        try {
          await navigator.clipboard.writeText(copyBtn.dataset.copy);
          toast('Escalation ticket copied');
        } catch {
          toast('Copy failed. Select the ticket text instead.');
        }
        return;
      }
      const copyDemo = event.target.closest('[data-copy-demo]');
      if (copyDemo) {
        const demo = copyDemo.dataset.copyDemo === 'staff' ? state.config.demo.admin : state.config.demo.student;
        try {
          await navigator.clipboard.writeText(`${demo.email} / ${demo.password}`);
          toast(copyDemo.dataset.copyDemo === 'staff' ? 'Staff login copied' : 'Student login copied');
        } catch {
          toast('Copy failed. Select the login text instead.');
        }
        return;
      }
      const archiveEvent = event.target.closest('[data-archive-event]');
      if (archiveEvent) {
        await api(`/api/admin/events/${encodeURIComponent(archiveEvent.dataset.archiveEvent)}/archive`, { method: 'POST', body: '{}' });
        toast('Notice archived');
        await loadTab();
        return;
      }
      const messBtn = event.target.closest('[data-mess].filter-btn');
      if (messBtn) {
        state.messFilter = messBtn.dataset.mess;
        await loadTab();
        return;
      }
      const mealBtn = event.target.closest('[data-meal]');
      if (mealBtn) {
        state.mealFilter = mealBtn.dataset.meal;
        await loadTab();
        return;
      }
      const skipBtn = event.target.closest('[data-skip]');
      if (skipBtn) {
        await api(`/api/mess/${skipBtn.dataset.skip}/skip`, { method: 'POST', body: JSON.stringify({ meal: state.mess.meal }) });
        toast('Skip pledge recorded');
        await loadTab();
        await refreshPulse();
        return;
      }
      const dishBtn = event.target.closest('[data-vote-dish]');
      if (dishBtn) {
        await api(`/api/mess/${dishBtn.dataset.mess}/votes`, { method: 'POST', body: JSON.stringify({ meal: state.mess.meal, dish: dishBtn.dataset.voteDish }) });
        toast('Dish upvote saved');
        await loadTab();
        return;
      }
      if (event.target.id === 'scan-qr') {
        await startScan();
        return;
      }
      if (event.target.id === 'alert-toggle') {
        const enabled = !state.me?.profile?.emailAlerts;
        const result = await api('/api/me/alerts', { method: 'POST', body: JSON.stringify({ enabled }) });
        await refreshMe();
        toast(enabled ? (result.note || 'Confirm the subscription email') : 'Email alerts turned off');
        renderProfile();
        return;
      }
      const adminViewBtn = event.target.closest('[data-admin-view]');
      if (adminViewBtn) {
        state.adminView = adminViewBtn.dataset.adminView;
        showTabSkeleton();
        await loadTab();
        return;
      }
      if (event.target.id === 'print-qr') {
        window.print();
        return;
      }
      if (event.target.id === 'export-csv') {
        await downloadAuthed('/api/admin/analytics.csv', 'campuspulse-analytics.csv');
        return;
      }
      const eventFilter = event.target.closest('[data-event-filter]');
      if (eventFilter) {
        state.eventFilter = eventFilter.dataset.eventFilter;
        await loadTab();
        return;
      }
      const rsvpBtn = event.target.closest('[data-rsvp]');
      if (rsvpBtn) {
        await api(`/api/events/${rsvpBtn.dataset.rsvp}/rsvp`, { method: 'POST', body: '{}' });
        toast('Interest updated');
        await loadTab();
        return;
      }
      const icsBtn = event.target.closest('[data-ics]');
      if (icsBtn) {
        await downloadAuthed(`/api/events/${icsBtn.dataset.ics}/ics`, `campuspulse-${icsBtn.dataset.ics}.ics`);
        return;
      }
      const checkinBtn = event.target.closest('[data-checkin]');
      if (checkinBtn) {
        await api(`/api/library/${checkinBtn.dataset.checkin}/checkin`, { method: 'POST', body: '{}' });
        await refreshMe();
        toast('Checked in for 2 hours');
        await loadTab();
        await refreshPulse();
        return;
      }
      const leaveBtn = event.target.closest('[data-leave]');
      if (leaveBtn) {
        const zoneId = leaveBtn.dataset.leave;
        const checkinId = state.me?.checkin?.id;
        await api(`/api/library/${zoneId}/leave`, { method: 'POST', body: JSON.stringify({ checkinId }) });
        await refreshMe();
        toast('Seat released');
        await loadTab();
        await refreshPulse();
        return;
      }
      const boardFilter = event.target.closest('[data-board]');
      if (boardFilter) {
        state.boardFilter = boardFilter.dataset.board;
        renderBoard();
        return;
      }
      const joinBtn = event.target.closest('[data-join]');
      if (joinBtn) {
        await api(`/api/board/${joinBtn.dataset.join}/join`, { method: 'POST', body: '{}' });
        await refreshMe();
        toast('Board updated');
        await loadTab();
        return;
      }
      const ticketBtn = event.target.closest('[data-ticket]');
      if (ticketBtn) {
        await api(`/api/admin/tickets/${ticketBtn.dataset.ticket}`, { method: 'POST', body: JSON.stringify({ status: ticketBtn.dataset.status }) });
        toast('Ticket updated');
        await loadTab();
        return;
      }
      const removeBtn = event.target.closest('[data-admin-remove]');
      if (removeBtn) {
        await api(`/api/admin/board/${removeBtn.dataset.adminRemove}/remove`, { method: 'POST', body: '{}' });
        toast('Post removed');
        await loadTab();
      }
    } catch (err) {
      toast(err.message);
    }
  });

  document.body.addEventListener('input', (event) => {
    if (event.target.id === 'board-search') {
      state.boardQuery = event.target.value;
      renderBoard();
      const input = document.getElementById('board-search');
      if (input) {
        input.focus();
        input.setSelectionRange(input.value.length, input.value.length);
      }
    }
  });

  document.body.addEventListener('change', (event) => {
    if (event.target.id === 'board-category') {
      document.getElementById('cab-fields').hidden = event.target.value !== 'cab-split';
      document.getElementById('pod-fields').hidden = event.target.value !== 'study-pod';
    }
  });

  document.body.addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.target;
    const formId = form.getAttribute('id');
    try {
      if (formId === 'login-form') {
        showError('login-error', '');
        const data = new FormData(form);
        await CampusAuth.login(state.config, data.get('email'), data.get('password'));
        history.replaceState({}, '', checkinZoneFromPath() ? location.pathname : '/app');
        showAppShell();
        await enterApp();
        return;
      }
      if (formId === 'signup-form') {
        showError('signup-error', '');
        const data = new FormData(form);
        const result = await CampusAuth.signup(state.config, {
          name: data.get('name'),
          email: data.get('email'),
          password: data.get('password'),
          hostel: data.get('hostel'),
          year: data.get('year'),
        });
        document.querySelector('#verify-form [name="email"]').value = data.get('email');
        document.getElementById('verify-note').textContent = result.previewCode
          ? `Local preview code: ${result.previewCode}`
          : result.message;
        showAuth('verify');
        return;
      }
      if (formId === 'verify-form') {
        showError('verify-error', '');
        const data = new FormData(form);
        await CampusAuth.confirm(state.config, data.get('email'), data.get('code'));
        toast('Email confirmed. Sign in to continue.');
        showAuth('login');
        return;
      }
      if (formId === 'forgot-form') {
        showError('forgot-error', '');
        const data = new FormData(form);
        const result = await CampusAuth.forgot(state.config, data.get('email'));
        document.querySelector('#reset-form [name="email"]').value = data.get('email');
        document.getElementById('reset-note').textContent = result.previewCode ? `Local preview code: ${result.previewCode}` : result.message;
        showAuth('reset');
        return;
      }
      if (formId === 'reset-form') {
        showError('reset-error', '');
        const data = new FormData(form);
        await CampusAuth.reset(state.config, data.get('email'), data.get('code'), data.get('password'));
        toast('Password updated. Sign in with the new password.');
        showAuth('login');
        return;
      }
      if (formId === 'wifi-form') {
        const data = new FormData(form);
        await api('/api/wifi/reports', {
          method: 'POST',
          body: JSON.stringify({
            block: data.get('block'),
            floor: Number(data.get('floor')),
            status: data.get('status'),
            speedMbps: Number(data.get('speedMbps')),
            issueTag: data.get('issueTag'),
            note: data.get('note'),
          }),
        });
        closeOverlays();
        toast('Wi-Fi report saved');
        await loadTab();
        await refreshPulse();
      }
      if (form.classList.contains('rating-form')) {
        const data = new FormData(form);
        const comment = String(data.get('comment') || '').trim();
        if (!comment) throw new Error('Write a short review before submitting.');
        await api(`/api/mess/${form.dataset.mess}/ratings`, {
          method: 'POST',
          body: JSON.stringify({ meal: state.mess.meal, stars: Number(data.get('stars')), tags: [], comment }),
        });
        toast('Rating saved');
        await loadTab();
        await refreshPulse();
      }
      if (formId === 'board-form') {
        const data = new FormData(form);
        const category = state.editingPost?.category || data.get('category');
        const payload = {
          category,
          title: data.get('title'),
          details: data.get('details'),
          location: data.get('location'),
        };
        if (category === 'cab-split') {
          payload.destination = data.get('destination');
          payload.departure = data.get('departure');
          payload.openSeats = Number(data.get('openSeats'));
          payload.fareSplit = Number(data.get('fareSplit'));
        }
        if (category === 'study-pod') {
          payload.subject = data.get('subject');
          payload.zone = data.get('zone');
          payload.openSpots = Number(data.get('openSpots'));
        }
        if (state.editingPost) {
          await api(`/api/board/${state.editingPost.id}/update`, { method: 'POST', body: JSON.stringify(payload) });
          toast('Post updated');
        } else {
          await api('/api/board', { method: 'POST', body: JSON.stringify(payload) });
          toast('Post published');
        }
        state.editingPost = null;
        closeOverlays();
        await loadTab();
      }
      if (formId === 'event-form') {
        const data = new FormData(form);
        const local = String(data.get('startsAt') || '');
        await api('/api/admin/events', {
          method: 'POST',
          body: JSON.stringify({
            title: data.get('title'),
            venue: data.get('venue'),
            category: data.get('category'),
            link: data.get('link'),
            startsAt: istLocalToIso(local),
          }),
        });
        toast('Notice posted');
        await loadTab();
      }
      if (formId === 'profile-form') {
        const data = new FormData(form);
        await api('/api/me', { method: 'POST', body: JSON.stringify({ name: data.get('name'), hostel: data.get('hostel'), year: data.get('year') }) });
        toast('Profile saved');
        await loadTab();
      }
    } catch (err) {
      const errorId = {
        'login-form': 'login-error',
        'signup-form': 'signup-error',
        'verify-form': 'verify-error',
        'forgot-form': 'forgot-error',
        'reset-form': 'reset-error',
      }[formId];
      if (errorId) showError(errorId, err.message);
      else toast(err.message);
    }
  });

  searchInput.addEventListener('input', () => {
    clearTimeout(runSearch.timer);
    runSearch.timer = setTimeout(() => runSearch(searchInput.value).catch((err) => toast(err.message)), 180);
  });

  document.addEventListener('keydown', (event) => {
    if ((event.key === '/' || ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k')) && document.activeElement !== searchInput && !appShell.hidden) {
      event.preventDefault();
      searchInput.focus();
    }
    if (event.key === 'Escape') closeOverlays();
  });

  setInterval(() => {
    const el = document.getElementById('checkin-countdown');
    const checkin = state.me?.checkin;
    if (!el || !checkin) return;
    el.textContent = formatCountdown(Number(checkin.ttl) - Math.floor(Date.now() / 1000));
  }, 1000);

  function checkinZoneFromPath() {
    const match = location.pathname.match(/^\/checkin\/([^/]+)$/);
    return match ? decodeURIComponent(match[1]) : '';
  }

  async function completePendingCheckin() {
    const zone = checkinZoneFromPath() || sessionStorage.getItem('campuspulse-pending-checkin');
    if (!zone) return;
    sessionStorage.removeItem('campuspulse-pending-checkin');
    try {
      await api(`/api/library/${encodeURIComponent(zone)}/checkin`, { method: 'POST', body: JSON.stringify({ source: 'qr' }) });
      await refreshMe();
      state.tab = 'library';
      history.replaceState({}, '', '/library');
      toast('Checked in from the seat QR');
      await loadTab();
    } catch (err) {
      state.tab = 'library';
      toast(err.message);
      await loadTab();
    }
  }

  async function downloadAuthed(path, filename) {
    const session = CampusAuth.readSession();
    const response = await fetch(path, { headers: session?.idToken ? { authorization: `Bearer ${session.idToken}` } : {} });
    if (!response.ok) throw new Error('Download failed');
    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.click();
    URL.revokeObjectURL(url);
  }

  function stopScan() {
    if (state.scanStream) {
      state.scanStream.getTracks().forEach((track) => track.stop());
      state.scanStream = null;
    }
    state.scanTimer = null;
  }

  async function startScan() {
    const modal = document.getElementById('scan-modal');
    const video = document.getElementById('scan-video');
    const errorEl = document.getElementById('scan-error');
    modal.hidden = false;
    document.getElementById('overlay-backdrop').hidden = false;
    errorEl.hidden = true;
    try {
      state.scanStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      video.srcObject = state.scanStream;
      await video.play();
      const detector = 'BarcodeDetector' in window ? new BarcodeDetector({ formats: ['qr_code'] }) : null;
      const canvas = document.createElement('canvas');
      const tick = async () => {
        if (!state.scanStream) return;
        try {
          let value = '';
          if (detector) {
            const codes = await detector.detect(video);
            value = codes[0]?.rawValue || '';
          } else if (typeof jsQR === 'function' && video.videoWidth) {
            canvas.width = video.videoWidth;
            canvas.height = video.videoHeight;
            const ctx = canvas.getContext('2d', { willReadFrequently: true });
            ctx.drawImage(video, 0, 0);
            const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
            value = jsQR(image.data, image.width, image.height)?.data || '';
          }
          const zone = zoneFromScan(value);
          if (zone) {
            closeOverlays();
            sessionStorage.setItem('campuspulse-pending-checkin', zone);
            await completePendingCheckin();
            return;
          }
        } catch {
          // Keep scanning until a code is readable.
        }
        state.scanTimer = requestAnimationFrame(tick);
      };
      tick();
    } catch (err) {
      errorEl.hidden = false;
      errorEl.textContent = 'Camera unavailable. Open the printed check-in link instead.';
    }
  }

  function zoneFromScan(value) {
    if (!value) return '';
    try {
      const url = new URL(value, location.origin);
      const match = url.pathname.match(/^\/checkin\/([^/]+)$/);
      return match ? decodeURIComponent(match[1]) : '';
    } catch {
      return '';
    }
  }

  function bindChartTips() {
    view.addEventListener('pointermove', (event) => {
      const tipHost = event.target.closest('[data-tip]');
      const wrap = event.target.closest('.chart-wrap');
      document.querySelectorAll('.chart-tip').forEach((tip) => {
        if (!wrap || tip.parentElement !== wrap) tip.hidden = true;
      });
      if (!tipHost || !wrap) return;
      const tip = wrap.querySelector('.chart-tip');
      if (!tip) return;
      tip.hidden = false;
      tip.textContent = tipHost.getAttribute('data-tip') || '';
      const box = wrap.getBoundingClientRect();
      tip.style.left = `${Math.min(box.width - 24, Math.max(8, event.clientX - box.left + 10))}px`;
      tip.style.top = `${Math.max(8, event.clientY - box.top - 28)}px`;
    });
    view.addEventListener('pointerleave', () => {
      document.querySelectorAll('.chart-tip').forEach((tip) => {
        tip.hidden = true;
      });
    });
  }

  async function boot() {
    const theme = localStorage.getItem('campuspulse-theme') || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
    document.documentElement.dataset.theme = theme;
    bindChartTips();
    window.addEventListener('resize', () => {
      if (state.tab === 'admin' && state.adminView === 'analytics') layoutCharts();
    });
    const session = CampusAuth.readSession();
    const zone = checkinZoneFromPath();
    if (zone) sessionStorage.setItem('campuspulse-pending-checkin', zone);
    if (session || zone) showAppShell();
    try {
      state.config = await api('/api/config');
      fillAuthOptions();
      if (session) {
        if (session.expiresAt && session.expiresAt < Date.now() + 60000) {
          await CampusAuth.refresh(state.config);
        }
        await enterApp();
      } else {
        const route = routeFromPath();
        showAuth(['signup', 'verify', 'forgot', 'reset'].includes(route) ? route : 'login');
        if (zone) toast('Sign in to finish the seat check-in');
      }
    } catch (err) {
      showAuth('login');
      showError('login-error', err.message);
    }
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
  }

  boot();
})();
