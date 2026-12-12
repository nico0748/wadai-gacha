import Link from "next/link";
import { SiteHeader } from "@/components/Logo";
import { CardBack } from "@/components/GachaCard";
import { JoinByCode } from "@/components/JoinByCode";
import { Phrase } from "@/components/Phrase";
import { findBuiltinDeck } from "@/lib/decks/builtin";
import type { Deck } from "@/lib/decks/types";

/** The decks on the home table, 初対面 (夜) in the middle. */
const FAN_DECKS = ["zatsudan", "shotaimen", "game"];
const FAN = [
  { rotate: -11, x: "-58%", y: "10%" },
  { rotate: 0, x: "0%", y: "0%" },
  { rotate: 11, x: "58%", y: "10%" },
];

export default function Home() {
  const fanDecks = FAN_DECKS.map((id) => findBuiltinDeck(id)).filter((d): d is Deck => d !== undefined);
  return (
    <>
      <SiteHeader />
      <main className="mx-auto grid w-full max-w-5xl flex-1 gap-14 px-4 pt-6 pb-16 sm:px-6 lg:grid-cols-[1.1fr_1fr] lg:items-center lg:gap-10 lg:pt-14">
        <section>
          <p className="text-[0.8rem] tracking-[0.22em] text-text-dim">テーブルのための、会話のカード</p>
          <h1 className="jp-wrap mt-4 font-display text-[clamp(2.5rem,11vw,4rem)] leading-[1.42] font-semibold tracking-[0.06em]">
            めくって、
            <br />
            話そう。
          </h1>
          <p className="jp-wrap mt-5 max-w-[30em] text-[0.95rem] leading-[1.95] tracking-[0.04em] text-text-dim">
            <Phrase text="話題を持ち寄って、テーブルに置いたスマホでカードを一枚ずつめくります。何が出るかは、めくるまでわかりません。" />
          </p>

          <div className="mt-9 flex flex-col gap-3 sm:max-w-sm">
            <Link href="/room/new" className="btn-primary min-h-14 text-[1.05rem]">
              ルームを作る
            </Link>
            <Link href="/decks" className="btn-quiet min-h-14 text-[1.05rem]">
              用意されたデッキでめくる
            </Link>
          </div>

          <div className="mt-8 sm:max-w-sm">
            <JoinByCode />
          </div>
        </section>

        <section aria-label="デッキ" className="@container mx-auto w-full max-w-[26rem]">
          {/* As tall as the fan: a card is 38% of the width (at most 10.5rem), 7/5 as tall,
              and the side cards hang a little lower. */}
          <div className="relative h-[min(62cqi,17.1rem)]">
            {fanDecks.map((deck, i) => (
              <Link
                key={deck.id}
                href={`/decks/${deck.id}`}
                className="group absolute top-0 left-1/2 w-[38%] max-w-[10.5rem] rounded-card"
                style={{
                  transform: `translateX(calc(-50% + ${FAN[i].x})) translateY(${FAN[i].y}) rotate(${FAN[i].rotate}deg)`,
                  zIndex: i === 1 ? 2 : 1,
                }}
                aria-label={`${deck.title}デッキでめくる`}
              >
                <div className="relative aspect-[5/7] w-full rounded-card shadow-[0_22px_40px_-16px_rgb(0_0_0/0.8)] transition-transform duration-300 ease-[var(--ease-spring)] group-hover:-translate-y-3 group-focus-visible:-translate-y-3">
                  <CardBack theme={deck.theme} label={i === 1 ? deck.title : undefined} />
                </div>
              </Link>
            ))}
          </div>
          <ul className="mt-3 flex justify-center gap-3 font-display text-sm font-medium tracking-[0.2em] text-text-dim">
            {fanDecks.map((deck) => (
              <li key={deck.id}>
                <Link href={`/decks/${deck.id}`} className="inline-flex min-h-11 items-center rounded-full px-3 hover:text-text">
                  {deck.title}
                </Link>
              </li>
            ))}
          </ul>
        </section>

        <section className="lg:col-span-2" aria-labelledby="how">
          <h2 id="how" className="font-display text-lg font-semibold tracking-[0.08em]">
            ルームの使い方
          </h2>
          <ol className="mt-4 grid border-t border-line/70 sm:grid-cols-3 sm:gap-8 sm:border-t-0">
            {[
              ["ホストがルームを作る", "テーブルに置いたスマホにQRコードが出ます。"],
              ["参加者が話題を寄せる", "QRコードを読み込んで、聞いてみたいことをいくつでも。誰が書いたかは伏せられます。"],
              ["カードをめくって語らう", "ホストのスマホで1枚ずつめくり、出た話題で話します。終わると、全員のスマホに一覧が届きます。"],
            ].map(([title, body], i) => (
              <li key={title} className="flex gap-5 border-b border-line/70 py-5 sm:border-t sm:border-b-0">
                <span className="w-8 shrink-0 font-latin text-[2.4rem] leading-none font-medium text-lamp italic" aria-hidden="true">
                  {i + 1}
                </span>
                <div>
                  <h3 className="font-display font-semibold tracking-[0.04em]">{title}</h3>
                  <p className="jp-wrap mt-1 text-sm text-text-dim">
                    <Phrase text={body} />
                  </p>
                </div>
              </li>
            ))}
          </ol>
        </section>
      </main>
      <footer className="mx-auto w-full max-w-5xl px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] text-sm text-text-dim sm:px-6">
        <Link
          href="/decks/new"
          className="inline-flex min-h-11 items-center underline decoration-line underline-offset-4 hover:text-text"
        >
          自分だけのデッキを作る
        </Link>
      </footer>
    </>
  );
}
