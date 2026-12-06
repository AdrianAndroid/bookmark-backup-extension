const statusEl = document.getElementById("status");
const backupBtn = document.getElementById("backupBtn");
const resultEl = document.getElementById("result");
const repoLink = document.getElementById("repoLink");
const pagesLink = document.getElementById("pagesLink");
const openOptions = document.getElementById("openOptions");

function sendMessage(msg) {
  return new Promise(resolve => {
    chrome.runtime.sendMessage(msg, resolve);
  });
}

function renderStatus(data) {
  const s = data.settings;
  const parts = [];
  if (!s.token) {
    parts.push('<span class="warn">未配置 Token，请先到设置页填写。</span>');
    backupBtn.disabled = true;
  } else {
    parts.push("仓库：<b>" + (s.owner ? s.owner + "/" : "") + s.repo + "</b>");
    parts.push("自动备份：" + (s.autoBackup ? "每天一次" : "关闭"));
    if (data.lastBackup) {
      parts.push("上次备份：" + new Date(data.lastBackup).toLocaleString("zh-CN"));
    } else {
      parts.push('<span class="warn">尚未备份过</span>');
    }
    if (r && !r.pagesEnabled && r.pagesError) {
      parts.push('<span class="warn">' + r.pagesError + "</span>");
    }
    backupBtn.disabled = false;
  }
  statusEl.innerHTML = parts.join("<br>");
  const r = data.lastResult;
  if (r && s.token) {
    repoLink.textContent = "打开仓库";
    repoLink.href = r.repoUrl;
    repoLink.classList.remove("hide");
    if (r.pagesEnabled) {
      pagesLink.href = r.pagesUrl;
      pagesLink.classList.remove("hide");
    } else {
      pagesLink.classList.add("hide");
    }
  }
}

function renderResult(ok, text) {
  resultEl.className = ok ? "ok" : "err";
  resultEl.textContent = text;
}

async function init() {
  const res = await sendMessage({ type: "getStatus" });
  if (res && res.ok) renderStatus(res);
}

backupBtn.addEventListener("click", async () => {
  backupBtn.disabled = true;
  backupBtn.textContent = "备份中…";
  renderResult(true, "正在读取书签并提交到 GitHub…");
  try {
    const res = await sendMessage({ type: "backup" });
    if (!res) throw new Error("后台无响应");
    if (!res.ok) throw new Error(res.error || "未知错误");
    const r = res.result;
    let text;
    if (r.pagesError) {
      text = r.pagesError + "（共 " + r.count + " 条书签，档案 " + (r.archivedCount || r.count) + " 条）";
      renderResult(true, text);
    } else {
      const arch = r.archivedCount || r.count;
      const archNote = arch > r.count ? "，档案共 " + arch + " 条（含历史）" : "";
      renderResult(true, r.changed ? "备份完成，共 " + r.count + " 条书签" + archNote + "。" : "书签无变化，未产生新提交（共 " + r.count + " 条）。");
    }
    repoLink.href = r.repoUrl;
    repoLink.classList.remove("hide");
    if (r.pagesEnabled) {
      pagesLink.href = r.pagesUrl;
      pagesLink.classList.remove("hide");
    } else {
      pagesLink.classList.add("hide");
    }
  } catch (e) {
    renderResult(false, "备份失败：" + e.message);
  } finally {
    backupBtn.disabled = false;
    backupBtn.textContent = "立即备份";
    init();
  }
});

openOptions.addEventListener("click", () => {
  chrome.runtime.openOptionsPage();
});

init();
