import { describe, expect, it, vi } from 'vitest';
import type { UserConfig } from '../../src/types/config.js';

const config: { user?: UserConfig } = {};
vi.mock('../../src/services/infrastructure/config-service.js', () => ({
  ConfigService: { getInstance: () => ({ getConfig: () => config }) },
}));

const { buildCoordinatorPreamble, buildWorkerPreamble } = await import('../../src/services/sessions/pickup-prompts.js');

const coordinator = () => buildCoordinatorPreamble({ conversationId: 'conv-c', workingDirectory: '/w', cli: 'lattice' });
const worker = () =>
  buildWorkerPreamble({
    conversationId: 'conv-w',
    parentConversationId: 'conv-c',
    parentProvider: 'codex',
    parentModel: null,
    workingDirectory: '/w',
    cli: 'lattice',
  });

describe('user settings in agent instructions', () => {
  it('calls the user "the user" when no name is set', () => {
    delete config.user;
    expect(coordinator()).toContain('the conversation the user talks to about the work');
    expect(worker()).toContain("shows only the user's messages");
  });

  it("gives a worker the standing rules with none of the user's own guidance set", () => {
    delete config.user;
    expect(worker()).toContain('do not commit, push, deploy or publish unless the user or front has said you may');
    expect(worker()).toContain('Before you say something works, run it');
    expect(worker()).toContain('give each one a time limit');
  });

  it('uses the configured name and appends each role its own guidance', () => {
    config.user = { name: 'Sam', coordinatorGuidance: 'Coordinator rule.', workerGuidance: 'Worker rule.' };
    expect(coordinator()).toContain('the conversation Sam talks to about the work');
    expect(coordinator()).toContain('Coordinator rule.');
    expect(coordinator()).not.toContain('Worker rule.');
    expect(worker()).toContain("shows only Sam's messages");
    expect(worker()).toContain('Worker rule.');
  });

  it('addresses agent messages to their recipient and credits the user by configured name', () => {
    delete config.user;
    expect(coordinator()).toContain('Address briefs, follow-ups, answers, corrections and consults directly to the recipient.');
    expect(coordinator()).toContain('Credit the user for');
    expect(worker()).toContain('address you directly and credit the user');

    config.user = { name: 'Sam' };
    expect(coordinator()).toContain('Credit Sam for');
    expect(coordinator()).toContain("Relay Sam's corrections directly to the worker");
    expect(coordinator()).toContain('for Sam. Workers follow the same convention');
    expect(worker()).toContain('address you directly and credit Sam');
    expect(worker()).toContain('When Sam writes to you in chat, reply to them');
  });
});
