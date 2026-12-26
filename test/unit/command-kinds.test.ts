import { describe, expect, it } from 'vitest';
import { commandKinds } from '../../src/utils/work-activity';

describe('commandKinds', () => {
  it('judges a command by the programs it runs', () => {
    expect(commandKinds('rg -n visual src')).toEqual(['search']);
    expect(commandKinds('cat notes.md')).toEqual(['look']);
    expect(commandKinds('sed -i s/a/b/ page.html && npx playwright test')).toEqual(['make', 'check']);
    expect(commandKinds('./deploy')).toEqual(['run']);
  });
});
