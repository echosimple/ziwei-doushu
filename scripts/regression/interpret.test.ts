import assert from 'node:assert/strict';
import { POST } from '../../app/api/interpret/route';
import { streamReading, type ReadingSource } from '../../lib/interpret/client';
import { generateChart } from '../../lib/ziwei/algorithm';

const chart = generateChart({
  year: 1990, month: 6, day: 15, hour: 4, gender: 'male',
  name: '隐私姓名', city: '隐私城市', longitude: 109.357,
});
const messages = [{ role: 'user' as const, content: '请生成命格总览' }];
function request(body: unknown) {
  return new Request('http://localhost/api/interpret', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
}

// Exercise both readers with UTF-8, JSON and event boundaries split across chunks.
function fragmented(text: string) {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const byte of new TextEncoder().encode(text)) controller.enqueue(Uint8Array.of(byte));
      controller.close();
    },
  });
}

async function main() {
  // This file runs in a dedicated test process. Never load local secrets or make real requests.
  process.env.AI_PROVIDER = 'deepseek';
  delete process.env.DEEPSEEK_API_KEY;
  let calls = 0;
  const outbound: Request[] = [];
  let provider: () => Response = () => { throw new Error('unexpected provider call'); };
  globalThis.fetch = async (url, init) => {
    if (url === '/api/interpret') {
      const body = JSON.parse(String(init?.body));
      assert.doesNotMatch(JSON.stringify(body), /隐私|109\.357|origInput/);
      const response = await POST(request(body));
      assert.equal(response.status, 200);
      assert.match(response.headers.get('Content-Type') ?? '', /text\/event-stream/);
      const wire = await response.text();
      assert.match(wire, /data: \[DONE\]\s*$/);
      assert.doesNotMatch(wire, /开源版不含|server-secret|reasoning_content|私密推理|上游报错/);
      return new Response(fragmented(wire));
    }
    calls++;
    outbound.push(new Request(url, init));
    return provider();
  };
  async function read() {
    const results: { content: string; source: ReadingSource }[] = [];
    await streamReading(chart, messages, (content, source) => results.push({ content, source }));
    assert.ok(results.length);
    return results[results.length - 1];
  }

  const local = await read();
  assert.equal(local.source, 'local');
  assert.match(local.content, /命宫/);
  assert.equal(calls, 0);
  process.env.DEEPSEEK_API_KEY = 'server-secret';
  process.env.AI_PROVIDER = 'local';
  assert.deepEqual(await read(), local);
  process.env.AI_PROVIDER = 'deepseek';
  const oversized = request({ chart, messages, padding: '超'.repeat(50_000) });
  assert.equal(oversized.headers.get('content-length'), null);
  assert.equal((await POST(oversized)).status, 413);
  for (const bad of [
    { messages }, { chart, messages: [] }, { chart, messages: [{ role: 'system', content: 'test' }] },
    { chart: { birthInfo: { ...chart.birthInfo, hour: 12 } }, messages },
  ]) {
    assert.equal((await POST(request(bad))).status, 400);
  }
  assert.equal(calls, 0);

  provider = () => new Response(fragmented([
    ': keep-alive', 'data: {"choices":[{"delta":{"reasoning_content":"私密推理"}}]}',
    'data: {"choices":[{"delta":{"content":"命宫"}}]}',
    'data: {"choices":[{"delta":{"content":"解读"}}]}', 'data: [DONE]', '',
  ].join('\r\n\r\n')));
  assert.deepEqual(await read(), { content: '命宫解读', source: 'deepseek' });
  const sent = outbound[0];
  assert.equal(sent.url, 'https://api.deepseek.com/chat/completions');
  assert.equal(sent.headers.get('Authorization'), 'Bearer server-secret');
  const payload = await sent.json();
  assert.equal(payload.stream, true);
  assert.match(payload.messages[0].content, /命宫/);
  assert.match(payload.messages[0].content, /紫微/);
  assert.doesNotMatch(JSON.stringify(payload), /隐私|109\.357|1990|birthInfo|server-secret/);
  assert.deepEqual(payload.messages.at(-1), messages[0]);

  for (const failure of [
    () => new Response('上游报错 server-secret', { status: 401 }),
    () => { throw new Error('上游报错 server-secret'); },
    () => new Response('data: [DONE]\n\n'),
    () => new Response('data: {"choices":[{"delta":{"content":"半截"}}]}\n\n'),
  ]) {
    provider = failure;
    assert.deepEqual(await read(), { content: local.content, source: 'fallback' });
  }
  // A disconnected client must not leave the stream waiting for another packet.
  const abort = new AbortController();
  globalThis.fetch = (_, init) => new Promise((_, reject) => {
    init?.signal?.addEventListener('abort', () => reject(init.signal?.reason), { once: true });
  });
  const response = await POST(new Request(request({ chart, messages }), { signal: abort.signal }));
  abort.abort();
  const deadline = setTimeout(() => { throw new Error('Aborted response did not settle'); }, 1500);
  await assert.rejects(response.text(), { name: 'AbortError' });
  clearTimeout(deadline);
  console.log('Interpretation route, streaming, privacy, validation and local fallback passed');
}
main().catch(error => { console.error(error); process.exitCode = 1; });
