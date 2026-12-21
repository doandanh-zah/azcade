import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { resolve, extname, sep } from "node:path";
const root = fileURLToPath(new URL("../dist", import.meta.url));
const mime = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css",
  ".mjs": "text/javascript",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".ttf": "font/ttf",
  ".txt": "text/plain",
};
export function staticServer(directory = root) {
  return createServer(async (request, response) => {
    try {
      const path = decodeURIComponent(
        new URL(request.url, "http://localhost").pathname,
      );
      const target = path === "/" ? "/index.html" : path;
      const file = resolve(directory, "." + target);
      if (!file.startsWith(directory + sep)) throw new Error("Invalid path");
      let resolvedFile = file;
      let content;
      try {
        content = await readFile(file);
      } catch (err) {
        if (!extname(target)) {
          resolvedFile = resolve(directory, "index.html");
          content = await readFile(resolvedFile);
        } else {
          throw err;
        }
      }
      response.writeHead(200, {
        "Content-Type": mime[extname(resolvedFile)] || "application/octet-stream",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      });
      response.end(content);
    } catch {
      response.writeHead(404);
      response.end("Not found");
    }
  });
}
if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  staticServer().listen(8065, "127.0.0.1", () =>
    console.log("Builder web at http://127.0.0.1:8065"),
  );
}
