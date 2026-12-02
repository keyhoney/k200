"use client";

import { useState } from "react";
import { btnGhost, cardPad, input, label, sectionTitle } from "@/components/ui";

export default function BarsCsvExport() {
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [contractSymbol, setContractSymbol] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  async function download() {
    setMsg("");
    setBusy(true);
    try {
      const params = new URLSearchParams();
      if (from) params.set("from", from);
      if (to) params.set("to", to);
      if (contractSymbol) params.set("contractSymbol", contractSymbol);

      const res = await fetch(`/api/export/bars?${params.toString()}`);
      if (!res.ok) {
        const json = (await res.json().catch(() => null)) as { error?: unknown };
        throw new Error(typeof json?.error === "string" ? json.error : `저장 실패(${res.status})`);
      }

      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      const disposition = res.headers.get("content-disposition") ?? "";
      const match = disposition.match(/filename="?([^"]+)"?/);
      a.href = url;
      a.download = match ? match[1] : "mini_k200_bars.csv";
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      setMsg("CSV 다운로드 완료");
    } catch (error) {
      setMsg(error instanceof Error ? error.message : "CSV 저장을 실패했습니다.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={cardPad}>
      <h2 className={sectionTitle}>1분봉 CSV 내보내기</h2>
      <p className="text-xs text-zinc-600 dark:text-zinc-400">
        minute_bars 테이블의 1분봉 데이터를 CSV로 저장합니다. 날짜 범위와 월물 심볼을 지정할 수 있습니다.
      </p>
      <div className="flex gap-2 items-end flex-wrap">
        <label className={label}>
          기간 시작
          <input className={input} type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        </label>
        <label className={label}>
          기간 종료
          <input className={input} type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        </label>
        <label className={label}>
          월물 심볼
          <input className={`${input} tnum`} value={contractSymbol} placeholder="예: 101X12" onChange={(e) => setContractSymbol(e.target.value)} />
        </label>
        <button onClick={download} disabled={busy} className={`${btnGhost} self-start`}>
          {busy ? "다운로드 중…" : "CSV 저장"}
        </button>
      </div>
      {msg && <p className="text-xs text-zinc-600 dark:text-zinc-400">{msg}</p>}
    </div>
  );
}
