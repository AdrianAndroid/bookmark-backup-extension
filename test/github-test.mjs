import assert from "node:assert/strict";
import { buildDataJson, buildIndexHtml, buildReadme } from "../lib/builder.js";

const calls = [];
const putBodies = {};

function resp(status, body) {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: "HTTP " + status,
    json: async () => body
  };
}

function b64(str) {
  return Buffer.from(str, "utf8").toString("base64");
}

function dec(b64str) {
  return Buffer.from(b64str, "base64").toString("utf8");
}

function mockFetch(routes) {
  globalThis.fetch = async (url, opts = {}) => {
    const method = opts.method || "GET";
    const u = new URL(url);
    calls.push({ method, path: u.pathname });
    if (method === "PUT" && opts.body) {
      const body = JSON.parse(opts.body);
      const text = dec(body.content);
      try {
        putBodies[u.pathname] = JSON.parse(text);
      } catch (e) {}
    }
    const handler = routes[method + " " + u.pathname];
    if (!handler) return resp(404, { message: "Not Found (mock)" });
    return handler(opts);
  };
}

const items = [
  { title: "GitHub", url: "https://github.com", path: ["书签栏"], pathStr: "书签栏" },
  { title: "MDN", url: "https://developer.mozilla.org", path: ["书签栏", "开发工具"], pathStr: "书签栏 / 开发工具" }
];
const generatedAt = "2026-12-06T12:00:00.000Z";

const { Github } = await import("../lib/github.js");
const { prepareRepo, commitBackup, mergeArchive, mapAuthError } = await import("../lib/backup.js");

const privateRepo = {
  login: "tester",
  name: "r",
  full_name: "tester/r",
  private: true,
  default_branch: "main",
  html_url: "https://github.com/tester/r"
};

function archiveRoute(existingItems) {
  if (!existingItems) return () => resp(404, { message: "Not Found" });
  return () => resp(200, {
    sha: "arch1",
    content: b64(JSON.stringify({ updatedAt: generatedAt, count: existingItems.length, items: existingItems })),
    encoding: "base64"
  });
}

function baseRoutes(repoInfo, existingArchive) {
  const routes = {
    "GET /repos/tester/r": () => resp(200, repoInfo),
    "GET /repos/tester/r/contents/bookmarks.json": () => resp(404, { message: "Not Found" }),
    "GET /repos/tester/r/contents/README.md": () => resp(404, { message: "Not Found" }),
    "GET /repos/tester/r/contents/archive.json": archiveRoute(existingArchive),
    "PUT /repos/tester/r/contents/bookmarks.json": () => resp(201, { commit: { sha: "c1" } }),
    "PUT /repos/tester/r/contents/archive.json": () => resp(201, { commit: { sha: "c4" } }),
    "PUT /repos/tester/r/contents/index.html": () => resp(201, { commit: { sha: "c2" } }),
    "PUT /repos/tester/r/contents/README.md": () => resp(201, { commit: { sha: "c3" } }),
    "GET /repos/tester/r/pages": () => resp(404, { message: "Not Found" }),
    "POST /repos/tester/r/pages": () => resp(201, { html_url: "https://tester.github.io/r/" })
  };
  return routes;
}

async function scenario(name, fn) {
  calls.length = 0;
  for (const k of Object.keys(putBodies)) delete putBodies[k];
  try {
    await fn();
    console.log("通过：" + name);
  } catch (e) {
    console.error("失败：" + name);
    console.error(e && e.stack ? e.stack : e);
    process.exitCode = 1;
  }
}

await scenario("私有仓库 + 有效 Token：备份与建档流程正常", async () => {
  mockFetch(baseRoutes(privateRepo, null));
  const gh = new Github("tok");
  const repoInfo = await prepareRepo(gh, "tester", "r");
  assert.equal(repoInfo.private, true);
  const result = await commitBackup(gh, "tester", "r", repoInfo, items, generatedAt);
  assert.equal(result.count, 2);
  assert.equal(result.archivedCount, 2);
  assert.equal(result.changed, true);
  assert.equal(result.pagesEnabled, true);
  const archive = putBodies["/repos/tester/r/contents/archive.json"];
  assert.equal(archive.items.length, 2);
  assert.ok(archive.items.every(it => it.active === true), "首次建档全部 active");
  assert.ok(archive.items.every(it => it.firstSeen === generatedAt && it.lastSeen === generatedAt));
  assert.equal(calls.filter(c => c.method === "PUT").length, 4, "四个文件各一次 PUT");
});

