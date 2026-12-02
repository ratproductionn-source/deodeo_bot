// TikTok downloader Telegram bot, running as a Cloudflare Worker (serverless webhook).

const TIKTOK_URL_RE =
  /https?:\/\/(?:www\.)?(?:vm\.tiktok\.com|vt\.tiktok\.com|tiktok\.com)\/[^\s]+/gi;

export default {
  async fetch(request, env, ctx) {
    if (request.method !== "POST") return new Response("OK");

    // Telegram signs every webhook call with our secret; anything else is rejected.
    if (request.headers.get("x-telegram-bot-api-secret-token") !== env.WEBHOOK_SECRET) {
      return new Response("Forbidden", { status: 403 });
    }

    const update = await request.json();
    // Acknowledge immediately so Telegram doesn't retry, then process in the background.
    ctx.waitUntil(handleUpdate(update, env));
    return new Response("OK");
  },
};

async function handleUpdate(update, env) {
  const msg = update.message;
  if (!msg?.text) return;

  const chatId = msg.chat.id;
  const allowed = env.ALLOWED_CHATS.split(",").map(Number);
  if (!allowed.includes(chatId)) return; // ignore unauthorized chats silently

  const text = msg.text.trim();
  const reply = { chat_id: chatId, reply_to_message_id: msg.message_id };

  if (text === "/start" || text === "/help") {
    await call(env, "sendMessage", {
      ...reply,
      text: "Send me a TikTok link and I'll reply with the video (no watermark).",
    });
    return;
  }

  const url = text.match(TIKTOK_URL_RE)?.[0];
  if (!url) {
    await call(env, "sendMessage", { ...reply, text: "That's not a TikTok link. Send a TikTok URL." });
    return;
  }

  await call(env, "sendChatAction", { chat_id: chatId, action: "upload_video" });

  try {
    const video = await fetchTikTok(url);
    await sendVideo(env, reply, video);
  } catch (err) {
    console.error(err);
    // Include the reason so failures can be diagnosed from the chat itself.
    const reason = String(err?.message || err).slice(0, 200);
    await call(env, "sendMessage", { ...reply, text: `Couldn't download that video: ${reason}` });
  }
}

async function fetchTikTok(url) {
  const res = await fetch("https://tikwm.com/api/?url=" + encodeURIComponent(url), { method: "POST" });
  const json = await res.json();
  if (json.code !== 0 || !json.data?.play) throw new Error(json.msg || "TikTok API error");
  return json.data;
}

async function sendVideo(env, reply, video) {
  const caption = `${video.title || ""}${video.author?.nickname ? `\nBy ${video.author.nickname}` : ""}`.slice(0, 1024);
  const payload = { ...reply, caption, supports_streaming: true };

  // Cheapest path: Telegram fetches the file URL itself (limit ~20MB).
  const byUrl = await call(env, "sendVideo", { ...payload, video: video.play });
  if (byUrl.ok) return;

  // Fallback: stream the file through the Worker and upload it (limit 50MB).
  const file = await fetch(video.play);
  if (!file.ok) throw new Error("Video download failed: " + file.status);

  const form = new FormData();
  for (const [k, v] of Object.entries(payload)) form.append(k, String(v));
  form.append("video", new File([file.body], "video.mp4", { type: "video/mp4" }));

  const uploaded = await call(env, "sendVideo", form);
  if (!uploaded.ok) throw new Error(uploaded.description || "sendVideo failed");
}

const api = (env, method) => `https://api.telegram.org/bot${env.BOT_TOKEN}/${method}`;

async function call(env, method, payload) {
  const isForm = payload instanceof FormData;
  const res = await fetch(api(env, method), {
    method: "POST",
    headers: isForm ? undefined : { "content-type": "application/json" },
    body: isForm ? payload : JSON.stringify(payload),
  });
  return res.json();
}
