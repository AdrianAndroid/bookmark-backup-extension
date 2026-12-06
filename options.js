import { Github } from "./lib/github.js";
import { DEFAULT_REPO, ALARM_NAME } from "./lib/defaults.js";

const tokenInput = document.getElementById("token");
const repoInput = document.getElementById("repo");
const autoInput = document.getElementById("autoBackup");
const saveBtn = document.getElementById("saveBtn");
const msg = document.getElementById("msg");

function show(ok, text) {
  msg.className = ok ? "ok" : "err";
  msg.textContent = text;
}

async function init() {
  const s = await chrome.storage.local.get(["token", "repo", "autoBackup"]);
  tokenInput.value = s.token || "";
  repoInput.value = s.repo || DEFAULT_REPO;
  autoInput.checked = !!s.autoBackup;
}

saveBtn.addEventListener("click", async () => {
  const token = tokenInput.value.trim();
  const repo = repoInput.value.trim();
  const autoBackup = autoInput.checked;
  if (!token) return show(false, "请填写 Token");
  if (!/^[A-Za-z0-9_.-]+$/.test(repo)) return show(false, "仓库名只能包含字母、数字、点、下划线和连字符");
  saveBtn.disabled = true;
  saveBtn.textContent = "验证中…";
  try {
    const gh = new Github(token);
    let user;
    try {
      user = await gh.getUser();
    } catch (e) {
      if (e.status === 401) {
        throw new Error("Token 无效或已过期（" + e.message + "）。请重新生成并确认勾选 repo 权限。");
      }
      throw new Error("Token 验证失败：" + e.message);
    }
    const repoInfo = await gh.getRepo(user.login, repo);
    if (!repoInfo) {
      throw new Error(
        "仓库 " + user.login + "/" + repo + " 不存在或当前 Token 无权访问（GitHub 对无权限的私有仓库同样返回 404）。请先在 GitHub 上创建该仓库，或修改仓库名。"
      );
    }
    await chrome.storage.local.set({ token, repo, autoBackup, owner: user.login });
    if (autoBackup) {
      chrome.alarms.create(ALARM_NAME, { periodInMinutes: 1440 });
    } else {
      chrome.alarms.clear(ALARM_NAME);
    }
    let text = "已保存。账号：" + user.login + "，仓库：" + repoInfo.full_name;
    if (repoInfo.private) {
      text += "（注意：该仓库为私有。私有仓库可用于备份，但 GitHub 免费版不支持私有仓库启用 Pages，在线书签页将不可用）";
    }
    show(true, text);
  } catch (e) {
    show(false, "保存失败：" + e.message);
  } finally {
    saveBtn.disabled = false;
    saveBtn.textContent = "保存并验证";
  }
});

init();
