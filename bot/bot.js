"use strict";
// CyberDrop Telegram bot. Long polling, no public URL needed.
// Reuses the website backend (server.js) on a private localhost port.
const backend = require("../server");

const TOKEN = process.env.TELEGRAM_BOT_TOKEN || "";
const API_BASE = (process.env.TELEGRAM_API_BASE || "https://api.telegram.org").replace(/\/$/, "");
const INTERNAL_PORT = Number(process.env.BOT_INTERNAL_PORT || 3199);
const MAX_BYTES = Number(process.env.TG_MAX_MB || 50) * 1024 * 1024; // cloud Bot API upload limit is 50 MB
const ALLOWED = new Set((process.env.TG_ALLOWED_USERS || "").split(",").map((s) => s.trim()).filter(Boolean));
const PUBLIC = process.env.TG_PUBLIC === "1"; // must be set on purpose to open the bot to everyone
const AD_TEXT = (process.env.BOT_AD_TEXT || "").trim(); // empty by default; one sponsored line sent after a file
const MAX_PARALLEL = Number(process.env.BOT_MAX_PARALLEL || 2);
const LOCAL = `http://127.0.0.1:${INTERNAL_PORT}`;

const T = {
  en: {
    start: "Send me a link from TikTok, Instagram, YouTube, Facebook, Pinterest or X and I will send the video or audio back.\n\nOnly download content you own or have the right to save. Files are deleted right after they are sent.",
    closed: "This bot is private for now.",
    bad: "Send a link from a supported site (TikTok, Instagram, YouTube, Facebook, Pinterest, X).",
    analyzing: "Checking the link...",
    choose: "Choose a format:",
    working: "Downloading, please wait...",
    big: "The file is over Telegram's 50 MB bot limit, even at the lowest quality. Try audio (MP3) or a shorter video.",
    fail: "Could not download this link. It may be private, removed or blocked.",
    busy: "You already have a download running. Wait for it to finish.",
    noaudio: "This video has no audio track.",
    meta: "Could not read this link. It may be private, removed or blocked.",
    expired: "This menu expired. Send the link again.",
  },
  ar: {
    start: "ابعتلي لينك من تيك توك أو انستجرام أو يوتيوب أو فيسبوك أو بنترست أو X وهبعتلك الفيديو أو الصوت.\n\nحمّل بس المحتوى اللي ليك حق فيه. الملفات بتتمسح بعد الإرسال مباشرة.",
    closed: "البوت خاص دلوقتي.",
    bad: "ابعت لينك من موقع مدعوم (تيك توك، انستجرام، يوتيوب، فيسبوك، بنترست، X).",
    analyzing: "بفحص اللينك...",
    choose: "اختار الصيغة:",
    working: "بنزّل، استنى شوية...",
    big: "الملف أكبر من حد تيليجرام للبوتات (50 ميجا) حتى بأقل جودة. جرّب الصوت MP3 أو فيديو أقصر.",
    fail: "مقدرتش أنزّل اللينك ده. ممكن يكون خاص أو اتمسح أو محظور.",
    busy: "عندك تحميل شغال. استنى لحد ما يخلص.",
    noaudio: "الفيديو ده مفيهوش صوت.",
    meta: "مقدرتش أقرأ اللينك ده. ممكن يكون خاص أو اتمسح أو محظور.",
    expired: "القائمة انتهت. ابعت اللينك تاني.",
  },
};
const tr = (user, key) => (T[(user && user.language_code) === "ar" ? "ar" : "en"][key]);

async function tg(method, body, files) {
  let init;
  if (files) {
    const fd = new FormData();
    for (const [k, v] of Object.entries(body || {})) fd.append(k, typeof v === "object" ? JSON.stringify(v) : String(v));
    for (const [k, f] of Object.entries(files)) fd.append(k, new Blob([f.data], { type: f.type }), f.name);
    init = { method: "POST", body: fd };
  } else {
    init = { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body || {}) };
  }
  const res = await fetch(`${API_BASE}/bot${TOKEN}/${method}`, init);
  const json = await res.json().catch(() => ({}));
  if (!json.ok) throw new Error(`telegram ${method}: ${json.description || res.status}`);
  return json.result;
}

const pending = new Map(); // id -> {url, userId, at}
const busyUsers = new Set();
let running = 0;
let seq = 0;
setInterval(() => {
  const cutoff = Date.now() - 30 * 60 * 1000;
  for (const [k, v] of pending) if (v.at < cutoff) pending.delete(k);
}, 5 * 60 * 1000).unref();

function allowed(userId) {
  if (PUBLIC) return true;
  return ALLOWED.has(String(userId));
}

function extractUrl(text) {
  const m = (text || "").match(/https?:\/\/[^\s]+/i);
  return m ? m[0] : null;
}

