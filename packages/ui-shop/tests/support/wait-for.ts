/**
 * Waits for `done`, one macrotask at a time. How many event-loop turns a purchase flow takes is an
 * implementation detail of the component and the runtime, so wait for the effect itself. Throws
 * at the bound, so a test asserting only that something did not happen cannot pass on a flow
 * that never finished.
 */
export async function waitFor(done: () => boolean): Promise<void> {
  for (let turn = 0; turn < 100; turn++) {
    if (done()) return;
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  if (!done()) throw new Error('waitFor: condition still false after 100 turns');
}
