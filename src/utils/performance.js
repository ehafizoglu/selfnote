/**
 * Completion Performance Analytics Engine
 * Computes completion rate, average/median turnaround time, daily velocity,
 * per-frame breakdown, per-tag breakdown, and turnaround speed distribution.
 */

function parseUtcDate(raw) {
  if (!raw) return null;
  const s = String(raw).trim();
  if (!s) return null;
  const normalized = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/.test(s)
    ? `${s.replace(' ', 'T')}Z`
    : s;
  const d = new Date(normalized);
  return Number.isNaN(d.getTime()) ? null : d;
}

function getLocalDateKey(date, tz, tzOffsetMin) {
  if (!date) return '';
  if (tz && typeof tz === 'string') {
    try {
      const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: tz,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
      }).formatToParts(date);
      const get = (type) => (parts.find(p => p.type === type) || {}).value || '00';
      return `${get('year')}-${get('month')}-${get('day')}`;
    } catch (_) {
      // Invalid timezone -> fall back to offset
    }
  }
  const shifted = new Date(date.getTime() - (Number.isFinite(tzOffsetMin) ? tzOffsetMin : 0) * 60000);
  const pad = (n) => String(n).padStart(2, '0');
  return `${shifted.getUTCFullYear()}-${pad(shifted.getUTCMonth() + 1)}-${pad(shifted.getUTCDate())}`;
}

function formatDayLabel(dateKey, lang) {
  const [y, m, d] = dateKey.split('-');
  if (!y || !m || !d) return dateKey;
  return lang === 'en' ? `${m}/${d}` : `${d}.${m}`;
}

function formatHoursDuration(hours, lang) {
  if (hours === null || hours === undefined || !Number.isFinite(hours)) {
    return lang === 'en' ? '—' : '—';
  }
  const totalMins = Math.max(0, Math.round(hours * 60));
  if (totalMins < 1) return lang === 'en' ? '< 1 min' : '< 1 dk';
  const days = Math.floor(totalMins / 1440);
  const h = Math.floor((totalMins % 1440) / 60);
  const m = totalMins % 60;
  const parts = [];
  if (days > 0) parts.push(lang === 'en' ? `${days}d` : `${days} gün`);
  if (h > 0) parts.push(lang === 'en' ? `${h}h` : `${h} sa`);
  if (m > 0 && days === 0) parts.push(lang === 'en' ? `${m}m` : `${m} dk`);
  return parts.join(' ');
}

function roundHours(hours) {
  return Math.round(hours * 10) / 10;
}

/**
 * Computes performance analytics for a set of list blocks and their tasks.
 * @param {Array} blocks Array of block records (each with `.tasks`)
 * @param {object} options { tz, tzOffsetMin, lang, days }
 */
