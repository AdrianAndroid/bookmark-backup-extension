import assert from "node:assert/strict";
import { buildDataJson, buildIndexHtml, buildReadme } from "../lib/builder.js";

const calls = [];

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

function mockFetch(routes) {
  globalThis.fetch = async (url, opts = {}) => {
    const method = opts.method || "GET";
    const u = new URL(url);
    calls.push({ method, path: u.pathname });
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
const { prepareRepo, commitBackup, mapAuthError } = await import("../lib/backup.js");

const privateRepo = {
  login: "tester",
  name: "r",
  full_name: "tester/r",
  private: true,
  default_branch: "main",
  html_url: "https://github.com/tester/r"
};

async function scenario(name, fn) {
  calls.length = 0;
  try {
    await fn();
    console.log("通过：" + name);
  } catch (e) {
    console.error("失败：" + name);
    console.error(e && e.stack ? e.stack : e);
    process.exitCode = 1;
  }
}

await scenario("私有仓库 + 有效 Token：备份提交流程正常", async () => {
  mockFetch({
    "GET /user": () => resp(200, { login: "tester" }),
    "GET /repos/tester/r": () => resp(200, privateRepo),
    "GET /repos/tester/r/contents/bookmarks.json": () => resp(404, { message: "Not Found" }),
    "GET /repos/tester/r/contents/index.html": () => resp(404, { message: "Not Found" }),
    "GET /repos/tester/r/contents/README.md": () => resp(404, { message: "Not Found" }),
    "PUT /repos/tester/r/contents/bookmarks.json": () => resp(201, { commit: { sha: "c1" } }),
    "PUT /repos/tester/r/contents/index.html": () => resp(201, { commit: { sha: "c2" } }),
    "PUT /repos/tester/r/contents/README.md": () => resp(201, { commit: { sha: "c3" } }),
    "GET /repos/tester/r/pages": () => resp(404, { message: "Not Found" }),
    "POST /repos/tester/r/pages": () => resp(201, { html_url: "https://tester.github.io/r/" })
  });
  const gh = new Github("tok");
  const repoInfo = await prepareRepo(gh, "tester", "r");
  assert.equal(repoInfo.private, true);
  const result = await commitBackup(gh, "tester", "r", repoInfo, items, generatedAt);
  assert.equal(result.count, 2);
  assert.equal(result.changed, true);
  assert.equal(result.pagesEnabled, true);
  assert.equal(result.pagesError, "");
  const puts = calls.filter(c => c.method === "PUT");
  assert.equal(puts.length, 3, "三个文件各一次 PUT");
});

await scenario("私有仓库 + Pages 开启返回 403：备份成功且提示 Pages 不可用，不抛异常", async () => {
  mockFetch({
    "GET /user": () => resp(200, { login: "tester" }),
    "GET /repos/tester/r": () => resp(200, privateRepo),
    "GET /repos/tester/r/contents/bookmarks.json": () => resp(404, { message: "Not Found" }),
    "GET /repos/tester/r/contents/index.html": () => resp(404, { message: "Not Found" }),
    "GET /repos/tester/r/contents/README.md": () => resp(404, { message: "Not Found" }),
    "PUT /repos/tester/r/contents/bookmarks.json": () => resp(201, { commit: { sha: "c1" } }),
    "PUT /repos/tester/r/contents/index.html": () => resp(201, { commit: { sha: "c2" } }),
    "PUT /repos/tester/r/contents/README.md": () => resp(201, { commit: { sha: "c3" } }),
    "GET /repos/tester/r/pages": () => resp(404, { message: "Not Found" }),
    "POST /repos/tester/r/pages": () =>
      resp(403, { message: "GitHub Pages is not available for private repositories on your current plan" })
  });
  const gh = new Github("tok");
  const repoInfo = await prepareRepo(gh, "tester", "r");
  const result = await commitBackup(gh, "tester", "r", repoInfo, items, generatedAt);
  assert.equal(result.changed, true, "备份 commit 不受 Pages 失败影响");
  assert.equal(result.pagesEnabled, false);
  assert.ok(result.pagesError.includes("备份已提交"), "提示应说明备份已提交");
  assert.ok(result.pagesError.includes("在线书签页不可用"), "提示应说明在线页不可用");
  assert.ok(result.pagesError.includes("GitHub 免费版不支持私有仓库启用 Pages"), "提示应说明免费版限制");
  const readme = buildReadme("r", null);
  assert.ok(!readme.includes("github.io"), "Pages 不可用时 README 不应包含在线地址");
});

await scenario("Token 无效（401）：给出可读鉴权失败提示", async () => {
  mockFetch({
    "GET /user": () => resp(401, { message: "Bad credentials" })
  });
  const gh = new Github("bad");
  await assert.rejects(
    gh.getUser(),
    e => e.status === 401 && /Bad credentials/.test(e.message)
  );
  const fake = new Error("Bad credentials");
  fake.status = 401;
  const mapped = mapAuthError(fake);
  assert.ok(/Token 无效或已过期/.test(mapped.message), "中文提示");
  assert.ok(/重新生成/.test(mapped.message));
});

await scenario("仓库不存在或 Token 无权限（404）：提示区分两种可能", async () => {
  mockFetch({
    "GET /user": () => resp(200, { login: "tester" }),
    "GET /repos/tester/r": () => resp(404, { message: "Not Found" })
  });
  const gh = new Github("tok");
  await assert.rejects(
    prepareRepo(gh, "tester", "r"),
    e => /不存在或当前 Token 无权访问/.test(e.message) && e.status === 404
  );
});

await scenario("书签无变化：不产生 PUT 提交", async () => {
  const json = buildDataJson(items, generatedAt);
  const html = buildIndexHtml(items, generatedAt);
  const readme = buildReadme("r", "https://tester.github.io/r/");
  mockFetch({
    "GET /repos/tester/r": () => resp(200, { ...privateRepo, private: false }),
    "GET /repos/tester/r/contents/bookmarks.json": () => resp(200, { sha: "s1", content: b64(json), encoding: "base64" }),
    "GET /repos/tester/r/contents/index.html": () => resp(200, { sha: "s2", content: b64(html), encoding: "base64" }),
    "GET /repos/tester/r/contents/README.md": () => resp(200, { sha: "s3", content: b64(readme), encoding: "base64" }),
    "GET /repos/tester/r/pages": () => resp(200, { html_url: "https://tester.github.io/r/" }),
    "PUT /repos/tester/r/contents/bookmarks.json": () => {
      throw new Error("不应调用 PUT");
    }
  });
  const gh = new Github("tok");
  const repoInfo = await prepareRepo(gh, "tester", "r");
  const result = await commitBackup(gh, "tester", "r", repoInfo, items, generatedAt);
  assert.equal(result.changed, false);
  assert.equal(result.pagesEnabled, true);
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
    "GET /repos/tester/r/contents/index.html": () => resp(404, { message: "Not Found" }),
    "GET /repos/tester/r/contents/README.md": () => resp(404, { message: "Not Found" }),
    "PUT /repos/tester/r/contents/bookmarks.json": () => {
      putCalls += 1;
      return resp(409, { message: "sha does not match" });
    },
    "PUT /repos/tester/r/contents/index.html": () => resp(201, { commit: {} }),
    "PUT /repos/tester/r/contents/README.md": () => resp(201, { commit: {} }),
    "GET /repos/tester/r/pages": () => resp(404, { message: "Not Found" }),
    "POST /repos/tester/r/pages": () => resp(201, { html_url: "https://tester.github.io/r/" })
  });
  const gh = new Github("tok");
  const repoInfo = await prepareRepo(gh, "tester", "r");
  const r = await gh.putFileIfChanged("tester", "r", "bookmarks.json", json, "msg");
  assert.equal(r.changed, false, "重取后发现远端已是同内容，应跳过");
  assert.ok(putCalls >= 1, "至少尝试过一次 PUT");
});

await scenario("公开仓库且 Pages 已开启：不重复调用创建 Pages", async () => {
  mockFetch({
    "GET /repos/tester/r": () => resp(200, { ...privateRepo, private: false }),
    "GET /repos/tester/r/contents/bookmarks.json": () => resp(404, { message: "Not Found" }),
    "GET /repos/tester/r/contents/index.html": () => resp(404, { message: "Not Found" }),
    "GET /repos/tester/r/contents/README.md": () => resp(404, { message: "Not Found" }),
    "PUT /repos/tester/r/contents/bookmarks.json": () => resp(201, { commit: {} }),
    "PUT /repos/tester/r/contents/index.html": () => resp(201, { commit: {} }),
    "PUT /repos/tester/r/contents/README.md": () => resp(201, { commit: {} }),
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

console.log("全部 mock 测试执行完毕");
