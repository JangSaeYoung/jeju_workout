import { useEffect, useMemo, useState } from "react";
import { supabase } from "./supabaseClient.js";

const TARGET_DATE_ISO = "2026-05-30";

function clamp(n, min, max) {
  return Math.max(min, Math.min(max, n));
}

function daysUntilLocal(targetIso) {
  const [y, m, d] = targetIso.split("-").map(Number);
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const target = new Date(y, m - 1, d);
  const ms = target.getTime() - today.getTime();
  return Math.max(0, Math.ceil(ms / (24 * 60 * 60 * 1000)));
}

function buildGrid(total, cols) {
  const rows = Math.ceil(total / cols);
  const items = Array.from({ length: total }, (_, idx) => {
    const row = Math.floor(idx / cols);
    const col = idx % cols;
    return { idx, row, col };
  });
  return { rows, cols, items };
}

function useWindowWidth() {
  const [w, setW] = useState(() => (typeof window !== "undefined" ? window.innerWidth : 1024));
  useEffect(() => {
    const onResize = () => setW(window.innerWidth);
    window.addEventListener("resize", onResize, { passive: true });
    return () => window.removeEventListener("resize", onResize);
  }, []);
  return w;
}

function getOrCreateUserId() {
  try {
    const key = "jmp_user_id";
    const existing = localStorage.getItem(key);
    if (existing) return existing;
    const id = crypto?.randomUUID ? crypto.randomUUID() : `u_${Math.random().toString(16).slice(2)}`;
    localStorage.setItem(key, id);
    return id;
  } catch {
    return "anonymous";
  }
}

function todayLocalIso() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function todayMMDD() {
  const now = new Date();
  return `${String(now.getMonth() + 1).padStart(2, "0")}${String(now.getDate()).padStart(2, "0")}`;
}

