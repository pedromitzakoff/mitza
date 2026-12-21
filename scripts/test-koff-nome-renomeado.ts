/**
 * Campanha/conjunto/anúncio renomeado na Meta não pode ficar contado duas
 * vezes. Rodar: npx tsx scripts/test-koff-nome-renomeado.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { shouldPruneStaleRows } from "../src/lib/meta-api-ingest-run";

let passed = 0;
function check(name: string, actual: unknown, expected: unknown) {
  assert.deepStrictEqual(actual, expected, `FALHOU: ${name}`);
  passed++;
  console.log(`  ok — ${name}`);
}

check("sincronização com período informado limpa", shouldPruneStaleRows({ since: "2026-12-19", until: "2026-12-21" }), true);
check("lote do n8n, sem período, não limpa", shouldPruneStaleRows(undefined), false);
check("período invertido não limpa", shouldPruneStaleRows({ since: "2026-12-21", until: "2026-12-19" }), false);

const src = readFileSync("src/lib/meta-api-ingest-run.ts", "utf8");
for (const table of ["campaign_daily_metrics", "ad_set_daily_metrics", "ad_creative_daily_metrics", "campaign_placement_daily_metrics"]) {
  check(`limpa ${table} depois de gravar`, src.includes(`pruneStaleRows("${table}"`), true);
}
check("só apaga o que esta execução não regravou", /\.lt\("updated_at", run\.started_at\)/.test(src), true);
check("só apaga da mesma fonte", /\.delete\(\)\s*\.eq\("import_source_id", importSourceId\)/.test(src), true);
check("só apaga dentro do período buscado", /\.gte\("date", pruneWindow\.since\)\s*\.lte\("date", pruneWindow\.until\)/.test(src), true);

console.log(`\n${passed} testes passaram.`);
