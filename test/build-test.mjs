import { strict as assert } from "node:assert";
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  collectBookmarks,
  buildDataJson,
  buildIndexHtml,
  buildReadme
} from "../lib/builder.js";
import { mergeArchive } from "../lib/backup.js";

const fakeTree = [
  {
    id: "0",
    title: "",
    children: [
      {
        id: "1",
        title: "",
        children: [
          { id: "10", title: "GitHub", url: "https://github.com" },
          {
            id: "11",
            title: "开发工具",
            children: [
              { id: "110", title: "MDN", url: "https://developer.mozilla.org" },
              { id: "111", title: "", url: "https://stackoverflow.com" }
            ]
          }
        ]
      },
      {
        id: "2",
        title: "",
        children: [{ id: "20", title: "新闻", url: "https://news.ycombinator.com" }]
      }
    ]
  }
];

const items = collectBookmarks(fakeTree);
assert.equal(items.length, 4, "应采集到 4 条书签");
assert.equal(items[0].pathStr, "书签栏", "书签栏路径名");
assert.equal(
  items[1].pathStr,
  "书签栏 / 开发工具",
  "嵌套文件夹路径"
);
assert.equal(items[1].title, "MDN");
assert.equal(items[2].url, "https://stackoverflow.com", "空标题回退为 URL");
assert.equal(items[3].pathStr, "其他书签");

const generatedAt = new Date("2026-12-06T10:00:00Z").toISOString();
const json = buildDataJson(items, generatedAt);
const parsed = JSON.parse(json);
assert.equal(parsed.count, 4);
assert.equal(parsed.items.length, 4);

const archived = mergeArchive([], items, generatedAt);
const html = buildIndexHtml(archived, generatedAt);
assert.ok(html.startsWith("<!DOCTYPE html>"));
assert.ok(!/DATA = .{0,20}<script/i.test(html), "内嵌数据中的 < 已转义");
assert.ok(html.includes("我的书签"));
const opened = html.length - (html.split("<script").length - 1) * "<script>".length;

const readme = buildReadme("bookmark-backup-data", "https://example.github.io/bookmark-backup-data/");
assert.ok(readme.includes("bookmarks.json"));
assert.ok(readme.includes("https://example.github.io/bookmark-backup-data/"));

const outDir = dirname(fileURLToPath(import.meta.url));
writeFileSync(join(outDir, "preview.html"), html);
writeFileSync(join(outDir, "preview.json"), json);

console.log("通过：采集 " + items.length + " 条书签");
console.log("bookmarks.json 大小：" + Buffer.byteLength(json) + " 字节");
console.log("index.html 大小：" + Buffer.byteLength(html) + " 字节");
console.log("预览文件已生成：test/preview.html");
