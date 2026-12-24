/**
 * Parses page ranges like "1-5", "1, 3, 5-8", or "all" into sorted unique 1-based page numbers.
 */
export function parsePageRangeInput(input: string, maxPage: number): number[] {
  const trimmed = input.trim().toLowerCase();
  if (!trimmed || trimmed === 'all' || trimmed === '*') {
    return Array.from({ length: maxPage }, (_, i) => i + 1);
  }

  const pages = new Set<number>();
  for (const part of trimmed.split(',')) {
    const token = part.trim();
    if (!token) continue;
    const rangeMatch = token.match(/^(\d+)\s*[-–..]+\s*(\d+)$/);
    if (rangeMatch) {
      const start = Math.max(1, Math.min(Number(rangeMatch[1]), Number(rangeMatch[2])));
      const end = Math.min(maxPage, Math.max(Number(rangeMatch[1]), Number(rangeMatch[2])));
      for (let p = start; p <= end; p++) pages.add(p);
    } else {
      const num = Number(token);
      if (Number.isInteger(num) && num >= 1 && num <= maxPage) {
        pages.add(num);
      }
    }
  }

  return Array.from(pages).sort((a, b) => a - b);
}
