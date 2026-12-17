import { generateChart } from '@/lib/ziwei/algorithm';
import type { ZiweiChart } from '@/lib/ziwei/types';
import { deepseekReading } from '@/lib/interpret/deepseek';
import { localReading } from '@/lib/interpret/local';
import type { Message, ReadingSource } from '@/lib/interpret/stream';

const MAX_BYTES = 128 * 1024;

// Content-Length can be absent for streamed requests.
async function readBody(request: Request) {
  if (!request.body) return '';
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let bytes = 0;
  let text = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    bytes += value.byteLength;
    if (bytes > MAX_BYTES) {
      await reader.cancel();
      return null;
    }
    text += decoder.decode(value, { stream: true });
  }
}

function isMessage(item: unknown): item is Message {
  if (!item || typeof item !== 'object' || !('role' in item) || !('content' in item)) return false;
  return (item.role === 'user' || item.role === 'assistant')
    && typeof item.content === 'string' && item.content.trim().length > 0
    && item.content.length <= (item.role === 'user' ? 1000 : 6000);
}

export async function POST(request: Request) {
  if (request.headers.get('sec-fetch-site') === 'cross-site') {
    return new Response(null, { status: 403 });
  }
  if (request.headers.get('content-type')?.split(';')[0].trim() !== 'application/json') {
    return new Response(null, { status: 415 });
  }
  if (Number(request.headers.get('content-length')) > MAX_BYTES) {
    return new Response(null, { status: 413 });
  }

  let chart: ZiweiChart;
  let messages: Message[];
  try {
    const text = await readBody(request);
    if (text === null) return new Response(null, { status: 413 });
    const body = JSON.parse(text);
    const history = body.messages;
    if (!Array.isArray(history) || !history.every(isMessage) || history.at(-1)?.role !== 'user') {
      return Response.json({ error: '请提供有效的问题' }, { status: 400 });
    }
    messages = history.slice(-9).map(({ role, content }) => ({ role, content }));
    // Validate the date, hour branch, gender and leap-month policy with the same
    // engine as the chart page. Never trust client-supplied stars or instructions.
    const { year, month, day, hour, gender, leapMonthPolicy } = body.chart.birthInfo;
    chart = generateChart({ year, month, day, hour, gender }, { leapMonth: leapMonthPolicy });
  } catch {
    return Response.json({ error: '请提供有效的排盘信息' }, { status: 400 });
  }

  const key = process.env.DEEPSEEK_API_KEY?.trim();
  const useAI = (!process.env.AI_PROVIDER || process.env.AI_PROVIDER === 'deepseek')
    && key && key !== 'your-deepseek-api-key';
  const abort = new AbortController();
  const signal = AbortSignal.any([request.signal, abort.signal]);
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      function send(text: string, source: ReadingSource) {
        const data = JSON.stringify({ delta: { text }, source });
        controller.enqueue(encoder.encode(`data: ${data}\n\n`));
      }
      const local = () => localReading(chart, messages[messages.length - 1].content);
      if (useAI) {
        try {
          for await (const text of deepseekReading(key, chart, messages, signal)) {
            send(text, 'deepseek');
          }
        } catch (error) {
          if (signal.aborted) {
            controller.error(signal.reason);
            return;
          }
          // Never print the provider body, credentials, user messages or chart.
          const status = error instanceof Error && /^DeepSeek HTTP \d{3}$/.test(error.message)
            ? error.message : 'DeepSeek 请求未完成';
          console.warn(`[interpret] ${status}，已切换至本地解读`);
          send(local(), 'fallback');
        }
      } else {
        send(local(), 'local');
      }
      controller.enqueue(encoder.encode('data: [DONE]\n\n'));
      controller.close();
    },
    cancel() { abort.abort(); },
  });
  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-store, no-transform',
      'X-Accel-Buffering': 'no',
    },
  });
}
