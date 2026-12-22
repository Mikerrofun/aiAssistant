export const CONTEXT_WINDOW_LIMIT = 20;

export type ContextWindowItem = {
  id: string;
  createdAt: Date | string;
};

function toTime(value: Date | string): number {
  return value instanceof Date ? value.getTime() : new Date(value).getTime();
}

function compareItems(a: ContextWindowItem, b: ContextWindowItem): number {
  const timeDiff = toTime(b.createdAt) - toTime(a.createdAt);
  if (timeDiff !== 0) return timeDiff;
  return a.id < b.id ? 1 : a.id > b.id ? -1 : 0;
}

export function selectContextWindow<T extends ContextWindowItem>(
  items: T[],
  limit = CONTEXT_WINDOW_LIMIT,
): { kept: T[]; archived: T[] } {
  const sorted = [...items].sort(compareItems);
  return {
    kept: sorted.slice(0, limit),
    archived: sorted.slice(limit),
  };
}