export default function App() {
  const width = useWindowWidth();
  const daysLeft = useMemo(() => daysUntilLocal(TARGET_DATE_ISO), []);
  // 디데이(0) 칸까지 포함하려면 +1이 필요
  const totalTiles = useMemo(() => clamp(daysLeft + 1, 7, 120), [daysLeft]);
  const cols = useMemo(() => {
    if (width < 420) return 6;
    if (width < 560) return 7;
    if (width < 760) return 8;
    return 10;
  }, [width]);
  const { items } = useMemo(() => buildGrid(totalTiles, cols), [totalTiles, cols]);

  // 목업: 저장 없이, 버튼 누를 때마다 한 칸만 임시로 칠해짐
  const [filledCount, setFilledCount] = useState(0);
  const [todayChoice, setTodayChoice] = useState(null);
  const [stampedIndex, setStampedIndex] = useState(null); // 저장 없이 오늘 1회 스탬프
  const [stampType, setStampType] = useState(null); // orange | green | blue | half
  const [stampDate, setStampDate] = useState(null); // "MMDD"
  const [isPickerOpen, setIsPickerOpen] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncError, setSyncError] = useState(null);

  const userId = useMemo(() => (typeof window !== "undefined" ? getOrCreateUserId() : "anonymous"), []);
  const stampIso = useMemo(() => todayLocalIso(), []);

  async function saveStamp({ type, choice }) {
    const mmdd = todayMMDD();
    setTodayChoice(choice);
    setStampType(type);
    setStampedIndex(0);
    setStampDate(mmdd);
    setFilledCount((c) => Math.max(c, 1));
    setIsPickerOpen(false);

    if (!supabase) return;
    setIsSyncing(true);
    setSyncError(null);
    const { error } = await supabase.from("stamps").upsert(
      {
        user_id: userId,
        stamp_date_iso: stampIso,
        stamp_type: type,
        choice,
        stamp_mmdd: mmdd,
      },
      { onConflict: "user_id,stamp_date_iso" },
    );
    if (error) {
      console.warn("[stamps] save failed", error);
      setSyncError(error.message ?? "save failed");
    }
    setIsSyncing(false);
  }

  // Load today's stamp from DB (if configured)
  useEffect(() => {
    let cancelled = false;
    async function run() {
      if (!supabase) return;
      setIsSyncing(true);
      setSyncError(null);
      const { data, error } = await supabase
        .from("stamps")
        .select("stamp_type, choice, stamp_mmdd")
        .eq("user_id", userId)
        .eq("stamp_date_iso", stampIso)
        .maybeSingle();
      if (cancelled) return;
      if (error) {
        console.warn("[stamps] load failed", error);
        setSyncError(error.message ?? "load failed");
        setIsSyncing(false);
        return;
      }
      if (data) {
        setStampType(data.stamp_type ?? null);
        setTodayChoice(data.choice ?? null);
        setStampDate(data.stamp_mmdd ?? null);
        setStampedIndex(0);
        setFilledCount((c) => Math.max(c, 1));
      }
      setIsSyncing(false);
    }
    run();
    return () => {
      cancelled = true;
    };
  }, [userId, stampIso]);

  function onPick(choice) {
    setTodayChoice(choice);
    setFilledCount((c) => Math.min(totalTiles, c + 1));
  }

  return (
    <div className="page">
      <div className="bg" aria-hidden="true">
        <div className="cloud c1" />
        <div className="cloud c2" />
        <div className="cloud c3" />
      </div>

      <main className="app" aria-label="제주 마라톤 길 보드">
        <header className="top">
          <div className="topGroup" role="group" aria-label="상단 정보">
            <div className="countCard" role="group" aria-label="남은 날짜">
              <div className="countLabel">남은 날</div>
              <div className="countValue">{daysLeft}</div>
              <div className="countUnit">days</div>
            </div>

            <div className="titleCard">
              <h1 className="title"></h1>
            </div>
          </div>
        </header>

        <section className="board" aria-label="구불구불한 길">
          <div className="boardHeader">
            <div className="legend" aria-label="범례" />
          </div>

          <div
            className="gridPath"
            role="grid"
            aria-label="날짜 표"
            style={{ gridTemplateColumns: `repeat(${cols}, 1fr)` }}
          >
            {items.map(({ idx, row, col }, i) => {
              const isDone = i < filledCount - 1;
              const isToday = i === filledCount - 1;
              const state = isToday ? "today" : isDone ? "done" : "empty";
              const remaining = daysLeft - i;
              const isDday = remaining === 0;
              const cellLabel = remaining > 0 ? String(remaining) : "";
              const isClickableToday = i === 0 && daysLeft > 0; // "남은 날" 기준 오늘 칸
              const isStamped = stampedIndex === i;
              return (
                <div
                  key={idx}
                  className={[
                    "cell",
                    state,
                    isClickableToday ? "clickable" : "",
                    isStamped ? "stamped" : "",
                  ]
                    .filter(Boolean)
                    .join(" ")}
                  role="gridcell"
                  style={{ gridColumn: col + 1, gridRow: row + 1 }}
                  aria-label={`칸 ${i + 1}/${totalTiles} ${state}`}
                  onClick={() => {
                    if (!isClickableToday) return;
                    setIsPickerOpen(true);
                  }}
                >
                  {isDday ? <span className="ddayDol" aria-label="디데이" /> : null}
                  <span className={`cellNum ${isDday ? "dday" : ""}`}>{cellLabel}</span>
                  {isStamped ? (
                    <>
                      <span
                        className={["tangerineStamp", stampType ? `stamp--${stampType}` : ""].filter(Boolean).join(" ")}
                        aria-hidden="true"
                      />
                      {stampDate ? <span className="stampDate" aria-hidden="true">{stampDate}</span> : null}
                    </>
                  ) : null}
                </div>
              );
            })}
          </div>

          {isPickerOpen ? (
            <div
              className="pickerBackdrop"
              role="dialog"
              aria-modal="true"
              aria-label="오늘 스탬프 선택"
              onClick={() => setIsPickerOpen(false)}
            >
              <div className="pickerSheet" onClick={(e) => e.stopPropagation()}>
                <div className="pickerTitle">오늘 기록 스탬프 선택</div>
                <div className="pickerGrid">
                  <StampOption
                    label="운동"
                    type="orange"
                    onSelect={() => {
                      saveStamp({ type: "orange", choice: "운동" });
                    }}
                  />
                  <StampOption
                    label="휴식"
                    type="green"
                    onSelect={() => {
                      saveStamp({ type: "green", choice: "휴식" });
                    }}
                  />
                  <StampOption
                    label="컨디션"
                    type="blue"
                    onSelect={() => {
                      saveStamp({ type: "blue", choice: "컨디션" });
                    }}
                  />
                  <StampOption
                    label="업무"
                    type="half"
                    onSelect={() => {
                      saveStamp({ type: "half", choice: "업무" });
                    }}
                  />
                </div>
                <button className="pickerClose" type="button" onClick={() => setIsPickerOpen(false)}>
                  닫기
                </button>
              </div>
            </div>
          ) : null}

          <div className="boardFooter">
            <div className="hint"></div>
            <div className="miniStatus">
              <span className="miniPill">{filledCount}/{totalTiles-1}</span>
              <span className="miniPill">
                오늘 상태:{" "}
                <span className={["todayState", stampType ? `todayState--${stampType}` : ""].filter(Boolean).join(" ")}>
                  {todayChoice ? todayChoice : "-"}
                </span>
              </span>
              <span className="miniPill">
                {supabase
                  ? syncError
                    ? `저장 실패: ${syncError}`
                    : isSyncing
                      ? "동기화 중"
                      : "동기화됨"
                  : "저장 미설정"}
              </span>
            </div>
          </div>
        </section>

      </main>
    </div>
  );
}

function StampOption({ label, type, onSelect }) {
  return (
    <button className="stampOption" type="button" onClick={onSelect}>
      <span className={["stampPreview", `stamp--${type}`].join(" ")} aria-hidden="true" />
      <span className="stampLabel">{label}</span>
    </button>
  );
}

function ChoiceButton({ emoji, label, desc, active, onClick }) {
  return (
    <button className={`choice ${active ? "active" : ""}`} type="button" onClick={onClick}>
      <span className="emoji" aria-hidden="true">
        {emoji}
      </span>
      <span className="label">{label}</span>
      {desc ? <span className="desc">{desc}</span> : null}
    </button>
  );
}

