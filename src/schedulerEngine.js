const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const cushionPresets = [
  { key: 'tight', label: 'Minimal', minutes: 15 },
  { key: 'medium', label: 'Medium', minutes: 45 },
  { key: 'loose', label: 'Longer', minutes: 90 },
];

export function minimumCushion(rule) {
  if (Number.isInteger(rule.cushionMinutes) && rule.cushionMinutes > 0) return rule.cushionMinutes;
  return cushionPresets.find(preset => preset.key === rule.cushion)?.minutes ?? 45;
}

function hashSeed(value) {
  let hash = 2166136261;
  for (const char of String(value)) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  return hash >>> 0;
}

function seededRandom(seed) {
  let state = hashSeed(seed) || 1;
  return () => {
    state += 0x6D2B79F5;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

const minutes = (time) => { const [hour, minute] = String(time || '').split(':').map(Number); return hour * 60 + minute; };
const time = (value) => `${String(Math.floor(value / 60)).padStart(2, '0')}:${String(value % 60).padStart(2, '0')}`;
const dateKey = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
const isOffDay = (rule) => !rule?.enabled || String(rule.type).toLowerCase() === 'off';

// Pack first to establish capacity. Move blocks backwards from the finish,
// keeping each original slot feasible even when a break interrupts the day.
function spreadBlocks(blocks, latestStart, gap, unavailable) {
  if (blocks.length < 2) return;
  const finish = latestStart + blocks.at(-1).duration;
  const free = finish - minutes(blocks[0].time) - blocks.reduce((sum, b) => sum + b.duration, 0);
  let limit = finish;
  let idealEnd = finish;
  for (let i = blocks.length - 1; i > 0; i--) {
    const block = blocks[i];
    const earliest = minutes(block.time);
    const ideal = idealEnd - block.duration;
    const latest = limit - block.duration;
    let best = earliest;
    for (let start = latest; start >= earliest; start--) {
      if (unavailable.some(item => start < item.end && start + block.duration > item.start)) continue;
      if (Math.abs(start - ideal) <= Math.abs(best - ideal)) best = start;
      if (start <= ideal) break;
    }
    block.time = time(best);
    limit = best - gap;
    idealEnd = ideal - free / (blocks.length - 1);
  }
}

function assertMinimumSpacing(schedules, dayRules, dateRules = {}) {
  Object.entries(schedules).forEach(([date, blocks]) => {
    const ordered = [...blocks].sort((a, b) => a.time.localeCompare(b.time));
    for (let index = 1; index < ordered.length; index += 1) {
      const previous = ordered[index - 1];
      const current = ordered[index];
      const previousEnd = minutes(previous.time) + Number(previous.duration);
      const gap = minutes(current.time) - previousEnd;
      if (gap < minimumCushion(dateRules[date] || dayRules[DAY_NAMES[new Date(`${date}T12:00:00`).getDay()]])) {
        throw new Error(`Generated schedule failed spacing validation on ${date}. Work blocks must respect the selected cushion.`);
      }
    }
  });
}

function assertNoOffDayBlocks(schedules, dayRules, dateRules = {}) {
  Object.keys(schedules).forEach((dateValue) => {
    const date = new Date(`${dateValue}T12:00:00`);
    const dayName = DAY_NAMES[date.getDay()];
    if (isOffDay(dateRules[dateValue] || dayRules[dayName])) {
      throw new Error(`Generated schedule failed work-day validation on ${dateValue}. Off days cannot contain work blocks.`);
    }
  });
}

function morningBreak(rule) {
  if (isOffDay(rule) || !rule.breakEnabled) return null;
  const start = minutes(rule.breakStart);
  const end = minutes(rule.breakEnd);
  if (minutes(rule.end) < minutes(rule.start) && start < minutes(rule.start)) return null;
  return end > start ? {start, end} : null;
}

function overnightEnd(blocks) {
  return Math.max(0, ...blocks.map(block => minutes(block.time) + Number(block.duration) - 1440));
}

export function generateSchedule({ now = null, started = [], previousBlocks = [], nextBlocks = [], weekStart, rangeEnd = null, dayRules, dateRules = {}, blackouts = [], projects, seed = Date.now() }) {
  const today = now && dateKey(now);
  if (today && weekStart < today) throw new Error('Choose today or a future start date.');
  const random = seededRandom(seed);
  const schedules = {};
  const eligible = projects.filter((project) => project.name && project.duration > 0);
  const counts = Object.fromEntries(eligible.map((project) => [project.name, 0]));
  const unfilled = [];
  const calendar = {};
  let carry = overnightEnd(previousBlocks);
  const startDate = new Date(`${weekStart}T12:00:00`);
  const endDate = rangeEnd ? new Date(`${rangeEnd}T12:00:00`) : new Date(startDate);
  if (!rangeEnd) endDate.setDate(endDate.getDate() + 6);

  for (let date = new Date(startDate); date <= endDate; date.setDate(date.getDate() + 1)) {
    const dateValue = dateKey(date);
    const rule = dateRules[dateValue] || dayRules[DAY_NAMES[date.getDay()]];
    const previousFinish = carry;
    carry = dateValue === today ? overnightEnd(started) : 0;
    if (isOffDay(rule)) continue;

    const prior = dateValue === today ? started : [];
    const requestedBlocks = Math.max(0, (Number(rule.blocks) || 0) - prior.length);
    const earliestStart = minutes(rule.start);
    const overnight = minutes(rule.end) < earliestStart;
    const latestStart = minutes(rule.end) + (overnight ? 1440 : 0);
    if (!requestedBlocks) continue;
    if (!Number.isFinite(earliestStart) || !Number.isFinite(latestStart) || earliestStart > latestStart) {
      throw new Error(`Review ${DAY_NAMES[date.getDay()]}: choose valid earliest and latest project start times.`);
    }

    const dayBlackouts = [];
    for (const offset of [0, 1]) {
      const key = addDateDays(dateValue, offset);
      const weekday = DAY_NAMES[(date.getDay() + offset) % 7];
      for (const item of blackouts) {
        if (item.date !== key && !(item.recurring && item.days?.includes(weekday))) continue;
        if (minutes(item.end) > minutes(item.start)) {
          dayBlackouts.push({start: minutes(item.start) + offset * 1440, end: minutes(item.end) + offset * 1440});
        }
      }
    }
    const tomorrow = addDateDays(dateValue, 1);
    const nextRule = dateRules[tomorrow] || dayRules[DAY_NAMES[(date.getDay() + 1) % 7]];
    const nextBreak = morningBreak(nextRule);
    if (nextBreak) dayBlackouts.push({start: 1440 + nextBreak.start, end: 1440 + nextBreak.end});
    if (rule.breakEnabled) {
      const shiftMinute = value => minutes(value) + (overnight && minutes(value) < earliestStart ? 1440 : 0);
      const start = shiftMinute(rule.breakStart);
      const end = shiftMinute(rule.breakEnd);
      if (!(end > start)) throw new Error('Review your break: break ends must be later than break starts.');
      dayBlackouts.push({start, end});
    }
    if (dateValue === dateKey(endDate)) {
      for (const block of nextBlocks) {
        const start = 1440 + minutes(block.time);
        dayBlackouts.push({start: start - minimumCushion(rule), end: start + Number(block.duration) + minimumCushion(rule)});
      }
    }
    dayBlackouts.sort((a,b) => a.start - b.start);
    const minimumGap = minimumCushion(rule);
    let firstStart = Math.max(earliestStart, previousFinish);
    if (dateValue === today) {
      firstStart = Math.max(firstStart, now.getHours() * 60 + now.getMinutes() + 1);
      for (const block of prior) {
        firstStart = Math.max(firstStart, minutes(block.time) + Number(block.duration) + minimumGap);
      }
    }
    let previousEnd = null;

    for (let index = 0; index < requestedBlocks; index += 1) {
      const minimumStart = previousEnd === null ? firstStart : previousEnd + minimumGap;
      const ranked = eligible.map((project) => ({
        project,
        score: (counts[project.name] + 1) / (6 - project.priority),
        tie: random(),
      })).sort((a, b) => a.score - b.score || a.tie - b.tie);

      let placement = null;
      for (const { project } of ranked) {
        const duration = Number(project.duration);
        let blockStart = minimumStart;
        for (const item of dayBlackouts) {
          if (blockStart < item.end && blockStart + duration > item.start) blockStart = item.end;
        }
        if (blockStart <= latestStart) {
          placement = { project, duration, start: blockStart };
          break;
        }
      }

      if (!placement) {
        unfilled.push({
          date: dateValue,
          time: time(Math.min(latestStart, Math.max(earliestStart, minimumStart)) % 1440),
          capacity: Math.max(0, latestStart - minimumStart),
          missingBlocks: requestedBlocks - index,
        });
        break;
      }

      counts[placement.project.name] += 1;
      (schedules[dateValue] ||= []).push({
        time: time(placement.start),
        project: placement.project.name,
        title: '',
        duration: placement.duration,
        done: false,
      });
      previousEnd = placement.start + placement.duration;
    }
    const blocks = schedules[dateValue] || [];
    spreadBlocks(blocks, latestStart, minimumGap, dayBlackouts);
    for (const block of blocks) {
      const start = minutes(block.time);
      const key = start >= 1440 ? addDateDays(dateValue, 1) : dateValue;
      (calendar[key] ||= []).push({...block, time: time(start % 1440)});
      carry = Math.max(carry, start + block.duration + minimumGap - 1440);
    }
  }

  Object.values(schedules).forEach((blocks) => blocks.sort((a, b) => a.time.localeCompare(b.time)));
  assertMinimumSpacing(schedules, dayRules, dateRules);
  assertNoOffDayBlocks(schedules, dayRules, dateRules);
  return { schedules: calendar, counts, unfilled, seed: String(seed) };
}

function addDateDays(value, offset) {
  const date = new Date(`${value}T12:00:00`);
  date.setDate(date.getDate() + offset);
  return dateKey(date);
}

export function planningRange(mode, start) {
  if (mode === 'month') {
    const date = new Date(`${start}T12:00:00`);
    date.setMonth(date.getMonth() + 1, 0);
    return { start, end: dateKey(date) };
  }
  return { start, end: addDateDays(start, mode === '30-days' ? 29 : 6) };
}

export function repeatWeek({ nextBlocks = [], sourceStart, rangeEnd, schedules, dayRules, dateRules = {}, draftSchedules = {}, blackouts = [] }) {
  const targetStart = addDateDays(sourceStart, 7);
  if (!rangeEnd || rangeEnd < targetStart) throw new Error('Choose a repeat end date after the source week.');
  const result = { schedules: {}, unfilled: [], seed: null };
  let sourceCount = 0;
  for (let offset = 0; offset < 7; offset += 1) sourceCount += (schedules[addDateDays(sourceStart, offset)] || []).length;
  if (!sourceCount) throw new Error('The selected source week has no scheduled blocks to repeat.');
  for (let date = targetStart, offset = 0; date <= rangeEnd; date = addDateDays(date, 1), offset += 1) {
    const source = draftSchedules[date] || schedules[addDateDays(sourceStart, offset % 7)] || [];
    const day = DAY_NAMES[new Date(`${date}T12:00:00`).getDay()];
    const rule = dateRules[date] || dateRules[addDateDays(sourceStart, offset % 7)] || dayRules[day];
    const blocks = [];
    let missingBlocks = 0;
    const unavailable = blackouts.filter(item => item.date === date || (item.recurring && item.days?.includes(day)));
    const yesterday = addDateDays(date, -1);
    const earliest = overnightEnd(result.schedules[yesterday] || (date === targetStart ? schedules[yesterday] || [] : []));
    const tomorrow = addDateDays(date, 1);
    const nextDay = DAY_NAMES[new Date(tomorrow + 'T12:00:00').getDay()];
    const priorRule = dateRules[yesterday] || dateRules[addDateDays(yesterday, -7)] ||
      dayRules[DAY_NAMES[new Date(yesterday + 'T12:00:00').getDay()]];
    const nextBreak = morningBreak(dateRules[tomorrow] || dateRules[addDateDays(tomorrow, -7)] || dayRules[nextDay]);
    for (const block of [...source].sort((a, b) => minutes(a.time) - minutes(b.time))) {
      const start = minutes(block.time);
      const duration = Number(block.duration);
      const end = start + duration;
      const carry = minutes(priorRule?.end) < minutes(priorRule?.start) && start <= minutes(priorRule.end);
      const active = carry ? priorRule : rule;
      const first = minutes(active?.start);
      const last = minutes(active?.end);
      const shiftMinute = value => value + (last < first && value < first ? 1440 : 0);
      const shiftStart = start + (carry ? 1440 : 0);
      const shiftEnd = shiftStart + duration;
      const previous = blocks.at(-1);
      const conflict = unavailable.some(item => start < minutes(item.end) && end > minutes(item.start));
      const overlapsTomorrow = end > 1440 && (
        (nextBreak && nextBreak.start < end - 1440)
        || blackouts.some(item => (item.date === tomorrow || (item.recurring && item.days?.includes(nextDay)))
          && minutes(item.start) < end - 1440 && minutes(item.end) > minutes(item.start))
        || (date === rangeEnd && nextBlocks.some(item => minutes(item.time) < end - 1440)));
      const onBreak = active?.breakEnabled && shiftStart < shiftMinute(minutes(active.breakEnd))
        && shiftEnd > shiftMinute(minutes(active.breakStart));
      if (isOffDay(active) || !Number.isFinite(start) || !Number.isFinite(duration) || duration <= 0
        || !Number.isFinite(first) || !Number.isFinite(last)
        || shiftStart < first || shiftStart > shiftMinute(last) || conflict || onBreak || overlapsTomorrow || start < earliest
        || (previous && start < minutes(previous.time) + previous.duration + minimumCushion(active))) {
        missingBlocks += 1;
        continue;
      }
      blocks.push({ time: block.time, project: block.project, title: block.title || '', duration, done: false });
    }
    if (blocks.length) result.schedules[date] = blocks;
    if (missingBlocks) result.unfilled.push({ date, missingBlocks });
  }
  return result;
}
