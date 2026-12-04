export interface RatingSummary {
  avg: number;
  count: number;
}

export function aggregateRatingsByQuiz(
  rows: Array<{ quiz_id: string; rating: number }>,
): Map<string, RatingSummary> {
  const totals = new Map<string, { sum: number; count: number }>();
  for (const row of rows) {
    const score = Number(row.rating);
    if (!Number.isFinite(score) || score < 1 || score > 5) continue;
    const prev = totals.get(row.quiz_id) || { sum: 0, count: 0 };
    prev.sum += score;
    prev.count += 1;
    totals.set(row.quiz_id, prev);
  }

  const summaries = new Map<string, RatingSummary>();
  totals.forEach((val, quizId) => {
    summaries.set(quizId, {
      avg: Number((val.sum / val.count).toFixed(1)),
      count: val.count,
    });
  });
  return summaries;
}
