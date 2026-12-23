alter table public.ssc_relatorios_html add column if not exists versao text generated always as (
 case when tipo='onepage_superintendencia' then
 case when lower(substring(html from '<div class="edicao"[^>]*>(.*?)</div>')) like '%fechamento%' then 'total'
 when lower(substring(html from '<div class="edicao"[^>]*>(.*?)</div>')) like '%parcial%' then 'parcial' end end
) stored;
-- Indicadores ou regionais sem dados geram avisos, sem bloquear publicação parcial.
CREATE OR REPLACE FUNCTION public.ssc_integrar_onepage_mensal()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare p record; item text[]; titulo text; valores jsonb; just text; svg text; segs text[]; nome text; meta text; realiz text; forte text; referencia text; reg text; i int; n int:=0; com_dado int:=0; mapa jsonb; v jsonb;
begin
 if new.tipo<>'onepage_superintendencia' or not new.publicado then return new; end if;
 if new.versao is null then raise exception 'Onepage sem apuração explícita no cabeçalho (Parcial/Fechamento).'; end if;
 if tg_op='UPDATE' then
  if old.publicado and old.versao='total' and new.versao='parcial' then raise exception 'Não é permitido substituir fechamento publicado por parcial.'; end if;
 end if;
 for p in select x,ord from regexp_split_to_table(new.html,'<div class="painel([ "])') with ordinality t(x,ord) where ord>1 loop
  titulo:=btrim(substring(p.x from '<span class="chip[^"]*"[^>]*>([^<]+)</span>'));
  if titulo is null or titulo='' then raise exception 'Painel % sem indicador reconhecido.',p.ord; end if;
  -- corta no fim do painel: sem gráfico, o último painel alcançaria o gráfico do AIS
  svg:=split_part(split_part(p.x,'<div class="slot"',1),'</svg>',1);
  valores:='{}'::jsonb;
  for item in select m from regexp_matches(split_part(svg,'<svg',1),'<small>([^<]+)</small><b[^>]*>([^<]*)</b>','g') m loop
    valores:=valores||jsonb_build_object(btrim(item[1]),btrim(item[2]));
  end loop;
  if valores='{}'::jsonb then raise warning 'Onepage %: indicador % sem valores; publicado em branco.',new.competencia,titulo;
  else com_dado:=com_dado+1; end if;
  just:=coalesce(btrim(substring(p.x from '<div class="just"[^>]*>([^<]*)</div>')),'');
  insert into public.ssc_mensal_consolidado(competencia,versao,indicador,ordem,valores,justificativa,fonte,origem_arquivo,atualizado_por,atualizado_em)
   values(new.competencia,new.versao,titulo,p.ord-1,valores,just,'onepage_html','Onepage publicado',auth.uid(),now())
   on conflict(competencia,versao,indicador) do update set ordem=excluded.ordem,valores=excluded.valores,
    justificativa=case when public.ssc_mensal_consolidado.justificativa<>'' then public.ssc_mensal_consolidado.justificativa else excluded.justificativa end,
    origem_arquivo=excluded.origem_arquivo,atualizado_em=excluded.atualizado_em
   where public.ssc_mensal_consolidado.fonte='onepage_html';
  n:=n+1;
  -- cada trecho do gráfico termina no nome da regional; assim um valor ausente não desloca os das outras
  referencia:=substring(svg from '<text[^>]*class="rot-dir"[^>]*>([^<]*)</text>');
  segs:=regexp_split_to_array(svg,'<text[^>]*class="reg"[^>]*>');
  mapa:='{}'::jsonb;
  for i in 1..cardinality(segs)-1 loop
   nome:=btrim(split_part(segs[i+1],'<',1));
   reg:=case nome when 'C. Sul' then 'Centro Sul' when 'Centro Sul' then 'Centro Sul' when 'Baixada' then 'Baixada' when 'Leste' then 'Leste' when 'Oeste' then 'Oeste' when 'Vale' then 'Vale' else null end;
   if reg is null then raise exception 'Região não reconhecida em %: %',titulo,nome; end if;
   if mapa ? reg then raise exception 'Regiões duplicadas em %.',titulo; end if;
   meta:=nullif(btrim(substring(segs[i] from '<text[^>]*class="rot rot-meta"[^>]*>([^<]*)</text>')),'');
   realiz:=nullif(btrim(substring(segs[i] from '<text[^>]*class="rot"[^>]*>([^<]*)</text>')),'');
   forte:=nullif(btrim(substring(segs[i] from '<text[^>]*class="rot rot-forte[^"]*"[^>]*>([^<]*)</text>')),'');
   if meta is not null or realiz is not null then
    v:=jsonb_strip_nulls(jsonb_build_object('Plan.',meta,'Real',realiz));
   elsif forte is not null then
    v:=jsonb_strip_nulls(jsonb_build_object('Plan.',referencia,'Real',forte,'referencial',true,'Unidade','%'));
   else v:='{}'::jsonb; end if;
   mapa:=mapa||jsonb_build_object(reg,v);
  end loop;
  foreach reg in array array['Baixada','Centro Sul','Leste','Oeste','Vale'] loop
   v:=coalesce(mapa->reg,'{}'::jsonb);
   if not (v ? 'Plan.' and v ? 'Real') then raise warning 'Onepage %: % / % sem valor completo.',new.competencia,titulo,reg; end if;
   insert into public.ssc_mensal_regional(competencia,versao,regiao,indicador,ordem,valores,fonte,atualizado_por,atualizado_em)
    values(new.competencia,new.versao,reg,titulo,p.ord-1,v,'onepage_regional',auth.uid(),now())
    on conflict(competencia,versao,regiao,indicador) do update set ordem=excluded.ordem,valores=excluded.valores,atualizado_em=excluded.atualizado_em
    where public.ssc_mensal_regional.fonte='onepage_regional';
  end loop;
 end loop;
 if n=0 or com_dado=0 then raise exception 'Onepage sem nenhum indicador com valores reconhecidos.'; end if;
 return new;
end; $function$;
revoke execute on function public.ssc_integrar_onepage_mensal() from public,anon,authenticated;
drop trigger if exists ssc_integrar_onepage_mensal_trigger on public.ssc_relatorios_html;
create trigger ssc_integrar_onepage_mensal_trigger after insert or update of html,publicado on public.ssc_relatorios_html
for each row execute function public.ssc_integrar_onepage_mensal();
