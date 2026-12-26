import test from 'node:test';
import assert from 'node:assert/strict';
import { generateSchedule } from '../src/schedulerEngine.js';

const days = Object.fromEntries(['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'].map((day) => [day, { enabled: !['Saturday', 'Sunday'].includes(day), cushion: 'medium', start: '09:00', end: '17:00', blocks: 3, breakEnabled: false, breakStart: '12:00', breakEnd: '13:00' }]));

const toMinutes = (value) => {
  const [hours, minutes] = value.split(':').map(Number);
  return (hours * 60) + minutes;
};

function assertMinimumCushionGaps(blocks) {
  for (let index = 1; index < blocks.length; index += 1) {
    const previousEnd = toMinutes(blocks[index - 1].time) + blocks[index - 1].duration;
    assert.ok(toMinutes(blocks[index].time) - previousEnd >= 45);
  }
}

test('priority determines frequency and the same seed reproduces placement', () => {
  const input = { weekStart: '2026-08-24', dayRules: days, projects: [{ name: 'Highest', priority: 1, duration: 60 }, { name: 'Middle', priority: 3, duration: 60 }, { name: 'Lowest', priority: 5, duration: 60 }], seed: 'repeatable' };
  const first = generateSchedule(input);
  const second = generateSchedule(input);
  assert.deepEqual(first.schedules, second.schedules);
  assert.ok(first.counts.Highest > first.counts.Middle);
  assert.ok(first.counts.Middle > first.counts.Lowest);
});

test('blackouts are applied before project placement', () => {
  const result = generateSchedule({ weekStart: '2026-08-24', dayRules: days, blackouts: [{ date: '2026-08-24', start: '09:00', end: '12:00' }], projects: [{ name: 'Work', priority: 1, duration: 60 }], seed: 'blackout' });
  assert.equal(result.schedules['2026-08-24'][0].time, '12:00');
});

test('an off day never receives generated work even when it is otherwise enabled', () => {
  const rules = structuredClone(days);
  rules.Wednesday = { ...rules.Wednesday, enabled: true, type: 'off', blocks: 12 };
  const result = generateSchedule({ weekStart: '2026-08-24', dayRules: rules, projects: [{ name: 'Work', priority: 1, duration: 60 }], seed: 'off-day' });
  assert.equal(result.schedules['2026-08-26'], undefined);
});

test('off day matching is tolerant of legacy capitalization', () => {
  const rules = structuredClone(days);
  rules.Wednesday = { ...rules.Wednesday, enabled: true, type: 'Off', blocks: 12 };
  const result = generateSchedule({ weekStart: '2026-08-24', dayRules: rules, projects: [{ name: 'Work', priority: 1, duration: 60 }], seed: 'legacy-off-day' });
  assert.equal(result.schedules['2026-08-26'], undefined);
});

test('project durations are preserved and long days use the full window', () => {
  const rules = structuredClone(days);
  rules.Monday = { ...rules.Monday, start: '10:30', end: '23:30', blocks: 3, cushion: 'tight' };
  const result = generateSchedule({ weekStart: '2026-08-24', dayRules: rules, projects: [{ name: 'Work', priority: 1, duration: 90 }], seed: 'spacing' });
  const blocks = result.schedules['2026-08-24'];
  assert.deepEqual(blocks.map((block) => block.duration), [90, 90, 90]);
  assert.equal(blocks[0].time, '10:30');
  assert.equal(blocks.at(-1).time, '23:30');
});

test('a custom daily break prevents blocks from overlapping the user-selected interval', () => {
  const mondayOnly = structuredClone(days);
  Object.entries(mondayOnly).forEach(([day, rule]) => { rule.enabled = day === 'Monday'; });
  mondayOnly.Monday = { ...mondayOnly.Monday, blocks: 2, breakEnabled: true, breakStart: '10:00', breakEnd: '13:15' };
  const result = generateSchedule({ weekStart: '2026-08-24', dayRules: mondayOnly, projects: [{ name: 'Work', priority: 1, duration: 60 }], seed: 'custom-break' });
  const blocks = result.schedules['2026-08-24'];
  assert.equal(blocks.length, 2);
  blocks.forEach((block) => {
    const start = toMinutes(block.time);
    const end = start + block.duration;
    assert.ok(end <= toMinutes('10:00') || start >= toMinutes('13:15'));
  });
});

