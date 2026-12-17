import type { BirthInfo, ZiweiChart } from '@/lib/ziwei/types';
import { readData, type Message, type ReadingSource } from './stream';

export type { ReadingSource } from './stream';

export async function streamReading(
  chart: ZiweiChart,
  messages: Message[],
  onUpdate: (content: string, source: ReadingSource) => void,
  signal?: AbortSignal,
) {
  // Only send the corrected chart inputs to our server, never the optional
  // name, city, coordinates or precise birth time entered on the form.
  const { year, month, day, hour, gender, leapMonthPolicy } =
    chart.birthInfo as BirthInfo & { leapMonthPolicy?: string };
  const response = await fetch('/api/interpret', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chart: { birthInfo: { year, month, day, hour, gender, leapMonthPolicy } },
      messages: messages.slice(-9).map(({ role, content }) => ({ role, content })),
    }),
    signal,
  });
  if (!response.ok || !response.body) throw new Error('解读请求失败');
  let content = '';
  let source: ReadingSource | undefined;
  for await (const event of readData(response.body)) {
    if (typeof event.delta?.text !== 'string' || !event.delta.text) continue;
    // An interrupted AI response is replaced in-place with a complete local reading.
    const next: ReadingSource = event.source === 'deepseek' || event.source === 'fallback' ? event.source : 'local';
    if (next !== source) content = '';
    source = next;
    content += event.delta.text;
    onUpdate(content, source);
  }
  if (!content) throw new Error('解读内容为空');
}
