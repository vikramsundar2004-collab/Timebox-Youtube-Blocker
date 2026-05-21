# Stripe Setup

This project sells one product: **Timebox YouTube Blocker** for a one-time **$5** payment.

The app uses Stripe Checkout Sessions. After payment, the server creates a 24-hour download link for the real Chrome extension zip. Existing customers can recover access by email at `/access.html`.

## 1. Create a Stripe account

Go to:

```text
https://dashboard.stripe.com/register
```

Use **test mode** first. Do not switch to live mode until the full flow works.

## 2. Copy API keys

In Stripe Dashboard:

```text
Developers -> API keys
```

Copy the **Secret key** that starts with:

```text
sk_test_
```

Do not commit this key to GitHub.

## 3. Create `.env`

From the project folder:

```powershell
copy .env.example .env
```

Edit `.env`:

```text
PORT=4242
PUBLIC_URL=http://localhost:4242
STRIPE_SECRET_KEY=sk_test_your_real_test_key_here
STRIPE_WEBHOOK_SECRET=whsec_from_stripe_cli_or_dashboard
CHROME_WEB_STORE_URL=
```

Leave `CHROME_WEB_STORE_URL` empty until the extension is published.

## 4. Install Stripe CLI

Install the Stripe CLI:

```text
https://docs.stripe.com/stripe-cli
```

Then log in:

```powershell
stripe login
```

## 5. Start the website

Terminal 1:

```powershell
npm install
npm start
```

Open:

```text
http://localhost:4242
```

## 6. Forward webhooks locally

Terminal 2:

```powershell
npm run stripe:listen
```

Stripe prints a webhook signing secret that starts with:

```text
whsec_
```

Copy that into `.env` as `STRIPE_WEBHOOK_SECRET`, then restart `npm start`.

## 7. Test checkout

Click **Get the extension for $5** on the site.

Use Stripe's test card:

```text
4242 4242 4242 4242
```

Use any future expiration date, any CVC, and any ZIP code.

After payment, the success page should show **Download extension**.

## 8. Test already-paid access

Go to:

```text
http://localhost:4242/access.html
```

Enter the same email used during checkout. The page should create a fresh download link without charging again.

## 9. Production setup

When deploying:

1. Set `PUBLIC_URL` to the deployed site URL.
2. Set the live `STRIPE_SECRET_KEY`.
3. Create a Stripe webhook endpoint:

```text
Developers -> Webhooks -> Add endpoint
```

Endpoint URL:

```text
https://your-domain.com/api/webhook
```

Events:

```text
checkout.session.completed
checkout.session.async_payment_succeeded
```

4. Copy the production webhook signing secret into `STRIPE_WEBHOOK_SECRET`.
5. Test with a real low-risk purchase before sharing publicly.

## Important

The Chrome Web Store listing should be free if you use this website as the paid gate. Chrome Web Store payments are deprecated, so charging again in the store would make customers pay twice.
