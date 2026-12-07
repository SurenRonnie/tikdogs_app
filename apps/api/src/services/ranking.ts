/** Time-decayed engagement score (Hacker-News style). Personalised re-ranking layers on top. */
export function computeScore(v: { stats?: any; createdAt: Date | string }) {
  const s = v.stats ?? {};
  const hours = (Date.now() - new Date(v.createdAt).getTime()) / 36e5;
  const engagement = (s.likes ?? 0) * 2 + (s.comments ?? 0) * 3 + (s.shares ?? 0) * 4 + (s.views ?? 0) * 0.1;
  return (engagement + 1) / Math.pow(hours + 2, 1.5);
}
