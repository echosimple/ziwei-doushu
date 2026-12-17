'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { streamReading, type ReadingSource } from '@/lib/interpret/client';
import type { ZiweiChart } from '@/lib/ziwei/types';

interface Message {
  role: 'user' | 'assistant';
  content: string;
  hidden?: boolean;
  source?: ReadingSource;
}

export function readingLabel({ source, content }: Message) {
  if (source === 'deepseek') return 'DeepSeek 解读';
  if (source === 'local') return '本地解读';
  if (source === 'fallback') return '本地解读 · DeepSeek 暂不可用';
  return content ? '解读中断' : '正在生成解读…';
}

export function useReading(chart: ZiweiChart, initialPrompt?: string) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const request = useRef<AbortController | null>(null);
  const pendingSelection = useRef('');
  const history = useRef<Message[]>([]);

  useEffect(() => {
    const container = scrollRef.current;
    if (container) container.scrollTop = container.scrollHeight;
  }, [messages]);

  const sendMessage = useCallback(async function send(text: string, hidden = false) {
    if (!text.trim()) return;
    if (request.current) {
      // 解读过程中仍可点击命盘，只需补发最后选中的宫位或四化。
      if (hidden) pendingSelection.current = text;
      return;
    }

    const controller = new AbortController();
    request.current = controller;
    const question: Message = { role: 'user', content: text.trim() };
    const conversation = [...history.current, question];
    setMessages(prev => [...prev, { ...question, hidden }, { role: 'assistant', content: '' }]);
    if (!hidden) setInput('');
    setLoading(true);

    let answer = '';
    let answerSource: ReadingSource | undefined;
    function update(content: string, source?: ReadingSource) {
      if (controller.signal.aborted) return;
      answer = content;
      answerSource = source;
      setMessages(prev => [...prev.slice(0, -1), { role: 'assistant', content, source }]);
    }
    try {
      await streamReading(chart, conversation, update, controller.signal);
      // Keep locally answered questions and reports out of later model requests.
      if (!controller.signal.aborted && answerSource === 'deepseek') {
        history.current = [...conversation.slice(-7), { role: 'assistant', content: answer }];
      }
    } catch {
      update((answer ? answer + '\n\n' : '') + '解读未能完成，请稍后重试。');
    } finally {
      if (!controller.signal.aborted) {
        request.current = null;
        const next = pendingSelection.current;
        pendingSelection.current = '';
        if (next) void send(next, true);
        else setLoading(false);
      }
    }
  }, [chart]);

  useEffect(() => {
    setMessages([]);
    setInput('');
    setLoading(false);
    // 延后一轮，让 StrictMode 的首次清理取消自动请求，避免重复调用模型。
    const timer = initialPrompt ? setTimeout(() => sendMessage(initialPrompt, true), 0) : undefined;
    return () => {
      clearTimeout(timer);
      request.current?.abort();
      request.current = null;
      pendingSelection.current = '';
      history.current = [];
    };
  }, [sendMessage, initialPrompt]);

  return { messages, input, setInput, loading, scrollRef, sendMessage };
}
