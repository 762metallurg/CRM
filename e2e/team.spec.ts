import { expect, type Page, test } from '@playwright/test'
import { expectAccessible, post } from './helpers.ts'

test.use({ locale: 'uk-UA' })

/** Creates an account through the form, from whatever the sign-in screen is showing. */
async function register(page: Page, name: string, email: string) {
  await page.getByRole('button', { name: 'Ще немає облікового запису? Створити' }).click()
  await page.getByLabel('Ваше імʼя').fill(name)
  await page.getByLabel('Електронна пошта').fill(email)
  await page.getByLabel('Пароль').fill('correct-horse')
  await page.getByRole('button', { name: 'Зареєструватися' }).click()
}

const address = (name: string) => `${name}-${crypto.randomUUID()}@example.com`

test('the owner invites a colleague, who works in the same records until removed', async ({ page, browser }) => {
  await page.goto('/login')
  await register(page, 'Олексій', address('oleksii'))
  await expect(page.getByRole('heading', { name: 'Сьогодні' })).toBeVisible()
  await post(page, '/trpc/contacts.create', { name: 'Ірина Спільна' })

  const email = address('sofiia')
  await page.goto('/settings?section=team')
  await page.getByLabel('Пошта колеги').fill(email)
  await page.getByRole('button', { name: 'Створити посилання' }).click()
  const link = await page.getByLabel(`Посилання-запрошення для ${email}`).inputValue()
  expect(link).toContain('/invite#')
  await expect(page.getByRole('button', { name: `Відкликати запрошення для ${email}` })).toBeVisible()
  await expectAccessible(page)

  const context = await browser.newContext({ locale: 'uk-UA' })
  const colleague = await context.newPage()
  await colleague.goto(link)
  await expect(colleague.getByText('Вас запрошують до команди: Олексій.')).toBeVisible()
  // The token leaves the address at once.
  await expect(colleague).toHaveURL(/\/invite$/)
  await expectAccessible(colleague)
  await colleague.getByRole('link', { name: 'Увійти або зареєструватися' }).click()
  await register(colleague, 'Софія', email)
  // Signing up comes back to the invitation.
  await expect(colleague).toHaveURL(/\/invite$/)
  await colleague.getByRole('button', { name: 'Приєднатися' }).click()
  await expect(colleague.getByRole('heading', { name: 'Сьогодні' })).toBeVisible()

  await colleague.goto('/contacts')
  await expect(colleague.getByRole('button', { name: 'Ірина Спільна', exact: true })).toBeVisible()
  await expect(colleague.getByRole('button', { name: 'Експорт' })).toBeHidden()
  await expect(colleague.getByRole('button', { name: 'Імпорт' })).toBeHidden()
  await colleague.goto('/settings')
  await expect(colleague.getByRole('link', { name: 'Команда' })).toBeHidden()
  await expect(colleague.getByRole('link', { name: 'Воронки' })).toBeHidden()
  await colleague.goto('/settings?section=team')
  await expect(colleague.getByText('Цей розділ відкриває лише власник робочого простору.')).toBeVisible()

  // Both are offered as owners, and the list takes both at once.
  await post(colleague, '/trpc/contacts.create', { name: 'Петро Її' })
  await page.goto('/contacts')
  await page.getByRole('button', { name: 'Власник', exact: true }).click()
  // The menu stays open for the next tick.
  await page.getByRole('menuitemcheckbox', { name: 'Софія' }).click()
  await page.getByRole('menuitemcheckbox', { name: 'Олексій' }).click()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: 'Ірина Спільна', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Петро Її', exact: true })).toBeVisible()
  await expectAccessible(page)
  await page.getByRole('button', { name: 'Прибрати фільтр: Софія' }).click()
  await expect(page.getByRole('button', { name: 'Петро Її', exact: true })).toBeHidden()

  await page.goto('/settings?section=team')
  await page.getByRole('button', { name: 'Вилучити з команди: Софія' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Вилучити' }).click()
  // The open dialog hides the page from role queries; it closes once the member is gone.
  await expect(page.getByRole('dialog')).toBeHidden()
  await expect(page.getByRole('button', { name: 'Вилучити з команди: Софія' })).toBeHidden()
  await colleague.goto('/contacts')
  await expect(colleague).toHaveURL('/login')
  await context.close()
})

test('an invitee signs in with Google and joins', async ({ page, browser }) => {
  await page.goto('/login')
  await register(page, 'Олексій', address('oleksii'))
  await expect(page.getByRole('heading', { name: 'Сьогодні' })).toBeVisible()
  const email = `e2e-${crypto.randomUUID()}@gmail.example`
  const invited = await post(page, '/trpc/team.invite', { email })
  const { token } = (await invited.json()).result.data

  const context = await browser.newContext({ locale: 'uk-UA' })
  const consent = Buffer.from(JSON.stringify({ email, name: 'Тарас' })).toString('base64url')
  await context.addCookies([{ name: 'fake_google', value: consent, domain: '127.0.0.1', path: '/' }])
  const colleague = await context.newPage()
  await colleague.goto(`/invite#${token}`)
  await colleague.getByRole('link', { name: 'Увійти або зареєструватися' }).click()
  await colleague.getByRole('button', { name: /Google/ }).click()
  await colleague.getByRole('button', { name: 'Приєднатися' }).click()
  await expect(colleague.getByRole('heading', { name: 'Сьогодні' })).toBeVisible()
  const me = await colleague.request.get('/trpc/identity.me')
  expect(await me.json()).toMatchObject({ result: { data: { role: 'member' } } })
  await context.close()
})

test('a link that does not work says so, and lets go', async ({ page }) => {
  await page.goto('/invite#nothing-like-a-token')
  await expect(page.getByRole('alert')).toContainText('недійсне')
  await page.getByRole('link', { name: 'Відкрити Nytka' }).click()
  await expect(page).toHaveURL('/login')
})
