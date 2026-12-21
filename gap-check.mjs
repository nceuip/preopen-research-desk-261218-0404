import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';

const source=await readFile(new URL('./chart.js',import.meta.url),'utf8');
const chart=vm.runInNewContext(`${source}\nPriceChart`);
const bars=[
  {time:'2026-12-01',open:10,high:10.5,low:9.8,close:10.2},
  {time:'2026-12-02',open:11.2,high:11.6,low:11,close:11.4},
  {time:'2026-12-03',open:11,high:11.3,low:10.8,close:11.1},
  {time:'2026-12-04',open:9.4,high:9.6,low:9,close:9.2},
  {time:'2026-12-05',open:9.5,high:10.6,low:9.3,close:10.4},
  {time:'2026-12-08',open:10.9,high:11.2,low:10.7,close:11}
];
const gaps=chart.findGaps(bars);
assert.deepEqual(Array.from(gaps,({index,direction,low,high,filledIndex})=>({index,direction,low,high,filledIndex})),[
  {index:1,direction:'up',low:10.5,high:11,filledIndex:3},
  {index:3,direction:'down',low:9.6,high:10.8,filledIndex:5},
  {index:5,direction:'up',low:10.6,high:10.7,filledIndex:null}
]);
console.log('Upward and downward gaps, complete fill, and unfilled gap detection passed.');
