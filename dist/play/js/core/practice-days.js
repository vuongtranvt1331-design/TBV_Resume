export const PRACTICE_DAY_MS = 86400000;
export const PRACTICE_WINDOW = 5;

// Reporting uses the Vietnamese calendar. The local SRS day stays unchanged.
export function vietnamPracticeDay(time = Date.now()) {
  return Math.floor((time + 7 * 3600000) / PRACTICE_DAY_MS);
}

const validDay = day => Number.isSafeInteger(day) && day > 0 && day <= 100000000;
const count = value => Number.isSafeInteger(value) && value >= 0;

export function mergePracticeRanges(ranges) {
  const sorted = ranges.filter(range => validDay(range?.start) && validDay(range?.end) && range.start <= range.end)
    .sort((a, b) => a.start - b.start || a.end - b.end);
  const merged = [];
  for (const range of sorted) {
    const previous = merged.at(-1);
    if (previous && previous.end + 1 >= range.start) previous.end = Math.max(previous.end, range.end);
    else merged.push({ start: range.start, end: range.end });
  }
  return merged;
}

export function practiceStreak(ranges, today) {
  const latest = ranges.findLast(range => range.start <= today);
  if (!latest || latest.end < today - 1) return 0;
  return Math.min(latest.end, today) - latest.start + 1;
}

export function normalizePracticeSummary(value) {
  if (!Array.isArray(value?.ranges)) return null;
  const ranges = mergePracticeRanges(value.ranges);
  if (!ranges.length) return null;
  const firstDay = ranges[0].start, lastDay = ranges.at(-1).end;
  const days = {};
  for (const row of Array.isArray(value.days) ? value.days : []) {
    if (validDay(row?.day) && row.day >= lastDay - PRACTICE_WINDOW + 1 && row.day <= lastDay &&
        count(row.newCount) && count(row.reviewCount)) {
      days[row.day] = { day: row.day, newCount: row.newCount, reviewCount: row.reviewCount };
    }
  }
  return { firstDay, lastDay, ranges, days: Object.values(days) };
}

// Store compact stable keys for deduplication, including for legacy vocabulary IDs.
// FNV-1a over the UTF-16 code units is identical across devices.
function practiceWordKey(id) {
  let hash = 14695981039346656037n;
  for (let i = 0; i < id.length; i++) {
    hash = BigInt.asUintN(64, (hash ^ BigInt(id.charCodeAt(i))) * 1099511628211n);
  }
  return hash.toString(36);
}

function keys(value) {
  return new Set(typeof value === 'string' && value ? value.split(',') : []);
}

export function updatePracticeMetadata(stats, attempt, wordId) {
  const day = attempt?.day;
  if (!validDay(day) || !['new', 'review'].includes(attempt.kind) || typeof wordId !== 'string' || !wordId) return null;
  const existing = normalizePracticeSummary(stats.practiceV1);
  const lastDay = Math.max(day, existing?.lastDay || 0);
  const cutoff = lastDay - PRACTICE_WINDOW + 1;
  const seenDay = existing?.ranges.some(range => range.start <= day && day <= range.end);
  if (day < cutoff && seenDay) return null;

  const storage = Object.fromEntries(Object.entries(stats.practiceKeysV1 || {}).filter(([dayKey]) => {
    const recorded = Number(dayKey);
    return validDay(recorded) && cutoff <= recorded && recorded <= lastDay;
  }));
  const days = new Map((existing?.days || []).filter(row => row.day >= cutoff).map(row => [row.day, row]));
  if (day >= cutoff) {
    const entry = storage[day];
    const added = keys(entry?.new), reviewed = keys(entry?.review);
    const id = practiceWordKey(wordId);
    if (added.has(id) || (attempt.kind === 'review' && reviewed.has(id))) return null;
    if (attempt.kind === 'new') {
      added.add(id);
      reviewed.delete(id);
    } else reviewed.add(id);
    storage[day] = { new: [...added].join(','), review: [...reviewed].join(',') };
    days.set(day, { day, newCount: added.size, reviewCount: reviewed.size });
  }
  const ranges = mergePracticeRanges([...(existing?.ranges || []), { start: day, end: day }]);
  return {
    practiceV1: { ranges, streak: practiceStreak(ranges, lastDay), days: [...days.values()].sort((a, b) => a.day - b.day) },
    practiceKeysV1: storage
  };
}

export function practiceWindow(summaries, today) {
  const known = summaries.filter(Boolean);
  const ranges = mergePracticeRanges(known.flatMap(summary => summary.ranges));
  const days = Array.from({ length: PRACTICE_WINDOW }, (_, index) => {
    const day = today - PRACTICE_WINDOW + index + 1;
    let observed = 0, newCount = 0, reviewCount = 0;
    for (const summary of known) {
      if (day < summary.firstDay || day > summary.lastDay || day < summary.lastDay - PRACTICE_WINDOW + 1) continue;
      observed++;
      const entry = summary.days.find(row => row.day === day);
      newCount += entry?.newCount || 0;
      reviewCount += entry?.reviewCount || 0;
    }
    return { day, newCount: observed ? newCount : null, reviewCount: observed ? reviewCount : null,
      partial: observed > 0 && observed < summaries.length };
  });
  return {
    days,
    streak: known.length ? practiceStreak(ranges, today) : null,
    partial: known.length > 0 && known.length < summaries.length
  };
}
