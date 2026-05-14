// ============================================================
// Popup — collect URL and open viewer tab
// ============================================================
class App {
  constructor() {
    this.urlInput = document.getElementById("url-input");
    this.serverInput = document.getElementById("server-input");
    this.btn = document.getElementById("transcribe-btn");
    this.dot = document.getElementById("status-dot");
    this.errorSection = document.getElementById("error-section");
    this.errorText = document.getElementById("error-text");

    this.btn.addEventListener("click", () => this.start());
    this.autoFillUrl();
    this.btn.disabled = false;
  }

  async autoFillUrl() {
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (tab?.url && (tab.url.includes("youtube.com/watch") || tab.url.includes("youtu.be/"))) {
        this.urlInput.value = tab.url;
      }
    } catch {}
  }

  showError(msg) {
    this.errorText.textContent = msg;
    this.errorSection.hidden = false;
  }

  start() {
    const url = this.urlInput.value.trim();
    if (!url) { this.showError("Please enter a YouTube URL."); return; }

    const server = encodeURIComponent(this.serverInput.value.trim());
    const ytUrl = encodeURIComponent(url);
    chrome.tabs.create({
      url: chrome.runtime.getURL(`viewer.html?server=${server}&url=${ytUrl}`),
    });
    window.close();
  }
}

document.addEventListener("DOMContentLoaded", () => new App());
