import { BRANCHES } from '@/lib/ziwei/constants';
import type { ZiweiChart } from '@/lib/ziwei/types';
import { readData, type Message } from './stream';

function systemPrompt(chart: ZiweiChart) {
  // Build an allowlisted summary from the recalculated chart. Do not serialize
  // birthInfo, lunarInfo, personal identifiers or arbitrary client fields.
  const palaces = chart.palaces.map(p => {
    const stars = p.stars
      .map(s => [
        s.name, s.type === 'major' ? '主星' : '', s.brightnessRaw,
        s.siHua && `化${s.siHua}`,
      ].filter(Boolean).join('')).join('、');
    const borrowed = p.borrowedStars?.length ? `无主星，借对宫${p.borrowedFromName}的${p.borrowedStars.join('、')}。` : '';
    return `${p.name}（${BRANCHES[p.branch]}${p.isShenGong ? '，身宫' : ''}）${borrowed}${stars}`;
  });
  const period = chart.daXians[chart.currentDaXianIndex];
  return [
    '你是紫微斗数文化讲解员。用简体中文回答，结合下方盘面具体说明依据，用日常语言解释术语。只回答与命盘相关的问题。',
    '先回答最新问题，按需分段，段落标题用 **【标题】** 独占一行。总览控制在500字以内，追问简洁明确。',
    '区分盘面事实与传统象征。不得编造星曜、格局、引文或具体事件，不做确定预言、疾病诊断或投资指示。资料不足就说明局限。',
    `本命盘为${chart.wuxingJuName}，命主${chart.mingZhu}，身主${chart.shenZhu}。`,
    period ? `当前大限为虚岁${period.startAge}至${period.endAge}，在本命${period.palaceName}。` : '当前年龄不在已列大限中。',
    ...palaces,
  ].join('\n');
}

export async function* deepseekReading(
  key: string, chart: ZiweiChart, messages: Message[], signal: AbortSignal,
) {
  const response = await fetch('https://api.deepseek.com/chat/completions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: process.env.DEEPSEEK_MODEL?.trim() || 'deepseek-flash',
      messages: [{ role: 'system', content: systemPrompt(chart) }, ...messages],
      stream: true,
      thinking: { type: 'disabled' },
      max_tokens: 1500,
    }),
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.any([signal, AbortSignal.timeout(45_000)]),
  });
  if (!response.ok || !response.body) {
    await response.body?.cancel();
    throw new Error(`DeepSeek HTTP ${response.status}`);
  }
  let received = false;
  for await (const event of readData(response.body)) {
    const choice = event.choices?.[0];
    if (event.error || (choice?.finish_reason && choice.finish_reason !== 'stop')) {
      throw new Error('DeepSeek 未完成解读');
    }
    const text = choice?.delta?.content;
    if (typeof text === 'string' && text) {
      if (text.trim()) received = true;
      yield text;
    }
  }
  if (!received) throw new Error('DeepSeek 未返回解读');
}
