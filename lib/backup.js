import { buildDataJson, buildIndexHtml, buildReadme } from "./builder.js";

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

export async function commitBackup(gh, owner, repo, repoInfo, items, generatedAt) {
  const branch = repoInfo.default_branch || "main";
  const pagesUrl = "https://" + owner + ".github.io/" + repoInfo.name + "/";
  const stamp = new Date(generatedAt).toLocaleString("zh-CN");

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
  const html = buildIndexHtml(items, generatedAt);
  const readme = buildReadme(repoInfo.name, pagesEnabled ? pagesUrl : null);

  const r1 = await gh.putFileIfChanged(owner, repo, "bookmarks.json", json, "书签备份 " + stamp);
  const r2 = await gh.putFileIfChanged(owner, repo, "index.html", html, "更新书签页 " + stamp);
  const r3 = await gh.putFileIfChanged(owner, repo, "README.md", readme, "更新说明 " + stamp);

  return {
    count: items.length,
    changed: r1.changed || r2.changed || r3.changed,
    repoUrl: repoInfo.html_url,
    pagesUrl,
    pagesEnabled,
    pagesError
  };
}
