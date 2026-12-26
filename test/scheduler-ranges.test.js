import test from 'node:test';
import assert from 'node:assert/strict';
import { planningRange, repeatWeek, generateSchedule } from '../src/schedulerEngine.js';

const names = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const rules = Object.fromEntries(names.map(name => [name, {enabled: true, start: '09:00', end: '17:00', cushion: 'tight'}]));
const block = {time: '09:00', project: 'Work', title: 'Focus', duration: 60, done: true};

test('month planning covers the remaining actual month including leap years', () => {
  assert.deepEqual(planningRange('month', '2026-10-13'), {start: '2026-10-13', end: '2026-10-31'});
  assert.equal(planningRange('month', '2026-04-15').end, '2026-04-30');
  assert.equal(planningRange('month', '2028-02-15').end, '2028-02-29');
  assert.equal(planningRange('month', '2026-02-15').end, '2026-02-28');
});

test('rolling schedule includes exactly 30 days across month and year boundaries', () => {
  assert.equal(planningRange('30-days', '2026-10-15').end, '2026-11-13');
  assert.equal(planningRange('30-days', '2026-12-20').end, '2027-01-18');
  assert.equal(planningRange('week', '2026-10-12').end, '2026-10-18');
});

test('generation applies weekday settings only inside the chosen month range', () => {
  const range = planningRange('month', '2026-10-13');
  const dayRules = structuredClone(rules);
  Object.values(dayRules).forEach(rule => {rule.blocks = 1;});
  dayRules.Wednesday.enabled = false;
  const result = generateSchedule({weekStart: range.start, rangeEnd: range.end, dayRules, projects: [{name: 'Work', priority: 1, duration: 60}], seed: 'month'});
  const dates = Object.keys(result.schedules);
  assert.equal(dates[0], range.start);
  assert.equal(dates.at(-1), range.end);
  assert.ok(dates.every(date => new Date(`${date}T12:00:00`).getDay() !== 3));
});

test('repeat preserves weekday, time, project and duration across years, resets done, and leaves source untouched', () => {
  const schedules = {'2026-12-28': [block], '2027-01-03': [{...block, project: 'Sunday'}]};
  const before = structuredClone(schedules);
  const result = repeatWeek({sourceStart: '2026-12-28', rangeEnd: '2027-01-13', schedules, dayRules: rules});
  assert.deepEqual(Object.keys(result.schedules), ['2027-01-04', '2027-01-10', '2027-01-11']);
  assert.deepEqual(result.schedules['2027-01-04'][0], {...block, done: false});
  assert.deepEqual(schedules, before);
  assert.equal(result.unfilled.length, 0);
});

test('repetition reports off days, breaks, blackouts, insufficient cushion and late starts', () => {
  const dayRules = structuredClone(rules);
  dayRules.Tuesday.enabled = false;
  Object.assign(dayRules.Wednesday, {breakEnabled: true, breakStart: '09:30', breakEnd: '10:30'});
  dayRules.Friday.end = '09:30';
  const schedules = Object.fromEntries(['2026-10-12','2026-10-13','2026-10-14','2026-10-15','2026-10-16'].map(date => [date, [block]]));
  schedules['2026-10-16'] = [{...block, time:'09:31'}];
  schedules['2026-10-17'] = [block, {...block, time: '10:00'}];
  const result = repeatWeek({sourceStart: '2026-10-12', rangeEnd: '2026-10-25', schedules, dayRules, blackouts: [{date: '2026-10-22', start: '09:00', end: '10:00'}]});
  assert.equal(result.unfilled.reduce((n, day) => n + day.missingBlocks, 0), 5);
  assert.deepEqual(Object.keys(result.schedules), ['2026-10-19', '2026-10-24']);
});

test('repeat rejects an empty source and a target ending before the next week', () => {
  assert.throws(() => repeatWeek({sourceStart: '2026-10-12', rangeEnd: '2026-10-25', schedules: {}, dayRules: rules}), /no scheduled blocks/);
  assert.throws(() => repeatWeek({sourceStart: '2026-10-12', rangeEnd: '2026-10-18', schedules: {'2026-10-12': [block]}, dayRules: rules}), /after the source week/);
});

