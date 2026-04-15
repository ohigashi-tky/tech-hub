/**
 * タブ切替用のヘルパー
 * - 横スワイプ検知 (誤検知を抑えるため水平/垂直比をチェック)
 * - アクティブタブを表示範囲内にスムーズスクロール
 */

export interface SwipeHandlers {
  onNext: () => void; // 指が左に動く → 次のタブ
  onPrev: () => void; // 指が右に動く → 前のタブ
}

const SWIPE_THRESHOLD_PX = 50;
const SWIPE_RATIO = 1.8; // 横移動が縦移動の1.8倍以上で「横スワイプ」と判定

export function attachSwipe(el: HTMLElement, h: SwipeHandlers): () => void {
  let startX = 0;
  let startY = 0;
  let tracking = false;

  const onStart = (e: TouchEvent) => {
    if (e.touches.length !== 1) return;
    // タブバー内のタッチは横スクロール用なのでスワイプ対象外
    const target = e.target as HTMLElement;
    if (target.closest(".tab-bar")) return;
    startX = e.touches[0].clientX;
    startY = e.touches[0].clientY;
    tracking = true;
  };

  const onEnd = (e: TouchEvent) => {
    if (!tracking || e.changedTouches.length !== 1) return;
    tracking = false;
    const dx = e.changedTouches[0].clientX - startX;
    const dy = e.changedTouches[0].clientY - startY;
    if (Math.abs(dx) >= SWIPE_THRESHOLD_PX && Math.abs(dx) > Math.abs(dy) * SWIPE_RATIO) {
      if (dx < 0) h.onNext();
      else h.onPrev();
    }
  };

  el.addEventListener("touchstart", onStart, { passive: true });
  el.addEventListener("touchend", onEnd, { passive: true });

  return () => {
    el.removeEventListener("touchstart", onStart);
    el.removeEventListener("touchend", onEnd);
  };
}

/**
 * アクティブタブを tab-bar の表示範囲内に水平スクロール
 * @param smooth true でスムーズアニメ、false で即時 (初期ロード時に使用)
 */
export function scrollTabIntoView(
  bar: HTMLElement,
  item: HTMLElement,
  smooth: boolean = true
) {
  const itemLeft = item.offsetLeft;
  const itemRight = itemLeft + item.offsetWidth;
  const visibleLeft = bar.scrollLeft;
  const visibleRight = visibleLeft + bar.clientWidth;
  const PAD = 16;
  const behavior: ScrollBehavior = smooth ? "smooth" : "auto";
  if (itemLeft < visibleLeft + PAD) {
    bar.scrollTo({ left: Math.max(0, itemLeft - PAD), behavior });
  } else if (itemRight > visibleRight - PAD) {
    bar.scrollTo({ left: itemRight - bar.clientWidth + PAD, behavior });
  }
}

/**
 * tab パネルを左右にスライドアニメーションさせて再レンダー (X / Twitter 風)
 * @param panel 記事リストのラッパ DOM 要素 (.tab-panel)
 * @param direction "next" → 左に消えて右から入る / "prev" → 右に消えて左から入る
 * @param render 中身を再生成する関数
 */
export function slideRender(
  panel: HTMLElement,
  direction: "next" | "prev",
  render: () => void
) {
  const DUR = 160;
  const exitAnim = direction === "next" ? "tab-exit-left" : "tab-exit-right";
  const enterAnim = direction === "next" ? "tab-enter-from-right" : "tab-enter-from-left";

  // 前回のアニメーションが残っていたら強制クリア
  panel.style.animation = "";

  // Exit アニメーション開始
  requestAnimationFrame(() => {
    panel.style.animation = `${exitAnim} ${DUR}ms ease-out forwards`;

    // Exit 完了 → render → Enter 開始 (animationend で確実にタイミングを取る)
    const onExitEnd = () => {
      panel.removeEventListener("animationend", onExitEnd);
      render();
      // レイアウト強制再計算 (スクロール高さのズレ防止)
      void panel.offsetHeight;
      panel.style.animation = `${enterAnim} ${DUR}ms ease-out forwards`;

      const onEnterEnd = () => {
        panel.removeEventListener("animationend", onEnterEnd);
        panel.style.animation = "";
        // 最終的なレイアウト再計算
        void panel.offsetHeight;
      };
      panel.addEventListener("animationend", onEnterEnd, { once: true });
    };
    panel.addEventListener("animationend", onExitEnd, { once: true });

    // フォールバック: animationend が発火しなかった場合 (稀だが安全策)
    setTimeout(() => {
      panel.style.animation = "";
    }, DUR * 3);
  });
}
