const ROOT_NAMES = { "1": "书签栏", "2": "其他书签", "3": "移动设备书签" };

export function collectBookmarks(tree) {
  const items = [];
  const walk = (nodes, path) => {
    for (const n of nodes) {
      if (n.url) {
        items.push({
          title: n.title || n.url,
          url: n.url,
          path,
          pathStr: path.join(" / ")
        });
      } else if (n.children) {
        const name = n.id === "0" ? null : ROOT_NAMES[n.id] || n.title || "未命名文件夹";
        walk(n.children, name === null ? path : [...path, name]);
      }
    }
  };
  walk(tree, []);
  return items;
}

export function buildDataJson(items, generatedAt) {
  return JSON.stringify(
    { generatedAt, count: items.length, items },
    null,
    2
  );
}

export function buildReadme(repoName, pagesUrl) {
  return (
    "# 书签备份\n\n" +
    "此仓库由 Chrome 扩展「书签备份到 GitHub」自动写入。\n\n" +
    "- `bookmarks.json`：书签原始数据\n" +
    "- `index.html`：自包含书签导航页" +
    (pagesUrl ? "，在线地址：" + pagesUrl : "") +
    "\n\n每次备份生成一条 commit，可在历史记录中回滚到任意版本。\n"
  );
}

export function buildIndexHtml(items, generatedAt) {
  const payload = JSON.stringify({ generatedAt, items }).replace(/</g, "\\u003c");
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>我的书签</title>
<style>
  body { font-family: -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif; margin: 0; background: #f6f8fa; color: #1f2328; }
  header { background: #fff; border-bottom: 1px solid #d0d7de; padding: 16px 20px; position: sticky; top: 0; z-index: 10; }
  h1 { margin: 0 0 4px; font-size: 18px; }
  .meta { font-size: 12px; color: #57606a; }
  #q { width: 100%; box-sizing: border-box; margin-top: 10px; padding: 9px 12px; font-size: 14px; border: 1px solid #d0d7de; border-radius: 8px; outline: none; }
  #q:focus { border-color: #0969da; }
  main { max-width: 960px; margin: 0 auto; padding: 24px 16px 60px; }
  section { margin-bottom: 28px; }
  h2 { font-size: 14px; margin: 0 0 10px; color: #57606a; font-weight: 600; border-left: 3px solid #0969da; padding-left: 8px; }
  ul { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 8px; }
  li a { display: flex; gap: 8px; align-items: center; background: #fff; border: 1px solid #d0d7de; border-radius: 8px; padding: 8px 10px; text-decoration: none; color: #0969da; font-size: 13px; overflow: hidden; }
  li a:hover { border-color: #0969da; background: #f0f6ff; }
  li a span { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  img { width: 16px; height: 16px; flex: none; }
  .empty { text-align: center; color: #57606a; padding: 40px 0; }
</style>
</head>
<body>
<header>
  <h1>我的书签</h1>
  <div class="meta" id="meta"></div>
  <input id="q" type="search" placeholder="搜索书签标题 / 网址 / 文件夹…">
</header>
<main id="app"></main>
<script>
const DATA = ${payload};
function esc(s) {
  return s.replace(/[&<>"']/g, function (c) {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
  });
}
function host(u) {
  try { return new URL(u).host; } catch (e) { return ""; }
}
function render(q) {
  q = (q || "").toLowerCase();
  const groups = new Map();
  for (const it of DATA.items) {
    const hay = it.title.toLowerCase() + " " + it.url.toLowerCase() + " " + it.pathStr.toLowerCase();
    if (q && hay.indexOf(q) === -1) continue;
    const g = it.pathStr || "根目录";
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push(it);
  }
  const parts = [];
  if (!groups.size) parts.push('<div class="empty">没有匹配的书签</div>');
  for (const [name, list] of groups) {
    parts.push("<section><h2>" + esc(name) + " (" + list.length + ")</h2><ul>");
    for (const it of list) {
      const h = host(it.url);
      const icon = h ? '<img src="https://www.google.com/s2/favicons?sz=32&domain=' + encodeURIComponent(h) + '" alt="">' : "";
      parts.push('<li><a href="' + esc(it.url) + '" target="_blank" rel="noopener">' + icon + "<span>" + esc(it.title) + "</span></a></li>");
    }
    parts.push("</ul></section>");
  }
  document.getElementById("app").innerHTML = parts.join("");
  document.getElementById("meta").textContent =
    "共 " + DATA.items.length + " 条书签 · 更新于 " + new Date(DATA.generatedAt).toLocaleString("zh-CN");
}
document.getElementById("q").addEventListener("input", function (e) { render(e.target.value); });
render("");
</script>
</body>
</html>`;
}
