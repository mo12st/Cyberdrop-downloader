const fs = require("fs");
const path = require("path");

const raw = (process.env.BACKEND_BASE_URL || "").trim();
const cleaned = raw.replace(/\/+$/, "");
const adSrc = (process.env.AD_POPUNDER_SRC || "").trim();
const output =
  `window.BACKEND_BASE_URL = ${JSON.stringify(cleaned)};\n` +
  `window.AD_POPUNDER_SRC = ${JSON.stringify(adSrc)};\n`;
const target = path.join(__dirname, "..", "public", "config.js");

fs.writeFileSync(target, output);

// Replace the https://example.com placeholder with the real site URL (set SITE_URL at build time).
const siteUrl = (process.env.SITE_URL || "").trim().replace(/\/+$/, "");
if (siteUrl) {
  const publicDir = path.join(__dirname, "..", "public");
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/\.(html|xml|txt)$/.test(entry.name)) {
        const text = fs.readFileSync(full, "utf8");
        if (text.includes("https://example.com")) {
          fs.writeFileSync(full, text.split("https://example.com").join(siteUrl));
        }
      }
    }
  };
  walk(publicDir);
}
