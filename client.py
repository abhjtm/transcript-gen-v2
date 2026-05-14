import asyncio
import sys

from fastmcp import Client


async def main():
    url = "http://127.0.0.1:8000/sse"
    client = Client(url)

    async with client:
        # List available tools
        tools = await client.list_tools()
        print("Available tools:")
        for tool in tools:
            print(f"  - {tool.name}: {tool.description}")

        # Get YouTube URL from command line
        if len(sys.argv) < 2:
            print("\nUsage: python client.py <youtube_url>")
            return

        youtube_url = sys.argv[1]
        print(f"\nTranscribing: {youtube_url}")

        result = await client.call_tool(
            "transcribe_youtube_video",
            {"youtube_url": youtube_url},
        )

        if result.is_error:
            print(f"Error: {result.content}")
        else:
            text = result.content[0].text if result.content else ""
            print(f"Done! Transcript length: {len(text)} chars")
            print(f"Preview:\n{text[:500]}...")


if __name__ == "__main__":
    asyncio.run(main())
