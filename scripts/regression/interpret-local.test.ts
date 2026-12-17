import assert from 'node:assert/strict';
import { localReading } from '../../lib/interpret/local';
import { generateChart } from '../../lib/ziwei/algorithm';

const birth = { year: 1990, month: 6, day: 15, hour: 4, gender: 'male', name: '姓名不应显示' } as const;
const chart = generateChart(birth);
const prompts = [
  ['请生成命格总览，按以下结构输出：\n**【当前大限】**', '命格总览', '命宫', '七杀'],
  ['请深度分析感情婚姻运，按以下结构输出：', '感情婚姻', '夫妻宫', '廉贞'],
  ['请深度分析事业运，按以下结构输出：\n**【财帛宫联动】**', '事业职业', '官禄宫', '破军'],
  ['请深度分析财运，按以下结构输出：', '财富运势', '财帛宫', '贪狼'],
  ['请分析健康运势，按以下结构输出：', '健康状况', '疾厄宫', '太阴化科'],
  ['请深度解析性格特质，按以下结构输出：', '性格特质', '命宫', '七杀'],
];
for (const [question, label, palace, star] of prompts) {
  const reading = localReading(chart, question);
  assert.ok(reading.startsWith(`**【${label}】**`), question);
  assert.ok(reading.includes(palace) && reading.includes(star), question);
  assert.doesNotMatch(reading, /姓名不应显示|undefined|宫宫/);
}

for (const p of chart.palaces) {
  const reading = localReading(chart, `请重点分析【${p.name}】（主管：性格）`);
  assert.ok(reading.split('\n')[1].startsWith(p.name), p.name);
}
assert.match(localReading(chart, '交友宫如何？'), /仆役宫.*天机/);
assert.match(localReading(chart, '朋友和仆役有什么关联？'), /仆役宫.*天机/);
assert.match(localReading(chart, '我的破军在哪里？'), /官禄宫.*破军/);
assert.match(localReading(chart, '本命化忌落在哪里？'), /父母宫.*天同化忌/);
assert.match(localReading(chart, '今年适合换工作吗？'), /官禄宫.*破军/);
assert.match(localReading(chart, '2026年流年如何？'), /2026年.*天同化禄/);
const empty = generateChart({ ...birth, hour: 1 });
assert.match(localReading(empty, '请重点分析【官禄】'), /官禄宫.*空宫.*夫妻宫.*太阳、天梁/);

const dx = chart.daXians[0];
const period = localReading({ ...chart, currentAge: dx.startAge, currentDaXianIndex: 0 }, '大限如何？');
assert.ok(period.includes(`${dx.startAge}–${dx.endAge}岁`) && period.includes(dx.palaceName));
const childhood = localReading({ ...chart, currentAge: 1, currentDaXianIndex: -1 }, '大限如何？');
assert.match(childhood, /尚未进入/);
assert.doesNotMatch(childhood, /undefined|–/);
console.log('Local readings cover six topics, twelve palaces, borrowed stars and period boundaries');
