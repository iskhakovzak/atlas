import { z } from "zod";
import { monthKey } from "@/lib/market/finance";
import { failure, HttpError, identity, json, requestJson, requirePermission, sameOrigin } from "@/lib/market/server";
import { vatScenarioInputSchema } from "@/lib/market/vat-scenario";
import { readVatScenario, saveVatScenario } from "@/lib/market/vat-scenario-server";

const revision = z.number().int().min(0).max(1_000_000);
const query = z.object({ month: monthKey, revision: z.coerce.number().pipe(revision.min(1)).optional() });
const write = z.object({ month: monthKey, expectedRevision: revision.max(999_999), input: vatScenarioInputSchema }).strict();

export async function GET(request: Request) {
  try {
    await requirePermission(await identity(), "finance.read");
    const params = new URL(request.url).searchParams;
    const parsed = query.safeParse({ month: params.get("month"), revision: params.get("revision") ?? undefined });
    if (!parsed.success) throw new HttpError(400, "Укажите месяц и корректный номер версии.");
    return json(await readVatScenario(parsed.data.month, parsed.data.revision));
  } catch (error) { return failure(error, request); }
}

export async function POST(request: Request) {
  try {
    sameOrigin(request);
    const user = await identity();
    await requirePermission(user, "finance.write");
    const parsed = write.safeParse(await requestJson(request, 4_096));
    if (!parsed.success) throw new HttpError(400, "Проверьте месяц, суммы, ставки и обоснование расчёта.");
    const { month, expectedRevision, input } = parsed.data;
    return json(await saveVatScenario(month, expectedRevision, input, user));
  } catch (error) { return failure(error, request); }
}
