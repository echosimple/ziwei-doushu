import { BRANCHES } from '../ziwei/constants';
import { TOPIC_LABEL, TOPIC_PALACE_NAME, type TopicKey } from '../ziwei/db-analysis';
import { getLiuNianSiHua } from '../ziwei/sihua';
import type { Palace, SiHua, Star, ZiweiChart } from '../ziwei/types';

const topics: Record<TopicKey, [RegExp, string]> = {
  overview: [/命格|总览|整体/, '回想最近一次重要决定，自己的习惯、可用的资源和外界环境各起了什么作用？'],
  personality: [/性格|个性|脾气/, '可以对照自己独处和与人合作时的表现，看看哪些习惯会随环境改变。'],
  love: [/夫妻|感情|婚|恋|伴侣|对象|桃花|爱情/, '两个人在一起时，谁更习惯做决定？试着把各自对陪伴和独处的期待说清楚。'],
  career: [/官禄|事业|工作|职场|求职|创业|跳槽|升职|转行|职业/, '考虑换工作时，可先问清新岗位每天的任务和决策权限，再和自己擅长的做事方式对照。'],
  wealth: [/财|收入|钱|投资/, '财帛宫可用来反思自己如何获取和分配资源。实际收支以账目为准，星曜不能预测收益。'],
  health: [/疾厄|健康|身体|疾病|生病|睡眠/, '疾厄宫只作传统文化参考。星曜不能诊断疾病或预测患病风险，有身体不适请咨询医生。'],
  family: [/兄弟|姐妹|合伙/, '与亲友合作前，可以先商量好谁负责什么，意见不同时怎样处理。'],
  children: [/子女|孩子|育儿|下属/, '在带领或照顾他人时，留意哪些事情适合示范，哪些可以让对方自己尝试。'],
  move: [/迁移|出差|外出|异地|出国/, '换到陌生环境后，哪些能力反而更容易发挥？可以与熟悉环境中的体验作比较。'],
  friends: [/仆役|朋友|同事|贵人|社交|人际/, '回想一次顺利的合作，看看你和同伴分别提供了哪些支持。'],
  home: [/田宅|住房|买房|房产|搬家|家庭/, '谈到居住安排，可以先区分家人的共同需要和各自的空间偏好。'],
  spirit: [/福德|心情|情绪|压力|精神/, '记录哪些活动能让自己放松，哪些活动结束后反而更疲惫。'],
  parents: [/父母|长辈|爸妈/, '和长辈讨论计划时，可以先确认对方的担心，再说清自己的选择。'],
};

// 用日常语言说明主星在传统解读中象征的行为倾向。
const traits: Record<string, string> = {
  紫微: '统筹全局、承担责任', 天机: '推演方案、随机应变', 太阳: '公开表达、主动分享',
  武曲: '重视效率与实际成果', 天同: '注重舒适与和谐', 廉贞: '重视原则和相处边界',
  天府: '积累和管理资源', 太阴: '留意细节与内心感受', 贪狼: '探索新事物、拓展人脉',
  巨门: '善于提问、辨析分歧', 天相: '协调分工、讲求公平', 天梁: '照顾他人、传递经验',
  七杀: '面对压力时果断决策', 破军: '打破惯例、尝试新方法',
};

const transformations: Record<SiHua, string> = {
  禄: '资源与机会', 权: '主动权与责任', 科: '学习与认可', 忌: '容易反复挂心的地方',
};

function palaceName(name: string) {
  return name.endsWith('宫') ? name : `${name}宫`;
}

function starName(star: Star) {
  return star.siHua ? `${star.name}化${star.siHua}` : star.name;
}

function describe(palace: Palace) {
  const main = palace.stars.filter(s => s.type === 'major');
  if (main.length) return `主星为${main.map(starName).join('、')}`;
  if (!palace.borrowedStars?.length || !palace.borrowedFromName) return '为空宫，没有主星';
  return `为空宫，借看对宫${palaceName(palace.borrowedFromName)}的${palace.borrowedStars.join('、')}`;
}

