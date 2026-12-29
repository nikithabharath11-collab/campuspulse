'use strict';

const WIFI_SCORE = { Fast: 100, Slow: 52, Outage: 8 };

function clamp(n, min, max) {
  return Math.max(min, Math.min(max, n));
}

function round(n) {
  return Math.round(n);
}

function currentMeal(now = new Date()) {
  const istMinutes = ((now.getUTCHours() * 60 + now.getUTCMinutes() + 330) % 1440);
  if (istMinutes >= 7 * 60 && istMinutes < 10 * 60 + 30) return 'breakfast';
  if (istMinutes >= 12 * 60 && istMinutes < 15 * 60) return 'lunch';
  if (istMinutes >= 16 * 60 && istMinutes < 18 * 60) return 'snacks';
  if (istMinutes >= 19 * 60 && istMinutes < 22 * 60 + 30) return 'dinner';
  if (istMinutes >= 22 * 60 + 30 || istMinutes < 7 * 60) return 'dinner';
  if (istMinutes < 12 * 60) return 'breakfast';
  if (istMinutes < 16 * 60) return 'lunch';
  return 'snacks';
}

function wifiHealthScore(blocks) {
  if (!blocks.length) return 0;
  const total = blocks.reduce((sum, block) => sum + (WIFI_SCORE[block.status] ?? 40), 0);
  return total / blocks.length;
}

function messSatisfactionScore(meals) {
  const rated = meals.filter((meal) => meal.ratingCount > 0);
  if (!rated.length) return 60;
  const avgStars =
    rated.reduce((sum, meal) => sum + meal.ratingSum / meal.ratingCount, 0) / rated.length;
  return clamp(avgStars * 20, 0, 100);
}

function libraryAvailabilityScore(zones) {
  const capacity = zones.reduce((sum, zone) => sum + zone.capacity, 0);
  const open = zones.reduce((sum, zone) => sum + zone.openSeats, 0);
  if (!capacity) return 0;
  return (open / capacity) * 100;
}

function computePulseScore({ wifiBlocks, meals, libraryZones }) {
  const wifi = wifiHealthScore(wifiBlocks);
  const mess = messSatisfactionScore(meals);
  const library = libraryAvailabilityScore(libraryZones);
  const score = round(0.4 * wifi + 0.3 * mess + 0.3 * library);
  return {
    score: clamp(score, 0, 100),
    breakdown: {
      wifi: round(wifi),
      mess: round(mess),
      library: round(library),
    },
  };
}

function hoursUntil(ttl, nowSec = Math.floor(Date.now() / 1000)) {
  if (!ttl) return null;
  return Math.max(0, Math.round(((Number(ttl) - nowSec) / 3600) * 10) / 10);
}

function expiryLabel(ttl, nowSec = Math.floor(Date.now() / 1000)) {
  const hours = hoursUntil(ttl, nowSec);
  if (hours == null) return null;
  if (hours < 1) {
    const mins = Math.max(1, Math.round(hours * 60));
    return `Expires in ${mins}m`;
  }
  if (hours < 24) return `Expires in ${Math.round(hours)}h`;
  const days = Math.round(hours / 24);
  return `Expires in ${days}d`;
}

function campusWifiStrong(wifiBlocks) {
  const healthy = wifiBlocks.filter((b) => b.status === 'Fast').length;
  return healthy >= Math.ceil(wifiBlocks.length / 2);
}

function recommendBestMove({ wifiBlocks, messes, meals, libraryZones, boardPosts, meal, now = new Date() }) {
  const mealName = meal || currentMeal(now);
  const mealRows = meals.filter((row) => row.meal === mealName);
  const peakMess = mealRows.find((row) => row.crowd === 'Peak');
  const calmMess = [...mealRows]
    .filter((row) => row.crowd !== 'Peak')
    .sort((a, b) => {
      const crowdRank = { Low: 0, Moderate: 1, Peak: 2 };
      const ratingA = a.ratingCount ? a.ratingSum / a.ratingCount : 0;
      const ratingB = b.ratingCount ? b.ratingSum / b.ratingCount : 0;
      return crowdRank[a.crowd] - crowdRank[b.crowd] || ratingB - ratingA;
    })[0];

  const outageBlocks = wifiBlocks.filter((b) => b.status === 'Outage');
  const quietZones = libraryZones
    .filter((zone) => zone.openSeats > 0 && (zone.noise === 'Silent' || zone.noise === 'Quiet'))
    .sort((a, b) => {
      const noiseRank = { Silent: 0, Quiet: 1 };
      return (noiseRank[a.noise] ?? 2) - (noiseRank[b.noise] ?? 2) || b.openSeats - a.openSeats;
    });
  const strongWifi = campusWifiStrong(wifiBlocks);
  const openPods = (boardPosts || []).filter(
    (post) => post.category === 'study-pod' && Number(post.openSpots) > 0
  );

  if (outageBlocks.length && quietZones.length && strongWifi) {
    const zone = quietZones[0];
    const block = outageBlocks[0];
    return {
      module: 'library',
      title: `Work from ${zone.name}`,
      reason: `${block.name} Wi-Fi is down. ${zone.name} has ${zone.openSeats} open seats, ${zone.noise.toLowerCase()} air, and campus Wi-Fi is holding elsewhere.`,
      action: 'Open Library',
      target: zone.zoneId,
    };
  }

  if (peakMess && calmMess) {
    const peakMeta = messes.find((m) => m.messId === peakMess.messId);
    const calmMeta = messes.find((m) => m.messId === calmMess.messId);
    return {
      module: 'mess',
      title: `${peakMeta ? peakMeta.name : 'A mess'} is at peak crowd`,
      reason: `Skip the queue and try ${calmMeta ? calmMeta.name : 'another mess'} (${calmMess.crowd.toLowerCase()} crowd) or wait 15 minutes for the rush to thin.`,
      action: 'Open Mess Pulse',
      target: calmMess.messId,
    };
  }

  if (quietZones.length && strongWifi) {
    const zone = quietZones.find((z) => z.noise === 'Silent') || quietZones[0];
    return {
      module: 'library',
      title: `${zone.name} is the quiet seat right now`,
      reason: `${zone.openSeats} seats open, AC ${zone.ac.toLowerCase()}, ${zone.noise.toLowerCase()} floor, and campus Wi-Fi is strong enough for a long sitting.`,
      action: 'Check in',
      target: zone.zoneId,
    };
  }

  if (openPods.length) {
    const pod = openPods[0];
    return {
      module: 'board',
      title: `Join the ${pod.subject} study pod`,
      reason: `${pod.openSpots} spots left in ${pod.zone}. A shared table beats hunting for a lone desk.`,
      action: 'Open Quick-Board',
      target: pod.id,
    };
  }

  const slow = wifiBlocks.filter((b) => b.status !== 'Fast');
  if (slow.length) {
    return {
      module: 'wifi',
      title: 'Check hostel Wi-Fi before you settle in',
      reason: `${slow.length} blocks are reporting slow or down links. File a reading if your floor is one of them.`,
      action: 'Open Wi-Fi',
      target: slow[0].blockId,
    };
  }

  return {
    module: 'pulse',
    title: 'Campus is steady — keep the easy path',
    reason: 'Wi-Fi, mess, and library readings are balanced. Pick a quiet floor if you need a long study block.',
    action: 'Stay on Pulse',
    target: null,
  };
}

