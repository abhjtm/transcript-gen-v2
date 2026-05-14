import json
from pathlib import Path

from fastmcp import FastMCP, Context

from prefab_ui.app import PrefabApp
from prefab_ui.components import (
    Badge,
    Card,
    CardContent,
    CardDescription,
    CardHeader,
    CardTitle,
    Code,
    Column,
    H3,
    Icon,
    Markdown,
    Metric,
    Muted,
    Row,
    Separator,
    Tab,
    Tabs,
    Text,
)

from download_transcript import (
    extract_video_id,
    download_transcript,
    concatenate,
    chunk_text,
    clean_chunk,
    SYSTEM_PROMPT,
    CHUNK_CHARS,
    GEMINI_API_KEY,
)

from google import genai

mcp = FastMCP("YouTube Transcript Generator")


def _format_duration(seconds: float) -> str:
    m, s = divmod(int(seconds), 60)
    h, m = divmod(m, 60)
    return f"{h}:{m:02d}:{s:02d}" if h else f"{m}:{s:02d}"


def _build_transcript_app(
    video_id: str,
    raw_text: str,
    cleaned_text: str,
    num_chunks: int,
    entry_count: int,
    duration_secs: float,
) -> PrefabApp:
    word_count_raw = len(raw_text.split())
    word_count_clean = len(cleaned_text.split())
    duration_str = _format_duration(duration_secs)
    yt_url = f"https://www.youtube.com/watch?v={video_id}"

    with PrefabApp(title=f"Transcript — {video_id}") as app:
        with Column(gap=5, css_class="p-4 max-w-4xl mx-auto"):
            # Header card
            with Card():
                with CardHeader():
                    with Row(gap=3, css_class="items-center"):
                        Icon("youtube", css_class="text-red-500")
                        with Column(gap=1):
                            CardTitle(f"YouTube Transcript")
                            CardDescription(video_id)
                    with Row(gap=2, css_class="mt-2"):
                        Badge("Completed", variant="success")
                        Badge(f"{num_chunks} chunks processed", variant="secondary")

            # Stats row
            with Row(gap=4, css_class="w-full"):
                with Card(css_class="flex-1"):
                    with CardContent(css_class="pt-4"):
                        Metric(label="Duration", value=duration_str)
                with Card(css_class="flex-1"):
                    with CardContent(css_class="pt-4"):
                        Metric(label="Segments", value=str(entry_count))
                with Card(css_class="flex-1"):
                    with CardContent(css_class="pt-4"):
                        Metric(label="Words", value=f"{word_count_clean:,}")

            # Transcript tabs
            with Card():
                with CardContent(css_class="pt-4"):
                    with Tabs(default_value="cleaned"):
                        with Tab(title="Cleaned Transcript", value="cleaned"):
                            Markdown(cleaned_text)
                        with Tab(title="Raw Transcript", value="raw"):
                            Code(raw_text, language="text")

    return app


@mcp.tool(app=True)
async def transcribe_youtube_video(youtube_url: str, ctx: Context) -> PrefabApp:
    """Download a YouTube video's transcript, clean it up with an LLM, and return an interactive UI.

    Args:
        youtube_url: Full YouTube URL (e.g. https://www.youtube.com/watch?v=abc123) or video ID.
    """
    video_id = extract_video_id(youtube_url)
    output_dir = Path(__file__).parent / "data" / video_id
    output_dir.mkdir(parents=True, exist_ok=True)

    # Download transcript (cache if already exists)
    transcript_file = output_dir / "transcript.json"
    if transcript_file.exists():
        entries = json.loads(transcript_file.read_text(encoding="utf-8"))
    else:
        entries = download_transcript(video_id)
        transcript_file.write_text(
            json.dumps(entries, indent=2, ensure_ascii=False), encoding="utf-8"
        )

    # Step 1: concatenate into raw text
    v1_file = output_dir / "transcript_v1.txt"
    if v1_file.exists():
        raw_text = v1_file.read_text(encoding="utf-8")
    else:
        raw_text = concatenate(entries)
        v1_file.write_text(raw_text, encoding="utf-8")

    # Check for existing cleaned transcript (transcript_clean.txt or transcript_v2.txt)
    # If the cleaned file is newer than transcript.json, reuse it
    clean_file = output_dir / "transcript_clean.txt"
    v2_file = output_dir / "transcript_v2.txt"
    cached_clean = None
    for candidate in (v2_file, clean_file):
        if candidate.exists() and candidate.stat().st_mtime >= transcript_file.stat().st_mtime:
            cached_clean = candidate.read_text(encoding="utf-8")
            break

    if cached_clean is not None:
        output_text = cached_clean
        num_chunks = len(chunk_text(raw_text, CHUNK_CHARS))
        # Ensure v2 has a copy
        if not v2_file.exists():
            v2_file.write_text(output_text, encoding="utf-8")
    else:
        # Step 2: chunk and clean via Gemini
        chunks = chunk_text(raw_text, CHUNK_CHARS)
        num_chunks = len(chunks)
        cleaned_parts = []
        client = genai.Client(api_key=GEMINI_API_KEY)

        for i, chunk in enumerate(chunks):
            await ctx.report_progress(progress=i, total=len(chunks))
            cleaned = clean_chunk(client, chunk)
            cleaned_parts.append(cleaned)

        await ctx.report_progress(progress=len(chunks), total=len(chunks))

        # Save cleaned transcript
        output_text = "\n\n".join(cleaned_parts)
        v2_file.write_text(output_text, encoding="utf-8")

    # Compute duration from last entry
    duration_secs = 0.0
    if entries:
        last = entries[-1]
        duration_secs = last.get("start", 0) + last.get("duration", 0)

    return _build_transcript_app(
        video_id=video_id,
        raw_text=raw_text,
        cleaned_text=output_text,
        num_chunks=num_chunks,
        entry_count=len(entries),
        duration_secs=duration_secs,
    )


if __name__ == "__main__":
    from starlette.middleware import Middleware
    from starlette.middleware.cors import CORSMiddleware

    mcp.run(
        transport="sse",
        middleware=[
            Middleware(
                CORSMiddleware,
                allow_origins=["*"],
                allow_methods=["*"],
                allow_headers=["*"],
            )
        ],
    )
