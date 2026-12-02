// השוואת שמות ספקים: "אל מאצרי" ≈ "אלמצרי"

const FINALS: Record<string, string> = { 'ך': 'כ', 'ם': 'מ', 'ן': 'נ', 'ף': 'פ', 'ץ': 'צ' };

export function normalizeName(s: string): string {
  return s
    .toLowerCase()
    .replace(/[ךםןףץ]/g, (c) => FINALS[c])
    .replace(/[\s"'`׳״.,\-–_()/\\]/g, '')
    .replace(/(בעמ|בע"מ)$/g, '');
}

function levenshtein(a: string, b: string): number {
  const dp = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = dp[j];
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return dp[b.length];
}

/** ציון דמיון: 0 = זהה, מספר גבוה = שונה. null = לא דומה */
export function similarity(a: string, b: string): number | null {
  const x = normalizeName(a);
  const y = normalizeName(b);
  if (!x || !y) return null;
  if (x === y) return 0;
  // בלי ו/י/א – כתיב מלא וחסר
  const strip = (s: string) => s.replace(/[ויא]/g, '');
  if (strip(x) === strip(y) && strip(x).length >= 2) return 0.5;
  if (x.length >= 3 && y.length >= 3 && (x.includes(y) || y.includes(x))) return 1;
  const d = levenshtein(x, y);
  const limit = Math.max(1, Math.floor(Math.max(x.length, y.length) * 0.25));
  return d <= limit ? d + 1 : null;
}

export function findSimilar<T extends { name: string }>(name: string, list: T[], max = 3): T[] {
  return list
    .map((item) => ({ item, s: similarity(name, item.name) }))
    .filter((r) => r.s !== null)
    .sort((a, b) => (a.s as number) - (b.s as number))
    .slice(0, max)
    .map((r) => r.item);
}
