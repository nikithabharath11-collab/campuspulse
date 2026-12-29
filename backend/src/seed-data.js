'use strict';

const { BLOCKS, MESSES, ZONES } = require('./campus');

const MEALS = ['breakfast', 'lunch', 'snacks', 'dinner'];

const BOARD_CATEGORIES = ['lost-found', 'cab-split', 'study-pod'];

const TTL = {
  wifiReportHours: 2,
  libraryCheckinHours: 2,
  cabSplitHours: 24,
  studyPodHours: 12,
  lostFoundDays: 7,
};

function hoursFromNow(nowMs, hours) {
  return Math.floor(nowMs / 1000) + Math.round(hours * 3600);
}

function daysFromNow(nowMs, days) {
  return hoursFromNow(nowMs, days * 24);
}

function isoMinutesAgo(nowMs, minutes) {
  return new Date(nowMs - minutes * 60 * 1000).toISOString();
}

function mealCatalog() {
  return {
    'north-veg': {
      breakfast: {
        dishes: ['Aloo paratha', 'Curd', 'Masala chai'],
        crowd: 'Moderate',
        ratingSum: 38,
        ratingCount: 10,
        skipCount: 6,
        flags: [],
      },
      lunch: {
        dishes: ['Rajma', 'Jeera rice', 'Roti', 'Salad'],
        crowd: 'Peak',
        ratingSum: 29,
        ratingCount: 11,
        skipCount: 14,
        flags: ['quality', 'hygiene'],
      },
      snacks: {
        dishes: ['Samosa', 'Filter coffee'],
        crowd: 'Moderate',
        ratingSum: 32,
        ratingCount: 8,
        skipCount: 3,
        flags: [],
      },
      dinner: {
        dishes: ['Paneer butter masala', 'Dal tadka', 'Phulka'],
        crowd: 'Moderate',
        ratingSum: 41,
        ratingCount: 10,
        skipCount: 5,
        flags: [],
      },
    },
    'south-nonveg': {
      breakfast: {
        dishes: ['Idli', 'Sambar', 'Coconut chutney'],
        crowd: 'Low',
        ratingSum: 44,
        ratingCount: 10,
        skipCount: 2,
        flags: [],
      },
      lunch: {
        dishes: ['Meals', 'Chicken curry', 'Rasam', 'Buttermilk'],
        crowd: 'Moderate',
        ratingSum: 45,
        ratingCount: 11,
        skipCount: 4,
        flags: [],
      },
      snacks: {
        dishes: ['Bonda', 'Tea'],
        crowd: 'Low',
        ratingSum: 34,
        ratingCount: 8,
        skipCount: 1,
        flags: [],
      },
      dinner: {
        dishes: ['Egg roast', 'Appam', 'Stew'],
        crowd: 'Moderate',
        ratingSum: 42,
        ratingCount: 10,
        skipCount: 3,
        flags: [],
      },
    },
    special: {
      breakfast: {
        dishes: ['Poha', 'Sprouts', 'Banana'],
        crowd: 'Low',
        ratingSum: 36,
        ratingCount: 8,
        skipCount: 2,
        flags: [],
      },
      lunch: {
        dishes: ['Veg biryani', 'Raita', 'Mirchi ka salan'],
        crowd: 'Low',
        ratingSum: 44,
        ratingCount: 10,
        skipCount: 1,
        flags: [],
      },
      snacks: {
        dishes: ['Corn chaat', 'Lemon soda'],
        crowd: 'Low',
        ratingSum: 35,
        ratingCount: 8,
        skipCount: 1,
        flags: [],
      },
      dinner: {
        dishes: ['Pasta', 'Garlic bread', 'Soup'],
        crowd: 'Moderate',
        ratingSum: 40,
        ratingCount: 9,
        skipCount: 2,
        flags: [],
      },
    },
    'night-canteen': {
      breakfast: {
        dishes: ['Omelette', 'Toast', 'Coffee'],
        crowd: 'Low',
        ratingSum: 33,
        ratingCount: 8,
        skipCount: 1,
        flags: [],
      },
      lunch: {
        dishes: ['Maggi', 'Cheese sandwich'],
        crowd: 'Low',
        ratingSum: 31,
        ratingCount: 8,
        skipCount: 2,
        flags: [],
      },
      snacks: {
        dishes: ['Frankie', 'Cold coffee'],
        crowd: 'Moderate',
        ratingSum: 39,
        ratingCount: 10,
        skipCount: 2,
        flags: [],
      },
      dinner: {
        dishes: ['Egg bhurji', 'Parotta', 'Filter coffee'],
        crowd: 'Peak',
        ratingSum: 43,
        ratingCount: 11,
        skipCount: 4,
        flags: [],
      },
    },
  };
}

