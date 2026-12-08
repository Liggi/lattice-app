import { test, expect } from '@playwright/experimental-ct-react';
import { MarkdownTableHarness } from './fixtures/MarkdownTableHarness';

test.describe('MarkdownTable', () => {
  test('a table of sentences in a narrow column shows each row as a block, labelled', async ({ mount }) => {
    const component = await mount(<MarkdownTableHarness width={360} prose />);
    const wrap = component.locator('[data-md-table]');
    await expect(wrap).toHaveAttribute('data-stacked', '');
    await expect(component.locator('thead')).toBeHidden();
    await expect(component.locator('tbody td').nth(1)).toHaveAttribute('data-label', 'What happened');
  });

  test('the same table keeps its grid when the column is wide', async ({ mount }) => {
    const component = await mount(<MarkdownTableHarness width={1000} prose />);
    await expect(component.locator('[data-md-table]')).not.toHaveAttribute('data-stacked', '');
    await expect(component.locator('thead')).toBeVisible();
  });

  test('a table of short values scrolls sideways with its right edge faded', async ({ mount }) => {
    const component = await mount(<MarkdownTableHarness width={300} prose={false} />);
    const wrap = component.locator('[data-md-table]');
    await expect(wrap).not.toHaveAttribute('data-stacked', '');
    await expect(wrap).toHaveAttribute('data-more-right', '');
    await expect(component.locator('tbody td').first()).toHaveAttribute('data-token', '');
    await wrap.evaluate((el) => { el.scrollLeft = el.scrollWidth; el.dispatchEvent(new Event('scroll')); });
    await expect(wrap).not.toHaveAttribute('data-more-right', '');
  });
});