test('date-specific rules change only the selected date, including Off days', () => {
  const dayRules = structuredClone(rules);
  Object.values(dayRules).forEach(rule => {rule.blocks = 1;});
  const dateRules = {'2026-10-13': {...dayRules.Tuesday, start: '13:00', blocks: 2}, '2026-10-14': {...dayRules.Wednesday, enabled: false}};
  const result = generateSchedule({weekStart: '2026-10-13', rangeEnd: '2026-10-20', dayRules, dateRules, projects: [{name: 'Work', priority: 1, duration: 60}], seed: 'overrides'});
  assert.equal(result.schedules['2026-10-13'].length, 2);
  assert.equal(result.schedules['2026-10-13'][0].time, '13:00');
  assert.equal(result.schedules['2026-10-14'], undefined);
  assert.equal(result.schedules['2026-10-20'].length, 1);
  assert.equal(result.schedules['2026-10-20'][0].time, '09:00');
});

test('repeat accepts independent draft edits and source-date settings without mutating schedules', () => {
  const schedules = {'2026-10-12': [block]};
  const draftSchedules = {'2026-10-19': [{...block, time: '13:00', duration: 90}]};
  const dateRules = {'2026-10-12': {...rules.Monday, start: '13:00'}};
  const result = repeatWeek({sourceStart: '2026-10-12', rangeEnd: '2026-10-26', schedules, dayRules: rules, dateRules, draftSchedules});
  assert.equal(result.schedules['2026-10-19'][0].time, '13:00');
  assert.equal(result.schedules['2026-10-19'][0].duration, 90);
  assert.equal(result.schedules['2026-10-26'], undefined);
  assert.equal(result.unfilled[0].date, '2026-10-26');
  assert.equal(schedules['2026-10-12'][0].time, '09:00');
});

test('local Friday afternoon rejects earlier dates and leaves Saturday hours intact', () => {
  const input = {
    now: new Date(2026, 11, 25, 14, 19, 30),
    weekStart: '2026-12-25',
    dayRules: {Friday: {...rules.Friday, blocks: 1}, Saturday: {...rules.Saturday, blocks: 1}},
    projects: [{name:'Work', priority:1, duration:60}]
  };
  assert.throws(() => generateSchedule({...input, weekStart:'2026-12-21'}), /today/);
  const {schedules} = generateSchedule(input);
  assert.equal(schedules['2026-12-25'][0].time, '14:20');
  assert.equal(schedules['2026-12-26'][0].time, '09:00');
  input.dayRules.Friday.blocks = 2;
  const remaining = generateSchedule({...input, started:[{...block,time:'14:00'}]});
  assert.deepEqual(remaining.schedules['2026-12-25'].map(b => b.time), ['15:15']);
});

test('repeat keeps after-midnight work under the preceding shift rules', () => {
  const dayRules = {...rules, Monday:{...rules.Monday,start:'20:00',end:'05:00'}, Tuesday:{enabled:false}};
  const schedules = {'2026-12-28':[{...block,time:'20:00'}], '2026-12-29':[{...block,time:'04:00'}]};
  const copy = repeatWeek({sourceStart:'2026-12-28',rangeEnd:'2027-01-10',dayRules,schedules});
  assert.equal(copy.schedules['2027-01-04'][0].time,'20:00');
  assert.equal(copy.schedules['2027-01-05'][0].time,'04:00');
});

test('repeat keeps the full overnight block and skips conflicting morning work', () => {
  const dayRules = {...rules,Monday:{...rules.Monday,end:'23:59'},Tuesday:{...rules.Tuesday,start:'00:00'}};
  const schedules = {'2026-12-28':[{...block,time:'23:59',duration:120}], '2026-12-29':[{...block,time:'01:00'}]};
  const result = repeatWeek({sourceStart:'2026-12-28',rangeEnd:'2027-01-10',dayRules,schedules});
  assert.equal(result.schedules['2027-01-04'][0].duration,120);
  assert.equal(result.schedules['2027-01-05'],undefined);
});
