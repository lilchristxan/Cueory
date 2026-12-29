import { expect, test } from '@playwright/test';

test.describe('Organizer .drawio import and export', () => {
  test('exports .drawio XML and imports it back cleanly on desktop', async ({ page, isMobile }) => {
    test.skip(isMobile, 'desktop topbar');
    await page.goto('/organizer?example=making-tea');
    await page.getByRole('button', { name: 'Diagram file' }).click();
    await expect(page.getByRole('menuitem', { name: 'Export .drawio' })).toBeVisible();

    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('menuitem', { name: 'Export .drawio' }).click(),
    ]);
    expect(download.suggestedFilename()).toBe('organizer.drawio');

    const stream = await download.createReadStream();
    const chunks: Buffer[] = [];
    for await (const chunk of stream) chunks.push(Buffer.from(chunk));
    const xml = Buffer.concat(chunks).toString('utf8');
    expect(xml).toContain('<mxfile');
    expect(xml).toContain('mxGraphModel');

    const customXml = `<mxfile><diagram><mxGraphModel><root>
      <mxCell id="0"/><mxCell id="1" parent="0"/>
      <mxCell id="n1" value="Imported box" style="rounded=1;" vertex="1" parent="1">
        <mxGeometry x="80" y="90" width="176" height="64" as="geometry"/>
      </mxCell>
    </root></mxGraphModel></diagram></mxfile>`;

    await page.getByLabel('Import .drawio file').setInputFiles({
      name: 'sample.drawio',
      mimeType: 'application/xml',
      buffer: Buffer.from(customXml, 'utf8'),
    });

    await expect(page.locator('[data-shape]')).toHaveCount(1);
    await expect(page.locator('[data-shape]').first()).toContainText('Imported box');

    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(page.locator('[data-shape]').first()).not.toContainText('Imported box');
  });

  test('announces an error for invalid .drawio files without losing the current diagram', async ({ page }) => {
    await page.goto('/organizer?example=making-tea');
    await expect(page.locator('[data-shape]').first()).toBeVisible();
    const beforeCount = await page.locator('[data-shape]').count();

    await page.getByLabel('Import .drawio file').setInputFiles({
      name: 'broken.drawio',
      mimeType: 'application/xml',
      buffer: Buffer.from('<not-valid', 'utf8'),
    });

    await expect(page.getByRole('status')).toContainText('invalid XML');
    await expect(page.locator('[data-shape]')).toHaveCount(beforeCount);
  });

  test('navigates the .drawio menu with arrow keys and Escape restores focus without deselecting', async ({ page, isMobile }) => {
    test.skip(isMobile, 'desktop topbar');
    await page.goto('/organizer?example=making-tea');
    const shape = page.locator('[data-shape]').first();
    await shape.click();
    await expect(shape).toHaveAttribute('data-selected', 'true');

    const trigger = page.getByRole('button', { name: 'Diagram file' });
    await trigger.click();

    const item = (name: string) => page.getByRole('menuitem', { name, exact: true });
    const names = ['Import', 'Export study set', 'Import .drawio', 'Export .drawio'];
    await expect(item(names[0]!)).toBeFocused();
    for (const name of names.slice(1)) {
      await page.keyboard.press('ArrowDown');
      await expect(item(name)).toBeFocused();
    }
    await page.keyboard.press('ArrowDown');
    await expect(item(names[0]!)).toBeFocused();
    await page.keyboard.press('ArrowUp');
    await expect(item(names[3]!)).toBeFocused();
    await page.keyboard.press('Home');
    await expect(item(names[0]!)).toBeFocused();
    await page.keyboard.press('End');
    await expect(item(names[3]!)).toBeFocused();

    await page.keyboard.press('Escape');
    await expect(page.getByRole('menu')).toHaveCount(0);
    await expect(trigger).toBeFocused();
    await expect(shape).toHaveAttribute('data-selected', 'true');
  });
});
