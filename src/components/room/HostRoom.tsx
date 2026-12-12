"use client";

import Link from "next/link";
import { motion, useReducedMotion } from "motion/react";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { useWakeLock } from "@/hooks/useWakeLock";
import { api, ApiError } from "@/lib/client/api";
import { saveRoomSession } from "@/lib/client/storage";
import type { DrawResult, RevealItem, RoomPublicInfo, RoomView } from "@/lib/rooms/types";
import { CardStage, type DrawnTopic } from "../CardStage";
import { CopyField } from "../CopyField";
import { CardFront } from "../GachaCard";
import { RoomNotFound } from "../LostCard";
import { Phrase } from "../Phrase";
import { BottomBar, Notice, RoomRules } from "./bits";
import { RevealCountdown } from "./countdown";
import { QrCode } from "./QrCode";
import { MakeDeckButton, ShareListButton } from "./ResultActions";
import { RevealList } from "./RevealList";
import { TopicComposer } from "./TopicComposer";
import { phaseOf, useRoom } from "./useRoom";

const ROOM_THEME = "yoru";
const noop = () => () => {};
const readHashKey = () => new URLSearchParams(window.location.hash.slice(1)).get("k");
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type Claim = { kind: "confirm" } | { kind: "invalid"; message: string } | { kind: "gone" };

/** The host drives every change, so it only polls to see guests arrive and, rarely, to catch a reveal. */
function hostPollMs(view: RoomView | null, due: boolean): number | null {
  if (!view) return 2000;
  switch (phaseOf(view)) {
    case "collecting":
      return 2000;
    case "drawing":
      return 8000;
    // Cheap (?v=) and lets a host whose last refresh failed catch up.
    case "held":
      return due ? 200 : 3000;
    default:
      return null;
  }
}

