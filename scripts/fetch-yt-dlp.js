const fs = require("fs");
const path = require("path");
const https = require("https");

const isVercel = Boolean(process.env.VERCEL);
if (!isVercel) {
  process.exit(0);
}

const platform = process.platform;
let assetName = "yt-dlp";
if (platform === "win32") assetName = "yt-dlp.exe";
if (platform === "darwin") assetName = "yt-dlp_macos";

const downloadUrl = `https://github.com/yt-dlp/yt-dlp/releases/latest/download/${assetName}`;
const binDir = path.join(__dirname, "..", "bin");
const outputName = platform === "win32" ? "yt-dlp.exe" : "yt-dlp";
const outputPath = path.join(binDir, outputName);

fs.mkdirSync(binDir, { recursive: true });

if (fs.existsSync(outputPath)) {
  process.exit(0);
}

// A failed download must never break `npm install` (the static front-end build does not need yt-dlp).
function giveUp(message) {
  console.warn(`yt-dlp not downloaded: ${message}`);
  process.exit(0);
}

function download(url, redirectsLeft) {
  https
    .get(url, (res) => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location) {
        res.resume();
        if (redirectsLeft <= 0) return giveUp("too many redirects");
        return download(new URL(res.headers.location, url).toString(), redirectsLeft - 1);
      }
      if (res.statusCode !== 200) {
        res.resume();
        return giveUp(`HTTP ${res.statusCode}`);
      }
      const file = fs.createWriteStream(outputPath);
      res.pipe(file);
      file.on("finish", () => {
        file.close(() => {
          try {
            fs.chmodSync(outputPath, 0o755);
          } catch (error) {
            // Ignore chmod on platforms that don't support it.
          }
          console.log("yt-dlp downloaded");
        });
      });
    })
    .on("error", (err) => giveUp(err.message));
}

download(downloadUrl, 5);