function buildSeedItems(nowMs = Date.now()) {
  const items = [];
  const wifiBlocks = [
    { id: 'A', status: 'Fast', speedMbps: 48, issueCount: 0 },
    { id: 'B', status: 'Slow', speedMbps: 8, issueCount: 2 },
    { id: 'C', status: 'Outage', speedMbps: 0, issueCount: 3 },
    { id: 'D', status: 'Fast', speedMbps: 36, issueCount: 0 },
    { id: 'E', status: 'Fast', speedMbps: 42, issueCount: 1 },
    { id: 'F', status: 'Slow', speedMbps: 11, issueCount: 2 },
    { id: 'G', status: 'Fast', speedMbps: 39, issueCount: 0 },
    { id: 'H', status: 'Slow', speedMbps: 6, issueCount: 1 },
  ];

  for (const block of BLOCKS) {
    const live = wifiBlocks.find((b) => b.id === block.id);
    items.push({
      pk: 'WIFI',
      sk: `BLOCK#${block.id}`,
      entity: 'wifi-block',
      blockId: block.id,
      name: block.name,
      shortName: block.shortName,
      wing: block.wing,
      sample: true,
      status: live.status,
      speedMbps: live.speedMbps,
      issueCount: live.issueCount,
      updatedAt: isoMinutesAgo(nowMs, 12),
    });
  }

  const reports = [
    { id: 'wr-c1', block: 'C', floor: 2, status: 'Outage', speedMbps: 0, issueTag: 'No connectivity', minutesAgo: 78 },
    { id: 'wr-c2', block: 'C', floor: 1, status: 'Outage', speedMbps: 0, issueTag: 'Hostel LAN down', minutesAgo: 51 },
    { id: 'wr-c3', block: 'C', floor: 3, status: 'Outage', speedMbps: 1, issueTag: 'No connectivity', minutesAgo: 22 },
    { id: 'wr-b1', block: 'B', floor: 2, status: 'Slow', speedMbps: 7, issueTag: 'High latency', minutesAgo: 64 },
    { id: 'wr-b2', block: 'B', floor: 0, status: 'Slow', speedMbps: 9, issueTag: 'Evening congestion', minutesAgo: 33 },
    { id: 'wr-f1', block: 'F', floor: 1, status: 'Slow', speedMbps: 10, issueTag: 'Weak signal', minutesAgo: 40 },
    { id: 'wr-f2', block: 'F', floor: 2, status: 'Slow', speedMbps: 12, issueTag: 'Drops on video calls', minutesAgo: 18 },
    { id: 'wr-h1', block: 'H', floor: 1, status: 'Slow', speedMbps: 6, issueTag: 'Weak signal', minutesAgo: 27 },
    { id: 'wr-e1', block: 'E', floor: 3, status: 'Fast', speedMbps: 41, issueTag: 'Brief drop, recovered', minutesAgo: 90 },
  ];

  for (const report of reports) {
    items.push({
      pk: `WIFI#${report.block}`,
      sk: `REPORT#${report.id}`,
      entity: 'wifi-report',
      id: report.id,
      block: report.block,
      floor: report.floor,
      status: report.status,
      speedMbps: report.speedMbps,
      issueTag: report.issueTag,
      note: '',
      sample: true,
      createdAt: isoMinutesAgo(nowMs, report.minutesAgo),
      ttl: hoursFromNow(nowMs, TTL.wifiReportHours),
    });
  }

  items.push(...buildSampleTickets(nowMs));

  const catalog = mealCatalog();
  for (const mess of MESSES) {
    items.push({
      pk: 'MESS',
      sk: `MESS#${mess.id}`,
      entity: 'mess',
      messId: mess.id,
      name: mess.name,
      cuisine: mess.cuisine,
      sample: true,
    });
    for (const meal of MEALS) {
      const data = catalog[mess.id][meal];
      const dishVotes = {};
      data.dishes.forEach((dish, index) => {
        dishVotes[dish] = 2 + ((index * 3 + mess.id.length) % 7);
      });
      items.push({
        pk: `MESS#${mess.id}`,
        sk: `MEAL#${meal}`,
        entity: 'mess-meal',
        messId: mess.id,
        meal,
        dishes: data.dishes,
        dishVotes,
        tagVotes: {
          'Must-Try': 5,
          Skip: data.flags.length ? 3 : 1,
          Cold: data.flags.includes('quality') ? 4 : 0,
          'Refill Needed': data.flags.includes('hygiene') ? 3 : 1,
        },
        crowd: data.crowd,
        ratingSum: data.ratingSum,
        ratingCount: data.ratingCount,
        skipCount: data.skipCount,
        flags: data.flags,
        sample: true,
      });
    }
  }

  const reviews = [
    {
      id: 'rv-1',
      messId: 'north-veg',
      meal: 'lunch',
      stars: 2,
      tags: ['Skip', 'Cold'],
      comment: 'Rajma arrived lukewarm and the rice was sitting too long on the counter.',
      minutesAgo: 46,
    },
    {
      id: 'rv-2',
      messId: 'north-veg',
      meal: 'lunch',
      stars: 2,
      tags: ['Refill Needed'],
      comment: 'Roti station ran empty twice during the 1 pm rush.',
      minutesAgo: 31,
    },
    {
      id: 'rv-3',
      messId: 'south-nonveg',
      meal: 'lunch',
      stars: 5,
      tags: ['Must-Try'],
      comment: 'Chicken curry had proper heat today. Rasam was clean and hot.',
      minutesAgo: 28,
    },
    {
      id: 'rv-4',
      messId: 'special',
      meal: 'lunch',
      stars: 4,
      tags: ['Must-Try'],
      comment: 'Veg biryani was served hot and the raita was fresh.',
      minutesAgo: 19,
    },
    {
      id: 'rv-5',
      messId: 'night-canteen',
      meal: 'dinner',
      stars: 5,
      tags: ['Must-Try'],
      comment: 'Filter coffee at the night canteen was hot and the parotta was fresh.',
      minutesAgo: 12,
    },
  ];

  for (const review of reviews) {
    items.push({
      pk: `MESS#${review.messId}`,
      sk: `REVIEW#${review.id}`,
      entity: 'mess-review',
      id: review.id,
      messId: review.messId,
      meal: review.meal,
      stars: review.stars,
      tags: review.tags,
      comment: review.comment,
      sample: true,
      createdAt: isoMinutesAgo(nowMs, review.minutesAgo),
    });
  }

  const occupancy = {
    '1f-reference': 41,
    '2f-silent': 22,
    '3f-group': 52,
    '4f-power': 29,
    'reading-247': 17,
  };

  for (const zone of ZONES) {
    items.push({
      pk: 'LIBRARY',
      sk: `ZONE#${zone.id}`,
      entity: 'library-zone',
      zoneId: zone.id,
      name: zone.name,
      floor: zone.floor,
      capacity: zone.capacity,
      baseOccupied: occupancy[zone.id],
      ac: zone.ac,
      noise: zone.noise,
      outlets: zone.outlets,
      wifiHint: zone.wifiHint,
      sample: true,
    });
  }

  items.push({
    pk: 'LIBRARY#2f-silent',
    sk: 'CHECKIN#seed-silent-1',
    entity: 'library-checkin',
    id: 'seed-silent-1',
    zoneId: '2f-silent',
    sample: true,
    createdAt: isoMinutesAgo(nowMs, 35),
    ttl: hoursFromNow(nowMs, TTL.libraryCheckinHours),
  });
  items.push({
    pk: 'LIBRARY#3f-group',
    sk: 'CHECKIN#seed-group-1',
    entity: 'library-checkin',
    id: 'seed-group-1',
    zoneId: '3f-group',
    sample: true,
    createdAt: isoMinutesAgo(nowMs, 20),
    ttl: hoursFromNow(nowMs, TTL.libraryCheckinHours),
  });

  const posts = [
    {
      id: 'lf-1',
      category: 'lost-found',
      title: 'ID card near Silver Jubilee Tower',
      details: 'Blue lanyard found after the morning class. Name starts with A.',
      location: 'Silver Jubilee Tower',
      hoursLeft: 140,
      ttl: daysFromNow(nowMs, TTL.lostFoundDays),
      claimed: false,
      joins: 0,
    },
    {
      id: 'lf-2',
      category: 'lost-found',
      title: 'USB-C charger, 65W',
      details: 'Left on a reading-hall desk yesterday evening. Black braided cable.',
      location: 'Periyar EVR Central Library',
      hoursLeft: 120,
      ttl: daysFromNow(nowMs, TTL.lostFoundDays),
      claimed: false,
      joins: 0,
    },
    {
      id: 'lf-3',
      category: 'lost-found',
      title: 'Steel water bottle with hostel sticker',
      details: 'Sage bottle with a hostel sticker on the base. Found in the mess queue.',
      location: 'Veg Mess',
      hoursLeft: 96,
      ttl: daysFromNow(nowMs, TTL.lostFoundDays),
      claimed: false,
      joins: 0,
    },
    {
      id: 'cab-1',
      category: 'cab-split',
      title: 'Cab to Katpadi Junction',
      details: 'Leaving campus after the evening lab. Two seats open.',
      location: 'Technology Tower',
      destination: 'Katpadi Junction',
      departure: '18:40',
      openSeats: 2,
      fareSplit: 180,
      hoursLeft: 8,
      ttl: hoursFromNow(nowMs, 8),
      claimed: false,
      joins: 1,
    },
    {
      id: 'cab-2',
      category: 'cab-split',
      title: 'Early cab to Chennai Airport',
      details: 'Flight at 8:10. Need two more to keep the split fair.',
      location: 'Silver Jubilee Tower',
      destination: 'Chennai Airport',
      departure: '05:10',
      openSeats: 2,
      fareSplit: 620,
      hoursLeft: 16,
      ttl: hoursFromNow(nowMs, 16),
      claimed: false,
      joins: 1,
    },
    {
      id: 'cab-3',
      category: 'cab-split',
      title: 'Weekend cab toward Bengaluru',
      details: 'Saturday morning departure. One seat left.',
      location: 'Pearl Research Park',
      destination: 'Bengaluru',
      departure: 'Sat 07:00',
      openSeats: 1,
      fareSplit: 890,
      hoursLeft: 22,
      ttl: hoursFromNow(nowMs, 22),
      claimed: false,
      joins: 2,
    },
    {
      id: 'pod-1',
      category: 'study-pod',
      title: 'Graphs revision pod',
      details: 'Graphs and hashing. Two spots left, quiet discussion only.',
      location: 'Second Floor Reading Hall',
      subject: 'Graphs',
      zone: 'Second Floor Reading Hall',
      openSpots: 2,
      hoursLeft: 9,
      ttl: hoursFromNow(nowMs, 9),
      claimed: false,
      joins: 2,
    },
    {
      id: 'pod-2',
      category: 'study-pod',
      title: 'Network theorems pod',
      details: 'Problem sheet on network theorems. Discussion room on the third floor.',
      location: 'Third Floor Discussion Rooms',
      subject: 'Networks',
      zone: 'Third Floor Discussion Rooms',
      openSpots: 3,
      hoursLeft: 6,
      ttl: hoursFromNow(nowMs, 6),
      claimed: false,
      joins: 1,
    },
    {
      id: 'pod-3',
      category: 'study-pod',
      title: 'Series tutorial catch-up',
      details: 'Series and multivariable drills before Friday.',
      location: 'First Floor Reference Reading Hall',
      subject: 'Series',
      zone: 'First Floor Reference Reading Hall',
      openSpots: 4,
      hoursLeft: 11,
      ttl: hoursFromNow(nowMs, 11),
      claimed: false,
      joins: 0,
    },
  ];

  for (const post of posts) {
    items.push({
      pk: 'BOARD',
      sk: `POST#${post.category}#${post.id}`,
      entity: 'board-post',
      ...post,
      sample: true,
      createdAt: isoMinutesAgo(nowMs, 50),
    });
  }

  items.push(...buildSampleExtras(nowMs).filter((item) => item.entity !== 'wifi-escalation'));

  items.push({
    pk: 'META',
    sk: 'SEED',
    entity: 'meta',
    version: 4,
    seededAt: new Date(nowMs).toISOString(),
  });

  return items;
}