export function HostRoom({ code }: { code: string }) {
  // A host link (#k=…) moves host rights to this device, once checked.
  const hashKey = useSyncExternalStore(noop, readHashKey, () => null);
  const [claim, setClaim] = useState<Claim | null>(null);
  const { session, state, setView, refresh, offline, mutate, clockOffset } = useRoom(code, {
    pollMs: hostPollMs,
    paused: Boolean(hashKey),
  });
  const phase = state.kind === "ready" ? phaseOf(state.view) : null;
  // The phone stays awake on the table until there is nothing left to show.
  useWakeLock(state.kind === "ready" && state.view.role === "host" && phase !== "done");
  // Each screen starts at the top. The last card stays put while the list is held.
  const screen =
    phase === null ? null : phase === "collecting" ? "collect" : phase === "drawing" || phase === "held" ? "draw" : "results";
  useEffect(() => {
    if (screen) window.scrollTo(0, 0);
  }, [screen]);

  const clearHash = useCallback(() => window.history.replaceState(null, "", window.location.pathname), []);
  const takeOver = useCallback(
    (key: string) => {
      saveRoomSession(code, { token: key });
      clearHash();
      setClaim(null);
    },
    [code, clearHash],
  );

  useEffect(() => {
    if (!hashKey || session === undefined) return;
    if (session?.token === hashKey) {
      clearHash();
      return;
    }
    let cancelled = false;
    // Only a real host token may replace what this device already has.
    api<RoomView>(`/api/rooms/${encodeURIComponent(code)}`, { token: hashKey })
      .then((v) => {
        if (cancelled) return;
        if (v.role !== "host") {
          clearHash();
          setClaim({ kind: "invalid", message: "このリンクはホスト用ではありません。" });
        } else if (session) {
          setClaim({ kind: "confirm" });
        } else {
          takeOver(hashKey);
        }
      })
      .catch((e: unknown) => {
        if (cancelled) return;
        clearHash();
        if (e instanceof ApiError && e.status === 404) {
          setClaim({ kind: "gone" });
          return;
        }
        setClaim({
          kind: "invalid",
          message: e instanceof ApiError ? e.message : "リンクを確認できませんでした。電波のよい場所でもう一度開いてください。",
        });
      });
    return () => {
      cancelled = true;
    };
  }, [hashKey, session, code, clearHash, takeOver]);

  // A device that never joined this room: one lookup tells a missing room
  // from someone else's. Only once, since a missing code counts against
  // this network's limit on room lookups.
  const [roomExists, setRoomExists] = useState<boolean | null>(null);
  const lookUp = session === null && !hashKey && claim === null;
  useEffect(() => {
    if (!lookUp) return;
    let cancelled = false;
    api<RoomPublicInfo>(`/api/rooms/${encodeURIComponent(code)}/info`)
      .then(() => {
        if (!cancelled) setRoomExists(true);
      })
      .catch((e: unknown) => {
        // Busy or offline: assume the room is there and show the notice.
        if (!cancelled) setRoomExists(!(e instanceof ApiError && e.status === 404));
      });
    return () => {
      cancelled = true;
    };
  }, [lookUp, code]);

  if (claim?.kind === "gone") return <RoomNotFound />;
  if (claim?.kind === "invalid") {
    return (
      <Notice title="ホスト用リンクを使えませんでした" body={claim.message}>
        <Link href={`/room/${code}`} className="btn-quiet">
          参加者として開く
        </Link>
      </Notice>
    );
  }
  if (hashKey && claim?.kind === "confirm") {
    return (
      <Notice
        title="この端末をホストに切り替えますか？"
        body="この端末はすでにこのルームに参加しています。切り替えると、この端末からは参加者として出した話題が見えなくなります。"
      >
        <div className="flex flex-wrap gap-3">
          <button type="button" className="btn-primary" onClick={() => takeOver(hashKey)}>
            ホストに切り替える
          </button>
          <button
            type="button"
            className="btn-quiet"
            onClick={() => {
              clearHash();
              setClaim(null);
            }}
          >
            やめる
          </button>
        </div>
      </Notice>
    );
  }
  if (state.kind === "loading" || session === undefined || hashKey) {
    return <p className="py-20 text-center text-text-dim">読み込んでいます…</p>;
  }
  if (state.kind === "gone") return <RoomNotFound />;
  if (state.kind === "no-session" || !session || state.view.role !== "host") {
    if (session === null && roomExists === null) {
      return <p className="py-20 text-center text-text-dim">読み込んでいます…</p>;
    }
    if (session === null && roomExists === false) return <RoomNotFound />;
    return (
      <Notice
        title="この端末はホストではありません"
        body="ホスト画面は、ルームを作った端末か、ホスト用リンクを開いた端末でだけ使えます。参加者として話題を投稿しますか？"
      >
        <Link href={`/room/${code}`} className="btn-primary">
          参加者として開く
        </Link>
      </Notice>
    );
  }

  const view = state.view;

  return (
    <>
      {offline ? (
        <p role="status" className="mb-4 rounded-full bg-danger/15 px-4 py-2 text-center text-sm font-bold text-danger">
          接続が不安定です。再接続しています…
        </p>
      ) : null}
      {phase === "collecting" ? (
        <Collecting view={view} token={session.token} refresh={refresh} mutate={mutate} />
      ) : phase === "drawing" || phase === "held" ? (
        <Drawing view={view} token={session.token} setView={setView} refresh={refresh} mutate={mutate} />
      ) : (
        <Results view={view} token={session.token} refresh={refresh} mutate={mutate} />
      )}
      {phase === "held" ? <RevealCountdown revealAt={view.revealAt} offsetMs={clockOffset} /> : null}
    </>
  );
}

function HostLink({ code, token }: { code: string; token: string }) {
  const origin = useSyncExternalStore(noop, () => window.location.origin, () => "");
  return (
    <details className="group text-sm">
      <summary className="inline-flex min-h-11 cursor-pointer items-center text-text-dim underline decoration-line underline-offset-4 hover:text-text">
        このスマホが使えなくなったら
      </summary>
      <div className="mt-3 rounded-card border border-line/70 p-4">
        <CopyField
          label="ホスト用リンク"
          value={`${origin}/room/${code}/host#k=${token}`}
          note="別の端末でこのリンクを開くと、そこから続けられます。参加者には見せないでください。"
        />
      </div>
    </details>
  );
}

type Mutate = <T>(fn: () => Promise<T>) => Promise<T>;

function errorText(e: unknown, fallback: string) {
  return e instanceof Error ? e.message : fallback;
}

