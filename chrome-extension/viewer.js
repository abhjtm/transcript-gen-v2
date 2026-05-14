(async () => {
  const params = new URLSearchParams(location.search);
  const serverUrl = decodeURIComponent(params.get("server") || "http://localhost:8000/sse");
  const youtubeUrl = decodeURIComponent(params.get("url") || "");

  const dot = document.getElementById("status-dot");
  const progressSection = document.getElementById("progress-section");
  const progressFill = document.getElementById("progress-fill");
  const progressText = document.getElementById("progress-text");
  const errorSection = document.getElementById("error-section");
  const errorText = document.getElementById("error-text");
  const resultSection = document.getElementById("result-section");
  const rawToggle = document.getElementById("raw-toggle");
  const rawSection = document.getElementById("raw-section");
  const rawJson = document.getElementById("raw-json");

  if (!youtubeUrl) {
    progressSection.hidden = true;
    errorText.textContent = "No YouTube URL provided.";
    errorSection.hidden = false;
    return;
  }

  document.title = `Transcribing — ${youtubeUrl}`;

  function setDot(state) { dot.className = `dot dot-${state}`; }
  function showProgress(text, pct) {
    progressText.textContent = text;
    if (pct == null) {
      progressFill.style.width = "0%";
      progressFill.classList.add("indeterminate");
    } else {
      progressFill.classList.remove("indeterminate");
      progressFill.style.width = `${Math.round(pct)}%`;
    }
  }

  let client;
  try {
    setDot("connecting");
    showProgress("Connecting to MCP server…");

    client = new MCPClient(serverUrl);
    client.onProgress = (p) => {
      if (p.total) {
        const pct = (p.progress / p.total) * 100;
        showProgress(`Cleaning chunk ${p.progress} of ${p.total}…`, pct);
      }
    };

    await client.connect();
    setDot("connected");

    showProgress("Initializing MCP session…");
    await client.initialize();

    showProgress("Processing transcript…");
    const result = await client.callTool(
      "transcribe_youtube_video",
      { youtube_url: youtubeUrl },
      "progress-1"
    );

    progressSection.hidden = true;

    // Raw JSON
    rawJson.textContent = JSON.stringify(result, null, 2);
    rawToggle.hidden = false;
    rawToggle.addEventListener("click", () => {
      const visible = !rawSection.hidden;
      rawSection.hidden = visible;
      rawToggle.textContent = visible ? "View raw JSON" : "Hide raw JSON";
    });

    // Render Prefab
    resultSection.hidden = false;
    const sc = result.structuredContent;
    if (sc && sc.view) {
      resultSection.appendChild(renderPrefab(sc.view));
    } else if (result.content && result.content.length > 0) {
      for (const block of result.content) {
        if (block.type === "text" && block.text) {
          try {
            const parsed = JSON.parse(block.text);
            if (parsed.view) { resultSection.appendChild(renderPrefab(parsed.view)); continue; }
          } catch {}
          const div = document.createElement("div");
          div.className = "pf-markdown";
          div.innerHTML = md(block.text);
          resultSection.appendChild(div);
        }
      }
    } else {
      resultSection.textContent = "No content in result.";
    }

    document.title = "Transcript Ready";

  } catch (err) {
    progressSection.hidden = true;
    setDot("error");
    errorText.textContent = err.message || "Connection failed. Is the server running?";
    errorSection.hidden = false;
  } finally {
    if (client) client.disconnect();
  }
})();
