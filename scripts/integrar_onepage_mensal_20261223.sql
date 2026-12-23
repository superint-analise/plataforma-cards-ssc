alter table public.ssc_relatorios_html add column if not exists versao text generated always as (
 case when tipo='onepage_superintendencia' then
 case when lower(substring(html from '<div class="edicao"[^>]*>(.*?)</div>')) like '%fechamento%' then 'total'
 when lower(substring(html from '<div class="edicao"[^>]*>(.*?)</div>')) like '%parcial%' then 'parcial' end end
) stored;
create or replace function public.ssc_integrar_onepage_mensal() returns trigger
language plpgsql security invoker set search_path='' as $$
declare p record; item text[]; titulo text; valores jsonb; just text; svg text; regs text[]; metas text[]; reais text[]; fortes text[]; referencia text; reg text; i int; n int:=0; regional_n int:=0; v jsonb; edicao text;
begin
 if new.tipo<>'onepage_superintendencia' or not new.publicado then return new; end if;
 if new.versao is null then raise exception 'Onepage sem apuração explícita no cabeçalho (Parcial/Fechamento).'; end if;
 if tg_op='UPDATE' then
  if old.publicado and old.versao='total' and new.versao='parcial' then raise exception 'Não é permitido substituir fechamento publicado por parcial.'; end if;
 end if;
 for p in select x,ord from regexp_split_to_table(new.html,'<div class="painel([ "])') with ordinality t(x,ord) where ord>1 loop
  titulo:=btrim(substring(p.x from '<span class="chip[^"]*"[^>]*>([^<]+)</span>'));
  if titulo is null or titulo='' then raise exception 'Painel % sem indicador reconhecido.',p.ord; end if;
  svg:=split_part(p.x,'</svg>',1);
  valores:='{}'::jsonb;
  for item in select m from regexp_matches(split_part(svg,'<svg',1),'<small>([^<]+)</small><b[^>]*>([^<]*)</b>','g') m loop
    valores:=valores||jsonb_build_object(btrim(item[1]),btrim(item[2]));
  end loop;
  if valores='{}'::jsonb then raise exception 'Indicador % sem valores reconhecidos.',titulo; end if;
  just:=coalesce(btrim(substring(p.x from '<div class="just"[^>]*>([^<]*)</div>')),'');
  insert into public.ssc_mensal_consolidado(competencia,versao,indicador,ordem,valores,justificativa,fonte,origem_arquivo,atualizado_por,atualizado_em)
   values(new.competencia,new.versao,titulo,p.ord-1,valores,just,'onepage_html','Onepage publicado',auth.uid(),now())
   on conflict(competencia,versao,indicador) do update set ordem=excluded.ordem,valores=excluded.valores,
    justificativa=case when public.ssc_mensal_consolidado.justificativa<>'' then public.ssc_mensal_consolidado.justificativa else excluded.justificativa end,
    origem_arquivo=excluded.origem_arquivo,atualizado_em=excluded.atualizado_em
   where public.ssc_mensal_consolidado.fonte='onepage_html';
  n:=n+1;
  regs:=array(select m[1] from regexp_matches(svg,'<text[^>]*class="reg"[^>]*>([^<]+)</text>','g') m);
  metas:=array(select m[1] from regexp_matches(svg,'<text[^>]*class="rot rot-meta"[^>]*>([^<]*)</text>','g') m);
  reais:=array(select m[1] from regexp_matches(svg,'<text[^>]*class="rot"[^>]*>([^<]*)</text>','g') m);
  fortes:=array(select m[1] from regexp_matches(svg,'<text[^>]*class="rot rot-forte[^"]*"[^>]*>([^<]*)</text>','g') m);
  referencia:=substring(svg from '<text[^>]*class="rot-dir"[^>]*>([^<]*)</text>');
  if cardinality(regs)<>5 or not ((cardinality(metas)=5 and cardinality(reais)=5) or (cardinality(fortes)=5 and referencia is not null)) then
   raise exception 'Indicador %: gráfico regional fora do formato reconhecido. Nenhum dado publicado.',titulo;
  end if;
  if (select count(distinct a) from unnest(regs) a)<>5 then raise exception 'Regiões duplicadas em %.',titulo; end if;
  for i in 1..5 loop
   reg:=case regs[i] when 'C. Sul' then 'Centro Sul' when 'Centro Sul' then 'Centro Sul' when 'Baixada' then 'Baixada' when 'Leste' then 'Leste' when 'Oeste' then 'Oeste' when 'Vale' then 'Vale' else null end;
   if reg is null then raise exception 'Região não reconhecida em %: %',titulo,regs[i]; end if;
   if cardinality(metas)=5 and cardinality(reais)=5 then
    v:=jsonb_build_object('Plan.',metas[i],'Real',reais[i]);
   else
    v:=jsonb_build_object('Plan.',referencia,'Real',fortes[i],'referencial',true,'Unidade','%');
   end if;
   if coalesce(v->>'Plan.','')='' or coalesce(v->>'Real','')='' then raise exception 'Valor regional vazio em % / %',titulo,reg; end if;
   insert into public.ssc_mensal_regional(competencia,versao,regiao,indicador,ordem,valores,fonte,atualizado_por,atualizado_em)
    values(new.competencia,new.versao,reg,titulo,p.ord-1,v,'onepage_regional',auth.uid(),now())
    on conflict(competencia,versao,regiao,indicador) do update set ordem=excluded.ordem,valores=excluded.valores,atualizado_em=excluded.atualizado_em
    where public.ssc_mensal_regional.fonte='onepage_regional';
   regional_n:=regional_n+1;
  end loop;
 end loop;
 if n=0 or regional_n<>n*5 then raise exception 'Onepage sem painéis completos reconhecidos.'; end if;
 return new;
end; $$;
revoke execute on function public.ssc_integrar_onepage_mensal() from public,anon,authenticated;
drop trigger if exists ssc_integrar_onepage_mensal_trigger on public.ssc_relatorios_html;
create trigger ssc_integrar_onepage_mensal_trigger after insert or update of html,publicado on public.ssc_relatorios_html
for each row execute function public.ssc_integrar_onepage_mensal();
