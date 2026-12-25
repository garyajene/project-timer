import {cushionPresets, minimumCushion} from '../src/schedulerEngine.js';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
const source = readFileSync(new URL('../src/main.js', import.meta.url),'utf8');
import test from 'node:test';
test('month planner renders original and copied weeks with selected date controls in both views', () => {
const weekDays=['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'];
const days=Object.fromEntries(weekDays.map(day=>[day,{enabled:true,start:'10:30',end:'23:30',blocks:3,cushion:'medium',breakEnabled:false,breakStart:'12:00',breakEnd:'13:00'}]));
const context=vm.createContext({cushionPresets,minimumCushion,schedulerToday:'2026-10-20',schedulerMode:'repeat',schedulerRangeStart:'2026-10-19',schedulerRangeEnd:'2026-10-25',schedulerRepeatSource:'2026-10-12',plannerDate:'2026-10-20',plannerMonth:'2026-10-12',plannerPresentation:'standard',repeatRules:{},repeatDrafts:{},weekDays,state:{projects:['Design','Writing'],schedulerSettings:{days,dateRules:{}}},projectSettings: () => ({color:'lavender'}),getScheduleForDate: date=>['2026-10-13','2026-10-15'].includes(date)?[{project:'Design',time:'10:30',duration:90,title:'Focus',done:true}]:[],escapeHtml: value=>String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;'),formatTime: value=>value});
vm.runInContext(source.slice(source.indexOf('function toDateKey('),source.indexOf('function sortBlocks(')),context);
vm.runInContext(source.slice(source.indexOf('function schedulerDayCard('),source.indexOf('function schedulerPage(')),context);
const standard=context.schedulerMonthPlanner();
assert.equal((standard.match(/data-gap=/g)||[]).length,3);
assert.match(standard,/data-gap="45" aria-pressed="true"/);
assert.match(standard,/Custom cushion \(optional\).*placeholder="Enter minutes".*value=""/);
assert.doesNotMatch(standard,/Minimum minutes|Minimal|Medium|Longer/);
for (const minutes of [15,45,90]) assert.ok(standard.includes('>'+minutes+'</button>'));
const custom = context.schedulerDayCard('Monday', {...days.Monday,cushionMinutes:20});
assert.match(custom,/scheduler-cushion"[^>]*value="20"/);
assert.doesNotMatch(custom,/aria-pressed="true"/);
assert.match(standard, /data-planner-date="2026-10-20" aria-current="date"/);
assert.equal((standard.match(/data-planner-date=/g)||[]).length,42);
assert.equal((standard.match(/planner-source/g)||[]).length,7);
assert.equal((standard.match(/planner-target/g)||[]).length,7);
assert.match(standard,/data-planner-callout-target/);
assert.match(standard,/data-planner-callout/);
assert.match(standard,/planner-color-lavender/);
assert.match(standard,/Copied blocks — not saved yet/);
assert.match(standard,/data-planner-rule="2026-10-20"/);
context.plannerPresentation='three-d';
const three=context.schedulerMonthPlanner();
assert.equal((three.match(/calendar-cube-row/g)||[]).length,6);
assert.equal((three.match(/data-planner-date=/g)||[]).length,42);

});

test('typing a cushion overrides the preset and selecting a preset clears the field', () => {
  const input = {value:'', dataset:{preset:'45'}, addEventListener(_,fn){this.update=fn;}};
  const buttons = ['15','45','90'].map(gap => ({
    dataset:{gap}, addEventListener(_,fn){this.click=fn;},
    setAttribute(_,value){this.pressed=value;}
  }));
  const row = {querySelector:()=>input, querySelectorAll:()=>buttons};
  let saved;
  const start = source.indexOf("const input = row.querySelector('.scheduler-cushion');",source.indexOf('const saveDay ='));
  const end = source.indexOf('\n    });',start);
  vm.runInNewContext(source.slice(start,end),{row,saveDay:()=>{saved=input.dataset.preset;}});
  input.value='20';
  input.update();
  assert.ok(buttons.every(b => b.pressed==='false'));
  buttons[2].click();
  assert.equal(input.value,'');
  assert.equal(saved,'90');
  assert.deepEqual(buttons.map(b=>b.pressed),['false','false','true']);
});