const topicKeys = Object.keys(topics) as TopicKey[];

function selectTopic(chart: ZiweiChart, subject: string): TopicKey {
  const selected = topicKeys.find(key => {
    const name = TOPIC_PALACE_NAME[key];
    return subject.includes(`【${name}】`) || subject.includes(palaceName(name));
  });
  if (selected) return selected;
  const subjectTopic = topicKeys.find(key => topics[key][0].test(subject));
  if (subjectTopic) return subjectTopic;
  const starPalace = chart.palaces.find(p => p.stars.some(s =>
    (s.type === 'major' || s.siHua) && subject.includes(s.name)));
  const natalHua = /大限|流年|今年|明年|去年|\d{4}年/.test(subject) ? null : subject.match(/化([禄权科忌])/);
  const target = starPalace?.name
    ?? (natalHua && chart.palaces.find(p => p.stars.some(s => s.siHua === natalHua[1]))?.name)
    ?? (subject.includes('大限') ? chart.daXians[chart.currentDaXianIndex]?.palaceName : null);
  return topicKeys.find(key => TOPIC_PALACE_NAME[key] === target) ?? 'overview';
}

export function localReading(chart: ZiweiChart, question: string): string {
  // 预设问题的后续段落可能提到其他宫位，只用首行判断提问意图。
  const subject = question.trim().split('\n', 1)[0].replace('交友', '仆役');
  const topic = selectTopic(chart, subject);
  const focus = chart.palaces.find(p => p.name === TOPIC_PALACE_NAME[topic])!;
  const major = focus.stars.filter(s => s.type === 'major').map(s => s.name);
  const names = major.length ? major : (focus.borrowedStars ?? []);
  const lines = [
    `**【${TOPIC_LABEL[topic]}】**`,
    `${palaceName(focus.name)}在${BRANCHES[focus.branch]}位，${describe(focus)}。`,
  ];
  const meanings = names.filter(name => traits[name]).map(name => `${name}象征${traits[name]}`);
  if (meanings.length) lines.push(`按传统说法，${meanings.join('，')}。`);
  for (const star of focus.stars) {
    if (star.siHua) lines.push(`本命${starName(star)}，可以留意这一领域的${transformations[star.siHua]}。`);
  }
  lines.push(topics[topic][1]);

  lines.push('**【三方四正】**');
  for (const offset of [4, 8, 6]) {
    const related = chart.palaces.find(p => p.branch === (focus.branch + offset) % 12)!;
    lines.push(`${offset === 6 ? '对宫' : '三合'} · ${palaceName(related.name)}${describe(related)}。`);
  }

  lines.push('**【当前大限】**');
  const dx = chart.daXians[chart.currentDaXianIndex];
  if (dx) {
    lines.push(`当前虚岁${chart.currentAge}，处于${dx.startAge}–${dx.endAge}岁的大限，大限命宫落在本命${palaceName(dx.palaceName)}。`);
  } else {
    lines.push(chart.currentAge < chart.daXians[0]?.startAge ? '目前尚未进入第一步大限。' : '当前年龄不在命盘列出的大限范围内。');
  }

  const yearMatch = subject.match(/(\d{4})年/);
  if (yearMatch || /流年|今年|明年|去年/.test(subject)) {
    const current = chart.lunarInfo.lunarYear + chart.currentAge - 1;
    const year = yearMatch ? Number(yearMatch[1]) : current + (subject.includes('明年') ? 1 : subject.includes('去年') ? -1 : 0);
    const { transforms } = getLiuNianSiHua(year);
    const stars = Object.entries(transforms).map(([hua, star]) => {
      const p = chart.palaces.find(item => item.stars.some(s => s.name === star));
      return `${star}化${hua}${p ? `（本命${palaceName(p.name)}）` : ''}`;
    });
    lines.push('**【流年四化】**', `${year}年（农历）为${stars.join('、')}。`);
  }
  return lines.join('\n');
}
