import type { APIRoute } from "astro";

/**
 * Step 2: 未要約の記事をGeminiでバッチ要約+カテゴリ分類
 *
 * 効率化:
 * - 10件/1API呼び出しのバッチ処理 (従来比10倍効率)
 * - ai_summary IS NULL のみ対象 (再処理しない)
 * - DBに永続化、結果は使い回し
 */

const CATEGORY_SLUGS = [
  "ai", "javascript", "typescript", "react", "vuejs", "nextjs", "nodejs",
  "php", "laravel", "python", "go", "rust", "aws", "docker", "kubernetes",
  "devops", "security", "database", "mobile", "web", "ml", "cloud", "oss", "career",
  "hotel", "travel",
];

interface ArticleRow {
  id: number;
  title: string;
  description: string | null;
}

interface BatchResult {
  index: number;
  relevant: boolean;
  summary: string;
  categories: string[];
}

export const POST: APIRoute = async ({ locals, request }) => {
  const runtime = locals.runtime;
  const db = runtime.env.DB;
  const apiKey = runtime.env.GEMINI_API_KEY;

  const authHeader = request.headers.get("x-api-key");
  if (!authHeader || authHeader !== apiKey) {
    return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 });
  }

  try {
    // 未要約の記事を取得
    const { results: articles } = await db
      .prepare(
        `SELECT id, title, description FROM articles
         WHERE ai_summary IS NULL
         ORDER BY published_at DESC LIMIT 50`
      )
      .all<ArticleRow>();

    if (articles.length === 0) {
      return new Response(
        JSON.stringify({ success: true, step: "summarize", processed: 0 }),
        { headers: { "Content-Type": "application/json" } }
      );
    }

    let totalProcessed = 0;
    const BATCH_SIZE = 5;

    for (let i = 0; i < articles.length; i += BATCH_SIZE) {
      const batch = articles.slice(i, i + BATCH_SIZE);

      // 10件分のプロンプトを構築
      const articleList = batch
        .map((a, idx) => `${idx + 1}. タイトル: ${a.title}\n   内容: ${(a.description || "").slice(0, 250)}`)
        .join("\n\n");

      const prompt = `あなたは技術ニュースの要約エキスパートです。以下の${batch.length}件の技術記事を分析してください。

${articleList}

各記事に対して以下のJSON配列形式で回答してください（他の文字は含めないでください）:
[
  {"index": 1, "relevant": true, "summary": "・ポイント1\\n・ポイント2\\n・ポイント3", "categories": ["カテゴリslug"]},
  ...
]

【relevant判定 - 内容が薄い場合はタイトルから推測してください】

以下のいずれかに該当する記事は relevant: true:
- IT/テクノロジー全般 (プログラミング、AI、機械学習、クラウド、セキュリティ、データベース、ネットワーク、半導体、ブロックチェーン等)
- IT企業の動向 (Google, Apple, Meta, Microsoft, OpenAI, Amazon, NVIDIA, Samsung, Tesla等の新製品/サービス/業績)
- インターネットサービス・SaaS (X, Instagram, TikTok, メルカリ, Slack, Notion等の新機能や規制)
- ソフトウェアエンジニアの仕事・キャリア・学習・転職
- ホテル業界・宿泊業界・観光業界 (経営、新サービス、DX、施設開業)
- 旅行・航空業界 (運航、新路線、技術導入)
- ITに関わる規制・法律・社会動向 (SNS規制、AI規制等)

以下のみ relevant: false:
- グルメ・レシピ・食品 (スイーツ、レストラン等)
- 健康・医療・年金・税金の一般情報
- 政治・選挙の一般ニュース (IT規制以外)
- 芸能・エンタメ・スポーツ
- 事件・事故・天気
- 自動車・家電の一般的な製品レビュー (テックメディア以外)

タイトルにIT企業名・テック関連用語・サービス名がある場合は基本的に relevant: true としてください。

要約のルール (relevant: true の記事のみ):
- 必ず「・」で始まる3行のポイント形式
- 各ポイントは改行(\\n)で区切る、20〜40文字程度
- 技術者が「読むか判断できる」「読まなくてもこれだけで内容が分かる」具体的な情報
- 各ポイントは記事の中身の事実・数字・具体的な内容を書く

【要約で絶対に使ってはいけない表現 — これが最重要ルール】
以下の語句が1つでも含まれていたら、その要約は失敗とみなす:
「解説」「紹介」「説明」「について」「に関する」「レポート」
「提供」「実現」「活用」「貢献」「対応」「向上」「強化」
「使い方」「方法」「概要」「基礎」「入門」
「最新の」「注目の」「話題の」「重要な」

代わりに「何がどうなるか」「何が何と違うか」「数字」「具体的な機能名」を書く。

【要約の書き方: 3つのポイントはそれぞれ独立した事実にする】
各ポイントを読むだけで「この記事に何が書いてあるか」が分かること。
記事を読まなくても、要約だけで情報として成立すること。

【悪い例 (禁止パターン)】
"・dbt platformの新機能を検証\\n・データ変換ツールの自動化機能\\n・具体的な利用方法について試用レポート"
→ 「検証」「について」「レポート」は禁止。結局何ができるか分からない

"・Vite+の概要を解説\\n・Reactのセットアップ方法を紹介\\n・次世代の開発体験を提供"
→ 「解説」「紹介」「提供」は禁止。中身ゼロ

【良い例】
"・dbtのDeveloper agentはSQLモデルの生成・修正を自然言語で指示可能\\n・テストやドキュメントも自動生成、手動のSQL記述を大幅に削減\\n・dbt Cloud上で動作し、既存のデータモデルを理解して修正案を提示"
→ 読むだけで「何ができるか」が完全に分かる

"・Vite+はVoidZero社製のビルド/テスト/リント統合ツールチェーン\\n・npx create vite-plusでReact環境を即セットアップ、Viteの上位互換\\n・テストランナーとリンターが内蔵されており追加設定が不要"
→ Viteとの違い、セットアップ手順、特徴が全部分かる

カテゴリslug一覧: ${CATEGORY_SLUGS.join(", ")}

カテゴリ分類のルール:
- 具体的な言語/フレームワーク名があれば必ずその具体カテゴリを含める
  例: "Laravel 12のEloquent" → ["laravel", "php", "web"]
  例: "Vue Vapor mode" → ["vuejs", "javascript", "web"]
  例: "OpenAI GPT-5 release" → ["ai", "ml"]

【web カテゴリの厳格なルール】
"web" は **Webアプリ・Webサービス開発の技術記事** のみに付与する。
- ✅ 付ける: HTML/CSS、Webフレームワーク、サーバーサイド開発、Web標準、ブラウザ技術
- ❌ 付けない: 観光・ホテル記事、キャリア相談、AI製品発表、SNS新機能、企業業績、イベント告知

【ホテル・観光記事のカテゴリルール】
- ホテル/宿泊業界 → ["hotel"] のみ (webは付けない)
- 観光・旅行・航空業界 → ["travel"] のみ
- ホテルが具体的な技術を導入した場合のみ別カテゴリ追加:
  例: "ホテル運営のDX化" → ["hotel", "devops"]
  例: "宿泊予約システムにAI導入" → ["hotel", "ai"]
  例: "観光客向けナビアプリ" → ["travel", "mobile"]
  例: "東武ツアーズフォトコンテスト" → ["travel"] (webは付けない)
  例: "観光パンフレット制作のコツ" → ["travel"] (webは付けない)

【キャリア記事のカテゴリルール】
- エンジニアのキャリア・働き方 → ["career"] のみ (webは付けない)
  例: "Pull Requestの思い出" → ["career"]
  例: "Webディレクターになるには" → ["career"] (職業説明のため)
  例: "JavaScriptカンファレンス" → ["javascript"] (技術イベント)

- 1記事に1〜3カテゴリ程度 (多すぎない)
- 該当カテゴリがない記事は relevant: false にする`;

      try {
        const response = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              contents: [{ parts: [{ text: prompt }] }],
              generationConfig: {
                temperature: 0.2,
                maxOutputTokens: 5120,
                responseMimeType: "application/json",
                thinkingConfig: { thinkingBudget: 0 },
              },
            }),
          }
        );

        if (!response.ok) {
          console.error(`Gemini batch error: ${response.status}`);
          continue;
        }

        const data = await response.json() as any;
        const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
        if (!text) continue;

        const results = JSON.parse(text) as BatchResult[];

        for (const result of results) {
          const article = batch[result.index - 1];
          if (!article) continue;

          // 関連性なしの記事は削除
          if (result.relevant === false) {
            await db.prepare("DELETE FROM article_categories WHERE article_id = ?").bind(article.id).run();
            await db.prepare("DELETE FROM articles WHERE id = ?").bind(article.id).run();
            continue;
          }

          const validCategories = result.categories.filter((c) =>
            CATEGORY_SLUGS.includes(c)
          );

          await db
            .prepare("UPDATE articles SET ai_summary = ? WHERE id = ?")
            .bind(result.summary || "", article.id)
            .run();

          for (const catSlug of validCategories) {
            await db
              .prepare(
                `INSERT OR IGNORE INTO article_categories (article_id, category_id)
                 SELECT ?, id FROM categories WHERE slug = ?`
              )
              .bind(article.id, catSlug)
              .run();
          }

          totalProcessed++;
        }
      } catch (error) {
        console.error(`Batch summarize error:`, error);
      }
    }

    return new Response(
      JSON.stringify({
        success: true,
        step: "summarize",
        total: articles.length,
        processed: totalProcessed,
      }),
      { headers: { "Content-Type": "application/json" } }
    );
  } catch (error) {
    return new Response(JSON.stringify({ error: String(error) }), { status: 500 });
  }
};
