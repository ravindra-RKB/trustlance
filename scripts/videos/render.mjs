// Draws a film frame by frame and saves the frames, plus an MP4 with the encoder of the browser.
// Usage: node scripts/videos/render.mjs idea|payment|dispute
// The animated pictures in the README are made from the frames: python scripts/videos/encode.py <name>
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import path from "node:path";
import { chromium } from "@playwright/test";
import { ROOT } from "../lib/foundry.mjs";

const FPS = 20;
const name = process.argv[2];
const size = name === "idea" ? { width: 1200, height: 675 } : { width: 1200, height: 850 };
const source = name === "idea" ? "idea.html" : `walkthrough.html?film=${name}`;
const folder = path.join(ROOT, ".logs/videos", name);
await mkdir(folder, { recursive: true });
// Frames stay in memory and end up in one file. Writing hundreds of small files blocked the script on Windows.
const images = [];

// Browsers do not load modules from file:// addresses, so the project folder is served on a free local port.
const TYPES = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
};
const server = createServer((request, response) => {
  const frame = /^\/frames\/(\d+)$/.exec(request.url)?.[1];
  if (frame) return response.setHeader("content-type", "image/png").end(images[frame]);
  const file = path.join(ROOT, decodeURIComponent(new URL(request.url, "http://localhost").pathname));
  if (!file.startsWith(ROOT)) return response.writeHead(403).end();
  createReadStream(file)
    .on("open", () =>
      response.setHeader("content-type", TYPES[path.extname(file)] ?? "application/octet-stream"),
    )
    .on("error", () => response.writeHead(404).end())
    .pipe(response);
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const base = `http://127.0.0.1:${server.address().port}`;

const browser = await chromium.launch({
  channel: process.env.PLAYWRIGHT_CHANNEL || (process.platform === "win32" ? "msedge" : undefined),
  // Nothing here needs the graphics card.
  args: ["--disable-gpu"],
});
const page = await browser.newPage({ viewport: size });
page.on("pageerror", (error) => console.error(error.message));
await page.goto(`${base}/scripts/videos/${source}`);
await page.waitForFunction(() => window.ready);
await page.evaluate(() => document.fonts.ready);

const duration = await page.evaluate(() => window.duration);
const list = [];
let last = "";
for (let index = 0; index < duration * FPS; index++) {
  await page.evaluate((time) => window.seek(time), index / FPS);
  const image = await page.screenshot({ type: "png" });
  const hash = createHash("sha1").update(image).digest("hex");
  // A moment without movement becomes one frame that is shown longer.
  if (hash === last) list.at(-1).ms += 1000 / FPS;
  else {
    images.push(image);
    list.push({ size: image.length, ms: 1000 / FPS });
  }
  last = hash;
}
await writeFile(path.join(folder, "frames.bin"), Buffer.concat(images));
await writeFile(path.join(folder, "frames.json"), JSON.stringify(list));
console.log(`${name}: ${duration.toFixed(1)} s, ${list.length} different frames`);

const recorder = await browser.newPage({ viewport: size });
await recorder.goto(`${base}/scripts/videos/stage.js`);
const video = await recorder.evaluate(
  async ({ list, width, height }) => {
    const canvas = Object.assign(document.createElement("canvas"), { width, height });
    const context = canvas.getContext("2d");
    const load = async (index) => createImageBitmap(await (await fetch(`/frames/${index}`)).blob());
    const mimeType = "video/mp4;codecs=avc1.640028";
    if (!MediaRecorder.isTypeSupported(mimeType)) return null;
    context.drawImage(await load(0), 0, 0, width, height);
    const media = new MediaRecorder(canvas.captureStream(30), { mimeType, videoBitsPerSecond: 6_000_000 });
    const parts = [];
    media.ondataavailable = ({ data }) => parts.push(data);
    const stopped = new Promise((resolve) => (media.onstop = resolve));
    media.start(1000);
    let due = performance.now();
    // Decoded a few frames ahead, so that loading never delays a frame.
    const ahead = list.slice(0, 12).map((_, index) => load(index));
    for (let index = 0; index < list.length; index++) {
      const bitmap = await ahead[index];
      if (index + 12 < list.length) ahead[index + 12] = load(index + 12);
      due += list[index].ms;
      // Drawn again while nothing moves: the recorder only counts time in which the picture is drawn.
      do {
        context.drawImage(bitmap, 0, 0, width, height);
        await new Promise((resolve) => setTimeout(resolve, Math.min(33, due - performance.now())));
      } while (performance.now() < due);
      bitmap.close();
      ahead[index] = null;
    }
    media.stop();
    await stopped;
    const reader = new FileReader();
    reader.readAsDataURL(new Blob(parts));
    await new Promise((resolve) => (reader.onload = resolve));
    return reader.result.split(",")[1];
  },
  { list, ...size },
);
if (video) {
  const target = path.join(ROOT, "docs/videos");
  await mkdir(target, { recursive: true });
  await writeFile(path.join(target, `${name}.mp4`), Buffer.from(video, "base64"));
  console.log(`${name}.mp4: ${Math.round((video.length * 0.75) / 1024)} KB`);
}
await browser.close();
server.close();
// An open connection of the closed browser would keep the script alive for a while.
process.exit(0);