await scenario("删除书签后再备份：旧书签保留在档案中并标记为已删除", async () => {
  const existing = [
    { url: "https://a.example", title: "A", pathStr: "书签栏", path: ["书签栏"], firstSeen: "2026-11-01T00:00:00.000Z", lastSeen: "2026-11-01T00:00:00.000Z", active: true },
    { url: "https://b.example", title: "B", pathStr: "书签栏", path: ["书签栏"], firstSeen: "2026-11-01T00:00:00.000Z", lastSeen: "2026-11-01T00:00:00.000Z", active: true },
    { url: "https://c.example", title: "C", pathStr: "其他书签", path: ["其他书签"], firstSeen: "2026-11-01T00:00:00.000Z", lastSeen: "2026-11-01T00:00:00.000Z", active: true }
  ];
  mockFetch(baseRoutes({ ...privateRepo, private: false }, existing));
  const gh = new Github("tok");
  const repoInfo = await prepareRepo(gh, "tester", "r");
  const current = [
    { title: "A2", url: "https://a.example", path: ["书签栏"], pathStr: "书签栏" },
    { title: "B", url: "https://b.example", path: ["书签栏"], pathStr: "书签栏" }
  ];
  await commitBackup(gh, "tester", "r", repoInfo, current, generatedAt);
  const archive = putBodies["/repos/tester/r/contents/archive.json"];
  assert.equal(archive.items.length, 3, "已删除的书签仍然在档案里");
  const byUrl = Object.fromEntries(archive.items.map(it => [it.url, it]));
  assert.equal(byUrl["https://a.example"].active, true);
  assert.equal(byUrl["https://a.example"].title, "A2", "标题更新为最新");
  assert.equal(byUrl["https://a.example"].firstSeen, "2026-11-01T00:00:00.000Z", "首次出现时间保留");
  assert.equal(byUrl["https://c.example"].active, false, "被删除的书签标记为历史");
  assert.equal(byUrl["https://c.example"].lastSeen, "2026-11-01T00:00:00.000Z", "最后出现时间不再更新");
  const html = putBodies["/repos/tester/r/contents/index.html"];
});

await scenario("索引页 html 包含已删除标记与筛选控件", async () => {
  const merged = mergeArchive(
    [
      { url: "https://gone.example", title: "已删", pathStr: "书签栏", path: ["书签栏"], firstSeen: generatedAt, lastSeen: generatedAt, active: false }
    ],
    [{ title: "仍在", url: "https://live.example", path: ["书签栏"], pathStr: "书签栏" }],
    generatedAt
  );
  const html = buildIndexHtml(merged, generatedAt);
  assert.ok(html.includes("已删除"), "含已删除徽标文案");
  assert.ok(html.includes("历史（已删除）"), "含历史筛选按钮");
  assert.ok(html.includes("当前"), "含当前筛选按钮");
  assert.ok(html.includes("https://gone.example"), "已删除书签可被搜索到");
});

await scenario("私有仓库 + Pages 开启返回 403：备份成功且提示 Pages 不可用", async () => {
  mockFetch({
    ...baseRoutes(privateRepo, null),
    "POST /repos/tester/r/pages": () =>
      resp(403, { message: "GitHub Pages is not available for private repositories on your current plan" })
  });
  const gh = new Github("tok");
  const repoInfo = await prepareRepo(gh, "tester", "r");
  const result = await commitBackup(gh, "tester", "r", repoInfo, items, generatedAt);
  assert.equal(result.changed, true, "备份 commit 不受 Pages 失败影响");
  assert.equal(result.pagesEnabled, false);
  assert.ok(result.pagesError.includes("备份已提交"));
  assert.ok(result.pagesError.includes("在线书签页不可用"));
});

await scenario("Token 无效（401）：给出可读鉴权失败提示", async () => {
  mockFetch({ "GET /user": () => resp(401, { message: "Bad credentials" }) });
  const gh = new Github("bad");
  await assert.rejects(gh.getUser(), e => e.status === 401 && /Bad credentials/.test(e.message));
  const fake = new Error("Bad credentials");
  fake.status = 401;
  const mapped = mapAuthError(fake);
  assert.ok(/Token 无效或已过期/.test(mapped.message));
});

await scenario("仓库不存在或 Token 无权限（404）：提示区分两种可能", async () => {
  mockFetch({
    "GET /user": () => resp(200, { login: "tester" }),
    "GET /repos/tester/r": () => resp(404, { message: "Not Found" })
  });
  const gh = new Github("tok");
  await assert.rejects(prepareRepo(gh, "tester", "r"), e => /不存在或当前 Token 无权访问/.test(e.message) && e.status === 404);
});

