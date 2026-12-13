import type { AIStyle, ResourceKey } from '../types';

export function fmt(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(1);
}

export const STYLE_LABEL: Record<AIStyle, string> = {
  trade: '무역형',
  attack: '공격형',
  balance: '균형형',
  contract: '계약형',
  grow: '성장형',
  self: '자급자족형',
};

export const RES_ORDER: ResourceKey[] = ['money', 'food', 'energy', 'tech'];

export function signed(n: number): string {
  return n > 0 ? `+${fmt(n)}` : fmt(n);
}