const SAMPLE_VERSION = 4;
const SAMPLE_TICKET_HOURS = 14 * 24;

function istDay(nowMs) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(nowMs));
}

function istIso(day, hour, minute = 10) {
  return new Date(`${day}T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:00+05:30`).toISOString();
}

function sampleTicketText(blockName, status) {
  return [
    'IT HELPDESK ESCALATION TICKET',
    'CampusPulse Auto-Escalation',
    '--------------------------------',
    `Block: ${blockName}`,
    'Issue: Hostel Wi-Fi outage',
    'Trigger: 3 student outage reports within 2 hours',
    'Severity: High — residential block offline',
    `Status: ${status.replace('_', ' ')}`,
    'Requested action: Dispatch network engineer, check block switch and access points.',
    'Please acknowledge this ticket and share an ETA with the hostel council.',
    'Sample data for the judges demo. Not a live campus incident.',
  ].join('\n');
}

function buildSampleTickets(nowMs = Date.now()) {
  const tickets = [
    { block: 'C', blockName: 'MH-C Rabindranath Tagore', status: 'open', reportCount: 3, createdMinutesAgo: 22 },
    { block: 'B', blockName: 'MH-B Swami Vivekananda', status: 'in_progress', reportCount: 3, createdMinutesAgo: 180 },
    { block: 'F', blockName: "Ladies' Hostel B", status: 'resolved', reportCount: 4, createdMinutesAgo: 420, resolvedMinutesAgo: 95 },
    { block: 'H', blockName: "Ladies' Hostel D", status: 'open', reportCount: 3, createdMinutesAgo: 70 },
  ];
  return tickets.map((ticket) => ({
    pk: `WIFI#${ticket.block}`,
    sk: 'ESCALATION',
    entity: 'wifi-escalation',
    block: ticket.block,
    blockName: ticket.blockName,
    reportCount: ticket.reportCount,
    status: ticket.status,
    sample: true,
    reporterSubs: [],
    createdAt: isoMinutesAgo(nowMs, ticket.createdMinutesAgo),
    updatedAt: isoMinutesAgo(nowMs, ticket.resolvedMinutesAgo || 12),
    resolvedAt: ticket.resolvedMinutesAgo ? isoMinutesAgo(nowMs, ticket.resolvedMinutesAgo) : null,
    ticket: sampleTicketText(ticket.blockName, ticket.status),
    ttl: hoursFromNow(nowMs, SAMPLE_TICKET_HOURS),
  }));
}

