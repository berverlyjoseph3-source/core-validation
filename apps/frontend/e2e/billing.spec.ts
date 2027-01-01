import http from 'node:http';
import { expect, test } from '@playwright/test';
import { createVerifiedUser, goTo, signIn } from './support';

// Stands in for Flutterwave; the API is pointed at it by FLUTTERWAVE_API_URL (see ci.yml).
let paidReference = '';
let price = 0;
const fake = http.createServer((req, res) => {
  let body = '';
  req.on('data', (chunk) => (body += chunk));
  req.on('end', () => {
    res.writeHead(200, { 'content-type': 'application/json' });
    if (req.url?.endsWith('/payments')) {
      const sent = JSON.parse(body);
      paidReference = sent.tx_ref;
      price = sent.amount;
      res.end(JSON.stringify({ status: 'success', data: { link: 'https://checkout.example/pay' } }));
    } else {
      res.end(JSON.stringify({ status: 'success', data: { id: Date.now(), tx_ref: paidReference, status: 'successful', amount: price, currency: 'USD' } }));
    }
  });
});
test.beforeAll(() => new Promise<void>((resolve) => { fake.listen(4010, resolve); }));
test.afterAll(() => { fake.close(); });

test('paying through the provider page activates the plan on return', async ({ page }) => {
  const jane = await createVerifiedUser('jane');
  await signIn(page, jane);
  await goTo(page, 'Billing');
  await expect(page.getByTestId('current-plan')).toContainText('Free');

  await page.route('https://checkout.example/**', (route) => route.fulfill({ contentType: 'text/html', body: 'provider page' }));
  await page.getByRole('button', { name: 'Choose Starter' }).click();
  await expect(page.getByText('provider page')).toBeVisible();
  expect(price).toBe(39);

  await page.goto(`/billing?reference=${paidReference}`);
  await expect(page.getByRole('status')).toContainText('Your plan is active');
  await expect(page.getByTestId('current-plan')).toContainText('Starter');
  await expect(page.getByTestId('payment')).toContainText('Paid');
});

test('the header shows the plan the workspace paid for', async ({ page }) => {
  const mona = await createVerifiedUser('mona');
  await signIn(page, mona);
  await goTo(page, 'Billing');
  await page.route('https://checkout.example/**', (route) => route.fulfill({ contentType: 'text/html', body: 'provider page' }));
  await page.getByRole('button', { name: 'Choose Professional' }).click();
  await expect(page.getByText('provider page')).toBeVisible();
  await page.goto(`/billing?reference=${paidReference}`);
  await expect(page.getByRole('status')).toContainText('Your plan is active');
  await expect(page.getByText('PROFESSIONAL Plan').first()).toBeVisible();
});