await scenario("书签无变化：不产生 PUT 提交", async () => {
  const archived = mergeArchive([], items, generatedAt);
  const json = buildDataJson(items, generatedAt);
  const archiveJson = JSON.stringify({ updatedAt: generatedAt, count: archived.length, activeCount: archived.length, items: archived }, null, 2);
  const html = buildIndexHtml(archived, generatedAt);
  const readme = buildReadme("r", "https://tester.github.io/r/");
  mockFetch({
    "GET /repos/tester/r": () => resp(200, { ...privateRepo, private: false }),
    "GET /repos/tester/r/contents/bookmarks.json": () => resp(200, { sha: "s1", content: b64(json), encoding: "base64" }),
    "GET /repos/tester/r/contents/archive.json": () => resp(200, { sha: "s4", content: b64(archiveJson), encoding: "base64" }),
    "GET /repos/tester/r/contents/index.html": () => resp(200, { sha: "s2", content: b64(html), encoding: "base64" }),
    "GET /repos/tester/r/contents/README.md": () => resp(200, { sha: "s3", content: b64(readme), encoding: "base64" }),
    "GET /repos/tester/r/pages": () => resp(200, { html_url: "https://tester.github.io/r/" }),
    "PUT /repos/tester/r/contents/bookmarks.json": () => {
      throw new Error("不应调用 PUT");
    },
    "PUT /repos/tester/r/contents/archive.json": () => {
      throw new Error("不应调用 PUT");
    }
  });
  const gh = new Github("tok");
  const repoInfo = await prepareRepo(gh, "tester", "r");
  const result = await commitBackup(gh, "tester", "r", repoInfo, items, generatedAt);
  assert.equal(result.changed, false);
  assert.equal(calls.filter(c => c.method === "PUT").length, 0, "无任何 PUT");
});

await scenario("PUT 遇到 409 冲突：重新取 sha 后远端已一致则跳过", async () => {
  const json = buildDataJson(items, generatedAt);
  let putCalls = 0;
  mockFetch({
    "GET /repos/tester/r": () => resp(200, { ...privateRepo, private: false }),
    "GET /repos/tester/r/contents/bookmarks.json": () => {
      if (putCalls === 0) return resp(200, { sha: "old", content: b64("旧内容"), encoding: "base64" });
      return resp(200, { sha: "new", content: b64(json), encoding: "base64" });
    },
    "PUT /repos/tester/r/contents/bookmarks.json": () => {
      putCalls += 1;
      return resp(409, { message: "sha does not match" });
    }
  });
  const gh = new Github("tok");
  const r = await gh.putFileIfChanged("tester", "r", "bookmarks.json", json, "msg");
  assert.equal(r.changed, false, "重取后发现远端已是同内容，应跳过");
  assert.ok(putCalls >= 1, "至少尝试过一次 PUT");
});

await scenario("超大档案（>1MB 限制）：自动切换 Git Data API 单次提交", async () => {
  const big = Array.from({ length: 4200 }, (_, i) => ({
    title: "书签" + i + "xxxxxxxxxx",
    url: "https://example.com/path/" + i + "/" + "a".repeat(80),
    path: ["书签栏"],
    pathStr: "书签栏"
  }));
  let blobSeq = 0;
  mockFetch({
    "GET /repos/tester/r": () => resp(200, { ...privateRepo, private: false }),
    "GET /repos/tester/r/contents/archive.json": () => resp(404, { message: "Not Found" }),
    "GET /repos/tester/r/pages": () => resp(200, { html_url: "https://tester.github.io/r/" }),
    "GET /repos/tester/r/commits/main": () => resp(200, { sha: "parent1", commit: { tree: { sha: "base-tree" } } }),
    "POST /repos/tester/r/git/blobs": () => resp(201, { sha: "blob" + ++blobSeq }),
    "POST /repos/tester/r/git/trees": () => resp(201, { sha: "new-tree" }),
    "POST /repos/tester/r/git/commits": () => resp(201, { sha: "new-commit" }),
    "PATCH /repos/tester/r/git/refs/heads/main": () => resp(200, { ref: "refs/heads/main" })
  });
  const gh = new Github("tok");
  const repoInfo = await prepareRepo(gh, "tester", "r");
  const result = await commitBackup(gh, "tester", "r", repoInfo, big, generatedAt);
  assert.equal(result.changed, true);
  assert.equal(result.count, 4200);
  assert.equal(calls.filter(c => c.path.includes("/contents/")).length, 1, "仅读取 archive.json，不再走 contents 写入");
  assert.equal(calls.filter(c => c.method === "PUT").length, 0, "大文件不走 contents PUT");
  assert.equal(blobSeq, 4, "四个文件各建一个 blob");
  assert.equal(calls.filter(c => c.method === "PATCH").length, 1, "ref 更新一次，产生一条 commit");
  const treeCall = calls.find(c => c.path.endsWith("/git/trees"));
  assert.ok(treeCall, "调用了 createTree");
});

