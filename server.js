require("dotenv").config();

const archiverPackage = require("archiver");
const crypto = require("crypto");
const express = require("express");
const fs = require("fs");
const path = require("path");
const Stripe = require("stripe");
const archiver = archiverPackage.default || archiverPackage;

const app = express();
const rootDir = __dirname;
const publicDir = path.join(rootDir, "public");
const dataDir = path.join(rootDir, "data");
const dbPath = path.join(dataDir, "orders.json");

const port = Number(process.env.PORT || 4242);
const stripe = process.env.STRIPE_SECRET_KEY
  ? new Stripe(process.env.STRIPE_SECRET_KEY, { apiVersion: "2026-02-25.clover" })
  : null;

const product = Object.freeze({
  id: "timebox-youtube-blocker",
  name: "Timebox YouTube Blocker",
  priceCents: 500,
  currency: "usd",
  downloadFileName: "timebox-youtube-blocker.zip"
});

const extensionFiles = [
  "manifest.json",
  "background.js",
  "content-blocker.js",
  "popup.html",
  "popup.css",
  "popup.js",
  "blocked.html",
  "blocked.css",
  "blocked.js",
  "options.html",
  "options.css",
  "options.js",
  "README.md"
];

app.set("trust proxy", true);

app.post("/api/webhook", express.raw({ type: "application/json" }), async (req, res) => {
  if (!stripe || !process.env.STRIPE_WEBHOOK_SECRET) {
    res.status(503).json({ error: "Stripe webhook is not configured." });
    return;
  }

  let event;

  try {
    event = stripe.webhooks.constructEvent(
      req.body,
      req.header("stripe-signature"),
      process.env.STRIPE_WEBHOOK_SECRET
    );
  } catch (error) {
    res.status(400).send(`Webhook signature verification failed: ${error.message}`);
    return;
  }

  try {
    if (
      event.type === "checkout.session.completed" &&
      event.data.object.payment_status === "paid"
    ) {
      await fulfillCheckoutSession(event.data.object);
    }

    if (event.type === "checkout.session.async_payment_succeeded") {
      await fulfillCheckoutSession(event.data.object);
    }

    res.json({ received: true });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Webhook fulfillment failed." });
  }
});

app.use(express.json());
app.use(express.static(publicDir));

app.get("/api/config", (_req, res) => {
  res.json({
    productName: product.name,
    priceCents: product.priceCents,
    currency: product.currency,
    chromeWebStoreUrl: process.env.CHROME_WEB_STORE_URL || "",
    stripeConfigured: Boolean(stripe)
  });
});

app.post("/api/create-checkout-session", async (req, res) => {
  try {
    requireStripe();

    const origin = publicOrigin(req);
    const session = await stripe.checkout.sessions.create({
      mode: "payment",
      customer_creation: "always",
      line_items: [
        {
          price_data: {
            currency: product.currency,
            unit_amount: product.priceCents,
            product_data: {
              name: product.name,
              description: "Lifetime download access for the Chrome extension."
            }
          },
          quantity: 1
        }
      ],
      metadata: {
        product_id: product.id
      },
      success_url: `${origin}/success.html?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${origin}/?checkout=cancelled`
    });

    res.json({ url: session.url });
  } catch (error) {
    res.status(error.statusCode || 500).json({ error: error.message });
  }
});

app.get("/api/session/:sessionId", async (req, res) => {
  try {
    requireStripe();

    const session = await stripe.checkout.sessions.retrieve(req.params.sessionId);
    const access = await fulfillCheckoutSession(session);
    res.json(access);
  } catch (error) {
    res.status(error.statusCode || 500).json({ error: error.message });
  }
});

