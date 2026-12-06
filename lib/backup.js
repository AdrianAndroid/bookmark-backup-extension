import { buildDataJson, buildIndexHtml, buildReadme } from "./builder.js";

function decodeB64(b64) {
  const bin = atob(b64.replace(/\n/g, ""));
  const bytes = Uint8Array.from(bin, c => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

export function mapAuthError(e) {
  if (e && e.status === 401) {
    return new Error(
      "Token 无效或已过期（GitHub 返回：" + e.message + "）。请到 GitHub 重新生成 Token（勾选 repo 权限）后更新设置。"
    );
  }
  if (e && e.status === 403 && /forbidden|insufficient|scope|resource/i.test(e.message || "")) {
    return new Error(
      "Token 权限不足（GitHub 返回：" + e.message + "）。请确认生成 Token 时勾选了 repo 权限。"
    );
  }
  return e;
}

export async function prepareRepo(gh, owner, repo) {
  let repoInfo;
  try {
    repoInfo = await gh.getRepo(owner, repo);
  } catch (e) {
    throw new Error("查询仓库失败：" + e.message);
  }
  if (!repoInfo) {
    const err = new Error(
      "仓库 " + owner + "/" + repo + " 不存在或当前 Token 无权访问（GitHub 对无权限的私有仓库同样返回 404）。请确认仓库名拼写，或先在 GitHub 上创建该仓库（本插件不会自动建仓）。"
    );
    err.status = 404;
    throw err;
  }
  return repoInfo;
}

export function mergeArchive(existingItems, currentItems, generatedAt) {
  const map = new Map();
  for (const it of existingItems) {
    if (it && it.url) map.set(it.url, it);
  }
  const currentUrls = new Set();
  for (const it of currentItems) {
    currentUrls.add(it.url);
    const old = map.get(it.url);
    map.set(it.url, {
      url: it.url,
      title: it.title,
      pathStr: it.pathStr,
      path: it.path,
      firstSeen: old && old.firstSeen ? old.firstSeen : generatedAt,
      lastSeen: generatedAt,
      active: true
    });
  }
  for (const [url, it] of map) {
    if (!currentUrls.has(url)) it.active = false;
  }
  return [...map.values()].sort((a, b) => (a.url < b.url ? -1 : a.url > b.url ? 1 : 0));
}

export async function loadArchive(gh, owner, repo) {
  const f = await gh.getFile(owner, repo, "archive.json");
  if (!f || !f.content) return [];
  try {
    const data = JSON.parse(decodeB64(f.content));
    return Array.isArray(data.items) ? data.items : [];
  } catch (e) {
    return [];
  }
}

function fp(str) {
  let h = 5381;
  for (let i = 0; i < str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) | 0;
  return (h >>> 0).toString(16) + "-" + str.length.toString(16);
}

export function computeFingerprint(items, archivedItems) {
  const cur = items
    .map(it => [it.url, it.title, it.pathStr])
    .sort((a, b) => (a[0] < b[0] ? -1 : 1));
  const arch = archivedItems
    .map(it => [it.url, it.title, it.pathStr, it.active ? 1 : 0])
    .sort((a, b) => (a[0] < b[0] ? -1 : 1));
  return fp(JSON.stringify({ cur, arch }));
}

export async function commitBackup(gh, owner, repo, repoInfo, items, generatedAt, prevFp) {
  const branch = repoInfo.default_branch || "main";
  const pagesUrl = "https://" + owner + ".github.io/" + repoInfo.name + "/";
  const stamp = new Date(generatedAt).toLocaleString("zh-CN");

  const archived = mergeArchive(await loadArchive(gh, owner, repo), items, generatedAt);
  const fingerprint = computeFingerprint(items, archived);
  if (prevFp && prevFp === fingerprint) {
    return {
      count: items.length,
      archivedCount: archived.length,
      changed: false,
      fingerprint,
      repoUrl: repoInfo.html_url,
      pagesUrl,
      pagesEnabled: true,
      pagesError: ""
    };
  }

  let pagesEnabled = false;
  let pagesError = "";
  let pages = null;
  try {
    pages = await gh.getPages(owner, repo);
  } catch (e) {
    pages = null;
  }
  if (pages && pages.html_url) {
    pagesEnabled = true;
  } else {
    try {
      await gh.enablePages(owner, repo, branch);
      pagesEnabled = true;
    } catch (e) {
      if (repoInfo.private) {
        pagesError =
          "备份已提交，但当前账号/仓库类型不支持开启 Pages（GitHub 免费版不支持私有仓库启用 Pages，需 Pro/Team 及以上计划）。在线书签页不可用，可从仓库下载 index.html 在本地打开。GitHub 返回：" +
          e.message;
      } else {
        pagesError = "备份已提交，但开启 GitHub Pages 失败：" + e.message;
      }
    }
  }

  const json = buildDataJson(items, generatedAt);
  const archiveJson = JSON.stringify(
    {
      updatedAt: generatedAt,
      count: archived.length,
      activeCount: archived.filter(it => it.active).length,
      items: archived
    },
    null,
    2
  );
  const html = buildIndexHtml(archived, generatedAt);
  const readme = buildReadme(repoInfo.name, pagesEnabled ? pagesUrl : null);

  const files = [
    { path: "bookmarks.json", content: json },
    { path: "archive.json", content: archiveJson },
    { path: "index.html", content: html },
    { path: "README.md", content: readme }
  ];
  const LIMIT = 900000;
  const sizeOf = str => new TextEncoder().encode(str).length;
  const tooBig = files.some(f => sizeOf(f.content) > LIMIT);

  let changed;
  if (tooBig) {
    await gh.commitManyFiles(owner, repo, branch, files, "书签备份 " + stamp);
    changed = true;
  } else {
    const results = [];
    for (const f of files) {
      results.push(await gh.putFileIfChanged(owner, repo, f.path, f.content, "备份 " + f.path + " " + stamp));
    }
    changed = results.some(r => r.changed);
  }

  return {
    count: items.length,
    archivedCount: archived.length,
    changed,
    fingerprint,
    repoUrl: repoInfo.html_url,
    pagesUrl,
    pagesEnabled,
    pagesError
  };
}
