import { z } from "zod";

const Query = z.object({
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  contractSymbol: z.string().min(4).max(20).optional(),
});

export async function GET(req: Request) {
  const url = new URL(req.url);
  const parsed = Query.safeParse({
    from: url.searchParams.get("from") ?? undefined,
    to: url.searchParams.get("to") ?? undefined,
    contractSymbol: url.searchParams.get("contractSymbol") ?? undefined,
  });
  if (!parsed.success) {
    return Response.json({ error: parsed.error.flatten() }, { status: 400 });
  }
  try {
    const { createClient } = await import("@/lib/supabase/server");
    const sb = await createClient();
    const { data: user } = await sb.auth.getUser();
    if (!user.user) {
      return Response.json({ error: "unauthorized" }, { status: 401 });
    }

    let query = sb.from("minute_bars").select(
      "contract_id, trading_date, bar_time, open, high, low, close, volume",
    );

    // 날짜 필터
    if (parsed.data.from) {
      query = query.gte("trading_date", parsed.data.from);
    }
    if (parsed.data.to) {
      query = query.lte("trading_date", parsed.data.to);
    }

    // 계약 기호 필터
    if (parsed.data.contractSymbol) {
      const { data: contracts } = await sb
        .from("futures_contracts")
        .select("id")
        .eq("symbol", parsed.data.contractSymbol)
        .eq("is_active", true)
        .limit(1);
      const contract = contracts?.[0];
      if (!contract) {
        return Response.json({ error: `unknown contract symbol: ${parsed.data.contractSymbol}` }, { status: 404 });
      }
      query = query.eq("contract_id", contract.id);
    }

    const { data: rows, error } = await query.order("trading_date", { ascending: true }).order("bar_time", { ascending: true });
    if (error) throw error;

    // CSV 생성
    if (!rows || rows.length === 0) {
      return Response.json({ csv: "" });
    }

    // bar_time 형식: "2026-10-12T09:00:00+09:00"
    const csvLines = [
      "trading_date,bar_time,open,high,low,close,volume,contract_id",
    ];
    for (const r of rows) {
      const tradingDate = r.trading_date;
      const barTime = r.bar_time;
      const [datePart, timePart] = barTime.split("T");
      const time = timePart?.replace("+09:00", "") ?? "";
      csvLines.push(
        `${tradingDate},${time},${Number(r.open).toFixed(4)},${Number(r.high).toFixed(4)},${Number(r.low).toFixed(4)},${Number(r.close).toFixed(4)},${r.volume},${r.contract_id}`,
      );
    }
    const csv = csvLines.join("\n");

    return new Response(csv, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="mini_k200_bars_${parsed.data.from || "all"}_to_${parsed.data.to || "all"}.csv"`,
      },
    });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : "export failed" }, { status: 500 });
  }
}