function buildSampleEvents(nowMs = Date.now()) {
  const events = [
    {
      id: 'sample-ev-1',
      title: 'Sample: evening reading-hall hours',
      venue: 'Periyar EVR Central Library',
      category: 'library',
      hoursAhead: 26,
    },
    {
      id: 'sample-ev-2',
      title: 'Sample: academic help desk',
      venue: 'Technology Tower',
      category: 'academic',
      hoursAhead: 72,
    },
    {
      id: 'sample-ev-3',
      title: 'Sample: hostel council desk',
      venue: 'Food Court',
      category: 'hostel',
      hoursAhead: 120,
    },
    {
      id: 'sample-ev-4',
      title: 'Sample: mess feedback hour',
      venue: 'GDN Canteen',
      category: 'mess',
      hoursAhead: 168,
    },
    {
      id: 'sample-ev-5',
      title: 'Sample: campus notice board briefing',
      venue: 'Silver Jubilee Tower',
      category: 'notice',
      hoursAhead: 240,
    },
    {
      id: 'sample-ev-6',
      title: 'Sample: research block open hour',
      venue: 'Pearl Research Park',
      category: 'academic',
      hoursAhead: 312,
    },
  ];
  return events.map((event) => {
    const startsAt = new Date(nowMs + event.hoursAhead * 3600000).toISOString();
    return {
      pk: 'EVENT',
      sk: `EVENT#${event.id}`,
      entity: 'event',
      id: event.id,
      title: event.title,
      venue: event.venue,
      category: event.category,
      startsAt,
      link: '',
      postedBy: 'sample',
      postedByName: 'Campus staff',
      sample: true,
      createdAt: new Date(nowMs).toISOString(),
      ttl: Math.floor(Date.parse(startsAt) / 1000) + 2 * 3600,
    };
  });
}

