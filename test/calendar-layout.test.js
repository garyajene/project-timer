import vm from 'node:vm';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const mainSource = await readFile(new URL('../src/main.js', import.meta.url), 'utf8');
const stylesSource = await readFile(new URL('../src/styles.css', import.meta.url), 'utf8');

test('Calendar header navigation stays legible on the light universal banner', () => {
  assert.match(stylesSource, /\.today-app-header \.top-nav a \{[^}]*color: #65708d/);
  assert.match(stylesSource, /\.today-app-header \.top-nav a\[aria-current="page"\] \{[^}]*color: #101a38/);
});

test('Calendar shows the calculated end time underneath Block Length', () => {
  const planner = mainSource.slice(mainSource.indexOf('function calendarPlanner()'), mainSource.indexOf('function calendarSection()'));
  const blockLengthPosition = planner.indexOf('Block Length');
  const endsAtPosition = planner.indexOf('calendar-ends-at');

  assert.ok(blockLengthPosition >= 0, 'Block Length remains in the Calendar card');
  assert.ok(endsAtPosition > blockLengthPosition, 'Ends At follows Block Length in the timing summary');
  assert.match(planner, /formatTime\(getNextStartTime\(block\)\)/);
});

test('Calendar refreshes Ends At when start time or Block Length changes', () => {
  const handlers = mainSource.slice(mainSource.indexOf("if (document.querySelector('#calendar'))"), mainSource.indexOf("if (document.querySelector('#save-today'))"));

  assert.match(handlers, /calendar-duration[\s\S]*updateCalendarEndTime\(index\)/);
  assert.match(handlers, /const updateCalendarTime[\s\S]*updateCalendarEndTime\(index\)/);
});

test('Week view lays Monday through Sunday across a vertical time axis', () => {
  const week = mainSource.slice(mainSource.indexOf('function weekView('), mainSource.indexOf('function monthView('));

  assert.match(week, /weekDays\.map/);
  assert.match(week, /week-header/);
  assert.match(week, /week-time-axis/);
  assert.match(week, /week-day-column/);
  assert.match(week, /--task-top/);
});


test('Calendar can clear the selected day, week, or month after confirmation', () => {
  const calendar = mainSource.slice(mainSource.indexOf('function calendarSection()'), mainSource.indexOf('function schedulerPage()'));
  const handlers = mainSource.slice(mainSource.indexOf("if (document.querySelector('#calendar'))"), mainSource.indexOf("if (document.querySelector('#save-today'))"));

  assert.match(calendar, /data-clear-schedule="day"/);
  assert.match(calendar, /data-clear-schedule="week"/);
  assert.match(calendar, /data-clear-schedule="month"/);
  assert.match(handlers, /data-clear-schedule[\s\S]*window\.confirm/);
  assert.match(handlers, /calendarClearDates\(scope, useSelection \? selectedCalendarDate : calendarDate\)/);
  assert.match(handlers, /dates\.forEach\(\(date\) => setScheduleForDate\(date, \[\]\)\)/);
  assert.match(handlers, /previousSchedules[\s\S]*if \(!saved\)/);
});

test('Calendar offers independent Standard and 3D presentation modes', () => {
  const calendar = mainSource.slice(mainSource.indexOf('function calendarSection()'), mainSource.indexOf('function calendarClearDates('));
  assert.match(calendar, /calendarPresentation === 'three-d'/);
  assert.match(calendar, /data-calendar-presentation="standard"/);
  assert.match(calendar, /data-calendar-presentation="three-d"/);
  assert.match(calendar, /aria-pressed/);
});

test('3D month and week views retain semantic date buttons and details', () => {
  const perspective = mainSource.slice(mainSource.indexOf('function calendarDetailsPanel('), mainSource.indexOf('function calendarTimeSelector('));
  assert.match(perspective, /function perspectiveMonthView/);
  assert.match(perspective, /function perspectiveWeekView/);
  assert.match(perspective, /class="calendar-cube/);
  assert.match(perspective, /data-calendar-date/);
  assert.match(perspective, /calendarDetailsPanel/);
  assert.match(perspective, /perspective-viewport/);
});

test('3D calendar uses a consistent three-quarter scene with an anchored detail callout', () => {
  const perspective = mainSource.slice(mainSource.indexOf('function calendarDetailsPanel('), mainSource.indexOf('function calendarTimeSelector('));

  assert.match(perspective, /calendarCallout/);
  assert.match(perspective, /--scene-row:/);
  assert.match(stylesSource, /\.calendar-cube-row[\s\S]*translate3d\(var\(--scene-x, 0\), 0, var\(--scene-z, 0\)\)[\s\S]*rotateY\(11deg\)[\s\S]*scale\(var\(--scene-scale, 1\)\)/);
  assert.match(stylesSource, /\.calendar-callout path/);
  assert.match(stylesSource, /\.calendar-cube\.is-selected[\s\S]*translate3d\(0,-4px,28px\) scale\(1\.045\)/);
  assert.match(perspective, /contains-selection/);
  assert.match(stylesSource, /\.calendar-cube-row\.contains-selection \{ z-index: 6;/);
});

test('3D day view follows the same down-and-right foreshortened axis as month and week', () => {
  const day = mainSource.slice(mainSource.indexOf('function perspectiveDayView('), mainSource.indexOf('function calendarTimeSelector('));
  const dayCardStyles = stylesSource.slice(stylesSource.indexOf('.day-3d-card {'), stylesSource.indexOf('.day-3d-card.is-visual-focus'));

  assert.match(day, /--scene-x:\$\{\(index \* 1\.5\)\.toFixed\(2\)\}rem/);
  assert.match(day, /--scene-z:\$\{index \* -10\}px/);
  assert.match(day, /--scene-scale:\$\{sceneScale\}/);
  assert.match(dayCardStyles, /translate3d\(var\(--scene-x, 0\), 0, var\(--scene-z, 0\)\) rotateY\(11deg\)/);
});

test('3D detail callout is measured from the selected date to the panel', () => {
  const perspective = mainSource.slice(mainSource.indexOf('function calendarDetailsPanel('), mainSource.indexOf('function calendarTimeSelector('));
  const controller = mainSource.slice(mainSource.indexOf('function setupPerspectiveController()'), mainSource.indexOf('function bindAuthEvents()'));

  assert.match(perspective, /data-calendar-callout-target/);
  assert.match(perspective, /data-calendar-callout/);
  assert.match(controller, /target\.getBoundingClientRect\(\)/);
  assert.match(controller, /panel\.getBoundingClientRect\(\)/);
  assert.match(controller, /calloutPath\.setAttribute\('d'/);
  assert.match(controller, /calloutDot\.setAttribute\('cx'/);
});

test('foreshortened calendar has mobile and reduced-motion treatments', () => {
  assert.match(stylesSource, /@media \(max-width: 560px\)[\s\S]*\.calendar-cube-row/);
  assert.match(stylesSource, /@media \(prefers-reduced-motion: reduce\)[\s\S]*\.calendar-cube-row/);
});

test('3D calendar reads left to right, uses project colors, and emphasizes the selected week', () => {
  const perspective = mainSource.slice(mainSource.indexOf('function calendarDetailsPanel('), mainSource.indexOf('function calendarTimeSelector('));

  assert.match(perspective, /calendar-color-\$\{projectColor\}/);
  assert.match(perspective, /is-focused-week/);
  assert.match(perspective, /is-background-week/);
  assert.match(stylesSource, /\.month-3d-track, \.week-3d-track, \.calendar-cube-row \{ direction: ltr; \}/);
  assert.match(stylesSource, /\.week-3d-track \.week-cube-row\.is-background-week[\s\S]*grayscale/);
  assert.match(stylesSource, /\.week-3d-track \.week-cube-row\.is-focused-week[\s\S]*scale\(1\.08\)/);
});

test('3D calendar rows progress top down on one fixed left-to-right axis', () => {
  const cubeRowStyles = stylesSource.slice(stylesSource.indexOf('.calendar-cube-row {'), stylesSource.indexOf('.calendar-cube-row.is-visual-focus'));
  const perspective = mainSource.slice(mainSource.indexOf('function perspectiveMonthView('), mainSource.indexOf('function perspectiveDayView('));

  assert.match(perspective, /--scene-x:\$\{\(row \* 1\.5\)\.toFixed\(2\)\}rem/);
  assert.match(perspective, /--scene-scale:\$\{sceneScale\}/);
  assert.match(cubeRowStyles, /translate3d\(var\(--scene-x, 0\), 0, var\(--scene-z, 0\)\) rotateY\(11deg\)/);
  assert.doesNotMatch(cubeRowStyles, /perspective-direction/);
  assert.match(stylesSource, /@media \(max-width: 560px\) \{[\s\S]*?\.calendar-cube-row \{[^}]*translate3d\(var\(--scene-x, 0\), 0, var\(--scene-z, 0\)\) rotateY\(8deg\)/);
});

test('perspective scrolling measures stable layout geometry instead of transformed rectangles', () => {
  const controller = mainSource.slice(mainSource.indexOf('function setupPerspectiveController()'), mainSource.indexOf('function bindAuthEvents()'));

  assert.match(controller, /viewport\.scrollTop \+ viewport\.clientHeight/);
  assert.match(controller, /item\.offsetTop \+ item\.offsetHeight \/ 2/);
  assert.doesNotMatch(controller, /item\.getBoundingClientRect/);
  assert.match(controller, /cleanupPerspectiveController\?\.\(\)/);
  assert.match(controller, /removeEventListener\('resize', requestUpdate\)/);
  assert.match(controller, /behavior: 'auto'/);
});

test('3D calendar cards use aligned corners and soft shadows instead of offset faces', () => {
  const topFace = stylesSource.slice(stylesSource.indexOf('.calendar-cube::before'), stylesSource.indexOf('.calendar-cube::after'));
  const leftFace = stylesSource.slice(stylesSource.indexOf('.calendar-cube::after'), stylesSource.indexOf('.calendar-cube:hover'));

  assert.match(topFace, /inset: 0/);
  assert.match(topFace, /border-radius: inherit/);
  assert.match(leftFace, /content: none/);
  assert.doesNotMatch(stylesSource, /13px 15px 0 #8faed3/);
  assert.match(stylesSource, /@media \(hover: hover\) and \(pointer: fine\)/);
});

test('month distinguishes booked dates across year boundaries and free selected days', () => {
  const context = vm.createContext({
    selectedCalendarDate: '2026-12-25',
    weekDays: ['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'],
    getScheduleForDate: date => ['2026-12-28','2027-01-01'].includes(date) ? [{project:'Test'}] : [],
    projectSettings: () => ({color:'gray'}),
    escapeHtml: String, calendarDetailsPanel: () => '', calendarCallout: () => ''
  });
  vm.runInContext(mainSource.slice(mainSource.indexOf('function toDateKey('), mainSource.indexOf('function sortBlocks(')),context);
  vm.runInContext(mainSource.slice(mainSource.indexOf('function calendarDateBlock('), mainSource.indexOf('function perspectiveWeekView(')),context);
  const html = context.perspectiveMonthView('2026-12-25');
  assert.equal(html.match(/calendar-cube-row/g).length,6);
  assert.equal(html.match(/contains-selection/g).length,1);
  assert.equal(html.match(/is-empty/g).length,40);
  assert.equal(html.match(/has-work/g).length,2);
  assert.match(html,/is-selected[^"]*is-empty" data-calendar-date="2026-12-25"/);
  assert.match(html,/outside-month calendar-color-gray has-work" data-calendar-date="2027-01-01"/);
});

test('calendar rows grow and tilt at center independently of selection', () => {
  const row = stylesSource.match(/\.calendar-app \.perspective-viewport \.calendar-cube-row \{([^}]+)\}/)[1];
  assert.match(row, /translateX\(calc\(var\(--scene-row/);
  assert.match(row, /perspective\([^)]+\) translateZ[\s\S]*rotateY.*--week-focus[\s\S]*scale.*--week-focus/);
  assert.match(row, /backface-visibility: visible/);
  const items = [0, 100, 200].map(offsetTop => ({
    offsetTop, offsetHeight:100, classList:{toggle(){}},
    style:{setProperty(key, value){this[key] = Number(value);}}
  }));
  const viewport = {
    classList:{contains:name=>name==="perspective-viewport"}, matches:()=>true, closest:()=>null,
    querySelectorAll:()=>items, querySelector:()=>null, addEventListener(){},
    clientHeight:100, scrollTop:0
  };
  const context = vm.createContext({document:{querySelector:()=>viewport},
    window:{addEventListener(){}}, cleanupPerspectiveController:null, requestAnimationFrame:()=>1});
  vm.runInContext(mainSource.slice(mainSource.indexOf('function setupPerspectiveController()'),mainSource.indexOf('function bindAuthEvents()')),context);
  const sample = top => {
    viewport.scrollTop = top;
    context.cleanupPerspectiveController = null;
    context.setupPerspectiveController();
    return items.map(item => item.style['--week-focus']);
  };
  assert.deepEqual(sample(0), [1,0,0]);
  assert.deepEqual(sample(50), [.5,.5,0]);
  assert.deepEqual(sample(100), [0,1,0]);
  assert.deepEqual(sample(200), [0,0,1]);
  assert.deepEqual(sample(100), [0,1,0]);
});

test('December clearing leaves only January blocks in the cross-year scheduler warning', () => {
  const schedules = new Map(['2026-12-28','2027-01-01','2027-01-02','2027-01-03'].map((date,i) =>
    [date, Array(i === 3 ? 2 : 3).fill({time:'10:00'})]));
  const ctx = vm.createContext({weekDays:Array(7).fill(''),getScheduleForDate:date=>schedules.get(date)||[]});
  vm.runInContext(mainSource.slice(mainSource.indexOf('function toDateKey('),mainSource.indexOf('function sortBlocks(')),ctx);
  vm.runInContext(mainSource.slice(mainSource.indexOf('function calendarClearDates('),mainSource.indexOf('function schedulerDatePreview(')),ctx);
  const week = date => ctx.calendarClearDates('week',date);
  const december = ctx.calendarClearDates('month','2026-12-25');
  assert.equal(ctx.scheduledBlocksSummary(week('2026-12-25')).total,0);
  december.forEach(date => schedules.delete(date));
  assert.equal(ctx.scheduledBlocksSummary(december).total,0);
  const range = week('2026-12-28');
  const summary = ctx.scheduledBlocksSummary(range,new Date(2026,11,25));
  assert.equal(summary.total,8);
  assert.equal(summary.details.split('\n').length,3);
  assert.ok(summary.details.includes(ctx.scheduleRangeLabel(['2027-01-01'])));
  range.forEach(date => schedules.delete(date));
  assert.equal(ctx.scheduledBlocksSummary(range).total,0);
});
