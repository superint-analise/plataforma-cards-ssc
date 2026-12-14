// Consolidação mensal independente do acumulado: fonte Onepage HTML ou base Python.
// Somente leitura/edição autenticadas com RLS. Não gravar nem expor relatórios no GitHub.
import {createMonthlyBreakdown,monthlyResult,monthlyIndicatorKey,monthlyOnepageSuggestions} from './mensal-coordenacoes.js?v=20261214-comite-v6';
export async function preferredMonthlyVersion(db,comp,{regiao=null,consolidado=false,speechScope=null}={}){
 if(!/^20[0-9]{2}-(0[1-9]|1[0-2])$/.test(comp))return 'total';
 const tables=consolidado?['ssc_mensal_consolidado']:['ssc_mensal_regional','ssc_mensal_coordenacao'];
 if(speechScope)tables.push('ssc_speech');
 const exists=async (table,versao)=>{
  let q=db.from(table).select('versao').eq('competencia',comp).eq('versao',versao);
  if(table==='ssc_speech')q=q.eq('escopo',speechScope);
  else if(regiao&&table!=='ssc_mensal_consolidado')q=q.eq('regiao',regiao);
  const {data,error}=await q.limit(1);
  if(error)throw error;
  return !!data?.length;
 };
 for(const versao of ['total','parcial']){
  const checks=await Promise.all(tables.map(t=>exists(t,versao)));
  if(checks.some(Boolean))return versao;
 }
 return 'total';
}
export function buildMonthlyCommittee(comp,versao,regional,coord,justs,prevRegional,prevCoord,resumos,classify){
 const regions=['Baixada','Centro Sul','Leste','Oeste','Vale'];
 const number=v=>v===null||v===undefined||v===''||!Number.isFinite(Number(v))?null:Number(v);
 const key=r=>JSON.stringify([r.regiao,r.coordenacao||'Gerência',r.indicador]);
 const jmap=new Map(justs.filter(r=>r.competencia===comp&&r.versao===versao).map(r=>[key(r),String(r.justificativa||'').trim()]));
 const now=[...regional,...coord].filter(r=>r.competencia===comp&&r.versao===versao),past=[...prevRegional,...prevCoord],old=new Map(past.map(r=>[key(r),r]));
 const nkey=r=>monthlyIndicatorKey(r.indicador);
 const block=r=>{const k=nkey(r);return /^(IRL|LPV|IPV)$/.test(k)?'Segurança':/IQG/.test(k)?'Qualidade':/IPP|PLANO FISICO CORE/.test(k)?'Produtividade':/PLANO FISICO PERDAS|IEN/.test(k)?'Perdas':/CAPEX|OPEX|AIS/.test(k)?'Orçamento':/ATENDIMENTO|RECLAMAC/.test(k)?'Cliente':/ARRECADACAO|CORTE/.test(k)?'Cobrança':/LEITURA|NAO LIDOS|ADERENCIA/.test(k)?'Leitura':'Outros'};
 const val=(r,k)=>r.valores?.[k];
 const planned=r=>val(r,'Plan.')??val(r,'Meta')??val(r,'Planejado')??val(r,'Orçado');
 const actual=r=>val(r,'Real')??val(r,'Realizado');
 const display=(r,x)=>{
  if(x===null||x===undefined||x===''||x==='—')return '—';
  const s=String(x),pct=s.trim().endsWith('%'),n=typeof x==='number'?x:pct?Number(s.trim().slice(0,-1).replaceAll('.','').replace(',','.')):NaN;
  if(!Number.isFinite(n))return s;
  const count=!pct&&/^(LPV|IPV|ERRO DE LEITURA|CORTE NO DISJUNTOR)$/.test(nkey(r)),d=count?0:2;
  return n.toLocaleString('pt-BR',{minimumFractionDigits:d,maximumFractionDigits:d})+(pct?'%':'');
 };
 const numericAdvance=r=>{
  if(!r||classify(r).kind==='neutral')return null;
  if(nkey(r)==='IRL')return number(val(r,'Realizado origem')??actual(r));
  const raw=number(val(r,'Avanco origem'));
  if(raw!==null)return raw;
  const a=String(classify(r).advance||''),n=a.endsWith('%')?number(a.slice(0,-1).replaceAll('.','').replace(',','.')):null;return n===null?null:n/100;
 };
 const info=r=>{
  const status=classify(r),prior=old.get(key(r)),irl=nkey(r)==='IRL',av=numericAdvance(r),before=numericAdvance(prior);
  const lower=irl||/OPEX|PMSO/.test(nkey(r)),limit=irl?.25:/CAPEX/.test(nkey(r))?.9:1;
  const fora=status.kind==='bad',queda=av!==null&&before!==null&&(lower?av>before+1e-9:av<before-1e-9);
  const risco=status.kind==='good'&&queda&&(lower?av>=limit*.95:av<=limit*1.05);
  const justificativa=r.coordenacao?jmap.get(key(r))||'':r.justificativa_origem==='demonstrativa'?'':String(r.justificativa||'').trim();
  return {coordenacao:r.coordenacao||'Gerência',indicador:r.indicador,meta:irl?'≤ 0,25':display(r,planned(r)),realizado:display(r,actual(r)),avanco:irl?display(r,actual(r)):status.advance,avancoNum:av,avancoAnt:before,anterior:prior?(irl?display(prior,actual(prior)):classify(prior).advance):'—',fora,queda,risco,flag:fora||risco,pendente:status.kind==='neutral',justificativa,score:number(val(r,'Score'))};
 };
 const scopeNote=list=>{
  const notes=[...new Set(list.map(r=>number(val(r,'Nota escopo'))).filter(x=>x!==null))];
  return {nota:notes.length===1?notes[0]:null,situacao:list.some(r=>val(r,'Situacao nota')==='PARCIAL')?'PARCIAL':list.some(r=>val(r,'Situacao nota')==='COMPLETA')?'COMPLETA':'',pendencias:[...new Set(list.map(r=>val(r,'Pendencias nota')).filter(Boolean))].join('; ')};
 };
 const out=regions.map(regiao=>{
  const rows=now.filter(r=>r.regiao===regiao),rg=rows.filter(r=>!r.coordenacao),cr=rows.filter(r=>r.coordenacao);
  const note=scopeNote(rg),pastNote=scopeNote(past.filter(r=>r.regiao===regiao&&!r.coordenacao));
  const notasCoords=[...new Set(cr.map(r=>r.coordenacao))].map(c=>({coord:c,...scopeNote(cr.filter(r=>r.coordenacao===c))}));
  const groups=new Map();
  for(const r of rows){const k=nkey(r);if(!groups.has(k))groups.set(k,[]);groups.get(k).push(r);}
  const desvios=[],atencao=[];
  for(const list of groups.values()){
   const gr=list.find(r=>!r.coordenacao),ger=gr?info(gr):null,cs=list.filter(r=>r.coordenacao).map(info).filter(c=>c.flag);
   if(!ger?.flag&&!cs.length)continue;
   const head=ger||cs[0],fora=Boolean(ger?.fora||cs.some(c=>c.fora)),pend=[...(ger?.fora?[ger]:[]),...cs.filter(c=>c.fora)].filter(x=>!x.justificativa).length;
   const item={regiao,indicador:gr?.indicador||list[0].indicador,bloco:block(gr||list[0]),nivel:ger?'Gerência':'Coordenação',meta:head.meta,realizado:head.realizado,avanco:head.avanco,avancoNum:head.avancoNum,avancoAnt:head.avancoAnt,anterior:head.anterior,fora,queda:head.queda,gerenciaNaMeta:Boolean(ger&&!ger.fora&&!ger.pendente&&cs.some(c=>c.fora)),gerFora:ger?.fora??fora,justificativa:ger?.justificativa||'',justGeral:'',coords:cs,pendentes:pend,justificado:pend===0};
   (fora?desvios:atencao).push(item);
  }
  return {regiao,...note,notaAnt:pastNote.nota,notasCoords,indicadores:rows.map(info),desvios,atencao,pendentesDados:rows.filter(r=>classify(r).kind==='neutral').length};
 }).filter(r=>r.indicadores.length);
 const source=new Map();
 for(const r of [...now,...justs]){const k=nkey(r);source.set(k,Math.max(source.get(k)||0,Date.parse(r.atualizado_em)||0));}
 const summaries=resumos.filter(r=>r.regiao==='Superintendência'&&r.origem==='analise_assistente'&&r.texto&&source.has(nkey(r))&&Date.parse(r.atualizado_em)>=(source.get(nkey(r))||0)).map(r=>({nome:r.indicador,pts:null,status:'neutral',justificativa:r.texto}));
 return {competencia:comp,versao,referencia:'mensal',semDados:!now.length,semAnterior:!past.length,regionais:out,summaries};
}
export function monthlySpeechPreview(comp,versao,scope,regional,coord,justs,classify){
 const groups=new Map(),all=[...regional,...coord];
 for(const r of all){const k=monthlyIndicatorKey(r.indicador);if(!groups.has(k))groups.set(k,[]);groups.get(k).push(r);}
 const latest=Math.max(0,...[...all,...justs].map(x=>Date.parse(x.atualizado_em)||0));
 const suggested=monthlyOnepageSuggestions(regional,coord,justs,classify);
 const texts=[];
 for(const [k,list] of groups){
  const gr=list.filter(r=>!r.coordenacao),children=list.filter(r=>r.coordenacao);
  const good=gr.filter(r=>classify(r).kind==='good'),bad=gr.filter(r=>classify(r).kind==='bad'),pending=gr.filter(r=>classify(r).kind==='neutral');
  const names=rs=>[...new Set(rs.map(r=>r.regiao))].join(', ');
  const sentences=[];
  if(good.length)sentences.push('A meta foi atingida '+(scope==='Superintendência'?'em '+names(good):'na gerência')+'.');
  if(bad.length)sentences.push('O resultado ficou fora da meta '+(scope==='Superintendência'?'em '+names(bad):'na gerência')+'.');
  if(pending.length)sentences.push('Há resultados indisponíveis '+(scope==='Superintendência'?'em '+names(pending):'na gerência')+'.');
  if(!gr.length&&children.length)sentences.push('O indicador possui resultados por coordenação, sem valor regional consolidado.');
  const comment=suggested.get(k);
  if(comment)sentences.push(comment);
  else if(children.some(r=>classify(r).kind==='bad'))sentences.push('Há desvios nas coordenações; as justificativas precisam ser verificadas no Analítico Mensal.');
  if(sentences.length)texts.push({indicador:(gr[0]||list[0]).indicador,discurso:sentences.join(' '),origem:'consolidacao_automatica',revisado:false,atualizado_em:new Date(latest).toISOString(),ordem:texts.length+1});
 }
 const regionalBad=regional.filter(r=>classify(r).kind==='bad'),regionalGood=regional.filter(r=>classify(r).kind==='good'),pending=all.filter(r=>classify(r).kind==='neutral');
 const executive=all.length?['A apuração '+versao+' de '+comp.slice(5)+'/'+comp.slice(0,4)+' apresenta '+regionalGood.length+' resultados regionais dentro da meta e '+regionalBad.length+' fora da meta. '+(pending.length?pending.length+' resultados de gerências e coordenações ainda estão sem classificação ou pendentes.':''),...texts.filter(x=>suggested.has(monthlyIndicatorKey(x.indicador))).map(x=>x.indicador+'. '+x.discurso)].join('\n\n'):'';
 return {latest,texts,executive};
}
export function mountMonthlyConsolidation({db,perfil}){
 const permitted=perfil?.aprovado&&(window.__SSC_DEMO_ACCESS===true||['criador','superint'].includes(perfil?.perfil));
 const table='ssc_mensal_consolidado',repo='ssc_relatorios_html';
 const regionalTable='ssc_mensal_regional',allRegions=['Baixada','Centro Sul','Leste','Oeste','Vale'];
 const regionalScopes=perfil?.aprovado?(['criador','superint'].includes(perfil.perfil)?allRegions:allRegions.filter(x=>x===perfil.regiao)):[];
 const canEditRegional=reg=>perfil?.aprovado&&(['criador','superint'].includes(perfil.perfil)||(perfil.perfil==='gerente'&&perfil.regiao===reg));
 const state={regiao:regionalScopes[0]||'',comp:'2026-11',versao:'total',rows:[],source:'',stored:false,loading:false,error:'',uploaded:null,generation:0};
 const esc=v=>String(v??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');
 const norm=v=>String(v||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/[^A-Z0-9]+/g,' ').trim();
 const labels={parcial:'Parcial',total:'Total'};
 const monthOptions=Array.from({length:12},(_,i)=>'2026-'+String(i+1).padStart(2,'0'));
 const monthLabel=s=>{const [y,m]=s.split('-').map(Number);const t=new Date(y,m-1,1).toLocaleDateString('pt-BR',{month:'long',year:'numeric'}).replace(' de ','/');return t.charAt(0).toUpperCase()+t.slice(1)};
 const numericString=v=>String(v||'').trim();
 const parseHTML=(html)=>{
  const documentHTML=new DOMParser().parseFromString(html,'text/html');
  const panels=[...documentHTML.querySelectorAll('.painel')];
  const out=panels.map((panel,i)=>{
   const header=panel.querySelector('.painel-cab');
   const title=header?.querySelector('.chip')?.textContent?.trim();
   if(!title)return null;
   const valores={};
   for(const item of header.querySelectorAll('.numeros > div')){
    const key=item.querySelector('small')?.textContent?.trim();
    const val=item.querySelector('b')?.textContent?.trim();
    if(key&&val)valores[key]=val;
   }
   const just=panel.querySelector('.just')?.textContent?.trim()||'';
   const bloco=panel.closest('.sec')?.querySelector('.sec-cab h3')?.textContent?.trim()||'';
   return {indicador:title,ordem:i+1,valores,justificativa:just,fonte:'onepage_html',bloco};
  }).filter(Boolean);
  return out;
 };
 async function load(){
  const generation=++state.generation;
  state.loading=true;state.error='';state.rows=[];state.stored=false;state.source='';
  if(!permitted){state.error='O relatório mensal do Onepage é restrito ao perfil Criador e Superintendência.';state.loading=false;return}
  const {data,error}=await db.from(table).select('competencia,versao,indicador,ordem,valores,justificativa,fonte,origem_arquivo,atualizado_em')
   .eq('competencia',state.comp).eq('versao',state.versao).order('ordem');
  if(generation!==state.generation)return;
  if(error){state.error='Falha ao consultar dados mensais: '+error.message;state.loading=false;return}
  if(data?.length){state.rows=data;state.stored=true;state.source=data[0].fonte;state.loading=false;return}
  // Somente Parcial pode ser exibido diretamente do HTML publicado.
  // Total jamais herda dados parciais ou acumulados por aproximação.
  if(state.versao==='parcial'){
   const r=await db.from(repo).select('html').eq('tipo','onepage_superintendencia').eq('competencia',state.comp).eq('publicado',true).maybeSingle();
   if(generation!==state.generation)return;
   if(r.error){state.error='Falha ao ler o Onepage: '+r.error.message;}
   else if(r.data?.html){state.rows=parseHTML(r.data.html);state.source='onepage_html';}
  }
  state.loading=false;
 }
 const actionPanel=()=>{
  const options=monthOptions.map(c=>'<option value="'+c+'"'+(state.comp===c?' selected':'')+'>'+esc(monthLabel(c))+'</option>').join('');
  return '<div class="ssc-mon-controls"><div class="ssc-mon-filters"><label>Competência<select data-mon-comp>'+options+'</select></label>'+
   '<label>Apuração<select data-mon-versao><option value="parcial"'+(state.versao==='parcial'?' selected':'')+'>Parcial</option><option value="total"'+(state.versao==='total'?' selected':'')+'>Total</option></select></label></div>'+
   '<div class="ssc-mon-actions"><label class="ssc-mon-import"><span>Importar HTML do Onepage</span><input type="file" data-mon-file accept=".html,text/html"></label>'+
   '<button class="ssc-mon-primary" type="button" data-mon-consolidate="onepage">Consolidar · Onepage → Analítico</button>'+
   '<button class="ssc-mon-secondary" type="button" data-mon-consolidate="analitico">Consolidar · Analítico → Onepage</button></div></div>';
 };
 // ---- Tabela mensal no mesmo padrão visual da visão Acumulado (Blocos, Indicador, valores, situação, justificativa) ----
 const BLOCOS=[[/^(LPV|IPV|IRL)\b/,'Segurança'],[/IQG|IPP/,'Qualidade'],[/ERRO DE LEITURA|NAO LIDOS|ADERENCIA|DISJUNTOR/,'Leitura'],
  [/CAPEX|OPEX|PMSO/,'Orçamento'],[/ATENDIMENTO|RECLAMA/,'Cliente'],[/PLANO FISICO|IEN|ARRECADACAO/,'Plano Operacional'],[/AIS|UNITIZ/,'Encerramento de projetos']];
 const blocoOf=r=>{if(r.bloco)return r.bloco==='LPV e IPV'?'Segurança':r.bloco;const n=norm(r.indicador);return (BLOCOS.find(([re])=>re.test(n))||[0,'Outros'])[1]};
 const valueOf=(v,...keys)=>{for(const k of keys){const x=v?.[k];if(x!==null&&x!==undefined&&x!=='')return x;}return '—';};
 const planned=v=>valueOf(v,'Plan.','Meta','Orçado','Planejado');
 const realized=v=>valueOf(v,'Real','Realizado');
 const number=v=>{
  if(typeof v==='number')return Number.isFinite(v)?v:null;
  const t=String(v??'').trim().replace(/^R\$\s*/i,'').replace(/\s*(?:%|GWh|MM|milhões|mi)\s*$/i,'').trim().replace(/\u2212/g,'-');
  if(!/^-?(?:\d{1,3}(?:\.\d{3})+|\d+)(?:,\d+)?$/.test(t))return null;
  const x=Number(t.replaceAll('.','').replace(',','.'));return Number.isFinite(x)?x:null;
 };
 const sit=r=>{
  const v=r.valores||{},p=number(planned(v)),a=number(realized(v)),name=norm(r.indicador);
  const lower=/OPEX|PMSO|ERRO DE LEITURA|NAO LIDOS|PERDAS NAO TECNICAS|FORA PRAZO|RECLAMAC|\bIRL\b/.test(name);
  const threshold=(/CAPEX/.test(name)&&!v.referencial)?0.9:1;
  if(p===null||a===null||p<0)return {kind:'neutral',label:'Sem classificação',advance:'—',rule:'Planejado ou realizado indisponível'};
  const good=lower?a<=p+1e-9:a>=p*threshold-1e-9;
  return {kind:good?'good':'bad',label:good?'Dentro da meta':'Fora da meta',advance:lower&&p>0&&a===0?'∞%':(lower?a>0:p>0)?((lower?p/a:a/p)*100).toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2})+'%':'—',rule:lower?'Menor ou igual ao planejado':threshold===.9?'Maior ou igual a 90% do planejado':'Maior ou igual ao planejado'};
 };
 const just=r=>{const t=String(r.justificativa||'').trim();const origin=r.justificativa_origem==='demonstrativa'?'<span class="ssc-demo-just">Fictícia · demonstração</span>':r.justificativa_origem==='onepage_nominal'?'<span class="ssc-just-origin">Onepage · causa nominal</span>':r.justificativa_origem==='validada'?'<span class="ssc-just-origin">Validada</span>':'';if(sit(r).kind==='good'&&!t)return '<span class="ssc-mon-nojust">Meta atingida</span>';const short=t.length>165?t.slice(0,165).replace(/\s+\S*$/,'')+'…':t;return origin+'<div class="ssc-mon-just-preview">'+esc(short||'Sem justificativa registrada')+'</div><button type="button" class="ssc-mon-open" data-mon-detail="'+esc(r.indicador)+'">'+(t?'Ver detalhes':'Adicionar justificativa')+'</button>'};
 const tableHTML=rows=>{
  const list=rows.map(r=>({...r,__b:blocoOf(r)}));
  // agrupa blocos contíguos (ordem do Onepage)
  const body=list.map((r,i)=>{
   let cell='';
   if(i===0||list[i-1].__b!==r.__b){let n=1;while(list[i+n]&&list[i+n].__b===r.__b)n++;cell='<td class="block-label" rowspan="'+n+'">'+esc(r.__b.toUpperCase())+'</td>'}
   const v=r.valores||{},st=sit(r);
   return '<tr>'+cell+'<td class="indicator-name"><button type="button" class="ssc-mon-ind-link" data-mon-detail="'+esc(r.indicador)+'">'+esc(r.indicador)+'</button></td><td class="planned-cell">'+esc(planned(v))+'</td>'+
    '<td>'+esc(realized(v))+(v['Realizado R$ MM']!=null?'<small class="ssc-mon-money">R$ '+esc(v['Realizado R$ MM'])+' mi</small>':'')+'</td><td><span class="advance-badge '+(st.kind==='bad'?'advance-bad':st.kind==='good'?'advance-ok':'')+'">'+esc(st.advance)+'</span></td>'+
    '<td><span class="ssc-mon-sit '+st.kind+'">'+esc(st.label)+'</span></td><td class="ssc-mon-just-td">'+just(r)+'</td></tr>';
  }).join('');
  const ok=list.filter(r=>sit(r).kind==='good').length,bad=list.filter(r=>sit(r).kind==='bad').length;
  return '<section class="card all-tables-card ssc-mon-card"><div class="v41-thead"><span class="v41-ic"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 20h18M6 20V9l6-5 6 5v11M9 12h6M9 16h6"/></svg></span>'+
   '<div class="v41-thead-t"><strong>'+esc(state.regiao||'Regional')+' · Mensal</strong><small>'+esc(monthLabel(state.comp))+' · '+esc(labels[state.versao])+' · '+list.length+' indicadores</small></div>'+
   '<div class="v41-thead-r"><span class="v41-pill ok">'+ok+' dentro da meta</span>'+(bad?'<span class="v41-pill bad">'+bad+' fora da meta</span>':'')+'</div></div>'+
   '<div class="data-table-block"><div class="table-wrap"><table class="ssc-mon-grid"><thead><tr><th>Blocos</th><th>Indicador</th><th>Planejado</th><th>Realizado</th><th>Avanço</th><th>Situação</th><th>Justificativa</th></tr></thead><tbody>'+body+'</tbody></table></div></div></section>';
 };
 const render=async(root)=>{
  if(typeof root==='string')root=document.querySelector(root);
  if(!root)return;
  if(!state.loading){root.innerHTML='<div class="ssc-mon-wrap"><div class="ssc-mon-loading">Consultando dados mensais protegidos…</div></div>';await load();}
  const badge=state.stored?'<span class="ssc-mon-source ok">Consolidado · '+esc(state.source==='python'?'base Python':'Onepage')+'</span>':state.rows.length?'<span class="ssc-mon-source warn">Prévia do HTML · ainda não consolidada</span>':'<span class="ssc-mon-source">Sem publicação</span>';
  root.innerHTML='<div class="ssc-mon-wrap"><div class="ssc-mon-bar"><div class="ssc-mon-title"><span>SUPERINTENDÊNCIA · ANALÍTICO MENSAL</span><h2>'+esc(monthLabel(state.comp))+' · '+esc(labels[state.versao])+'</h2><p>Valores próprios do período. Avanço = Realizado ÷ Planejado (maior é melhor) ou Planejado ÷ Realizado (menor é melhor), × 100. Verde dentro da meta; laranja fora da meta. '+badge+'</p></div>'+
   actionPanel()+'</div>'+(state.error?'<div class="ssc-mon-message" role="status">'+esc(state.error)+'</div>':'<div class="ssc-mon-message" role="status"></div>')+
   (state.rows.length?tableHTML(state.rows)+'<p class="ssc-mon-foot">'+(state.stored?'Registros consolidados de '+esc(monthLabel(state.comp))+' ('+esc(labels[state.versao])+').':'Leitura do HTML original. Confirme pelo botão Consolidar mês.')+'</p>'
    :'<div class="card ssc-mon-empty">Nenhum registro de '+esc(monthLabel(state.comp))+' na apuração '+esc(labels[state.versao])+'. Importe o HTML ou envie a base pelo Python. A apuração Total não é preenchida com dados parciais.</div>')+'</div>';
  if(root.dataset.monBind)return;
  root.dataset.monBind='yes';
  root.addEventListener('change',async event=>{
   if(event.target.matches('[data-mon-comp]')){state.comp=event.target.value;state.uploaded=null;state.loading=false;await render(root);return;}
   if(event.target.matches('[data-mon-versao]')){state.versao=event.target.value;state.uploaded=null;state.loading=false;await render(root);return;}
   if(event.target.matches('[data-mon-file]')){
    const file=event.target.files?.[0];if(!file)return;
    const raw=await file.text(),rows=parseHTML(raw);
    if(!rows.length){state.error='O arquivo não contém painéis reconhecíveis do Onepage. Nada foi importado.';state.rows=[];renderView(root);return;}
    state.rows=rows;state.uploaded={name:file.name,rows};state.stored=false;state.source='onepage_html';state.error='Prévia carregada de '+file.name+'. Confirme o período e clique em Consolidar mês.';
    renderView(root);
   }
  });
  root.addEventListener('click',async event=>{
   const detail=event.target.closest('[data-mon-detail]');if(detail){openDetail(detail.dataset.monDetail,root);return;}
   const btn=event.target.closest('[data-mon-consolidate]');
   if(!btn)return;
   await consolidate(btn.dataset.monConsolidate,root);
  });
 };

 function openDetail(indicator,root,editDirect=false){
  if(!regionalScopes.includes(state.regiao))return;const row=state.rows.find(r=>r.indicador===indicator);if(!row)return;
  const comp=state.comp,versao=state.versao,regiao=state.regiao,original=String(row.justificativa||''),st=sit(row),v=row.valores||{};
  const dialog=document.createElement('dialog');dialog.className='ssc-mon-detail-dialog';
  const metric=(l,x,k='')=>'<div class="ssc-mon-detail-kpi '+k+'"><small>'+esc(l)+'</small><strong>'+esc(x)+'</strong></div>';
  dialog.innerHTML='<div class="ssc-mon-detail-head"><div><small>ANALÍTICO MENSAL · '+esc(regiao)+' · '+esc(monthLabel(comp))+' · '+esc(labels[versao])+'</small><h2>'+esc(indicator)+'</h2><p>'+esc(blocoOf(row))+'</p></div><button type="button" data-close aria-label="Fechar detalhes">✕</button></div>'+
   '<div class="ssc-mon-detail-body"><div class="ssc-mon-detail-grid">'+metric('Planejado',planned(v))+metric('Realizado',realized(v))+metric('Avanço',st.advance,st.kind)+metric('Situação',st.label,st.kind)+'</div><p class="ssc-mon-detail-rule">Regra: '+esc(st.rule)+'</p>'+
   '<section class="ssc-mon-detail-comment"><h3>Justificativa completa'+(row.justificativa_origem==='demonstrativa'?' · FICTÍCIA / DEMONSTRAÇÃO':row.justificativa_origem==='onepage_nominal'?' · Onepage nominal':'')+'</h3><div data-comment>'+esc(original||'Sem justificativa registrada.')+'</div><textarea data-editor rows="8" maxlength="12000" hidden aria-label="Editar justificativa">'+esc(original)+'</textarea></section><p data-message role="status"></p></div>'+
   '<div class="ssc-mon-detail-foot"><button type="button" data-close>Fechar</button><button type="button" data-edit>'+ (original.trim()?'Editar justificativa':'Adicionar justificativa')+'</button><button type="button" data-save hidden>Salvar justificativa</button></div>';
  document.body.appendChild(dialog);dialog.addEventListener('close',()=>dialog.remove(),{once:true});
  const btn=dialog.querySelector('[data-save]'),editor=dialog.querySelector('[data-editor]'),edit=dialog.querySelector('[data-edit]'),comment=dialog.querySelector('[data-comment]'),msg=dialog.querySelector('[data-message]');
  dialog.querySelectorAll('[data-close]').forEach(b=>b.onclick=()=>dialog.close());
  edit.hidden=!canEditRegional(regiao);edit.onclick=()=>{if(!canEditRegional(regiao))return;if(!state.stored){msg.textContent='Consolide primeiro esta apuração no Analítico para editar.';return;}comment.hidden=true;editor.hidden=false;edit.hidden=true;btn.hidden=false;editor.focus();};
  btn.onclick=async()=>{const text=editor.value.trim();if(text===original){dialog.close();return;}btn.disabled=true;dialog.querySelectorAll('[data-close]').forEach(b=>b.disabled=true);msg.textContent='Salvando…';
   try{const origin=text?(row.justificativa_origem==='demonstrativa'?(confirm('Esta nova justificativa é REAL e foi validada pela gestão? Cancelar mantém o rótulo de demonstração.')?'validada':'demonstrativa'):'validada'):'sem_justificativa';const {data,error}=await db.from(regionalTable).update({justificativa:text,justificativa_origem:origin,atualizado_por:perfil.usuario_id,atualizado_em:new Date().toISOString()}).eq('competencia',comp).eq('versao',versao).eq('regiao',regiao).eq('indicador',indicator).eq('justificativa',original).select('indicador').maybeSingle();if(error)throw error;if(!data)throw Error('Registro alterado. Feche e atualize a página antes de editar.');dialog.close();if(state.comp===comp&&state.versao===versao&&state.regiao===regiao){await renderRegional(root);const m=root.querySelector('.ssc-mon-message');if(m)m.textContent='Justificativa salva. Valores preservados.';}}
   catch(e){btn.disabled=false;dialog.querySelectorAll('[data-close]').forEach(b=>b.disabled=false);msg.textContent='Falha ao salvar: '+e.message;}
  };dialog.addEventListener('cancel',e=>{if(btn.disabled)e.preventDefault()});dialog.showModal();if(editDirect&&canEditRegional(regiao))edit.click();
 }
 async function readPublishedOnepage(){
  const comp=state.comp;const r=await db.from(repo).select('html').eq('tipo','onepage_superintendencia').eq('competencia',comp).eq('publicado',true).maybeSingle();
  if(r.error)throw r.error;if(!r.data?.html)throw Error('Onepage não publicado para a competência selecionada.');
  const doc=new DOMParser().parseFromString(r.data.html,'text/html');
  const saved=await db.from('ssc_onepage_justificativas').select('chave,texto').eq('competencia',comp);
  if(saved.error)throw saved.error;const map=new Map((saved.data||[]).map(x=>[x.chave,x.texto]));
  [...doc.querySelectorAll('.just')].forEach((el,index)=>{const panel=el.closest('.painel,.reg-card,.sec')||el.parentElement;const title=panel?.querySelector('.painel-cab .chip,.sec-cab h3,.reg-head h3')?.textContent?.trim()||'Comentário '+(index+1);const slot=panel?.querySelector('[data-slot]')?.getAttribute('data-slot');const key=(slot||title).trim().slice(0,150)+'__'+index;if(map.has(key))el.textContent=map.get(key);});
  if(state.comp!==comp)throw Error('Competência alterada durante a consulta.');return parseHTML(doc.documentElement.outerHTML);
 }
 function renderView(root){state.loading=true;render(root).finally(()=>{state.loading=false;});}
 async function save(rows,source,root){
  if(!rows.length)throw Error('Não há indicadores mensais para consolidar.');
  const payload=rows.map((r,i)=>({competencia:state.comp,versao:state.versao,
   indicador:r.indicador,ordem:r.ordem||i+1,valores:r.valores||{},justificativa:r.justificativa||'',
   fonte:source,origem_arquivo:state.uploaded?.name||(source==='onepage_html'?'Onepage de '+state.comp:'Base do Analítico'),
   atualizado_por:perfil.usuario_id,atualizado_em:new Date().toISOString()}));
  // Substituição integral em uma transação no PostgreSQL: elimina registros obsoletos
  // da MESMA competência e apuração, sem afetar outros meses ou o acumulado.
  const {data:count,error}=await db.rpc('ssc_substituir_mensal',{
   p_competencia:state.comp,p_versao:state.versao,p_registros:payload
  });
  if(error)throw Error(error.message);
  if(count!==payload.length)throw Error('Quantidade gravada diferente da origem. Confira a consolidação.');
  state.rows=payload;state.stored=true;state.source=source;
  if(root)renderView(root);
  return payload.length;
 }
 async function consolidate(direction,root){
  if(!permitted)return;
  let rows=state.rows;
  if(direction==='onepage'&&state.versao==='total'&&!state.uploaded){
   state.error='O Onepage de novembro publicado corresponde à apuração PARCIAL. Não pode ser salvo como TOTAL. Importe um HTML do fechamento ou a base total pelo Python.';renderView(root);return;
  }
  if(direction==='onepage'&&!state.uploaded){try{rows=await readPublishedOnepage();}catch(e){state.error='Falha ao ler Onepage: '+e.message;renderView(root);return;}}
  if(!rows.length){state.error='Nenhum indicador disponível para consolidar.';renderView(root);return;}
  if(direction==='analitico'&&!state.stored){
   state.error='Para aplicar Analítico → Onepage, salve primeiro os registros desta versão no Supabase (via Python ou importação HTML).';renderView(root);return;
  }
  if(!confirm('Confirmar substituição de '+state.comp+' · '+labels[state.versao]+' ('+(direction==='onepage'?'Onepage → Analítico':'Analítico → Onepage')+')? Os valores e justificativas anteriores dessa apuração serão substituídos. Outros meses e o Acumulado NÃO serão modificados.'))return;
  try{
   if(direction==='onepage'){
    await save(rows,'onepage_html',root);
    state.error='Registros consolidados no Analítico Mensal: '+rows.length+' indicadores.';
   }else{
    const frame=document.querySelector('#sscOpBox iframe');
    const doc=frame?.contentDocument;
    if(doc){
     const result=await applyToOnepage(doc,state.comp,state.versao);
     if(result.count){
      // Evitar reaplicar justificativas antigas depois da substituição.
      
      state.error=result.count+' indicadores atualizados no Onepage exibido. Atenção: gráficos SVG do HTML original NÃO são recalculados. Para publicar gráficos coerentes, gere novamente o HTML pelo Python.';
     }else state.error='Nenhum painel correspondente no Onepage aberto. Confira se é a competência correta.';
    }else{
     state.error='Consolidação registrada no Supabase. Ao abrir o Onepage desta competência, os valores disponíveis serão projetados na página. Gráficos SVG exigem regeneração do HTML pelo Python.';
    }
   }
   renderView(root);
  }catch(e){state.error='Erro na consolidação: '+e.message;renderView(root);}
 }
 async function getSpeechPreview(comp,versao,scope){
  if(!perfil?.aprovado||(!permitted&&!regionalScopes.includes(scope)))throw Error('Acesso restrito ao resumo.');
  if(!/^20[0-9]{2}-(0[1-9]|1[0-2])$/.test(comp)||!['parcial','total'].includes(versao))throw Error('Apuração inválida.');
  const rows=t=>{let q=db.from(t).select('*').eq('competencia',comp).eq('versao',versao);if(scope!=='Superintendência')q=q.eq('regiao',scope);return q.limit(1000);};
  const result=await Promise.all([rows(regionalTable),rows('ssc_mensal_coordenacao'),rows('ssc_mensal_justificativas')]);
  for(const r of result)if(r.error)throw r.error;
  return monthlySpeechPreview(comp,versao,scope,...result.map(r=>r.data||[]),r=>monthlyResult(r,sit,norm));
 }
 async function getCommittee(comp,versao){
  if(!permitted)throw Error('Acesso restrito ao Comitê.');
  if(!/^20[0-9]{2}-(0[1-9]|1[0-2])$/.test(comp)||!['parcial','total'].includes(versao))throw Error('Apuração inválida.');
  const [y,m]=comp.split('-').map(Number),prev=m===1?(y-1)+'-12':y+'-'+String(m-1).padStart(2,'0');
  const rows=(table,month)=>db.from(table).select('*').eq('competencia',month).eq('versao',versao).limit(1000);
  const results=await Promise.all([rows(regionalTable,comp),rows('ssc_mensal_coordenacao',comp),rows('ssc_mensal_justificativas',comp),rows(regionalTable,prev),rows('ssc_mensal_coordenacao',prev),db.from('ssc_resumos_gerenciais').select('regiao,indicador,texto,origem,atualizado_em').eq('competencia',comp).eq('versao',versao).eq('regiao','Superintendência').eq('coordenacao','')]);
  for(const r of results)if(r.error)throw r.error;
  return buildMonthlyCommittee(comp,versao,...results.map(r=>r.data||[]),r=>monthlyResult(r,sit,norm));
 }
 async function getOnepageSuggestions(comp,versao){
  if(!permitted)throw Error('Acesso restrito ao Onepage.');
  if(!/^20[0-9]{2}-(0[1-9]|1[0-2])$/.test(comp)||!['parcial','total'].includes(versao))throw Error('Competência ou apuração inválida.');
  const scope=q=>q.eq('competencia',comp).eq('versao',versao);
  const [regional,coord,just,resumos]=await Promise.all([
   scope(db.from(regionalTable).select('competencia,versao,regiao,indicador,valores,justificativa,justificativa_origem,fonte,atualizado_em')),
   scope(db.from('ssc_mensal_coordenacao').select('competencia,versao,regiao,coordenacao,indicador,valores,fonte,atualizado_em')),
   scope(db.from('ssc_mensal_justificativas').select('competencia,versao,regiao,coordenacao,indicador,justificativa,atualizado_em')),
   scope(db.from('ssc_resumos_gerenciais').select('regiao,indicador,texto,origem,atualizado_em').eq('coordenacao','').eq('regiao','Superintendência'))
  ]);
  for(const r of [regional,coord,just,resumos])if(r.error)throw r.error;
  const suggestions=monthlyOnepageSuggestions(regional.data||[],coord.data||[],just.data||[],r=>monthlyResult(r,sit,norm));
  for(const row of resumos.data||[]){const k=monthlyIndicatorKey(row.indicador);const source=[...(regional.data||[]),...(coord.data||[]),...(just.data||[])].filter(r=>monthlyIndicatorKey(r.indicador)===k);const latest=Math.max(0,...source.map(r=>Date.parse(r.atualizado_em)||0));if(source.length&&row.origem==='analise_assistente'&&row.texto&&Date.parse(row.atualizado_em)>=latest)suggestions.set(k,row.texto);}
  return suggestions;
 }
 async function applyToOnepage(doc,comp,versao){
  const {data,error}=await db.from(table).select('indicador,valores,justificativa,fonte').eq('competencia',comp).eq('versao',versao);
  if(error||!data?.length)return {count:0,error:error?.message||''};
  const lookup=new Map(data.map(r=>[norm(r.indicador),r]));
  let changed=0;
  for(const panel of doc.querySelectorAll('.painel')){
   const title=panel.querySelector('.painel-cab .chip')?.textContent?.trim();
   const row=lookup.get(norm(title));if(!row)continue;
   const values=row.valores||{};
   // Substituir, não acumular: apagar campos que não existem mais na nova origem.
   for(const item of panel.querySelectorAll('.numeros > div')){
    const key=item.querySelector('small')?.textContent?.trim(),b=item.querySelector('b');
    if(key&&b)b.textContent=Object.hasOwn(values,key)?String(values[key]??''):'—';
   }
   // Comentários mensais são aplicados separadamente, sem sobrescrever revisões.
   changed++;
  }
  // Preservar painéis sem correspondência na base.
  return {count:changed};
 }
 function addOnepageButton(){
  const pdf=document.getElementById('sscOpPdf');
  if(!pdf||document.getElementById('sscOpConsolidar'))return;
  const group=document.createElement('span');group.className='ssc-mon-op-actions';
  group.innerHTML='<select id="sscOpConsolidarVersao" aria-label="Selecionar mês parcial ou total"><option value="parcial">Parcial</option><option value="total">Total</option></select>'+
   '<button type="button" class="ssc-op-btn primary" id="sscOpConsolidar">Consolidar mês · Onepage → Analítico</button>'+
   '<button type="button" class="ssc-op-btn" id="sscOpImportarAnalitico">Consolidar mês · Analítico → Onepage</button>';
  pdf.insertAdjacentElement('beforebegin',group);
  const selected=()=>group.querySelector('#sscOpConsolidarVersao').value;
  group.querySelector('#sscOpConsolidar').addEventListener('click',async()=>{
   const reportComp=document.querySelector('#sscOpStatus')?.dataset.competencia||'';
   const doc=document.querySelector('#sscOpBox iframe')?.contentDocument;
   if(!reportComp||!doc){alert('Abra primeiro um Onepage da competência desejada.');return;}
   if(reportComp==='2026-11'&&selected()==='total'){
    alert('O arquivo publicado de novembro é PARCIAL. Para consolidar o TOTAL, é necessário importar o HTML do fechamento ou enviar a base total via Python.');return;
   }
   const rows=parseHTML(doc.documentElement.outerHTML);
   if(!rows.length){alert('Nenhum indicador reconhecido neste HTML.');return;}
   const {count,error}=await db.from(table).select('indicador',{count:'exact',head:true}).eq('competencia',reportComp).eq('versao',selected());
   if(error){alert(error.message);return;}
   if(!confirm('Consolidar '+rows.length+' indicadores do Onepage '+reportComp+' · '+selected()+' no Analítico? '+(count?count+' registros existentes serão integralmente substituídos. ':'')+'O Acumulado será preservado.'))return;
   state.comp=reportComp;state.versao=selected();state.rows=rows;state.source='onepage_html';state.uploaded=null;
   try{await save(rows,'onepage_html');alert('Consolidação concluída: '+rows.length+' indicadores em '+reportComp+' ('+selected()+').');}
   catch(err){alert('Falha ao consolidar: '+err.message);}
  });
  group.querySelector('#sscOpImportarAnalitico').addEventListener('click',async()=>{
   const reportComp=document.querySelector('#sscOpStatus')?.dataset.competencia||'';
   const doc=document.querySelector('#sscOpBox iframe')?.contentDocument;
   if(!reportComp||!doc){alert('Abra primeiro o Onepage correspondente.');return;}
   const versao=selected();
   const {count,error}=await db.from(table).select('indicador',{count:'exact',head:true}).eq('competencia',reportComp).eq('versao',versao);
   if(error){alert(error.message);return;}
   if(!count){alert('Não há dados consolidados em '+reportComp+' · '+versao+'. Envie a base pelo Python ou importe o HTML primeiro.');return;}
   if(!confirm('Aplicar '+count+' indicadores da base do Analítico '+reportComp+' · '+versao+' no Onepage? Isso atualiza valores e textos exibidos, mas NÃO recalcula os gráficos SVG.'))return;
   const result=await applyToOnepage(doc,reportComp,versao);
   if(result.error){alert(result.error);return;}
   // A justificativa do Analítico é definitiva; não reaplicar comentários antigos.
   
   alert(result.count+' painéis receberam os dados consolidados. Para um PDF com gráficos atualizados, gere novamente o HTML pelo Python.');
  });
 }