function buildSampleReviews(nowMs = Date.now()) {
  const reviews = [
    {
      id: 'rv-6',
      messId: 'north-veg',
      meal: 'breakfast',
      stars: 4,
      tags: ['Must-Try'],
      comment: 'Sample note: aloo paratha was hot and the chai was fresh.',
      minutesAgo: 80,
    },
    {
      id: 'rv-7',
      messId: 'south-nonveg',
      meal: 'breakfast',
      stars: 5,
      tags: ['Must-Try'],
      comment: 'Sample note: idli and sambar were served hot at the breakfast counter.',
      minutesAgo: 64,
    },
    {
      id: 'rv-8',
      messId: 'special',
      meal: 'snacks',
      stars: 4,
      tags: ['Must-Try'],
      comment: 'Sample note: corn chaat was crisp and the lemon soda was cold.',
      minutesAgo: 41,
    },
    {
      id: 'rv-9',
      messId: 'night-canteen',
      meal: 'snacks',
      stars: 3,
      tags: [],
      comment: 'Sample note: frankie was fine, cold coffee took a while.',
      minutesAgo: 27,
    },
  ];
  return reviews.map((review) => ({
    pk: `MESS#${review.messId}`,
    sk: `REVIEW#${review.id}`,
    entity: 'mess-review',
    id: review.id,
    messId: review.messId,
    meal: review.meal,
    stars: review.stars,
    tags: review.tags,
    comment: review.comment,
    sample: true,
    createdAt: isoMinutesAgo(nowMs, review.minutesAgo),
  }));
}

