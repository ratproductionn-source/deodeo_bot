// Registers this Worker as the Telegram webhook.
// Usage: BOT_TOKEN=... WORKER_URL=https://deodeo-bot.<account>.workers.dev WEBHOOK_SECRET=... node scripts/set-webhook.js

const { BOT_TOKEN, WORKER_URL, WEBHOOK_SECRET } = process.env;
if (!BOT_TOKEN || !WORKER_URL || !WEBHOOK_SECRET) {
  console.error("Missing env: set BOT_TOKEN, WORKER_URL and WEBHOOK_SECRET");
  process.exit(1);
}

const res = await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/setWebhook`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({
    url: WORKER_URL.replace(/\/+$/, ""),
    secret_token: WEBHOOK_SECRET,
    drop_pending_updates: true,
    allowed_updates: ["message"],
  }),
});
console.log(JSON.stringify(await res.json(), null, 2));
