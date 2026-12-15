import type { SupabaseClient } from "@supabase/supabase-js";

/** O cliente já teve algum agendamento atribuído pela Meta? Decide se os
 * cards, colunas e linha de agendamento aparecem: quem nunca enviou esse
 * evento não ganha dois cards vazios. Qualquer falha (inclusive a coluna
 * ainda não criada, `supabase/agendamentos.sql`) esconde a seção, nunca
 * derruba a tela. */
export async function clientHasSchedules(supabase: SupabaseClient, clientId: string): Promise<boolean> {
  const { data, error } = await supabase.from("campaign_daily_metrics").select("date").eq("client_id", clientId).gt("agendamentos", 0).limit(1);
  if (error) {
    console.error(`[clientHasSchedules] falha ao verificar agendamentos do cliente ${clientId}:`, error);
    return false;
  }
  return (data ?? []).length > 0;
}
