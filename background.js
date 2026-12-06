import { Github } from "./lib/github.js";
import { collectBookmarks } from "./lib/builder.js";
import { DEFAULT_REPO, ALARM_NAME } from "./lib/defaults.js";
import { prepareRepo, commitBackup, mapAuthError } from "./lib/backup.js";

async function getSettings() {
  const s = await chrome.storage.local.get(["token", "repo", "autoBackup", "owner"]);
  return {
    token: s.token || "",
    repo: s.repo || DEFAULT_REPO,
    autoBackup: !!s.autoBackup,
    owner: s.owner || ""
  };
}

async function ensureAlarm() {
  const s = await getSettings();
  if (s.autoBackup && s.token) {
    chrome.alarms.create(ALARM_NAME, { periodInMinutes: 1440 });
  } else {
    chrome.alarms.clear(ALARM_NAME);
  }
}

async function backupNow() {
  const s = await getSettings();
  if (!s.token) throw new Error("尚未配置 GitHub Token，请先到设置页填写");
  if (!/^[A-Za-z0-9_.-]+$/.test(s.repo)) throw new Error("仓库名不合法：" + s.repo);

  const gh = new Github(s.token);
  let user;
  try {
    user = await gh.getUser();
  } catch (e) {
    throw mapAuthError(e);
  }

  const repoInfo = await prepareRepo(gh, user.login, s.repo);

  const tree = await chrome.bookmarks.getTree();
  const items = collectBookmarks(tree);
  if (!items.length) throw new Error("没有读取到任何书签");
  const generatedAt = new Date().toISOString();

  const prev = await chrome.storage.local.get(["lastFp"]);
  const result = await commitBackup(gh, user.login, s.repo, repoInfo, items, generatedAt, prev.lastFp || "");

  await chrome.storage.local.set({
    owner: user.login,
    repo: s.repo,
    lastBackup: generatedAt,
    lastResult: result,
    lastFp: result.fingerprint || ""
  });
  return result;
}

let running = null;
function runBackupExclusively() {
  if (running) return running;
  running = backupNow().finally(() => {
    running = null;
  });
  return running;
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg && msg.type === "backup") {
    runBackupExclusively()
      .then(r => sendResponse({ ok: true, result: r }))
      .catch(e => sendResponse({ ok: false, error: e.message }));
    return true;
  }
  if (msg && msg.type === "getStatus") {
    getSettings()
      .then(async s => {
        const extra = await chrome.storage.local.get(["lastBackup", "lastResult"]);
        sendResponse({ ok: true, settings: s, ...extra });
      })
      .catch(e => sendResponse({ ok: false, error: e.message }));
    return true;
  }
});

chrome.alarms.onAlarm.addListener(alarm => {
  if (alarm.name === ALARM_NAME) {
    runBackupExclusively().catch(() => {});
  }
});

chrome.runtime.onInstalled.addListener(ensureAlarm);
chrome.runtime.onStartup.addListener(ensureAlarm);
