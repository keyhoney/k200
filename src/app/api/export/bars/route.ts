import { z } from "zod";

const Query = z.object({
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  contractSymbol: z.string().min(4).max(20).optional(),
});

interface BarRow {
  contract_id: number | string;
  trading_date: string;
  bar_time: string;
  open: number | string;
  high: number | string;
  low: number | string;
  close: number | string;
  volume: number | string;
}

// PostgREST (Supabase) returns at most 1000 rows per request regardless of
// `.limit()`. We page through the table with `.range()` until exhausted.
const PAGE_SIZE = 1000;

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

    let contractId: number | null = null;
    if (parsed.data.contractSymbol) {
      const { data: contracts, error: contractError } = await sb
        .from("futures_contracts")
        .select("id")
        .eq("symbol", parsed.data.contractSymbol)
        .eq("is_active", true)
        .limit(1);
      if (contractError) throw contractError;
      const contract = contracts?.[0];
      if (!contract) {
        return Response.json(
          { error: `unknown contract symbol: ${parsed.data.contractSymbol}` },
          { status: 404 },
        );
      }
      contractId = contract.id;
    }

    const allRows: BarRow[] = [];
    let offset = 0;

    for (;;) {
      let query = sb
        .from("minute_bars")
        .select("contract_id, trading_date, bar_time, open, high, low, close, volume");

      if (parsed.data.from) query = query.gte("trading_date", parsed.data.from);
      if (parsed.data.to) query = query.lte("trading_date", parsed.data.to);
      if (contractId !== null) query = query.eq("contract_id", contractId);

      const { data, error } = await query
        .order("trading_date", { ascending: true })
        .order("bar_time", { ascending: true })
        .range(offset, offset + PAGE_SIZE - 1);
      if (error) throw error;

      if (!data || data.length === 0) break;
      allRows.push(...(data as BarRow[]));
      if (data.length < PAGE_SIZE) break;
      offset += PAGE_SIZE;
    }

    const csvLines = [
      "trading_date,bar_time,open,high,low,close,volume,contract_id",
    ];
    for (const r of allRows) {
      const timePart = String(r.bar_time).split("T")[1];
      const time = timePart?.replace("+09:00", "") ?? "";
      csvLines.push(
        `${r.trading_date},${time},${Number(r.open).toFixed(4)},${Number(r.high).toFixed(4)},${Number(r.low).toFixed(4)},${Number(r.close).toFixed(4)},${r.volume},${r.contract_id}`,
      );
    }

    const from = parsed.data.from || "all";
    const to = parsed.data.to || "all";
    return new Response(csvLines.join("\n"), {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="mini_k200_bars_${from}_to_${to}.csv"`,
      },
    });
  } catch (e) {
    return Response.json(
      { error: e instanceof Error ? e.message : "export failed" },
      { status: 500 },
    );
  }
}
