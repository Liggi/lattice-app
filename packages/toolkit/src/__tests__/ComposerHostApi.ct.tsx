import { test, expect } from '@playwright/experimental-ct-react';
import type { MountResult } from '@playwright/experimental-ct-react';
import { ComposerHostMentionHarness } from './fixtures/ComposerHostMentionHarness';

/** The host sets the caret a frame after its pick; wait for it before typing on. */
async function expectSelection(component: MountResult, expected: string): Promise<void> {
  await expect(async () => {
    await component.getByTestId('read-selection').click();
    await expect(component.getByTestId('selection')).toHaveText(expected, { timeout: 200 });
  }).toPass();
}

// ── HOST_CARET_AND_ATTRIBUTES ──
//
// A host can run its own suggestion list on the message box without reaching
// into the editor: onChange reports the caret, the ref reads and sets the
// selection, inputAttributes names the editable element, and an Enter the host
// takes in the capture phase never reaches send.

test.describe('composer host API', () => {
  test('onChange reports the caret after each change, mid-text too', async ({ mount }) => {
    const component = await mount(<ComposerHostMentionHarness />);
    const input = component.getByTestId('composer-input');

    await input.pressSequentially('hello');
    await expect(component.getByTestId('cursor')).toHaveText('5');
    await input.press('ArrowLeft');
    await input.press('ArrowLeft');
    await input.pressSequentially('X');
    await expect(input).toHaveText('helXlo');
    await expect(component.getByTestId('cursor')).toHaveText('4');
  });

  test('the ref reads and sets the selection', async ({ mount }) => {
    const component = await mount(<ComposerHostMentionHarness />);
    const input = component.getByTestId('composer-input');

    await input.pressSequentially('abcdef');
    await component.getByTestId('select-2-4').click();
    await component.getByTestId('read-selection').click();
    await expect(component.getByTestId('selection')).toHaveText('2-4');
  });

  test('inputAttributes land on the editable element and follow the host state', async ({ mount }) => {
    const component = await mount(<ComposerHostMentionHarness />);
    const input = component.getByRole('combobox', { name: 'Message the host' });

    await expect(input).toHaveAttribute('id', 'host-input');
    await expect(input).toHaveAttribute('aria-expanded', 'false');
    await expect(input).toHaveAttribute('contenteditable', 'true');
    await input.pressSequentially('hi @a');
    await expect(input).toHaveAttribute('aria-expanded', 'true');
  });

  test('an Enter the host takes picks a name and does not send', async ({ mount }) => {
    const component = await mount(<ComposerHostMentionHarness />);
    const input = component.getByTestId('composer-input');

    await input.pressSequentially('hi @gr');
    await expect(component.getByTestId('mentions')).toHaveText('grace');
    await input.press('Enter');

    await expect(input).toHaveText('hi @grace ');
    await expect(component.getByTestId('sent')).toHaveText('[]');
    await expectSelection(component, '10-10');
    await input.pressSequentially('ok');
    await expect(input).toHaveText('hi @grace ok');

    await input.press('Enter');
    await expect(component.getByTestId('sent')).toHaveText('["hi @grace ok"]');
  });

  test('a mention mid-text puts the caret after the inserted name', async ({ mount }) => {
    const component = await mount(<ComposerHostMentionHarness />);
    const input = component.getByTestId('composer-input');

    await input.pressSequentially('see you');
    for (let i = 0; i < 3; i++) await input.press('ArrowLeft');
    await input.pressSequentially('@al');
    await input.press('Enter');
    await expect(input).toHaveText('see @alan you');
    await expectSelection(component, '10-10');
    await input.pressSequentially('Z');
    await expect(input).toHaveText('see @alan Zyou');
  });
});