function computePagePerformance(blocks = [], options = {}) {
  const tz = typeof options.tz === 'string' ? options.tz.trim() : '';
  const tzOffsetMin = Number.isFinite(Number(options.tzOffsetMin)) ? Number(options.tzOffsetMin) : 0;
  const lang = options.lang === 'en' ? 'en' : 'tr';
  const days = Math.max(7, Math.min(30, Number(options.days) || 14));
  const tr = (trText, enText) => (lang === 'en' ? enText : trText);

  const listBlocks = (blocks || []).filter(b => b.type === 'list');
  const allTasks = [];
  const taskById = new Map();

  for (const b of listBlocks) {
    for (const t of (b.tasks || [])) {
      allTasks.push(t);
      taskById.set(t.id, t);
    }
  }

  // Build continuous calendar day slots (oldest -> newest, ending today in user's local timezone)
  const now = new Date();
  const todayKey = getLocalDateKey(now, tz, tzOffsetMin);
  const [ty, tm, td] = todayKey.split('-').map(Number);
  const todayUtcMid = Date.UTC(ty, tm - 1, td);

  const daySlots = [];
  const dayMap = new Map();
  for (let i = days - 1; i >= 0; i--) {
    const dt = new Date(todayUtcMid - i * 86400000);
    const pad = (n) => String(n).padStart(2, '0');
    const key = `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
    const slot = {
      dateKey: key,
      label: formatDayLabel(key, lang),
      created: 0,
      completed: 0,
      net: 0
    };
    daySlots.push(slot);
    dayMap.set(key, slot);
  }

  const last7Keys = new Set(daySlots.slice(-7).map(s => s.dateKey));
  const cutoff30Ms = now.getTime() - 30 * 86400000;

  let completedCount = 0;
  let openCount = 0;
  let completedToday = 0;
  let createdToday = 0;
  let completedLast7d = 0;
  let createdLast7d = 0;
  let completedLast30d = 0;
  let sameDayCount = 0;

  const durationsHours = [];
  const speedCounts = {
    lt1h: 0,
    h1_24: 0,
    d1_3: 0,
    d3_7: 0,
    gt7d: 0
  };

  const frameStats = [];
  const tagMap = new Map();

  function getEffectiveTags(t) {
    const direct = Array.isArray(t.tags) ? t.tags : [];
    if (direct.length > 0) return direct;
    if (t.parent_id) {
      const p = taskById.get(t.parent_id);
      if (p && Array.isArray(p.tags) && p.tags.length > 0) return p.tags;
    }
    return [];
  }

  for (let bIdx = 0; bIdx < listBlocks.length; bIdx++) {
    const b = listBlocks[bIdx];
    const bTasks = b.tasks || [];
    let fDone = 0;
    let fOpen = 0;
    const fHours = [];

    for (const t of bTasks) {
      const isDone = !!t.is_completed;
      const cDate = parseUtcDate(t.created_at);
      const dDate = isDone ? parseUtcDate(t.completed_at) : null;

      if (cDate) {
        const cKey = getLocalDateKey(cDate, tz, tzOffsetMin);
        if (cKey === todayKey) createdToday++;
        if (last7Keys.has(cKey)) createdLast7d++;
        if (dayMap.has(cKey)) dayMap.get(cKey).created++;
      }

      let taskDurH = null;
      if (isDone) {
        completedCount++;
        fDone++;
        if (dDate) {
          const dKey = getLocalDateKey(dDate, tz, tzOffsetMin);
          if (dKey === todayKey) completedToday++;
          if (last7Keys.has(dKey)) completedLast7d++;
          if (dDate.getTime() >= cutoff30Ms) completedLast30d++;
          if (dayMap.has(dKey)) dayMap.get(dKey).completed++;
        }
        if (cDate && dDate) {
          taskDurH = Math.max(0, (dDate.getTime() - cDate.getTime()) / 3600000);
          durationsHours.push(taskDurH);
          fHours.push(taskDurH);
          if (taskDurH <= 24) sameDayCount++;

          if (taskDurH < 1) speedCounts.lt1h++;
          else if (taskDurH <= 24) speedCounts.h1_24++;
          else if (taskDurH <= 72) speedCounts.d1_3++;
          else if (taskDurH <= 168) speedCounts.d3_7++;
          else speedCounts.gt7d++;
        }
      } else {
        openCount++;
        fOpen++;
      }

      const tags = getEffectiveTags(t);
      for (const tg of tags) {
        const key = Number(tg.id) || String(tg.name).toLowerCase();
        let entry = tagMap.get(key);
        if (!entry) {
          entry = {
            id: tg.id,
            name: tg.name,
            color: tg.color || '#6366f1',
            open: 0,
            completed: 0,
            total: 0,
            hours: []
          };
          tagMap.set(key, entry);
        }
        entry.total++;
        if (isDone) {
          entry.completed++;
          if (taskDurH !== null) entry.hours.push(taskDurH);
        } else {
          entry.open++;
        }
      }
    }

    const fTotal = bTasks.length;
    const fAvgH = fHours.length > 0 ? fHours.reduce((a, x) => a + x, 0) / fHours.length : null;
    frameStats.push({
      id: b.id,
      title: (b.title || '').trim() || tr(`Görev Listesi ${bIdx + 1}`, `Task List ${bIdx + 1}`),
      total: fTotal,
      open: fOpen,
      completed: fDone,
      completionRate: fTotal > 0 ? Math.round((fDone / fTotal) * 100) : 0,
      avgHours: fAvgH !== null ? roundHours(fAvgH) : null,
      avgText: fAvgH !== null ? formatHoursDuration(fAvgH, lang) : '—'
    });
  }

  for (const s of daySlots) {
    s.net = s.completed - s.created;
  }

  durationsHours.sort((a, b) => a - b);
  const totalCount = allTasks.length;
  const avgH = durationsHours.length > 0
    ? durationsHours.reduce((a, x) => a + x, 0) / durationsHours.length
    : null;
  let medianH = null;
  if (durationsHours.length > 0) {
    const mid = Math.floor(durationsHours.length / 2);
    medianH = durationsHours.length % 2 === 1
      ? durationsHours[mid]
      : (durationsHours[mid - 1] + durationsHours[mid]) / 2;
  }
  const fastestH = durationsHours.length > 0 ? durationsHours[0] : null;
  const slowestH = durationsHours.length > 0 ? durationsHours[durationsHours.length - 1] : null;

  const byTag = [...tagMap.values()]
    .map(entry => {
      const tAvg = entry.hours.length > 0
        ? entry.hours.reduce((a, x) => a + x, 0) / entry.hours.length
        : null;
      return {
        id: entry.id,
        name: `#${entry.name}`,
        color: entry.color,
        total: entry.total,
        open: entry.open,
        completed: entry.completed,
        completionRate: entry.total > 0 ? Math.round((entry.completed / entry.total) * 100) : 0,
        avgHours: tAvg !== null ? roundHours(tAvg) : null,
        avgText: tAvg !== null ? formatHoursDuration(tAvg, lang) : '—'
      };
    })
    .sort((a, b) => b.total - a.total || b.completed - a.completed);

  const speedBuckets = [
    { key: 'lt1h', label: tr('< 1 Saat', '< 1 Hour'), count: speedCounts.lt1h },
    { key: 'h1_24', label: tr('1 - 24 Saat', '1 - 24 Hours'), count: speedCounts.h1_24 },
    { key: 'd1_3', label: tr('1 - 3 Gün', '1 - 3 Days'), count: speedCounts.d1_3 },
    { key: 'd3_7', label: tr('3 - 7 Gün', '3 - 7 Days'), count: speedCounts.d3_7 },
    { key: 'gt7d', label: tr('7+ Gün', '7+ Days'), count: speedCounts.gt7d }
  ];

  return {
    summary: {
      total: totalCount,
      completed: completedCount,
      open: openCount,
      completionRate: totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0,
      completedToday,
      createdToday,
      completedLast7d,
      createdLast7d,
      completedLast30d,
      sameDayCount,
      sameDayRate: durationsHours.length > 0 ? Math.round((sameDayCount / durationsHours.length) * 100) : 0,
      avgHours: avgH !== null ? roundHours(avgH) : null,
      avgText: formatHoursDuration(avgH, lang),
      medianHours: medianH !== null ? roundHours(medianH) : null,
      medianText: formatHoursDuration(medianH, lang),
      fastestHours: fastestH !== null ? roundHours(fastestH) : null,
      fastestText: formatHoursDuration(fastestH, lang),
      slowestHours: slowestH !== null ? roundHours(slowestH) : null,
      slowestText: formatHoursDuration(slowestH, lang)
    },
    dailySeries: daySlots,
    byFrame: frameStats,
    byTag,
    speedBuckets
  };
}

module.exports = {
  computePagePerformance,
  formatHoursDuration,
  parseUtcDate
};