test('a custom end date controls the exact generated date range', () => {
  const everyDay = structuredClone(days);
  Object.values(everyDay).forEach((rule) => { rule.enabled = true; rule.blocks = 1; });
  const result = generateSchedule({
    weekStart: '2026-08-31',
    rangeEnd: '2026-09-02',
    dayRules: everyDay,
    projects: [{ name: 'Work', priority: 1, duration: 60 }],
    seed: 'custom-range',
  });
  assert.deepEqual(Object.keys(result.schedules), ['2026-08-31', '2026-09-01', '2026-09-02']);
});

for (const [cushion, minimum, maximum] of [['tight', 15, 30], ['medium', 45, 90], ['loose', 90, 120]]) {
  test(`${cushion} minimum cushion is respected across seeds`, () => {
    const rules = structuredClone(days);
    rules.Monday = { ...rules.Monday, start: '09:00', end: '23:30', blocks: 4, cushion };
    for (let seed = 0; seed < 50; seed += 1) {
      const result = generateSchedule({ weekStart: '2026-08-24', rangeEnd: '2026-08-24', dayRules: rules, projects: [{ name: 'Work', priority: 1, duration: 60 }], seed });
      const blocks = result.schedules['2026-08-24'];
      assert.equal(blocks.length, 4);
      for (let index = 1; index < blocks.length; index += 1) {
        const gap = toMinutes(blocks[index].time) - toMinutes(blocks[index - 1].time) - blocks[index - 1].duration;
        assert.ok(gap >= minimum);
      }
    }
  });
}

test('a long block keeps its duration and prevents additional starts after cutoff', () => {
  const rules = structuredClone(days);
  rules.Monday = { ...rules.Monday, start: '09:00', end: '10:00', blocks: 3 };
  const result = generateSchedule({ weekStart: '2026-08-24', rangeEnd: '2026-08-24', dayRules: rules, projects: [{ name: 'Long', priority: 1, duration: 180 }], seed: 'finish' });
  assert.equal(result.schedules['2026-08-24'][0].duration, 180);
  assert.equal(result.unfilled[0].missingBlocks, 2);
});

test('blocks can start exactly at the cutoff and tight capacity uses minimum cushion', () => {
  const rules = structuredClone(days);
  rules.Monday = { ...rules.Monday, start: '09:00', end: '10:15', blocks: 2, cushion: 'tight' };
  const result = generateSchedule({ weekStart: '2026-08-24', rangeEnd: '2026-08-24', dayRules: rules, projects: [{ name: 'Work', priority: 1, duration: 60 }], seed: 'exact-fit' });
  assert.deepEqual(result.schedules['2026-08-24'].map(block => block.time), ['09:00', '10:15']);
  assert.equal(result.unfilled.length, 0);
});

test('breaks and blackouts may extend cushion but allow the final block to start at the cutoff', () => {
  const rules = structuredClone(days);
  rules.Monday = { ...rules.Monday, start: '09:00', end: '14:00', blocks: 3, cushion: 'tight', breakEnabled: true, breakStart: '10:00', breakEnd: '12:00' };
  const result = generateSchedule({ weekStart: '2026-08-24', rangeEnd: '2026-08-24', dayRules: rules, blackouts: [{date: '2026-08-24', start: '13:00', end: '13:30'}], projects: [{ name: 'Work', priority: 1, duration: 60 }], seed: 'protected' });
  assert.deepEqual(result.schedules['2026-08-24'].map(block => block.time), ['09:00', '12:00', '14:00']);
  assert.equal(result.unfilled.length, 0);
});

test('invalid working hours and break intervals explain the problem', () => {
  const input = { weekStart: '2026-08-24', rangeEnd: '2026-08-24', dayRules: structuredClone(days), projects: [{name: 'Work', priority: 1, duration: 60}] };
  input.dayRules.Monday.end = '';
  assert.throws(() => generateSchedule(input), /latest project start/);
  input.dayRules.Monday.end = '17:00';
  Object.assign(input.dayRules.Monday, { breakEnabled: true, breakStart: '13:00', breakEnd: '12:00' });
  assert.throws(() => generateSchedule(input), /break ends/);
});

