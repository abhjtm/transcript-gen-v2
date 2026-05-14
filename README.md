# YouTube Transcript Generator

An MCP-powered tool that downloads YouTube video transcripts, cleans them up using Google Gemini, and presents the result in a rich Prefab UI. Can be used via a Python client, an MCP-compatible host, or a Chrome extension.

## How It Works

1. **Download** — Fetches the auto-generated transcript from YouTube using `youtube-transcript-api`.
2. **Concatenate** — Joins all transcript segments into a single raw text block (`transcript_v1.txt`).
3. **Clean** — Splits the raw text into chunks and sends each to Google Gemini to add punctuation, paragraph breaks, and fix speech-to-text errors (`transcript_v2.txt`).
4. **Serve** — Exposes the pipeline as an MCP tool (`transcribe_youtube_video`) over SSE, returning a Prefab UI with stats, cleaned transcript, and raw transcript in tabs.

All intermediate files are cached per video ID — re-running the same video skips already-completed steps.

## Prerequisites

- Python 3.12+
- A Google Gemini API key

## Setup

```bash
# Clone and enter the project
cd transcript-gen-v2

# Create a virtual environment and install dependencies
python -m venv .venv
source .venv/bin/activate
pip install -e .

# Add your Gemini API key
echo "GEMINI_API_KEY=your_key_here" > .env
```

## Running

### Option 1: MCP Server (for MCP clients & Chrome extension)

```bash
source .venv/bin/activate
python server.py
```

The server starts on `http://localhost:8000/sse`.

### Option 2: CLI Client

```bash
source .venv/bin/activate
python client.py
```

### Option 3: Chrome Extension

1. Start the MCP server (Option 1 above).
2. Open Chrome and go to `chrome://extensions/`.
3. Enable **Developer mode** (top right toggle).
4. Click **Load unpacked** and select the `chrome-extension/` folder.
5. Navigate to a YouTube video, click the extension icon, and hit **Transcribe**.

## Project Structure

```
server.py                 # MCP server — exposes transcribe_youtube_video tool
client.py                 # Standalone MCP client
download_transcript.py    # Core logic: download, chunk, clean via Gemini
chrome-extension/         # Chrome Manifest V3 extension
  manifest.json           # Extension manifest
  popup.html / popup.js   # Extension popup UI
  viewer.html / viewer.js # Transcript viewer page (opened in new tab)
  mcp-client.js           # MCP SSE client for the browser
  renderer.js             # Prefab UI JSON → DOM renderer
  popup.css               # Shared styles
```

## Output Files (per video)

Stored under `data/<video_id>/`:

| File | Description |
|------|-------------|
| `transcript.json` | Raw transcript data from YouTube |
| `transcript_v1.txt` | Concatenated raw text |
| `transcript_v2.txt` | Gemini-cleaned final transcript |