function Collecting({
  view,
  token,
  refresh,
  mutate,
}: {
  view: RoomView;
  token: string;
  refresh: () => Promise<void>;
  mutate: Mutate;
}) {
  const reduce = useReducedMotion();
  const origin = useSyncExternalStore(noop, () => window.location.origin, () => "");
  const joinUrl = `${origin}/room/${view.room.code}`;
  const [confirming, setConfirming] = useState(false);
  const [composing, setComposing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const guests = view.counts.participants - 1;
  const topics = view.counts.topics;

  async function start() {
    setBusy(true);
    setError(null);
    try {
      await mutate(() => api(`/api/rooms/${view.room.code}/start`, { method: "POST", token }));
      await refresh();
    } catch (e) {
      setError(errorText(e, "始められませんでした"));
      setBusy(false);
    }
  }

  return (
    <div className="pb-52 lg:grid lg:grid-cols-[minmax(0,22rem)_1fr] lg:grid-rows-[auto_1fr] lg:items-start lg:gap-x-16 lg:gap-y-8 lg:pb-0">
      <div className="grid gap-10 lg:contents">
        <section
          className="mx-auto w-full max-w-[22rem] text-center lg:col-start-1 lg:row-span-2 lg:row-start-1"
          aria-labelledby="qr-heading"
        >
          <h1 id="qr-heading" className="font-display font-semibold tracking-[0.04em] text-[1.6rem] leading-tight">
            QRコードを読み込んで、
            <br />
            話題をお寄せください
          </h1>
          {/* Smaller on short phones, so the code and the bottom bar fit too. */}
          <div className="mx-auto mt-6 w-[min(80vw,21rem)] [@media(max-height:759.98px)]:w-[min(64vw,17rem)]">
            {origin ? <QrCode value={joinUrl} label={`参加用QRコード（${joinUrl}）`} /> : null}
          </div>
          <p className="mt-5 text-sm text-text-dim">
            ルームコード
            <span className="sr-only">{view.room.code.split("").join(" ")}</span>
          </p>
          <p className="mt-1 pl-[0.3em] font-latin text-[2.3rem] leading-none font-medium tracking-[0.3em]" aria-hidden="true">
            {view.room.code}
          </p>
          {origin ? (
            <div className="mt-6 text-left">
              <CopyField label="QRコードが読めない方には、このURLを" value={joinUrl} />
            </div>
          ) : null}
        </section>

        <section className="grid gap-8 lg:col-start-2 lg:row-start-2" aria-label="受付の状況">
          <div className="flex justify-center lg:justify-start">
            <RoomRules room={view.room} />
          </div>

          <div className="border-t border-line/70 pt-6">
            {composing || view.myTopics.length > 0 ? (
              <TopicComposer code={view.room.code} token={token} topics={view.myTopics} onChange={refresh} compact />
            ) : (
              <button type="button" className="btn-quiet w-full sm:w-auto" onClick={() => setComposing(true)}>
                自分の話題も加える
              </button>
            )}
          </div>

          <HostLink code={view.room.code} token={token} />
        </section>
      </div>

      {/* Fixed so the counts and the start button are always in reach on a phone. On a
          wide screen it heads the right column instead, clear of the URL field. */}
      <BottomBar className="lg:static lg:z-auto lg:col-start-2 lg:row-start-1 lg:rounded-card lg:border lg:bg-ink-raised/60 lg:p-5 lg:backdrop-blur-none">
        <div className="flex items-baseline justify-center gap-x-5" aria-live="polite">
          <p className="flex items-baseline gap-1.5">
            <motion.span
              key={topics}
              initial={reduce ? false : { scale: 1.2, color: "#c2a46e" }}
              animate={{ scale: 1, color: "#ede6da" }}
              transition={{ type: "spring", stiffness: 300, damping: 16 }}
              className="inline-block font-latin text-[2.3rem] leading-none font-medium"
            >
              {topics}
            </motion.span>
            <span className="font-bold">件の話題</span>
          </p>
          <p className="text-sm text-text-dim">
            参加 <span className="font-bold text-text tabular-nums">{guests}</span> 人
            <span className="sr-only">（ホストを除く）</span>
          </p>
        </div>
        {confirming ? (
          <>
            <p className="text-center text-sm font-bold">受付を締めると、これ以上は投稿できません。始めますか？</p>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" className="btn-quiet" onClick={() => setConfirming(false)} disabled={busy}>
                もう少し待つ
              </button>
              <button type="button" className="btn-primary" onClick={start} disabled={busy}>
                {busy ? "準備しています…" : "始める"}
              </button>
            </div>
          </>
        ) : (
          <>
            <button
              type="button"
              className="btn-primary min-h-14 text-[1.05rem]"
              onClick={() => setConfirming(true)}
              disabled={topics === 0}
            >
              受付を締めて、めくり始める
            </button>
            {topics === 0 ? <p className="text-center text-xs text-text-dim">話題が1件以上集まると始められます</p> : null}
          </>
        )}
        {error ? (
          <p role="alert" className="text-center text-sm font-bold text-danger">
            {error}
          </p>
        ) : null}
      </BottomBar>
    </div>
  );
}

/** Draws once more if the network dropped the request; `expectedOrder` keeps that from drawing twice. */
async function postDraw(code: string, token: string, expectedOrder: number): Promise<DrawResult> {
  const send = () => api<DrawResult>(`/api/rooms/${code}/draw`, { body: { expectedOrder }, token });
  try {
    return await send();
  } catch (e) {
    if (!(e instanceof ApiError) || e.status !== 0) throw e;
    await sleep(700);
    return send();
  }
}

function Drawing({
  view,
  token,
  setView,
  refresh,
  mutate,
}: {
  view: RoomView;
  token: string;
  setView: (v: RoomView) => void;
  refresh: () => Promise<void>;
  mutate: Mutate;
}) {
  const [confirmEnd, setConfirmEnd] = useState(false);
  // Ending or signalling the reveal; stays on until the list arrives.
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const last = view.drawn.at(-1);
  const { room } = view;
  const ended = room.status === "ended";
  const drawsLeft =
    room.endMode === "count" && room.drawLimit ? Math.max(room.drawLimit - room.drawCount, 0) : null;
  const left = drawsLeft !== null ? Math.min(view.counts.remaining, drawsLeft) : view.counts.remaining;

  const draw = useCallback(
    async (): Promise<DrawnTopic> => {
      try {
        return await mutate(async () => {
          const res = await postDraw(room.code, token, room.drawCount + 1);
          const known = view.drawn.some((c) => c.id === res.card.id);
          setView({
            ...view,
            room: {
              ...room,
              drawCount: Math.max(room.drawCount, res.card.order),
              status: res.ended ? "ended" : room.status,
            },
            counts: { ...view.counts, remaining: res.remaining },
            drawn: known ? view.drawn : [...view.drawn, res.card],
            revealAt: res.revealAt,
          });
          return { text: res.card.text, order: res.card.order, rare: res.card.rare };
        });
      } catch (e) {
        // Another host device drew meanwhile: show the room as it is now.
        if (e instanceof ApiError && e.status === 409) void refresh();
        throw e;
      }
    },
    [room, token, view, setView, mutate, refresh],
  );

  async function run(path: "end" | "reveal") {
    setBusy(true);
    setError(null);
    try {
      const res = await mutate(() =>
        path === "end"
          ? api<{ revealAt: string | null }>(`/api/rooms/${room.code}/end`, { body: { reveal: true }, token })
          : api<{ revealAt: string | null }>(`/api/rooms/${room.code}/reveal`, { method: "POST", token }),
      );
      // Start the countdown from the answer itself, so it runs even if the refresh fails.
      setView({ ...view, room: { ...room, status: "ended" }, revealAt: res.revealAt });
      // The countdown takes over from here; the list replaces this screen when it opens.
      await refresh();
    } catch (e) {
      setError(errorText(e, path === "end" ? "終了できませんでした" : "合図を送れませんでした"));
      setBusy(false);
    }
  }

  const why =
    view.counts.remaining === 0
      ? "これが最後の1枚です"
      : drawsLeft === 0
        ? "決めた回数をめくりました"
        : "ここで終わりにしました";

  return (
    // A phone lying sideways has room for the card and its controls only: the
    // screen does not scroll (the lamp behind the card would let it), the end
    // button sits in the corner and the confirmation beside the card.
    <div
      className={`flex flex-col items-center short-landscape:-my-4 short-landscape:h-svh short-landscape:justify-center short-landscape:overflow-y-clip ${
        confirmEnd && !ended ? "pb-44 short-landscape:pb-0" : ""
      }`}
    >
      <p className="mb-6 text-center text-sm text-text-dim tabular-nums short-landscape:sr-only">
        {ended
          ? `${room.drawCount}枚めくりました`
          : drawsLeft !== null
            ? `あと${left}回めくれます`
            : `${view.counts.topics}件の話題からめくっています`}
      </p>
      <CardStage
        theme={ROOM_THEME}
        deckTitle="テーブルの話題"
        remaining={left}
        onDraw={draw}
        canDraw={!ended}
        initial={last ? { text: last.text, order: last.order, rare: last.rare } : null}
        blockedNote={
          <div className="flex w-full flex-col items-center gap-3 text-center">
            <p className="font-bold">{why}</p>
            <p className="jp-wrap text-sm text-text-dim">
              <Phrase text="合図とともに、全員のスマホで一覧がひらきます。" />
            </p>
            <button type="button" className="btn-primary w-full" disabled={busy} onClick={() => run("reveal")}>
              {busy ? "合図を送っています…" : "一覧を一斉にひらく"}
            </button>
            {error ? (
              <p role="alert" className="text-sm font-bold text-danger">
                {error}
              </p>
            ) : null}
          </div>
        }
      />

      {!ended && !confirmEnd ? (
        <div className="mt-4 w-full max-w-xs text-center short-landscape:fixed short-landscape:right-[max(0.5rem,env(safe-area-inset-right))] short-landscape:bottom-[max(0.25rem,env(safe-area-inset-bottom))] short-landscape:w-auto">
          <button type="button" className="btn-ghost min-h-11 text-sm" onClick={() => setConfirmEnd(true)}>
            ここで終わりにする
          </button>
        </div>
      ) : null}

      <div className="mt-8 short-landscape:hidden">
        <HostLink code={room.code} token={token} />
      </div>

      {confirmEnd && !ended ? (
        <BottomBar className="short-landscape:left-1/2 short-landscape:rounded-tl-card short-landscape:border-l">
          <p className="text-center text-sm font-bold">ここで終えて、一覧を一斉にひらきますか？</p>
          <div className="grid grid-cols-[auto_1fr] gap-2">
            <button type="button" className="btn-quiet" onClick={() => setConfirmEnd(false)} disabled={busy}>
              続ける
            </button>
            <button type="button" className="btn-primary px-4" onClick={() => run("end")} disabled={busy}>
              {busy ? "合図を送っています…" : "終えて、一覧をひらく"}
            </button>
          </div>
          {error ? (
            <p role="alert" className="text-center text-sm font-bold text-danger">
              {error}
            </p>
          ) : null}
        </BottomBar>
      ) : null}
    </div>
  );
}

type AnswerMode = "choose" | "guess" | "list";

function Results({
  view,
  token,
  refresh,
  mutate,
}: {
  view: RoomView;
  token: string;
  refresh: () => Promise<void>;
  mutate: Mutate;
}) {
  const items = view.reveal ?? [];
  const total = items.length;
  const shown = view.room.authorsShown;
  const named = view.room.nameMode === "named" && total > 0;
  // A reload in the middle of 答え合わせ picks up at the next hidden author.
  const [mode, setMode] = useState<AnswerMode>(() =>
    !named || shown >= total ? "list" : shown === 0 ? "choose" : "guess",
  );
  const [cursor, setCursor] = useState(() => Math.min(shown, Math.max(total - 1, 0)));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function showUpTo(upTo: number) {
    setBusy(true);
    setError(null);
    try {
      await mutate(() => api(`/api/rooms/${view.room.code}/answers`, { body: { upTo }, token }));
      await refresh();
      if (upTo >= total) setMode("list");
    } catch (e) {
      setError(errorText(e, "うまくいきませんでした"));
    } finally {
      setBusy(false);
    }
  }

  const errorLine = error ? (
    <p role="alert" className="text-center text-sm font-bold text-danger">
      {error}
    </p>
  ) : null;

  return (
    <div className="mx-auto w-full max-w-xl">
      <h1 className="font-display font-semibold tracking-[0.04em] text-[clamp(1.7rem,7vw,2.3rem)] leading-tight">すべての話題をひらきました</h1>
      <p className="jp-wrap mt-2 text-text-dim">
        <Phrase text="集まった話題をすべて公開しました。参加者のスマホにも、同じ一覧が届いています。" />
      </p>

      {mode === "choose" ? (
        <section className="mt-8 grid gap-3 rounded-card border border-lamp/40 bg-lamp/5 p-5" aria-labelledby="answers-heading">
          <h2 id="answers-heading" className="font-display font-semibold tracking-[0.06em]">
            誰が書いたかは、まだ伏せてあります
          </h2>
          <p className="text-sm text-text-dim">皆で当ててから明かすか、すぐにすべて明かすかを選べます。</p>
          <div className="grid gap-2 sm:grid-cols-2">
            <button
              type="button"
              className="btn-primary"
              onClick={() => {
                setCursor(Math.min(shown, total - 1));
                setMode("guess");
              }}
            >
              誰が書いたか当てる
            </button>
            <button type="button" className="btn-quiet" onClick={() => showUpTo(total)} disabled={busy}>
              名前をすべて明かす
            </button>
          </div>
          {errorLine}
        </section>
      ) : null}

      {mode === "guess" ? (
        <Guess
          items={items}
          cursor={cursor}
          shown={shown}
          busy={busy}
          onAnswer={() => showUpTo(cursor + 1)}
          onNext={() => (cursor + 1 < total ? setCursor(cursor + 1) : setMode("list"))}
          onShowAll={() => showUpTo(total)}
          error={errorLine}
        />
      ) : (
        <div className="mt-10">
          {/* Everyone at the table sees this screen: marking the host's own topics
              would give away who wrote them, unless every name is out already. */}
          <RevealList
            items={items}
            mine={named && shown >= total ? view.myTopics.map((t) => t.id) : []}
            theme={ROOM_THEME}
            named={named}
          />
        </div>
      )}

      {mode === "list" ? (
        <>
          <div className="mt-12 grid gap-3 sm:flex sm:flex-wrap">
            <ShareListButton items={items} />
            <MakeDeckButton items={items} />
          </div>
          <p className="mt-2 text-sm text-text-dim">デッキに名前は残りません。「デッキを作る」を押すまで保存されません。</p>
          <div className="mt-10 flex flex-wrap gap-3">
            <Link href="/room/new" className="btn-primary">
              新しいルームを作る
            </Link>
            <Link href="/" className="btn-quiet">
              トップへ
            </Link>
          </div>
        </>
      ) : null}
    </div>
  );
}

/** 答え合わせ on the host's phone: one topic at a time on its card, everyone guesses, then 名前を明かす. */
function Guess({
  items,
  cursor,
  shown,
  busy,
  onAnswer,
  onNext,
  onShowAll,
  error,
}: {
  items: RevealItem[];
  cursor: number;
  shown: number;
  busy: boolean;
  onAnswer: () => void;
  onNext: () => void;
  onShowAll: () => void;
  error: React.ReactNode;
}) {
  const reduce = useReducedMotion();
  const item = items[cursor];
  const revealed = cursor < shown;
  if (!item) return null;
  return (
    <section className="mt-8 grid justify-items-center gap-5 text-center" aria-labelledby="guess-heading">
      <h2 id="guess-heading" className="text-sm font-bold text-text-dim tabular-nums">
        書いた人を当てる（{cursor + 1} / {items.length}）
      </h2>
      <motion.div
        key={item.id}
        initial={reduce ? false : { opacity: 0, y: 12, rotate: -2 }}
        animate={{ opacity: 1, y: 0, rotate: 0 }}
        className="relative aspect-[5/7] w-[min(62vw,15rem)] rounded-card shadow-[0_24px_48px_-20px_rgb(0_0_0/0.85)] [@media(max-height:719.98px)]:w-[min(50vw,12rem)]"
      >
        <CardFront text={item.text} deckTitle="テーブルの話題" order={item.order} rare={item.rare} />
      </motion.div>
      <div aria-live="polite">
        <p className="text-sm text-text-dim">書いたのは</p>
        <motion.p
          key={revealed ? "name" : "hidden"}
          initial={reduce || !revealed ? false : { scale: 1.4, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ type: "spring", stiffness: 300, damping: 16 }}
          className={`font-display font-semibold tracking-[0.04em] text-[clamp(1.8rem,9vw,2.6rem)] leading-tight ${revealed ? "text-lamp" : ""}`}
        >
          {revealed ? item.author : "？"}
        </motion.p>
      </div>
      <div className="grid w-full max-w-sm gap-2">
        {revealed ? (
          <button type="button" className="btn-primary min-h-14 text-[1.05rem]" onClick={onNext}>
            {cursor + 1 < items.length ? "次へ" : "一覧を見る"}
          </button>
        ) : (
          <button type="button" className="btn-primary min-h-14 text-[1.05rem]" onClick={onAnswer} disabled={busy}>
            名前を明かす
          </button>
        )}
        {shown < items.length ? (
          <button type="button" className="btn-ghost text-sm" onClick={onShowAll} disabled={busy}>
            残りをすべて明かす
          </button>
        ) : null}
        {error}
      </div>
    </section>
  );
}
