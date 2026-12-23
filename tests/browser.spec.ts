import { test, expect } from '@playwright/test'
import { randomUUID } from 'node:crypto'

test.use({ launchOptions: process.env.CHROME ? {channel:'chrome'} : {} })
test('two browser sessions, collision, reload and release', async ({browser, page}) => {
  const name = 'Ravi-' + randomUUID().slice(0, 6)
  const mobile = await browser.newPage({ viewport:{width:375,height:720} })
  for (const client of [page, mobile]) {
    await client.goto(process.env.BASE_URL || 'http://127.0.0.1:8080')
    await client.getByLabel('Display name').fill(name)
    await client.getByRole('button', { name:/Continue/ }).click()
    if (client === page) await expect(page.getByRole('heading')).toContainText(name)
  }
  await expect(mobile.getByRole('alert')).toContainText('signed in')
  await page.reload()
  await expect(page.getByRole('heading')).toContainText(name)
  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page.getByLabel('Display name')).toBeVisible()
  await mobile.getByRole('button', { name:/Continue/ }).click()
  await expect(mobile.getByRole('heading')).toContainText(name)
  await mobile.getByRole('button', { name: 'Sign out' }).click()
  await expect(mobile.getByLabel('Display name')).toBeVisible()
  await mobile.close()
})
