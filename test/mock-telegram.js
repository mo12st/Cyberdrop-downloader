// Minimal fake Telegram Bot API for local tests. Scripted user flow, records what the bot sends.
const http = require("http");
const PIN = process.argv[2] || "https://de.pinterest.com/pin/space-shuttle-launching-into-the-night-sky-video--1083397254103366381/";
const USER = { id: 111, language_code: "en" };
const log = [];
let step = 0, mid = 100, lastMenu = null;
function parse(req) { return new Promise((r) => { const c = []; req.on("data", (d) => c.push(d)); req.on("end", () => r({ buf: Buffer.concat(c), ct: req.headers["content-type"] || "" })); }); }
http.createServer(async (req, res) => {
  const method = req.url.split("/").pop();
  const { buf, ct } = await parse(req);
  let body = {};
  if (ct.includes("json")) body = JSON.parse(buf.toString() || "{}");
  const out = (result) => { res.setHeader("content-type", "application/json"); res.end(JSON.stringify({ ok: true, result })); };
  if (method === "getMe") return out({ username: "mock_bot" });
  if (method === "getUpdates") {
    if (step === 0) { step = 1; return out([{ update_id: 1, message: { chat: { id: 5 }, from: USER, text: "/start" } }, { update_id: 2, message: { chat: { id: 5 }, from: USER, text: PIN } }]); }
    if (step === 2 && lastMenu) { step = 3; return out([{ update_id: 3, callback_query: { id: "c1", from: USER, message: { chat: { id: 5 } }, data: lastMenu } }]); }
    await new Promise((r) => setTimeout(r, 1500)); return out([]);
  }
  if (["sendVideo", "sendAudio", "sendDocument"].includes(method)) {
    console.log("FILE RECEIVED via", method, "bytes:", buf.length);
    log.push(method); return out({ message_id: ++mid });
  }
  if (method === "sendMessage" || method === "editMessageText") {
    console.log(method.toUpperCase(), JSON.stringify(body.text));
    if (body.reply_markup) { const kb = body.reply_markup.inline_keyboard; console.log("BUTTONS", JSON.stringify(kb.map((r) => r.map((b) => b.text)))); lastMenu = kb[0][0].callback_data; step = 2; }
    return out({ message_id: ++mid });
  }
  console.log(method.toUpperCase()); out(true);
}).listen(8099, () => console.log("mock telegram on 8099"));