function detectAnomalies({ wifiReports, libraryZones, meals, messes, nowMs = Date.now() }) {
  const alerts = [];
  const windowStart = nowMs - 2 * 60 * 60 * 1000;
  const outagesByBlock = {};

  for (const report of wifiReports) {
    if (report.status !== 'Outage') continue;
    const created = Date.parse(report.createdAt);
    if (Number.isNaN(created) || created < windowStart) continue;
    outagesByBlock[report.block] = (outagesByBlock[report.block] || 0) + 1;
  }

  for (const [block, count] of Object.entries(outagesByBlock)) {
    if (count >= 3) {
      alerts.push({
        id: `wifi-${block}`,
        severity: 'high',
        module: 'wifi',
        title: `Wi-Fi outage cluster in Block ${block}`,
        detail: `${count} outage reports landed in the last 2 hours. An IT escalation ticket is ready to copy.`,
      });
    }
  }

  for (const zone of libraryZones) {
    const occupancy = zone.capacity ? zone.occupied / zone.capacity : 0;
    if (occupancy > 0.85) {
      alerts.push({
        id: `lib-${zone.zoneId}`,
        severity: 'medium',
        module: 'library',
        title: `${zone.name} ${/s$/i.test(zone.name) ? 'are' : 'is'} above 85% capacity`,
        detail: `${zone.occupied} of ${zone.capacity} seats are taken. Try a quieter floor with open desks.`,
      });
    }
  }

  const flagsByMess = {};
  for (const meal of meals) {
    const flags = meal.flags || [];
    if (!flags.length) continue;
    flagsByMess[meal.messId] = (flagsByMess[meal.messId] || 0) + flags.length;
  }
  for (const [messId, count] of Object.entries(flagsByMess)) {
    if (count >= 2) {
      const mess = messes.find((m) => m.messId === messId);
      alerts.push({
        id: `mess-${messId}`,
        severity: 'medium',
        module: 'mess',
        title: `${mess ? mess.name : messId} has repeated hygiene or quality flags`,
        detail: `${count} flags are open on recent meals. Check ratings before you join the queue.`,
      });
    }
  }

  return alerts;
}

function buildEscalationTicket({ blockId, blockName, reports }) {
  const floors = [...new Set(reports.map((r) => r.floor))].sort((a, b) => a - b);
  const tags = [...new Set(reports.map((r) => r.issueTag).filter(Boolean))];
  return [
    'IT HELPDESK ESCALATION TICKET',
    'CampusPulse Auto-Escalation',
    '--------------------------------',
    `Block: ${blockName || `Block ${blockId}`}`,
    'Issue: Hostel Wi-Fi outage',
    `Trigger: ${reports.length} student outage reports within 2 hours`,
    `Floors mentioned: ${floors.join(', ') || 'n/a'}`,
    `Issue tags: ${tags.join(', ') || 'No connectivity'}`,
    'Severity: High — residential block offline',
    'Requested action: Dispatch network engineer, check the block switch and access points.',
    'Please acknowledge this ticket and share an ETA with the hostel council.',
  ].join('\n');
}

function wasteKg(skipCount) {
  return Math.round(Number(skipCount || 0) * 0.35 * 100) / 100;
}

module.exports = {
  currentMeal,
  computePulseScore,
  recommendBestMove,
  detectAnomalies,
  buildEscalationTicket,
  wasteKg,
  hoursUntil,
  expiryLabel,
  wifiHealthScore,
  messSatisfactionScore,
  libraryAvailabilityScore,
};
