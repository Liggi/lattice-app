// Stands in for the correction ledger: a job of its own, started by no session.
const started = Date.now() - 9 * 60_000;
const job = {
  provider: 'ledger', providerLabel: 'Ledger', startedAt: started, updatedAt: Date.now(), done: 0, total: null, canStop: false,
};
export default (host) => host.jobs.registerProvider({
  id: 'ledger', label: 'Ledger',
  list: async () => ({
    jobs: [
      { ...job, id: 'ledger:triage', label: 'Triage this week’s corrections', state: 'working', done: 129, total: 246, movedAt: Date.now() },
      { ...job, id: 'ledger:rules', label: 'Compare the standing rules against last month', state: 'stalled', stateReason: 'No progress for 12 minutes', done: 8, total: 31, movedAt: Date.now() - 12 * 60_000 },
    ],
  }),
});