async function onMessage(msg) {
  const chat = msg.chat.id;
  const user = msg.from || {};
  if (!allowed(user.id)) return tg("sendMessage", { chat_id: chat, text: tr(user, "closed") });
  const text = msg.text || "";
  if (/^\/(start|help)\b/.test(text)) return tg("sendMessage", { chat_id: chat, text: tr(user, "start") });
  const url = extractUrl(text);
  if (!url || !backend.isValidUrl(url) || !backend.isAllowedUrl(url)) {
    return tg("sendMessage", { chat_id: chat, text: tr(user, "bad") });
  }
  const note = await tg("sendMessage", { chat_id: chat, text: tr(user, "analyzing") });
  let meta;
  try {
    const r = await fetch(`${LOCAL}/api/metadata?url=${encodeURIComponent(url)}`);
    if (!r.ok) throw new Error("metadata");
    meta = await r.json();
  } catch (e) {
    return tg("editMessageText", { chat_id: chat, message_id: note.message_id, text: tr(user, "meta") });
  }
  const id = String(++seq);
  pending.set(id, { url, userId: user.id, at: Date.now() });
  const heights = (meta.qualities || []).filter((n) => Number.isFinite(Number(n))).map(Number).sort((a, b) => b - a);
  const pick = [...new Set([heights[0], heights.find((h) => h <= 720), heights.find((h) => h <= 480), heights.find((h) => h <= 360)].filter(Boolean))];
  const rows = [[{ text: "MP4 Auto", callback_data: `d|mp4|auto|${id}` }]];
  if (pick.length) rows.push(pick.map((h) => ({ text: `${h}p`, callback_data: `d|mp4|${h}|${id}` })));
  rows.push([{ text: "MP3", callback_data: `d|mp3|auto|${id}` }, { text: "M4A", callback_data: `d|m4a|auto|${id}` }]);
  const title = [meta.title, meta.duration && meta.duration !== "—" ? meta.duration : ""].filter(Boolean).join(" · ");
  await tg("editMessageText", {
    chat_id: chat, message_id: note.message_id,
    text: `${title}\n\n${tr(user, "choose")}`.trim(),
    reply_markup: { inline_keyboard: rows },
  });
}

async function fetchFile(url, type, quality) {
  const r = await fetch(`${LOCAL}/api/download?url=${encodeURIComponent(url)}&type=${type}&quality=${quality}`);
  if (!r.ok) {
    const j = await r.json().catch(() => ({}));
    const err = new Error(j.error || "download-failed");
    err.code = j.error;
    throw err;
  }
  const len = Number(r.headers.get("content-length") || 0);
  if (len > MAX_BYTES) { await r.body.cancel(); return { tooBig: true }; }
  const buf = Buffer.from(await r.arrayBuffer());
  if (buf.length > MAX_BYTES) return { tooBig: true };
  const cd = r.headers.get("content-disposition") || "";
  const m = cd.match(/filename\*?=(?:UTF-8'')?"?([^";]+)"?/i);
  const name = m ? decodeURIComponent(m[1]) : `cyberdrop.${type}`;
  return { buf, name, type: r.headers.get("content-type") || "application/octet-stream" };
}

async function onCallback(cb) {
  const user = cb.from || {};
  const chat = cb.message.chat.id;
  await tg("answerCallbackQuery", { callback_query_id: cb.id }).catch(() => {});
  if (!allowed(user.id)) return;
  const [, type, quality, id] = String(cb.data).split("|");
  const item = pending.get(id);
  if (!item || item.userId !== user.id) return tg("sendMessage", { chat_id: chat, text: tr(user, "expired") });
  if (busyUsers.has(user.id) || running >= MAX_PARALLEL) return tg("sendMessage", { chat_id: chat, text: tr(user, "busy") });
  busyUsers.add(user.id); running++;
  const status = await tg("sendMessage", { chat_id: chat, text: tr(user, "working") });
  try {
    // If the file is over the limit, step down in quality (video only).
    const ladder = type === "mp4" ? [quality, "480", "360", "240"].filter((q, i, a) => a.indexOf(q) === i) : [quality];
    let file = null, tooBig = false;
    for (const q of ladder) {
      const r = await fetchFile(item.url, type, q);
      if (r.tooBig) { tooBig = true; continue; }
      file = r; tooBig = false; break;
    }
    if (!file) return tg("editMessageText", { chat_id: chat, message_id: status.message_id, text: tr(user, tooBig ? "big" : "fail") });
    const method = type === "mp4" ? "sendVideo" : "sendAudio";
    const field = type === "mp4" ? "video" : "audio";
    const extra = type === "mp4" ? { supports_streaming: true } : {};
    await tg(method, { chat_id: chat, ...extra }, { [field]: { data: file.buf, name: file.name, type: file.type } });
    file.buf = null; // nothing is kept on disk, the backend already removed its temp folder
    await tg("deleteMessage", { chat_id: chat, message_id: status.message_id }).catch(() => {});
    if (AD_TEXT) await tg("sendMessage", { chat_id: chat, text: AD_TEXT, disable_web_page_preview: true }).catch(() => {});
  } catch (e) {
    const key = e.code === "no-audio-track" ? "noaudio" : "fail";
    console.error("download error:", e.message);
    await tg("editMessageText", { chat_id: chat, message_id: status.message_id, text: tr(user, key) }).catch(() => {});
  } finally {
    busyUsers.delete(user.id); running--; pending.delete(id);
  }
}

async function poll() {
  let offset = 0;
  for (;;) {
    try {
      const updates = await tg("getUpdates", { offset, timeout: 30, allowed_updates: ["message", "callback_query"] });
      for (const u of updates) {
        offset = u.update_id + 1;
        const h = u.callback_query ? onCallback(u.callback_query) : u.message ? onMessage(u.message) : null;
        if (h) h.catch((e) => console.error("handler error:", e.message));
      }
    } catch (e) {
      console.error("poll error:", e.message);
      await new Promise((r) => setTimeout(r, 3000));
    }
  }
}

async function main() {
  if (!TOKEN) { console.error("Set TELEGRAM_BOT_TOKEN"); process.exit(1); }
  if (!PUBLIC && ALLOWED.size === 0) console.warn("Private mode: set TG_ALLOWED_USERS (comma-separated Telegram user ids), or TG_PUBLIC=1 to open the bot.");
  await new Promise((res) => backend.listen(INTERNAL_PORT, "127.0.0.1", res));
  const me = await tg("getMe");
  console.log(`CyberDrop bot @${me.username} running. Mode: ${PUBLIC ? "public" : "private"}`);
  poll();
}
main();
