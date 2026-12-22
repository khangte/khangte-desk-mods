let last: Promise<unknown> = Promise.resolve()

/**
 * Runs `fn` after every earlier one has finished: a read-change-write of the store waits its turn,
 * so two quick presses cannot both start from the same old value. Never nest: the inner one would wait for the outer.
 * shortcut: one window only, two windows writing at the same instant can still collide; needs a store with compare-and-set.
 */
export const inTurn = <T>(fn: () => Promise<T>): Promise<T> => {
  const run = last.then(fn)
  last = run.catch(() => undefined)
  return run
}
