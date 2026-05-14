import sys
import os
import json
import time
from pathlib import Path

from dotenv import load_dotenv
from google import genai
from youtube_transcript_api import YouTubeTranscriptApi

load_dotenv(Path(__file__).parent / ".env")

GEMINI_API_KEY = os.environ.get("GEMINI_API_KEY")
MODEL = os.environ.get("MODEL", "gemini-3-flash-preview")

YOUTUBE_URL = "https://www.youtube.com/watch?v=nAk8MagnDsY"

CHUNK_CHARS = 5000

SYSTEM_PROMPT = """\
You are a transcript editor. You will receive raw text from a YouTube \
auto-generated transcript. The text has no punctuation and no paragraph breaks.

Rules:
1. Add proper punctuation (periods, commas, question marks, etc.) and \
capitalization.
2. Break the text into logical paragraphs. Start a new paragraph when the \
topic, speaker, or train of thought shifts.
3. Do NOT add any information that is not in the transcript. Do NOT summarize \
or omit content. Keep every idea and detail intact.
4. Fix obvious speech-to-text errors only when the correct word is \
unambiguous from context (e.g., "geiz" → "Giza", "jogan" → "Rogan").
5. Return ONLY the cleaned-up text. No headings, labels, or commentary.\
"""


def extract_video_id(url_or_id: str) -> str:
    """Extract video ID from a YouTube URL or return as-is if already an ID."""
    if "youtube.com" in url_or_id:
        from urllib.parse import urlparse, parse_qs
        query = parse_qs(urlparse(url_or_id).query)
        if "v" in query:
            return query["v"][0]
    if "youtu.be/" in url_or_id:
        return url_or_id.split("youtu.be/")[1].split("?")[0]
    return url_or_id


def download_transcript(video_id: str) -> list[dict]:
    """Download transcript from YouTube and return raw entries."""
    api = YouTubeTranscriptApi()
    transcript = api.fetch(video_id)
    return transcript.to_raw_data()


def concatenate(entries: list[dict]) -> str:
    """Concatenate all text entries into a single raw string."""
    return " ".join(entry["text"] for entry in entries)


def chunk_text(text: str, max_chars: int) -> list[str]:
    """Split plain text into chunks at word boundaries."""
    words = text.split()
    chunks = []
    current = []
    current_len = 0

    for word in words:
        if current_len + len(word) + 1 > max_chars and current:
            chunks.append(" ".join(current))
            current = []
            current_len = 0
        current.append(word)
        current_len += len(word) + 1

    if current:
        chunks.append(" ".join(current))

    return chunks


def clean_chunk(client: genai.Client, text: str) -> str:
    """Send a text chunk to Gemini and return cleaned text."""
    time.sleep(10)
    response = client.models.generate_content(
        model=MODEL,
        contents=text,
        config=genai.types.GenerateContentConfig(
            system_instruction=SYSTEM_PROMPT,
            temperature=0.2,
        ),
    )
    return response.text.strip()


def main():
    if not GEMINI_API_KEY:
        print("Error: GEMINI_API_KEY not set in .env file", file=sys.stderr)
        sys.exit(1)

    video_id = extract_video_id(YOUTUBE_URL)
    output_dir = Path(__file__).parent / "data" / video_id
    output_dir.mkdir(parents=True, exist_ok=True)

    # Download transcript
    transcript_file = output_dir / "transcript.json"
    if transcript_file.exists():
        print(f"Transcript already exists at {transcript_file}, skipping download")
        with open(transcript_file, encoding="utf-8") as f:
            entries = json.load(f)
    else:
        print(f"Downloading transcript for {video_id}...")
        try:
            entries = download_transcript(video_id)
        except Exception as e:
            print(f"Error downloading transcript: {e}", file=sys.stderr)
            sys.exit(1)
        transcript_file.write_text(json.dumps(entries, indent=2, ensure_ascii=False), encoding="utf-8")
        print(f"Transcript saved to {transcript_file}")

    # Step 1: concatenate into raw text (no LLM)
    raw_text = concatenate(entries)
    v1_file = output_dir / "transcript_v1.txt"
    v1_file.write_text(raw_text, encoding="utf-8")
    print(f"Step 1: Raw concatenated text saved to {v1_file} ({len(raw_text)} chars)")

    # Step 2: send plain text chunks to Gemini for cleanup
    chunks = chunk_text(raw_text, CHUNK_CHARS)
    total_chunks = len(chunks)
    print(f"Step 2: Split into {total_chunks} chunk(s) for LLM cleanup")

    checkpoint_file = output_dir / "checkpoint.json"
    cleaned_parts = []
    start_index = 0

    if checkpoint_file.exists():
        checkpoint = json.loads(checkpoint_file.read_text(encoding="utf-8"))
        if checkpoint.get("total_chunks") == total_chunks:
            cleaned_parts = checkpoint["cleaned_parts"]
            start_index = len(cleaned_parts)
            print(f"Resuming from chunk {start_index + 1}/{total_chunks}")
        else:
            print("Chunk count changed, starting fresh")

    client = genai.Client(api_key=GEMINI_API_KEY)

    for i in range(start_index, total_chunks):
        print(f"Processing chunk {i + 1}/{total_chunks}...")
        cleaned = clean_chunk(client, chunks[i])
        cleaned_parts.append(cleaned)

        checkpoint_file.write_text(json.dumps({
            "total_chunks": total_chunks,
            "cleaned_parts": cleaned_parts,
        }, ensure_ascii=False), encoding="utf-8")

    output_text = "\n\n".join(cleaned_parts)
    v2_file = output_dir / "transcript_v2.txt"
    v2_file.write_text(output_text, encoding="utf-8")
    checkpoint_file.unlink()
    print(f"Step 2: Cleaned transcript saved to {v2_file}")


if __name__ == "__main__":
    main()
