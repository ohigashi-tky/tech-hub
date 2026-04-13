/**
 * Feed fetch script for GitHub Actions / local execution.
 * Calls the /api/fetch-feeds endpoint on the deployed site.
 *
 * Usage:
 *   SITE_URL=https://techpulse.pages.dev GEMINI_API_KEY=xxx npx tsx scripts/fetch-feeds.ts
 *
 * This can also be run locally for testing:
 *   SITE_URL=http://localhost:4321 GEMINI_API_KEY=xxx npx tsx scripts/fetch-feeds.ts
 */

const SITE_URL = process.env.SITE_URL || "http://localhost:4321";
const API_KEY = process.env.GEMINI_API_KEY;

if (!API_KEY) {
  console.error("GEMINI_API_KEY environment variable is required");
  process.exit(1);
}

async function main() {
  console.log(`Fetching feeds from ${SITE_URL}/api/fetch-feeds`);
  console.log(`Timestamp: ${new Date().toISOString()}`);

  try {
    const response = await fetch(`${SITE_URL}/api/fetch-feeds`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": API_KEY!,
      },
    });

    if (!response.ok) {
      console.error(`HTTP ${response.status}: ${response.statusText}`);
      const text = await response.text();
      console.error(text);
      process.exit(1);
    }

    const result = await response.json();
    console.log("Result:", JSON.stringify(result, null, 2));
    console.log(
      `\nSummary: ${result.new} new articles, ${result.skipped} skipped, ${result.errors} errors from ${result.sources} sources`
    );
  } catch (error) {
    console.error("Failed:", error);
    process.exit(1);
  }
}

main();
