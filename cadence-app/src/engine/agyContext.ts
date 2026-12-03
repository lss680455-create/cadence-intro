import type { LlmChatMessage } from '../types/electron';

function abbreviate(text: string, limit: number): string {
  return text.length > limit ? `${text.slice(0, limit - 1)}…` : text;
}

/** Keep the live snapshot, user instructions, and a bounded set of relevant tool results. */
export function compactAgyMessages(messages: LlmChatMessage[]): LlmChatMessage[] {
  const lastBatch = messages.map((message) => message.role === 'assistant' && Boolean(message.toolCalls?.length))
    .lastIndexOf(true);
  const lastUser = messages.map((message) => message.role).lastIndexOf('user');
  const toolResults = messages.map((message, index) => ({ message, index }))
    .filter(({ message }) => message.role === 'tool');
  const recent = new Set(toolResults.filter(({ index }) => index > lastBatch).slice(-24).map(({ index }) => index));
  const observations = new Set(toolResults.filter(({ message, index }) => index < lastBatch && message.isReadOnlyToolResult)
    .slice(-12).map(({ index }) => index));

  return messages.flatMap((message, index) => {
    if (message.role === 'system') return [message];
    if (message.role === 'tool') {
      if (!recent.has(index) && !observations.has(index)) return [];
      const limit = recent.has(index) ? 850 : 600;
      return [{ ...message, content: abbreviate(message.content, limit) }];
    }
    if (message.role === 'assistant' && message.toolCalls?.length) {
      if (index !== lastBatch) return [];
      return [{
        ...message,
        content: abbreviate(message.content, 400),
        toolCalls: message.toolCalls.slice(-24).map(({ id, name }) => ({ id, name, arguments: '' })),
      }];
    }
    return [index === lastUser ? message : { ...message, content: abbreviate(message.content, 4_000) }];
  });
}
