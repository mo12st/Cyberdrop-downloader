# CyberDrop Telegram bot

Paste a link, pick a format, the bot sends the file back. It reuses the website backend (`server.js`) on a private localhost port. No public URL is needed (long polling).

## Run on your PC (free)
1. Install Node 20+, yt-dlp and ffmpeg (ffmpeg-static is included after `npm install`).
2. `npm install`
3. Create a bot in Telegram with @BotFather (/newbot). Keep the token private.
4. Windows (PowerShell):
   `$env:TELEGRAM_BOT_TOKEN="..."; $env:TG_ALLOWED_USERS="YOUR_TELEGRAM_ID"; npm run bot`
   Mac/Linux:
   `TELEGRAM_BOT_TOKEN=... TG_ALLOWED_USERS=YOUR_ID npm run bot`

## Settings (environment variables)
- `TELEGRAM_BOT_TOKEN` (required)
- `TG_ALLOWED_USERS` comma-separated Telegram user ids. The bot is private by default.
- `TG_PUBLIC=1` opens the bot to everyone. Set only on purpose.
- `TG_MAX_MB` upload limit, default 50 (cloud Bot API limit).
- `BOT_AD_TEXT` one optional sponsored line sent after each file. Empty by default.
- `BOT_MAX_PARALLEL` downloads at once, default 2.

## Behaviour
- Files are held in memory only and never kept. The backend deletes its temp folder after each download.
- If a video is over 50 MB the bot retries at 480, 360, 240p, then says it is too big.
- Test without Telegram: `node test/mock-telegram.js` then run the bot with `TELEGRAM_API_BASE=http://127.0.0.1:8099 TELEGRAM_BOT_TOKEN=test TG_ALLOWED_USERS=111`.
