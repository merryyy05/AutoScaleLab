import { describe, expect, it } from 'vitest';
import { cpuZone, formatAgo, formatPercent, niceTicks, replicaLabel, splitOnGaps } from './format';

describe('cpuZone (mêmes comparaisons strictes que l’AutoScaler)', () => {
  it('classe le CPU par rapport aux seuils 30 / 75', () => {
    expect(cpuZone(90, 30, 75)).toBe('high');
    expect(cpuZone(75, 30, 75)).toBe('normal');
    expect(cpuZone(30, 30, 75)).toBe('normal');
    expect(cpuZone(29.9, 30, 75)).toBe('low');
  });
  it('signale une valeur absente', () => {
    expect(cpuZone(null, 30, 75)).toBe('unknown');
    expect(cpuZone(Number.NaN, 30, 75)).toBe('unknown');
  });
});

describe('formatage', () => {
  it('affiche un tiret quand la valeur manque', () => {
    expect(formatPercent(null)).toBe('—');
    expect(formatPercent(82.44).replace(/\s/g, ' ')).toBe('82,4 %');
  });
  it('indique l’ancienneté', () => {
    expect(formatAgo(0, 4000)).toBe('il y a 4 s');
    expect(formatAgo(0, 125000)).toBe('il y a 2 min');
  });
  it('raccourcit le nom des conteneurs Swarm', () => {
    expect(replicaLabel('autoscalelab_app.2.k3jx9')).toBe('Réplica 2');
    expect(replicaLabel('autre')).toBe('autre');
  });
});

describe('splitOnGaps', () => {
  it('ne relie pas deux points séparés par un trou', () => {
    const pts = [0, 15, 30, 300, 315].map((time) => ({ time, value: 1 }));
    expect(splitOnGaps(pts, 45).map((s) => s.length)).toEqual([3, 2]);
  });
  it('gère une série vide', () => {
    expect(splitOnGaps([], 45)).toEqual([]);
  });
});

describe('niceTicks', () => {
  it('produit des graduations rondes', () => {
    expect(niceTicks(100)).toEqual([0, 25, 50, 75, 100]);
    expect(niceTicks(3, 3)).toEqual([0, 1, 2, 3]);
  });
});