function buildSampleAnalytics(nowMs = Date.now()) {
  const items = [];
  const blocks = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
  for (let dayOffset = 13; dayOffset >= 0; dayOffset -= 1) {
    const dayMs = nowMs - dayOffset * 86400000;
    const day = istDay(dayMs);
    for (let n = 0; n < 2; n += 1) {
      const hour = (9 + dayOffset + n * 6) % 24;
      items.push({
        pk: 'ANALYTICS',
        sk: `SAMPLE#WIFI#${day}#${n}`,
        entity: 'analytics-wifi-reading',
        block: blocks[(dayOffset + n) % blocks.length],
        createdAt: istIso(day, hour, 12 + n),
        sample: true,
        ttl: daysFromNow(nowMs, 14),
      });
    }
    items.push({
      pk: 'ANALYTICS',
      sk: `OCC#sample-${day}`,
      entity: 'occupancy-snapshot',
      occupied: 132 + ((13 - dayOffset) % 7) * 8,
      capacity: 288,
      createdAt: istIso(day, 18, 0),
      sample: true,
      ttl: daysFromNow(nowMs, 14),
    });
  }
  return items;
}

function buildSampleExtras(nowMs = Date.now()) {
  return [
    ...buildSampleTickets(nowMs),
    ...buildSampleEvents(nowMs),
    ...buildSampleReviews(nowMs),
    ...buildSampleAnalytics(nowMs),
  ];
}

module.exports = {
  BLOCKS,
  MESSES,
  MEALS,
  ZONES,
  BOARD_CATEGORIES,
  TTL,
  SAMPLE_VERSION,
  buildSeedItems,
  buildSampleExtras,
  istDay,
};
