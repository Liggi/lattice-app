import { test, expect, type Locator } from '@playwright/experimental-ct-react';
import { ComposerHeldSendHarness } from './fixtures/ComposerAttachmentsHarness';

// The composer empties itself as it sends. When the server refused the
// message its attachments were gone for good, and its text replaced whatever
// had been typed since.

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==', 'base64');
const attach = (component: Locator, name: string) =>
  component.locator('input[type="file"]').setInputFiles({ name, mimeType: 'image/png', buffer: PNG });
const text = (component: Locator) => component.locator('[contenteditable="true"]');
const lines = (component: Locator) => text(component).evaluate((el) => (el as HTMLElement).innerText.trim().split(/\n+/));
const press = (component: Locator, name: string) => component.getByRole('button', { name, exact: true }).click();
const send = async (component: Locator, words: string, picture: string) => {
  await text(component).fill(words);
  await attach(component, picture);
  await expect(component.getByTestId('send-button')).toBeEnabled();
  await component.getByTestId('send-button').click();
  await expect(component.getByText(picture)).toHaveCount(0);
};

test('a refused message comes back ahead of what was added since', async ({ mount }) => {
  const component = await mount(<ComposerHeldSendHarness />);
  await send(component, 'first', 'one.png');
  await text(component).fill('typed since');
  await attach(component, 'two.png');
  await press(component, 'Refuse');

  await expect(component.getByRole('button', { name: /^Remove / })).toHaveCount(2);
  expect(await lines(component)).toEqual(['first', 'typed since']);
  await expect(component.getByRole('button', { name: /^Remove / }).first()).toHaveAccessibleName('Remove one.png');
});

test('a refused message goes back to its own draft, not the one on screen', async ({ mount }) => {
  const component = await mount(<ComposerHeldSendHarness />);
  await send(component, 'for A', 'a.png');
  await press(component, 'Open B');
  await text(component).fill('for B');
  await press(component, 'Refuse');
  await expect(component.getByText('a.png')).toHaveCount(0);
  expect(await lines(component)).toEqual(['for B']);

  await press(component, 'Open A');
  await expect(component.getByText('a.png')).toBeVisible();
  expect(await lines(component)).toEqual(['for A']);
});

test('an accepted message does not come back', async ({ mount }) => {
  const component = await mount(<ComposerHeldSendHarness />);
  await send(component, 'sent', 'sent.png');
  await text(component).fill('next');
  await press(component, 'Accept');
  await press(component, 'Open B');
  await press(component, 'Open A');
  await expect(component.getByText('sent.png')).toHaveCount(0);
  expect(await lines(component)).toEqual(['next']);
});