// RR has its own regional table. The consolidated Superintendência data remains
// available exclusively to the Onepage synchronization functions above.
let regionalSeq=0,regionalVersionContext='';
async function renderRegional(root){
 if(typeof root==='string')root=document.querySelector(root);
 if(!root)return;
 if(!regionalScopes.length){root.textContent='Nenhuma regional autorizada para este perfil.';return;}
 if(!regionalScopes.includes(state.regiao))state.regiao=regionalScopes[0];
 const reg=state.regiao,comp=state.comp,seq=++regionalSeq,context=reg+'|'+comp;
 if(regionalVersionContext!==context){
  root.textContent='Consultando apurações disponíveis…';
  try{const preferred=await preferredMonthlyVersion(db,comp,{regiao:reg});if(seq!==regionalSeq)return;state.versao=preferred;regionalVersionContext=context;}
  catch(e){if(seq===regionalSeq)root.textContent='Não foi possível consultar as apurações: '+(e.message||e);return;}
 }
 const versao=state.versao;
 const opt=(v,t,sel)=>'<option value="'+esc(v)+'"'+(v===sel?' selected':'')+'>'+esc(t)+'</option>';
 const years=[...new Set([comp,...monthOptions,...Array.from({length:12},(_,i)=>String(new Date().getFullYear())+'-'+String(i+1).padStart(2,'0'))])].sort().reverse();
 root.innerHTML='<div class="ssc-mon-wrap"><div class="ssc-mon-bar"><div class="ssc-mon-title"><span>RR · ANALÍTICO MENSAL</span><h2>'+esc(reg)+' · '+esc(monthLabel(comp))+'</h2><p>Indicadores mensais organizados por Gerência e Coordenação, no mesmo padrão do Acumulado. Justificativas registradas permanecem visíveis na tabela.</p></div><div class="ssc-mon-controls"><div class="ssc-mon-filters"><label>Regional<select data-rr-month="regiao">'+regionalScopes.map(x=>opt(x,x,reg)).join('')+'</select></label><label>Competência<select data-rr-month="comp">'+years.map(x=>opt(x,monthLabel(x),comp)).join('')+'</select></label><label>Apuração<select data-rr-month="versao">'+opt('parcial','Parcial',versao)+opt('total','Total',versao)+'</select></label></div></div></div><div class="ssc-mon-message" role="status"></div><div class="ssc-reg-month-body">Consultando indicadores regionais…</div></div>';
 root.onchange=e=>{const k=e.target.dataset.rrMonth;if(!['regiao','comp','versao'].includes(k))return;if(k==='regiao'&&!regionalScopes.includes(e.target.value))return;state[k]=e.target.value;renderRegional(root);};
 root.onclick=e=>{const b=e.target.closest('[data-mon-detail]');if(b)openDetail(b.dataset.monDetail,root);};
 state.rows=[];state.stored=false;
 try{
  const scope=q=>q.eq('competencia',comp).eq('versao',versao).eq('regiao',reg);
  const [regional,coordenacoes,justificativas,resumos]=await Promise.all([
   scope(db.from(regionalTable).select('competencia,versao,regiao,indicador,ordem,valores,justificativa,justificativa_origem,fonte,atualizado_em')).order('ordem'),
   scope(db.from('ssc_mensal_coordenacao').select('competencia,versao,regiao,coordenacao,indicador,ordem,valores,fonte,atualizado_em')).order('ordem'),
   scope(db.from('ssc_mensal_justificativas').select('*')),
   scope(db.from('ssc_resumos_gerenciais').select('regiao,indicador,texto,origem,atualizado_em').eq('coordenacao',''))
  ]);
  if(seq!==regionalSeq)return;
  for(const r of [regional,coordenacoes,justificativas,resumos])if(r.error)throw r.error;
  state.rows=regional.data||[];state.stored=true;
  const coordRows=coordenacoes.data||[],justRows=justificativas.data||[];
  const box=root.querySelector('.ssc-reg-month-body'),demo=state.rows.filter(x=>x.justificativa_origem==='demonstrativa').length;
  if(coordRows.length||state.rows.length){
   box.innerHTML=(demo?'<p class="ssc-demo-banner">'+demo+' justificativas regionais fictícias; não são fatos validados.</p>':'')+'<div data-mc-root></div>';
   createMonthlyBreakdown({db,perfil,esc,norm,blocoOf,sit,planned,realized,openRegional:i=>openDetail(i,root,true)}).mount(box.querySelector('[data-mc-root]'),state.rows,coordRows,justRows,resumos.data||[]);
   return;
  }
  box.innerHTML=(demo?'<p class="ssc-demo-banner">AMBIENTE DE DEMONSTRAÇÃO · '+demo+' justificativas fictícias. Não representam fatos validados. Os resultados são os do Onepage.</p>':'')+(state.rows.length?tableHTML(state.rows)+'<p class="ssc-mon-foot">CAPEX e OPEX: quando o Onepage traz execução percentual, o planejado exibido é o referencial (90%/100%). O valor monetário realizado aparece abaixo do percentual; o orçamento regional não foi estimado. Nenhum dado da Superintendência ou do Acumulado é usado como substituto.</p>':'<div class="card ssc-mon-empty">Nenhuma apuração regional publicada para este período e versão. Não serão replicados valores da Superintendência.</div>');
 }catch(e){if(seq===regionalSeq)root.querySelector('.ssc-reg-month-body').textContent='Não foi possível carregar a regional: '+e.message;}
}
 window.__SSC_MONTHLY={render:renderRegional,load,applyToOnepage,getOnepageSuggestions,getCommittee,getSpeechPreview,monthlyIndicatorKey,preferredVersion:(comp,opts)=>preferredMonthlyVersion(db,comp,opts),addOnepageButton,state,parseHTML,selectRegion:r=>{if(regionalScopes.includes(r))state.regiao=r;},
  onNewContext:()=>{state.loading=false;regionalVersionContext=''}};
 return window.__SSC_MONTHLY;
}