await scenario("公开仓库且 Pages 已开启：不重复调用创建 Pages", async () => {
  mockFetch({
    ...baseRoutes({ ...privateRepo, private: false }, null),
    "GET /repos/tester/r/pages": () => resp(200, { html_url: "https://tester.github.io/r/" }),
    "POST /repos/tester/r/pages": () => {
      throw new Error("不应调用 POST /pages");
    }
  });
  const gh = new Github("tok");
  const repoInfo = await prepareRepo(gh, "tester", "r");
  const result = await commitBackup(gh, "tester", "r", repoInfo, items, generatedAt);
  assert.equal(result.pagesEnabled, true);
});

await scenario("ref 冲突（Update is not a fast forward）：自动重试成功", async () => {
  let patchCalls = 0;
  let headSha = "parent1";
  mockFetch({
    "GET /repos/tester/r/commits/main": () => resp(200, { sha: headSha, commit: { tree: { sha: "tree-" + headSha } } }),
    "POST /repos/tester/r/git/blobs": () => resp(201, { sha: "blob-x" }),
    "POST /repos/tester/r/git/trees": () => resp(201, { sha: "tree-n" }),
    "POST /repos/tester/r/git/commits": () => resp(201, { sha: "commit-n" }),
    "PATCH /repos/tester/r/git/refs/heads/main": () => {
      patchCalls += 1;
      if (patchCalls === 1) {
        headSha = "moved1";
        return resp(422, { message: "Update is not a fast forward" });
      }
      return resp(200, { ref: "refs/heads/main", object: { sha: "commit-n" } });
    }
  });
  const gh = new Github("tok");
  const r = await gh.commitManyFiles("tester", "r", "main", [{ path: "a.json", content: "x" }], "msg");
  assert.equal(r.changed, true);
  assert.equal(patchCalls, 2, "第一次被拒后重试成功");
  assert.ok(calls.filter(c => c.path.endsWith("/commits/main")).length >= 2, "重试时基于新的 HEAD 重建提交");
});

await scenario("持续冲突（缓存窗口）：重试后最终 force 推送成功", async () => {
  let patchCalls = 0;
  const forceCalls = [];
  mockFetch({
    "GET /repos/tester/r/commits/main": () => resp(200, { sha: "stale-head", commit: { tree: { sha: "tree-stale" } } }),
    "POST /repos/tester/r/git/blobs": () => resp(201, { sha: "blob-x" }),
    "POST /repos/tester/r/git/trees": () => resp(201, { sha: "tree-n" }),
    "POST /repos/tester/r/git/commits": () => resp(201, { sha: "commit-n" }),
    "PATCH /repos/tester/r/git/refs/heads/main": (opts) => {
      patchCalls += 1;
      forceCalls.push(!!JSON.parse(opts.body).force);
      if (!JSON.parse(opts.body).force) {
        return resp(422, { message: "Update is not a fast forward" });
      }
      return resp(200, { ref: "refs/heads/main", object: { sha: "commit-n" } });
    }
  });
  const gh = new Github("tok");
  const r = await gh.commitManyFiles("tester", "r", "main", [{ path: "a.json", content: "x" }], "msg");
  assert.equal(r.changed, true);
  assert.equal(patchCalls, 4, "前三次被拒后第四次 force 成功");
  assert.deepEqual(forceCalls, [false, false, false, true], "仅最后一次使用 force");
});

function bigItems() {
  return Array.from({ length: 4200 }, (_, i) => ({
    title: "书签" + i + "xxxxxxxxxx",
    url: "https://example.com/path/" + i + "/" + "a".repeat(80),
    path: ["书签栏"],
    pathStr: "书签栏"
  }));
}

await scenario("书签无变化（指纹相同）：仅读档案，不再提交任何文件", async () => {
  const routes = baseRoutes({ ...privateRepo, private: false }, null);
  mockFetch(routes);
  const gh = new Github("tok");
  const repoInfo = await prepareRepo(gh, "tester", "r");
  calls.length = 0;
  const first = await commitBackup(gh, "tester", "r", repoInfo, items, generatedAt, "");
  assert.equal(first.changed, true);
  assert.ok(first.fingerprint, "返回指纹");
  calls.length = 0;
  const second = await commitBackup(gh, "tester", "r", repoInfo, items, "2026-12-06T18:00:00.000Z", first.fingerprint);
  assert.equal(second.changed, false, "指纹相同判定无变化");
  assert.equal(second.count, 2);
  assert.deepEqual(
    calls.map(c => c.method + " " + c.path),
    ["GET /repos/tester/r/contents/archive.json"],
    "只读取档案一次，无任何 PUT/git 提交"
  );
});

console.log("全部 mock 测试执行完毕");
