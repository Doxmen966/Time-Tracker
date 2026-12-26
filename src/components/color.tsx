import type { CSSProperties } from 'react';
import type { CostCenter } from '../../shared/types.ts';
import { useStore } from '../store.tsx';

export const PALETTE = [
  ['Rot', '#d9363e'], ['Orange', '#f0762b'], ['Gelb', '#eab308'], ['Limette', '#84b81a'],
  ['Grün', '#2e9e4f'], ['Türkis', '#0fa697'], ['Hellblau', '#29a9e0'], ['Blau', '#2f6fe4'],
  ['Violett', '#7c4ddb'], ['Magenta', '#c23bb5'], ['Rosa', '#f06292'], ['Braun', '#96613d'],
] as const;

/** Setzt die gewählte Farbe. Sehr helle und sehr dunkle bleiben so auf hellem wie dunklem Grund sichtbar. */
export const colorStyle = (hex: string) =>
  ({ '--cat': `light-dark(oklch(from ${hex} min(l, 0.82) c h), oklch(from ${hex} max(l, 0.55) c h))` }) as CSSProperties;

/** Farbe einer Kostenstelle: die ihres Kunden, sonst die der Kategorie */
export function useCenterColor() {
  const { customerColors } = useStore().data.settings;
  return (c: CostCenter | undefined) => {
    const own = c && customerColors[c.customer];
    return { 'data-cat': c?.category, style: own ? colorStyle(own) : undefined };
  };
}

/** Farbpunkt einer Kostenstelle. Der Name steht immer daneben. */
export function CenterDot({ center }: { center: CostCenter | undefined }) {
  return <i className="dot" {...useCenterColor()(center)} aria-hidden="true" />;
}
