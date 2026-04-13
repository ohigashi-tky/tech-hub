interface GeminiResponse {
  candidates?: {
    content?: {
      parts?: { text?: string }[];
    };
  }[];
}

interface SummaryResult {
  summary: string;
  categories: string[];
}

const CATEGORY_SLUGS = [
  "ai",
  "javascript",
  "typescript",
  "react",
  "vuejs",
  "nextjs",
  "nodejs",
  "php",
  "laravel",
  "python",
  "go",
  "rust",
  "aws",
  "docker",
  "kubernetes",
  "devops",
  "security",
  "database",
  "mobile",
  "web",
  "ml",
  "cloud",
  "oss",
  "career",
];

export async function summarizeArticle(
  title: string,
  description: string,
  apiKey: string
): Promise<SummaryResult> {
  const prompt = `あなたは技術ニュースの要約エキスパートです。以下の技術記事を分析してください。

タイトル: ${title}
内容: ${description}

以下のJSON形式で回答してください（他の文字は含めないでください）:
{
  "summary": "記事の要約を日本語で1-2文で。技術者に有用な情報を簡潔に。",
  "categories": ["該当するカテゴリslugの配列"]
}

カテゴリslug一覧: ${CATEGORY_SLUGS.join(", ")}
複数該当する場合は全て含めてください。最低1つは選んでください。`;

  try {
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-lite:generateContent?key=${apiKey}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: {
            temperature: 0.2,
            maxOutputTokens: 256,
            responseMimeType: "application/json",
          },
        }),
      }
    );

    if (!response.ok) {
      console.error(`Gemini API error: ${response.status}`);
      return fallbackCategorize(title, description);
    }

    const data = (await response.json()) as GeminiResponse;
    const text = data.candidates?.[0]?.content?.parts?.[0]?.text;

    if (!text) return fallbackCategorize(title, description);

    const parsed = JSON.parse(text) as SummaryResult;
    // Validate categories
    parsed.categories = parsed.categories.filter((c) =>
      CATEGORY_SLUGS.includes(c)
    );
    if (parsed.categories.length === 0) {
      parsed.categories = fallbackCategorize(title, description).categories;
    }
    return parsed;
  } catch (error) {
    console.error(`Summarization failed: ${error}`);
    return fallbackCategorize(title, description);
  }
}

function fallbackCategorize(title: string, description: string): SummaryResult {
  const text = `${title} ${description}`.toLowerCase();
  const categories: string[] = [];

  const rules: [string, string[]][] = [
    ["ai", ["ai", "人工知能", "chatgpt", "llm", "大規模言語", "生成ai", "gemini", "claude", "openai", "copilot", "rag"]],
    ["ml", ["機械学習", "deep learning", "ディープラーニング", "neural", "tensorflow", "pytorch", "学習モデル"]],
    ["javascript", ["javascript", "js ", "ecmascript"]],
    ["typescript", ["typescript", " ts "]],
    ["react", ["react", "jsx", "hooks"]],
    ["vuejs", ["vue", "vuejs", "nuxt"]],
    ["nextjs", ["next.js", "nextjs", "vercel"]],
    ["nodejs", ["node.js", "nodejs", "deno", "bun"]],
    ["php", ["php"]],
    ["laravel", ["laravel"]],
    ["python", ["python", "django", "flask", "fastapi"]],
    ["go", [" go ", "golang"]],
    ["rust", ["rust", "cargo"]],
    ["aws", ["aws", "amazon web"]],
    ["docker", ["docker", "コンテナ"]],
    ["kubernetes", ["kubernetes", "k8s"]],
    ["devops", ["devops", "ci/cd", "github actions", "terraform"]],
    ["security", ["セキュリティ", "security", "脆弱性", "vulnerability"]],
    ["database", ["データベース", "database", "sql", "postgres", "mysql", "redis", "mongodb"]],
    ["mobile", ["モバイル", "ios", "android", "swift", "kotlin", "flutter", "react native"]],
    ["web", ["web", "ウェブ", "html", "css", "フロントエンド", "frontend", "backend"]],
    ["cloud", ["クラウド", "cloud", "azure", "gcp", "google cloud"]],
    ["oss", ["オープンソース", "open source", "oss", "github"]],
    ["career", ["キャリア", "転職", "エンジニア採用", "年収"]],
  ];

  for (const [slug, keywords] of rules) {
    if (keywords.some((kw) => text.includes(kw))) {
      categories.push(slug);
    }
  }

  return {
    summary: description?.slice(0, 200) || title,
    categories: categories.length > 0 ? categories : ["web"],
  };
}
