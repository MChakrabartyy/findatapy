/** What one visitor, and all visitors together, may do in a day. The totals keep the service inside a free plan. */
export const DAILY = {
  save: { each: 30, all: 600, name: 'saved reports and versions', stores: true },
  workspace: { each: 5, all: 200, name: 'new workspaces', stores: true },
  work: { each: 500, all: 10_000, name: 'server requests', stores: false },
} as const;
export type Action = keyof typeof DAILY;
/** Nothing new is saved past this size. */
export const STORAGE = 750_000_000;

/** One home or office usually holds a whole IPv6 /64, so its addresses count as one visitor. */
export function visitor(address: string): string {
  if (!address.includes(':') || address.includes('.')) return address;
  const [head = '', tail] = address.split('::');
  const left = head.split(':').filter(Boolean), right = tail?.split(':').filter(Boolean) ?? [];
  const full = tail === undefined ? left : [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right];
  return full.slice(0, 4).map(x => x.toLowerCase().replace(/^0+(?=.)/, '')).join(':') + '::/64';
}
