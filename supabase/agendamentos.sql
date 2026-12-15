-- Agendamentos (reuniões marcadas) e custo por agendamento, vindos da Meta.
--
-- Fonte: Insights da Graph API, campo `conversions`, item
-- `action_type = "schedule_total"` — a mesma coluna "Agendamentos" do
-- Gerenciador de Anúncios. Nunca vem de `actions`.
--
-- RODAR ANTES de publicar o código: a sincronização passa a gravar
-- `agendamentos`, e sem a coluna a gravação de campanhas/conjuntos/anúncios
-- falha (mesmo incidente de `meta-ads-link-clicks.sql`).
--
-- Aditivo e idempotente. Linhas já gravadas ficam `null` (sem dado, nunca
-- zero) até o dia ser sincronizado de novo (backfill em
-- /settings/meta-connections).
--
-- `custo_por_agendamento` é coluna GERADA pelo banco (investimento ÷
-- agendamentos da própria linha; `null` sem agendamento): nunca gravada pelo
-- código e nunca somada nem tirada média. O custo de um período é sempre
-- soma do investimento ÷ soma dos agendamentos.

alter table campaign_daily_metrics add column if not exists agendamentos integer;
alter table ad_set_daily_metrics add column if not exists agendamentos integer;
alter table ad_creative_daily_metrics add column if not exists agendamentos integer;

alter table campaign_daily_metrics add column if not exists custo_por_agendamento numeric
  generated always as (case when agendamentos > 0 then spend / agendamentos end) stored;
alter table ad_set_daily_metrics add column if not exists custo_por_agendamento numeric
  generated always as (case when agendamentos > 0 then spend / agendamentos end) stored;
alter table ad_creative_daily_metrics add column if not exists custo_por_agendamento numeric
  generated always as (case when agendamentos > 0 then spend / agendamentos end) stored;

comment on column campaign_daily_metrics.agendamentos is
  'Agendamentos atribuídos pela Meta (conversions -> schedule_total). null = dia ainda não sincronizado com este campo, ou fonte sem ele.';
comment on column ad_set_daily_metrics.agendamentos is 'Mesmo significado de campaign_daily_metrics.agendamentos, por conjunto.';
comment on column ad_creative_daily_metrics.agendamentos is 'Mesmo significado de campaign_daily_metrics.agendamentos, por anúncio.';

notify pgrst, 'reload schema';
