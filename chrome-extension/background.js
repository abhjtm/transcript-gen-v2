// ============================================================
// MCP SSE Client (service-worker compatible — uses fetch streams)
// ============================================================
class MCPClient {
  constructor(serverUrl) {
    this.serverUrl = serverUrl;
    this.postEndpoint = null;
    this.nextId = 1;
    this.pending = new Map();
    this.onProgress = null;
    this._abortController = null;
  }

  async connect() {
    this._abortController = new AbortController();
    const res = await fetch(this.serverUrl, {
      signal: this._abortController.signal,
      headers: { "Accept": "text/event-stream" },
    });
    if (!res.ok) throw new Error(`SSE connect failed: ${res.status}`);

    const reader = res.body.getReader();
    const decoder = new TextDecoder();

    const endpointReady = new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error("No endpoint event received")), 15000);
      this._resolveEndpoint = (url) => { clearTimeout(timeout); resolve(url); };
      this._rejectEndpoint = (err) => { clearTimeout(timeout); reject(err); };
    });

    // Read loop in background
    this._readLoop(reader, decoder);

    this.postEndpoint = await endpointReady;
  }

  async _readLoop(reader, decoder) {
    let buffer = "";
    let eventType = "message";
    let dataLines = [];

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        // Handle both \r\n and \n line endings
        const lines = buffer.split(/\r?\n/);
        buffer = lines.pop();

        for (const line of lines) {
          if (line.startsWith("event:")) {
            eventType = line.slice(6).trim();
          } else if (line.startsWith("data:")) {
            dataLines.push(line.slice(5).trim());
          } else if (line === "" && dataLines.length > 0) {
            this._handleEvent(eventType, dataLines.join("\n"));
            eventType = "message";
            dataLines = [];
          }
        }
      }
    } catch (e) {
      if (e.name !== "AbortError") console.error("SSE read error:", e);
    }
  }

  _handleEvent(type, data) {
    if (type === "endpoint") {
      const url = new URL(data, this.serverUrl).href;
      if (this._resolveEndpoint) {
        this._resolveEndpoint(url);
        this._resolveEndpoint = null;
      }
      return;
    }

    let msg;
    try { msg = JSON.parse(data); } catch { return; }

    if (msg.method === "notifications/progress" && this.onProgress) {
      this.onProgress(msg.params);
      return;
    }

    if (msg.id != null && this.pending.has(msg.id)) {
      const { resolve, reject } = this.pending.get(msg.id);
      this.pending.delete(msg.id);
      if (msg.error) reject(new Error(msg.error.message || JSON.stringify(msg.error)));
      else resolve(msg.result);
    }
  }

  async _post(body) {
    const res = await fetch(this.postEndpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`POST failed: ${res.status}`);
  }

  _request(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this._post({ jsonrpc: "2.0", id, method, params }).catch(reject);
    });
  }

  _notify(method, params = {}) {
    return this._post({ jsonrpc: "2.0", method, params });
  }

  async initialize() {
    const result = await this._request("initialize", {
      protocolVersion: "2025-03-26",
      capabilities: {},
      clientInfo: { name: "yt-transcript-chrome", version: "1.0.0" },
    });
    await this._notify("notifications/initialized");
    return result;
  }

  async callTool(name, args, progressToken) {
    const params = { name, arguments: args };
    if (progressToken) params._meta = { progressToken };
    return this._request("tools/call", params);
  }

  disconnect() {
    if (this._abortController) this._abortController.abort();
    this.pending.clear();
  }
}

// ============================================================
// Job state: { status, progress, total, error, result }
// ============================================================
let currentJob = null;

function broadcastStatus() {
  if (!currentJob) return;
  chrome.runtime.sendMessage({
    type: "job-status",
    status: currentJob.status,
    progress: currentJob.progress,
    total: currentJob.total,
    error: currentJob.error,
  }).catch(() => {});
}

// ============================================================
// Handle messages from popup
// ============================================================
chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg.type === "start-transcription") {
    startTranscription(msg.youtubeUrl, msg.serverUrl);
    sendResponse({ ok: true });
    return false;
  }
  if (msg.type === "get-status") {
    sendResponse(currentJob || { status: "idle" });
    return false;
  }
  return false;
});

async function startTranscription(youtubeUrl, serverUrl) {
  currentJob = { status: "connecting", progress: 0, total: 0, error: null, result: null };
  broadcastStatus();

  let client;
  try {
    client = new MCPClient(serverUrl);
    client.onProgress = (p) => {
      if (p.total) {
        currentJob.progress = p.progress;
        currentJob.total = p.total;
        currentJob.status = "processing";
        broadcastStatus();
      }
    };

    await client.connect();
    currentJob.status = "initializing";
    broadcastStatus();

    await client.initialize();

    currentJob.status = "processing";
    currentJob.progress = 0;
    broadcastStatus();

    const result = await client.callTool(
      "transcribe_youtube_video",
      { youtube_url: youtubeUrl },
      "progress-1"
    );

    // Store result and open viewer
    const resultId = Date.now().toString();
    await chrome.storage.local.set({ [`result-${resultId}`]: result });

    currentJob.status = "done";
    broadcastStatus();

    chrome.tabs.create({
      url: chrome.runtime.getURL(`viewer.html?id=${resultId}`),
    });

  } catch (err) {
    currentJob.status = "error";
    currentJob.error = err.message || "Connection failed";
    broadcastStatus();
  } finally {
    if (client) client.disconnect();
  }
}