test('a second start past midnight misses a midnight cutoff', () => {
  const rules = structuredClone(days);
  rules.Monday = {...rules.Monday, start: '22:30', end: '00:00', blocks: 2, cushion: 'tight'};
  const result = generateSchedule({weekStart: '2026-08-24', rangeEnd: '2026-08-24', dayRules: rules, projects: [{name: 'Work', priority: 1, duration: 90}], seed: 'midnight'});
  assert.equal(result.schedules['2026-08-24'][0].time, '22:30');
  assert.equal(result.unfilled[0].missingBlocks, 1);
});

function scheduleMonday(start, end, options = {}) {
  return generateSchedule({
    weekStart: '2026-12-28', rangeEnd: '2026-12-28',
    dayRules: {Monday: {...days.Monday, start, end}},
    projects: [{name:'Work', priority:1, duration:30}], ...options
  }).schedules;
}

test('three half-hour blocks span the entire afternoon and evening', () => {
  const blocks = scheduleMonday('12:30','23:59')['2026-12-28'];
  assert.deepEqual(blocks.map(b => b.time), ['12:30','18:14','23:59']);
});

test('overnight shifts use actual calendar dates and protect next-day plans', () => {
  const schedule = scheduleMonday('20:00','05:00');
  assert.deepEqual(schedule['2026-12-28'].map(b => b.time), ['20:00']);
  assert.deepEqual(schedule['2026-12-29'].map(b => b.time), ['00:30','05:00']);
  const protectedDay = scheduleMonday('20:00','05:00', {
    nextBlocks:[{time:'04:30',duration:30}],
    blackouts:[{date:'2026-12-29',start:'00:00',end:'01:00'}]
  });
  assert.equal(protectedDay['2026-12-29'].at(-1).time, '03:15');
});

test('custom cushions reserve the chosen minutes independently of a lunch break', () => {
  for (const cushionMinutes of [10, 15, 20, 30, 45, 90]) {
    const rule = {...days.Monday, blocks: 2, cushionMinutes, breakEnabled:true, breakStart:'12:00', breakEnd:'13:00'};
    const end = 9 * 60 + 30 + cushionMinutes;
    rule.end = new Date(end * 60000).toISOString().slice(11,16);
    const blocks = scheduleMonday(null,null,{dayRules:{Monday:rule}})['2026-12-28'];
    assert.equal(toMinutes(blocks[1].time) - toMinutes(blocks[0].time) - 30,cushionMinutes);
  }
});

test('the final two-hour block starts at the cutoff and stays on its start date', () => {
  for (const end of ['23:00','23:30','23:45','23:59']) {
    const result = scheduleMonday('12:30', end, {projects:[{name:'Film',priority:1,duration:120}]});
    assert.equal(result['2026-12-28'].at(-1).time, end);
    assert.equal(result['2026-12-28'].at(-1).duration,120);
    assert.equal(result['2026-12-29'],undefined);
  }
});

test('overnight work protects adjacent mornings inside and outside a generated range', () => {
  const dayRules = {
    Monday:{...days.Monday, start:'23:59',end:'23:59',blocks:1,cushion:'tight'},
    Tuesday:{...days.Tuesday,start:'00:30',end:'05:00',blocks:1,cushion:'tight'}
  };
  const input = {dayRules,weekStart:'2026-12-28',rangeEnd:'2026-12-29',projects:[{name:'Film',priority:1,duration:120}]};
  const result = generateSchedule(input);
  assert.equal(result.schedules['2026-12-29'][0].time,'02:14');
  const nextBlocks = [{time:'01:00',duration:60}];
  assert.equal(generateSchedule({...input,rangeEnd:input.weekStart,nextBlocks}).schedules[input.weekStart],undefined);
  const previousBlocks = result.schedules[input.weekStart];
  assert.ok(generateSchedule({...input,weekStart:input.rangeEnd,previousBlocks}).schedules[input.rangeEnd][0].time >= '01:59');
  const blackouts = [{date:input.rangeEnd,start:'01:00',end:'02:00'}];
  assert.equal(generateSchedule({...input,blackouts}).schedules[input.weekStart],undefined);
  Object.assign(dayRules.Tuesday,{breakEnabled:true,breakStart:'01:00',breakEnd:'02:00'});
  assert.equal(generateSchedule(input).schedules[input.weekStart],undefined);
});
