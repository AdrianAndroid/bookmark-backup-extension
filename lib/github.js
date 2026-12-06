const BASE = "https://api.github.com";

async function request(path, token, { method = "GET", body } = {}) {
  const headers = {
    Authorization: "Bearer " + token,
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28"
  };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const res = await fetch(BASE + path, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined
  });
  if (!res.ok) {
    let msg = res.status + " " + res.statusText;
    try {
      const j = await res.json();
      if (j.message) msg = j.message;
    } catch (e) {}
    const err = new Error(msg);
    err.status = res.status;
    throw err;
  }
  if (res.status === 204) return null;
  return res.json();
}

function toB64(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

function fromB64(b64) {
  const bin = atob(b64.replace(/\n/g, ""));
  const bytes = Uint8Array.from(bin, c => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

async function tryRequest(path, token, opts) {
  try {
    return await request(path, token, opts);
  } catch (e) {
    if (e.status) throw new HttpError(e.status, e.message);
    throw e;
  }
}

export class Github {
  constructor(token) {
    this.token = token;
  }

  getUser() {
    return tryRequest("/user", this.token);
  }

  async getRepo(owner, repo) {
    try {
      return await tryRequest("/repos/" + owner + "/" + repo, this.token);
    } catch (e) {
      if (e.status === 404) return null;
      throw e;
    }
  }

  async getFile(owner, repo, path) {
    try {
      return await tryRequest("/repos/" + owner + "/" + repo + "/contents/" + encodeURIComponent(path), this.token);
    } catch (e) {
      if (e.status === 404) return null;
      throw e;
    }
  }

  putFile(owner, repo, path, content, sha, message) {
    const body = { message, content: toB64(content) };
    if (sha) body.sha = sha;
    return tryRequest("/repos/" + owner + "/" + repo + "/contents/" + encodeURIComponent(path), this.token, {
      method: "PUT",
      body
    });
  }

  async putFileIfChanged(owner, repo, path, content, message) {
    const file = await this.getFile(owner, repo, path);
    if (file && file.content) {
      const remote = fromB64(file.content);
      if (remote === content) return { changed: false };
      let last = null;
      for (let i = 0; i < 2; i++) {
        try {
          await this.putFile(owner, repo, path, content, file.sha, message);
          return { changed: true };
        } catch (e) {
          if (e.status === 409 && i === 0) {
            const fresh = await this.getFile(owner, repo, path);
            if (!fresh) throw e;
            if (fromB64(fresh.content) === content) return { changed: false };
            file.sha = fresh.sha;
          } else {
            throw e;
          }
        }
      }
    }
    await this.putFile(owner, repo, path, content, null, message);
    return { changed: true };
  }

  async getPages(owner, repo) {
    try {
      return await tryRequest("/repos/" + owner + "/" + repo + "/pages", this.token);
    } catch (e) {
      if (e.status === 404) return null;
      throw e;
    }
  }

  enablePages(owner, repo, branch) {
    return tryRequest("/repos/" + owner + "/" + repo + "/pages", this.token, {
      method: "POST",
      body: { source: { branch, path: "/" } }
    });
  }
}
