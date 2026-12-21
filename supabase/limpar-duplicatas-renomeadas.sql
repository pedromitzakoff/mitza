-- Limpeza única: linhas que ficaram com o NOME ANTIGO depois que uma
-- campanha, conjunto ou anúncio foi renomeado na Meta.
--
-- Para cada grupo da mesma fonte, mesmo dia e mesmo ID da Meta, mantém só a
-- linha regravada por último (nome atual) e apaga as outras. Daqui para a
-- frente, `meta-api-ingest-run.ts` faz isso sozinho a cada sincronização.

delete from campaign_daily_metrics a using campaign_daily_metrics b
where a.campaign_id is not null and b.import_source_id = a.import_source_id and b.date = a.date
  and b.channel = a.channel and b.campaign_id = a.campaign_id and b.id <> a.id
  and (b.updated_at > a.updated_at or (b.updated_at = a.updated_at and b.id > a.id));

delete from ad_set_daily_metrics a using ad_set_daily_metrics b
where a.ad_set_id is not null and b.import_source_id = a.import_source_id and b.date = a.date
  and b.channel = a.channel and b.ad_set_id = a.ad_set_id and b.id <> a.id
  and (b.updated_at > a.updated_at or (b.updated_at = a.updated_at and b.id > a.id));

delete from ad_creative_daily_metrics a using ad_creative_daily_metrics b
where a.ad_id is not null and b.import_source_id = a.import_source_id and b.date = a.date
  and b.ad_id = a.ad_id and b.id <> a.id
  and (b.updated_at > a.updated_at or (b.updated_at = a.updated_at and b.id > a.id));

delete from campaign_placement_daily_metrics a using campaign_placement_daily_metrics b
where a.campaign_id is not null and b.import_source_id = a.import_source_id and b.date = a.date
  and b.channel = a.channel and b.campaign_id = a.campaign_id and b.platform_position = a.platform_position
  and b.id <> a.id
  and (b.updated_at > a.updated_at or (b.updated_at = a.updated_at and b.id > a.id));
