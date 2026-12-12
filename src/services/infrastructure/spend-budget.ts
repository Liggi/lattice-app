/**
 * A spend budget the user set in config.json (`openai.spendBudgetUsd`,
 * `gemini.spendBudgetUsd`), or null. Lattice assumes no budget of its own: an
 * unset, zero, negative or non-numeric value means there is nothing to
 * compare spend with, and the meter shows the estimate alone.
 */
export function userBudgetUsd(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null;
}
