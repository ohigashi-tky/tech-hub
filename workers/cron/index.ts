/**
 * Cron Worker: 毎朝6時(JST)に3ステップのパイプラインを実行
 * 1. fetch-feeds: RSS取得+DB保存 (高速)
 * 2. summarize: Geminiバッチ要約 (10件/1API呼び出し)
 * 3. update-scores: はてブ+各ソースのエンゲージメントでスコア計算
 */
interface Env {
  SITE_URL: string;
  API_KEY: string;
}

async function callStep(env: Env, endpoint: string): Promise<unknown> {
  const response = await fetch(`${env.SITE_URL}/api/${endpoint}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": env.API_KEY,
    },
  });
  return response.json();
}

export default {
  async scheduled(event: ScheduledEvent, env: Env): Promise<void> {
    console.log(`Cron triggered at ${new Date().toISOString()}`);

    try {
      // Step 1: RSS取得
      const fetchResult = await callStep(env, "fetch-feeds");
      console.log("Step 1 (fetch):", JSON.stringify(fetchResult));

      // Step 2: カテゴリ補完 (言語・FW系の不足分をQiitaから補充)
      const supplementResult = await callStep(env, "supplement");
      console.log("Step 2 (supplement):", JSON.stringify(supplementResult));

      // Step 3: Geminiバッチ要約 (複数回呼ぶ、失敗時はリトライ)
      for (let i = 0; i < 10; i++) {
        let summarizeResult: any = null;
        let retries = 0;
        while (retries < 3) {
          try {
            summarizeResult = await callStep(env, "summarize");
            if (summarizeResult?.processed > 0) break;
            // processed=0 でも total>0 ならAPI失敗の可能性 → リトライ
            if (summarizeResult?.total > 0 && summarizeResult?.processed === 0) {
              retries++;
              console.log(`Step 3 retry ${retries}/3 (total=${summarizeResult.total} but processed=0)`);
              await new Promise((r) => setTimeout(r, 3000));
              continue;
            }
            break; // total=0 = 全部処理済み
          } catch (e) {
            retries++;
            console.error(`Step 3 error retry ${retries}/3:`, e);
            await new Promise((r) => setTimeout(r, 3000));
          }
        }
        console.log(`Step 3 (summarize #${i + 1}):`, JSON.stringify(summarizeResult));
        if (!summarizeResult?.processed || summarizeResult.processed === 0) {
          if (!summarizeResult?.total || summarizeResult.total === 0) break; // 全部処理済み
          // リトライ3回しても失敗 → 次のループで別バッチを試す
        }
      }

      // Step 4: エンゲージメント収集+スコア計算
      const scoreResult = await callStep(env, "update-scores");
      console.log("Step 4 (scores):", JSON.stringify(scoreResult));
    } catch (error) {
      console.error("Pipeline failed:", error);
    }
  },

  async fetch(): Promise<Response> {
    return new Response(
      JSON.stringify({ status: "ok", pipeline: ["fetch-feeds", "summarize", "update-scores"], schedule: "06:00 JST daily" }),
      { headers: { "Content-Type": "application/json" } }
    );
  },
};