app.post("/api/lookup-access", (req, res) => {
  try {
    const email = normalizeEmail(req.body.email);
    const db = readDb();
    const order = findPaidOrderByEmail(db, email);

    if (!order) {
      res.status(404).json({ error: "No paid order found for that email." });
      return;
    }

    const token = createDownloadToken(db, order.id);
    writeDb(db);
    res.json({
      email: order.email,
      downloadUrl: `/download/extension/${token.value}`,
      tokenExpiresAt: token.expiresAt,
      chromeWebStoreUrl: process.env.CHROME_WEB_STORE_URL || ""
    });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

app.get("/download/extension/:token", (req, res) => {
  const db = readDb();
  const token = db.tokens[req.params.token];

  if (!token || token.expiresAt <= Date.now()) {
    res.status(403).send("This download link is invalid or expired.");
    return;
  }

  const order = db.orders.find((item) => item.id === token.orderId && item.status === "paid");

  if (!order) {
    res.status(403).send("No paid order is attached to this download link.");
    return;
  }

  res.attachment(product.downloadFileName);
  const archive = createZipArchive();

  archive.on("error", (error) => {
    console.error(error);
    if (!res.headersSent) {
      res.status(500).send("Could not package the extension.");
    } else {
      res.destroy(error);
    }
  });

  archive.pipe(res);

  for (const file of extensionFiles) {
    archive.file(path.join(rootDir, file), { name: file });
  }

  archive.finalize();
});

app.get("/health", (_req, res) => {
  res.json({ ok: true });
});

app.listen(port, () => {
  ensureDb();
  console.log(`Sales site running at http://localhost:${port}`);
});

function publicOrigin(req) {
  if (process.env.PUBLIC_URL) {
    return process.env.PUBLIC_URL.replace(/\/$/, "");
  }

  return `${req.protocol}://${req.get("host")}`;
}

function requireStripe() {
  if (!stripe) {
    const error = new Error("Stripe is not configured. Add STRIPE_SECRET_KEY to your .env file.");
    error.statusCode = 503;
    throw error;
  }
}

async function fulfillCheckoutSession(session) {
  if (session.payment_status !== "paid") {
    const error = new Error("Checkout session is not paid yet.");
    error.statusCode = 402;
    throw error;
  }

  const email = normalizeEmail(session.customer_details?.email || session.customer_email);
  const db = readDb();
  let order = db.orders.find((item) => item.stripeSessionId === session.id);

  if (!order) {
    order = {
      id: crypto.randomUUID(),
      email,
      status: "paid",
      productId: product.id,
      stripeSessionId: session.id,
      stripeCustomerId: typeof session.customer === "string" ? session.customer : "",
      paymentIntentId: typeof session.payment_intent === "string" ? session.payment_intent : "",
      amountTotal: session.amount_total,
      currency: session.currency,
      createdAt: Date.now()
    };
    db.orders.push(order);
  } else {
    order.status = "paid";
    order.email = email;
    order.updatedAt = Date.now();
  }

  const token = createDownloadToken(db, order.id);
  writeDb(db);

  return {
    email: order.email,
    downloadUrl: `/download/extension/${token.value}`,
    tokenExpiresAt: token.expiresAt,
    chromeWebStoreUrl: process.env.CHROME_WEB_STORE_URL || ""
  };
}

function normalizeEmail(email) {
  const normalized = String(email || "").trim().toLowerCase();

  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(normalized)) {
    throw new Error("Enter a valid email address.");
  }

  return normalized;
}

function findPaidOrderByEmail(db, email) {
  return db.orders
    .filter((order) => order.status === "paid" && order.email === email)
    .sort((a, b) => b.createdAt - a.createdAt)[0];
}

function createDownloadToken(db, orderId) {
  const token = {
    value: crypto.randomBytes(32).toString("hex"),
    orderId,
    createdAt: Date.now(),
    expiresAt: Date.now() + 24 * 60 * 60 * 1000
  };

  db.tokens[token.value] = {
    orderId: token.orderId,
    createdAt: token.createdAt,
    expiresAt: token.expiresAt
  };

  return token;
}

function ensureDb() {
  fs.mkdirSync(dataDir, { recursive: true });

  if (!fs.existsSync(dbPath)) {
    writeDb({ orders: [], tokens: {} });
  }
}

function readDb() {
  ensureDb();
  return JSON.parse(fs.readFileSync(dbPath, "utf8"));
}

function writeDb(db) {
  fs.mkdirSync(dataDir, { recursive: true });
  const tmpPath = `${dbPath}.tmp`;
  fs.writeFileSync(tmpPath, `${JSON.stringify(db, null, 2)}\n`);
  fs.renameSync(tmpPath, dbPath);
}

function createZipArchive() {
  if (typeof archiver === "function") {
    return archiver("zip", { zlib: { level: 9 } });
  }

  return new archiver.ZipArchive({ zlib: { level: 9 } });
}
