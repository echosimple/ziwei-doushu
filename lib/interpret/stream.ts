export type ReadingSource = 'deepseek' | 'local' | 'fallback';
export type Message = { role: 'user' | 'assistant'; content: string };

// Each API emits a single JSON data line per event. Byte chunks can split a line
// (or even a Chinese character). Require [DONE] so truncated replies are detected.
export async function* readData(body: ReadableStream<Uint8Array>) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let pending = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      pending += decoder.decode(value, { stream: !done });
      const lines = pending.split('\n');
      pending = done ? '' : lines.pop()!;
      for (const line of lines) {
        if (!line.startsWith('data:')) continue;
        const data = line.slice(5).trim();
        if (data === '[DONE]') return;
        if (data) yield JSON.parse(data);
      }
      if (done) throw new Error('解读流意外结束');
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}
