import type { AIStyle, ResourceKey } from '../types';

export function fmt(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(1);
}

export const STYLE_LABEL: Record<AIStyle, string> = {
  trader: '상인형',
  hegemon: '패권형',
  pragmatist: '실리형',
};

export const RES_ORDER: ResourceKey[] = ['money', 'food', 'energy', 'tech'];

export function signed(n: number): string {
  return n > 0 ? `+${fmt(n)}` : fmt(n);
}
