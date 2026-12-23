// Dados protegidos exclusivamente no Supabase com RLS. Sem chaves privilegiadas neste arquivo.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.84.0';
const conf = window.PLATAFORMA_CONFIG || {};
const $ = id => document.getElementById(id);
const auth = $('su-auth'), msg = $('su-msg');
if (!conf.SUPABASE_URL || conf.SUPABASE_URL.includes('SEU-NOVO') || !conf.SUPABASE_PUBLISHABLE_KEY || conf.SUPABASE_PUBLISHABLE_KEY.includes('SUBSTITUIR')) {
  msg.textContent = 'Configure site/config.js com a URL e a chave PUBLICÁVEL do NOVO Supabase.';
  throw Error('Configuração ausente');
}
let sscRecoveryMode=new URLSearchParams(location.hash.slice(1)).get('type')==='recovery';
const db = createClient(conf.SUPABASE_URL,conf.SUPABASE_PUBLISHABLE_KEY,{auth:{persistSession:true,autoRefreshToken:true}});
window.__SSC_GET_ACCESS_TOKEN=async()=>{const {data,error}=await db.auth.getSession();if(error)throw error;return data?.session?.access_token||null;};
let perfil=null, competencia=null, semanas=[], ranking=[], notasMensais=[], superIndicadores=[], liberado='';
const nomes = {criador:'Criador',superint:'Superintendência',gerente:'Gerente',coordenador:'Coordenador'};
const escapeHTML = s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');
const fmt = v => v===null || v===undefined || v==='' ? '—' : typeof v==='number' ? v.toLocaleString('pt-BR',{maximumFractionDigits:3}) : String(v);
const err = e => {console.error(e);msg.textContent=e?.message || String(e)};
async function getAll(table,select='*',filters=q=>q) {
  const out=[];
  for(let from=0;from<100000;from+=1000){
    let q=db.from(table).select(select).range(from,from+999);
    q=filters(q);
    const {data,error}=await q;
    if(error)throw error;
    out.push(...data);
    if(data.length<1000)break;
  }
  return out;
}
async function loadProfile(){
  const {data:{user},error}=await db.auth.getUser();
  if(error || !user)throw error||Error('Sem sessão');
  const {data,error:pe}=await db.from('perfis').select('*').eq('usuario_id',user.id).single();
  if(pe)throw Error('Cadastro ainda não habilitado. Confirme o e-mail ou procure o suporte.');
  if(!data?.aprovado)throw Error('Acesso ainda não habilitado. Confirme seu e-mail de cadastro ou procure o suporte da plataforma.');
  perfil=data;
  const demo=await db.rpc('ssc_modo_demonstracao');
  window.__SSC_DEMO_ACCESS=demo.error?false:demo.data===true;
  window.__SSC_PERFIL=data; // usado pelas justificativas (permissão de escrita)
  $('su-quem').textContent=`${data.nome || data.email} · ${nomes[data.perfil] || data.perfil}`;
}
async function iniciar(){
  await loadProfile();
  const {data:ctl,error:e}=await db.from('controle_publicacao').select('ranking_liberado_ate').eq('id',1).single();
  if(e)throw e;
  liberado=ctl.ranking_liberado_ate;

  const [notas,historico,fotografias]=await Promise.all([
    getAll('notas_mensais','competencia,nivel,regiao,coordenacao,score'),
    getAll('indicadores_mensais','competencia,dados'),
    getAll('indicadores_semanais','competencia,inicio_semana,fim_semana,regiao,coordenacao,indicador,dados',q=>q.order('inicio_semana',{ascending:true}))
  ]);
  const podeNota=c=>acessoComite()||Boolean(liberado&&c<=liberado);
  window.__SSC_PODE_NOTA=podeNota;
  const limpar=(r)=>{if(podeNota(r.competencia))return r;const dados={...r.dados};for(const k of Object.keys(dados))if(/score|pontos|pontuação|nota/i.test(k))delete dados[k];return {...r,dados};};
  historico.splice(0,historico.length,...historico.map(limpar));
  fotografias.splice(0,fotografias.length,...fotografias.map(limpar));
  notas.splice(0,notas.length,...notas.filter(n=>podeNota(n.competencia)));
  notasMensais=notas;
  // A RLS impede usuários regionais e coordenadores de ler indicadores da Superintendência.
  if(acessoCompleto()){
    superIndicadores=await getAll('indicadores_mensais','competencia,indicador,dados',
      q=>q.eq('regiao','Superintendência').order('competencia',{ascending:true}));
  }
  const comps=[...new Set(historico.map(x=>x.competencia))].sort().reverse();
  competenciasDisponiveis=comps;
  window.__SSC_SET_HISTORY?.(historico,notas);
  window.__SSC_SET_WEEKS?.(fotografias);
  const meses=['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'];
  const texto=c=>{const [y,m]=c.split('-');return `${meses[Number(m)-1]}/${y}`;};
  for(const field of ['sscPeriodoPrincipal','sscPeriodTables','sscPeriodComparison','sscPeriodMemory']){
    const element=$(field);if(!element)continue;
    const choices=field==='sscPeriodMemory'?mesesComparaveis().slice(0,2):field==='sscPeriodoPrincipal'?comps.filter(podeNota):comps;
    element.innerHTML=choices.map(c=>`<option value="${c}">${texto(c)}</option>`).join('');
    element.addEventListener('change',async e=>{
      const value=e.target.value,old=competencia;
      try{await trocarCompetencia(value)}
      catch(ex){e.target.value=old;err(ex)}
    });
  }
  window.__SSC_OPEN_MEMORY=async()=>{
    const allowed=mesesComparaveis().slice(0,2);
    if(!allowed.length)return;
    if(!allowed.includes(competencia)){
      await trocarCompetencia(allowed[0]);
    }
  };
  if(!comps.length)throw Error('Conta aprovada. Ainda não há indicadores publicados.');
  competencia=comps.find(podeNota)||comps[0];
  configurarMesComparacao();
  document.body.classList.add('auth-ok');auth.style.display='none';
  await trocarCompetencia(competencia);
  montarSecoes(comps);
  try{
    const {mountMonthlyConsolidation}=await import('./mensal-consolidacao.js?v=20261223-redacao-v2');
    mountMonthlyConsolidation({db,perfil});
    await window.__SSC_MONTHLY?.render?.('#sscMensalConsolidacao');
  }catch(error){console.error('Módulo mensal independente:',error)}
  // Calendário SSC: código e tabela próprios, sem interferir na lógica dos Cards.
  try{
    const {mountCalendar}=await import('./calendario/calendario.js?v=20261214-agenda-v5');
    await mountCalendar({db,perfil,navegar});
  }catch(calendarError){console.error('Falha isolada ao iniciar Calendário SSC:',calendarError)}
  try{
    const {mountSecondaryCalendar}=await import('./calendario/calendario-secundario.js?v=20261211-pessoas-v1');
    await mountSecondaryCalendar({db,perfil,navegar});
  }catch(error){console.error('Falha isolada no Calendário Secundário:',error)}
  montarOnepageRR();
}
async function trocarCompetencia(comp){
  competencia=comp;
  const [ano,mes]=comp.split('-').map(Number);
  const competenciaAnterior=mes===1?`${ano-1}-12`:`${ano}-${String(mes-1).padStart(2,'0')}`;
  const [m,s,r,anterior]=await Promise.all([
    getAll('indicadores_mensais','dados',q=>q.eq('competencia',comp)),
    getAll('indicadores_semanais','inicio_semana,fim_semana,regiao,coordenacao,indicador,dados',q=>q.eq('competencia',comp).order('inicio_semana')),
    getAll('ranking_mensal','competencia,regiao,score',q=>q.order('competencia',{ascending:false})),
    getAll('indicadores_mensais','dados',q=>q.eq('competencia',competenciaAnterior))
  ]);
  window.__SSC_MONTH_PREV=()=>anterior.map(x=>x.dados);
  const pode=window.__SSC_PODE_NOTA(comp);
  if(!pode){for(const row of [...m,...s]){row.dados={...row.dados};for(const k of Object.keys(row.dados))if(/score|pontos|pontuação|nota/i.test(k))delete row.dados[k];}}
  document.body.classList.toggle('ssc-nota-bloqueada',!pode);
  semanas=s;
  ranking=r.filter(x=>window.__SSC_PODE_NOTA(x.competencia));
  window.__SSC_RANK_FULL=acessoComite()?null:[];
  window.__SSC_SET_CONTEXT?.(comp,semanas);
  window.__CARREGAR_DADOS_SEGUROS(m.map(x=>x.dados),window.__SSC_DEMO_ACCESS===true&&perfil.perfil!=='criador'?'superint':perfil.perfil);
  await mostrarRankingAutorizado();
  window.__SSC_MONTHLY?.onNewContext?.();
  for(const id of ['sscPeriodoPrincipal','sscPeriodTables','sscPeriodComparison','sscPeriodMemory']){
    const sel=$(id);
    if(sel && [...sel.options].some(opt=>opt.value===comp))sel.value=comp;
  }
  const compSel=$('su-comp');if(compSel)compSel.value=comp;
  const active=document.querySelector('.view-section.active')?.id;
  if(active==='view-tables')window.__SSC_RENDER_TABLES?.();
  if(active==='view-comparison')await renderComparacaoHistorica();
  if(active==='view-conference')window.__SSC_RENDER_MEMORY?.();
}
function navegar(view){
  if(view==='comite'&&!acessoComite())return;
  if(view==='general'&&!window.__SSC_PODE_NOTA?.(competencia)){const mes=mesesComparaveis().find(c=>window.__SSC_PODE_NOTA?.(c));if(mes)trocarCompetencia(mes).catch(err);}
  document.body.classList.toggle('ssc-calendar-active',String(view).startsWith('calendario-'));
  document.querySelectorAll('.view-section').forEach(el=>el.classList.remove('active'));
  document.querySelectorAll('.nav-item').forEach(el=>el.classList.remove('active'));
  const sec=$('view-'+view);if(sec)sec.classList.add('active');
  if(view==='comparison')renderComparacaoHistorica();
  window.__SSC_SUP_SIDEBAR_SYNC?.(view);
  window.__SSC_RR_SIDEBAR_SYNC?.(view);
  if(view==='superintendencia')renderSuperintendencia();
  if(view==='comite')abrirComite();
  if(view==='sup-speech'){SSC_SPEECH.supTab='resumo';SSC_SPEECH.edit='';renderSpeech(view);}
  if(view==='rr-speech')renderSpeech(view);
  if(view==='sup-onepage')renderOnepageSup();
  if(view==='rr-onepage')renderOnepageRR();
  if(view==='tables'){window.__SSC_RENDER_TABLES?.();}
  if(view==='sup-span')renderSpanSup();
  if(view==='rr-span')renderSpanRR();
  document.querySelector(`.nav-item[data-view="${view}"]`)?.classList.add('active');
}
function addSection(view,title,inner){
  const nav=document.querySelector('.side-nav');
  const a=document.createElement('div');
  a.className='nav-item'+(['superintendencia','administracao'].includes(view)?' ssc-nav-special ssc-nav-'+view:'');
  a.dataset.view=view;
  if(view==='superintendencia'||view==='administracao'){
    const icon=view==='superintendencia'
      ?'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 20h18M6 20V9l6-5 6 5v11M9 12h6M9 16h6"/><path d="M12 4v-2"/></svg>'
      :'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3 4.8 6v5.7c0 4.4 3 7.5 7.2 9.3 4.2-1.8 7.2-4.9 7.2-9.3V6L12 3Z"/><path d="M9 12l2 2 4-4"/></svg>';
    a.innerHTML='<span class="nav-icon">'+icon+'</span><span class="ssc-nav-label">'+title+'</span>';
    a.setAttribute('title',title);
    a.setAttribute('aria-label',title);
  }else{
    a.textContent=title;
  }
  a.addEventListener('click',()=>{navegar(view);if(view==='ranking-oficial')renderRanking();if(view==='semanal')renderSemanas()});nav.appendChild(a);
  const main=document.querySelector('.main');
  const section=document.createElement('section');section.id='view-'+view;section.className='view-section su-screen';section.innerHTML=inner;
  main.appendChild(section);
}
const MONTH_LABELS=['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'];
const competenciaAnterior=comp=>{
  const [y,m]=String(comp||'').split('-').map(Number);
  if(!y||!m)return null;
  return m===1?(y-1)+'-12':y+'-'+String(m-1).padStart(2,'0');
};
const competenciaLabel=comp=>{
  const [y,m]=String(comp||'').split('-').map(Number);
  return MONTH_LABELS[m-1]?MONTH_LABELS[m-1]+'/'+y:comp;
};
let comparisonRequest=0;
let competenciasDisponiveis=[];
const acessoComite=()=>perfil?.aprovado===true&&['criador','superint'].includes(perfil.perfil);
const acessoCompleto=()=>perfil?.aprovado===true&&(window.__SSC_DEMO_ACCESS===true||['criador','superint'].includes(perfil.perfil));
const proximaCompetencia=comp=>{
  const [ano,mes]=String(comp||'').split('-').map(Number);
  if(!ano||!mes)return '';
  return mes===12?String(ano+1)+'-01':ano+'-'+String(mes+1).padStart(2,'0');
};
const mesesComparaveis=()=>competenciasDisponiveis
  .filter(c=>acessoCompleto() || (liberado && c<=liberado))
  .sort().reverse();
function configurarMesComparacao(){
  const sel=$('sscCompMonthSelect');if(!sel)return;
  const permitidos=mesesComparaveis();
  const previo=sel.value;
  sel.innerHTML=permitidos.map(c=>'<option value="'+c+'">'+escapeHTML(competenciaLabel(c))+'</option>').join('');
  if(permitidos.includes(previo))sel.value=previo;
  else if(permitidos.includes(competencia))sel.value=competencia;
  else if(permitidos.length)sel.value=permitidos[0];
  if(!sel.dataset.sscBound){
    sel.dataset.sscBound='true';
    sel.addEventListener('change',()=>renderComparacaoHistorica());
  }
}
const formatarNota=n=>Number.isFinite(Number(n))?Number(n).toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2}):'—';
function linhasRankingHistorico(lista,regiaoDestaque){
  const ordenadas=(Array.isArray(lista)?lista:[])
    .filter(x=>x&&x.regiao&&x.score!==null&&x.score!==undefined&&Number.isFinite(Number(x.score)))
    .sort((a,b)=>Number(b.score)-Number(a.score)||String(a.regiao).localeCompare(String(b.regiao),'pt-BR'));
  return ordenadas.map((r,i)=>{
    const score=Number(r.score);
    const marker=score>=10?'#009B91':'#F5AA41';
    const nome=escapeHTML(r.regiao);
    const cls=r.regiao===regiaoDestaque?' style="border-color:#009B91"':'';
    return '<div class="ssc-historical-item"'+cls+'>'+
      '<span class="ssc-historical-pos">'+(i+1)+'º</span>'+
      '<strong>'+nome+'</strong>'+
      '<div class="ssc-historical-track"><i style="width:'+Math.max(0,Math.min(100,score*10))+'%;background:'+marker+'"></i></div>'+
      '<span class="ssc-historical-score">'+formatarNota(score)+'</span></div>';
  }).join('');
}
async function buscarHistoricoAutorizado(mes){
  // A RPC usa a competência EM ANÁLISE e devolve o mês anterior.
  // Logo, para consultar setembro enviamos outubro, e nunca o inverso.
  const {data,error}=await db.rpc('comparacao_historica_perfil',{p_competencia_analise:proximaCompetencia(mes)});
  if(error)throw error;
  if(!data?.liberado||data.competencia!==mes)throw Error('O período solicitado ainda não está liberado para comparação.');
  return data;
}
let rankRequest=0;
async function mostrarRankingAutorizado(){
 const seq=++rankRequest,box=$('sscAuthorizedRanking'),sec=box?.closest('.ranking-section');
 const restricted=!acessoComite();
 const mes=competencia;
 if(!restricted){window.__SSC_RANK_FULL=null;return;}
 const sections=document.querySelectorAll('#view-general .ranking-section');
 const allowed=window.__SSC_PODE_NOTA?.(mes);
 sections.forEach(el=>el.style.setProperty('display',allowed?'block':'none','important'));
 sec?.classList.remove('ssc-historical-mode');
 if(box)box.hidden=true;
 window.__SSC_RANK_FULL=[];
 if(!allowed)return;
 window.__SSC_DRAW_FULL_RANKING?.(perfil.regiao);
 const {data,error}=await db.rpc('ssc_ranking_completo',{p_competencia:mes});
 if(seq!==rankRequest||mes!==competencia)return;
 if(error){console.error(error);if(box){box.hidden=false;box.textContent='Não foi possível carregar o ranking autorizado.';}return;}
 window.__SSC_RANK_FULL=Array.isArray(data)?data:[];
 window.__SSC_DRAW_FULL_RANKING?.(perfil.regiao);
}
window.__SSC_OPEN_EXECUTIVE=()=>{if(!window.__SSC_PODE_NOTA?.(competencia)){const mes=competenciasDisponiveis.find(c=>window.__SSC_PODE_NOTA?.(c));if(mes)trocarCompetencia(mes).catch(err);}};
window.__SSC_RENDER_COMPARISON=()=>renderComparacaoHistorica();
async function renderComparacaoHistorica(){
  const container=$('sscComparisonOfficial'),visual=$('sscComparisonVisual'),sel=$('sscCompMonthSelect');
  if(!container||!perfil||!competencia)return;
  configurarMesComparacao();
  const mes=sel?.value,seq=++comparisonRequest;
  const integral=acessoCompleto();
  if(!mes){
    if(visual)visual.hidden=true;
    container.hidden=false;
    container.innerHTML='<p>Nenhuma competência liberada para comparação.</p>';
    return;
  }
  const atualIntegral=integral&&mes===competencia;
  const pill=document.querySelector('.comparison-period-pill');
  if(pill)pill.textContent=(atualIntegral?'Comparação do mês em análise: ':'Comparação de indicadores: ')+competenciaLabel(mes);
  if(!integral && (!liberado||mes>liberado)){
    if(visual)visual.hidden=true;
    container.hidden=false;
    container.innerHTML='<p>Este período ainda não foi liberado para comparação entre Regionais.</p>';
    return;
  }
  if(atualIntegral){
    container.hidden=true;
    container.innerHTML='';
    if(visual)visual.hidden=false;
    try{await window.__SSC_RENDER_COMPARISON_VISUAL?.()}
    catch(e){
      console.error('Comparação executiva:',e);
      if(visual)visual.hidden=true;
      container.hidden=false;
      container.innerHTML='<p>Não foi possível apresentar os indicadores do período atual.</p>';
    }
    return;
  }
  container.hidden=false;
  container.innerHTML='<p>Carregando indicadores de '+escapeHTML(competenciaLabel(mes))+'…</p>';
  if(visual)visual.hidden=true;
  try{
    const data=await buscarHistoricoAutorizado(mes);
    if(seq!==comparisonRequest)return;
    const indicators=Array.isArray(data.indicadores)?data.indicadores:[];
    if(!indicators.length){
      container.innerHTML='<p>Não existem valores Planejado/Realizado disponíveis para a comparação de '+escapeHTML(competenciaLabel(mes))+'.</p>';
      return;
    }
    if(typeof window.__SSC_RENDER_COMPARISON_HISTORICAL!=='function')throw Error('Módulo de comparação gráfica não foi carregado.');
    window.__SSC_RENDER_COMPARISON_HISTORICAL(indicators);
    if(visual)visual.hidden=false;
    container.hidden=true;
    container.innerHTML='';
  }catch(e){
    console.error('Comparação histórica de indicadores:',e);
    if(seq===comparisonRequest){
      if(visual)visual.hidden=true;
      container.hidden=false;
      container.innerHTML='<p>Não foi possível carregar a comparação dos indicadores: '+escapeHTML(e?.message||'Tente novamente.')+'</p>';
    }
  }
}
// Superintendência: módulo independente, primeiro na navegação, com página Cards.
// A nota oficial permanece como registrada no Supabase; as contribuições são diagnósticas.
let sscSupRequest=0;
const supNormalize=x=>String(x||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase();
const SUPER_LINKS=[
 {match:/PMSO/,label:'OPEX',find:/OPEX/,lower:true,threshold:1},
 {match:/UNITIZACAO/,label:'AIS% Realizado',find:/AIS% REALIZADO/,lower:false,threshold:1},
 {match:/CAPEX/,label:'CAPEX',find:/CAPEX/,lower:false,threshold:.9},
 {match:/ERRO DE LEITURA/,label:'Erro de Leitura',find:/ERRO DE LEITURA/,lower:true,threshold:1},
 {match:/NAO LIDOS/,label:'Clientes Não Lidos',find:/CLIENTES NAO LIDOS|NAO LIDOS TELEMEDIDO/,lower:true,threshold:1},
 {match:/ARRECADACAO/,label:'Arrecadação',find:/ARRECADACAO/,lower:false,threshold:1},
 {match:/PERDAS NAO TECNICAS/,label:null,find:null}
];
function sscSupTrend(rows,chosen){
 const vals=rows.map(r=>Number(r.score)),finite=vals.filter(Number.isFinite);
 if(!finite.length)return '<p>Sem notas históricas disponíveis.</p>';
 const W=840,H=220,L=32,R=822,T=20,B=176,lo=Math.min(...finite)-.5,hi=Math.max(...finite)+.5;
 const x=i=>L+i*(R-L)/Math.max(1,rows.length-1),y=v=>B-(v-lo)/(hi-lo)*(B-T);
 const poly=rows.map((r,i)=>Number.isFinite(Number(r.score))?x(i)+','+y(Number(r.score)):null).filter(Boolean).join(' ');
 let svg='<svg viewBox="0 0 '+W+' '+H+'" role="img" aria-label="Evolução oficial mensal da nota da Superintendência" style="width:100%;height:auto;max-height:290px">';
 svg+='<line x1="'+L+'" x2="'+R+'" y1="'+B+'" y2="'+B+'" stroke="#a9c9c2"/>';
 svg+='<polyline points="'+poly+'" fill="none" stroke="#009B91" stroke-width="3.5" stroke-linejoin="round" stroke-linecap="round"/>';
 rows.forEach((r,i)=>{const v=Number(r.score);if(!Number.isFinite(v))return;const px=x(i),py=y(v);
  svg+='<circle cx="'+px+'" cy="'+py+'" r="'+(r.competencia===chosen?7:5)+'" fill="'+(r.competencia===chosen?'#F5AA41':'#009B91')+'" stroke="#fff" stroke-width="2"><title>'+escapeHTML(competenciaLabel(r.competencia))+' — '+fmt(v)+'</title></circle>';
  svg+='<text x="'+px+'" y="'+(B+20)+'" text-anchor="middle" font-size="11" fill="#476b63">'+escapeHTML(r.competencia.slice(5))+'/'+escapeHTML(r.competencia.slice(2,4))+'</text>';
  svg+='<text x="'+px+'" y="'+(py-12)+'" text-anchor="middle" font-size="10" font-weight="700" fill="#173d39">'+fmt(v)+'</text>';
 });
 return svg+'</svg>';
}
function sscSupMapImpact(rows,official){
 const link=SUPER_LINKS.find(m=>m.match.test(supNormalize(official.indicador)));
 if(!link||!link.find)return {link:null,ranked:[]};
 const matched=rows.filter(r=>link.find.test(supNormalize(r.indicador))&&r.regiao!=='Superintendência');
 const detailed=matched.filter(r=>r.coordenacao!=='Gerência');
 const source=detailed.length?detailed:matched;
 const ranked=source.map(r=>{
  const real=Number(r.dados?.Realizado),plan=Number(r.dados?.Planejado);
  if(!Number.isFinite(real)||!Number.isFinite(plan)||plan===0)return null;
  const ratio=real/plan;
  const bad=link.lower?Math.max(0,ratio-link.threshold):Math.max(0,link.threshold-ratio);
  return {reg:r.regiao,coord:r.coordenacao,indicador:r.indicador,ratio,loss:bad*100,real,plan,delta:real-plan,deltaPct:(real-plan)/Math.abs(plan)*100};
 }).filter(Boolean).sort((a,b)=>b.loss-a.loss);
 return {link,ranked};
}
// Classificação mensal: respeita status oficial quando disponível, senão calcula
// com sentido do indicador e regra de meta. Nunca altera a nota publicada.
function sscSupClassificar(o){
 const d=o?.dados||o||{},name=supNormalize(o?.indicador||d['Indicador']);
 const color=supNormalize(d['Cor do Avanço']||'');
 if(['RUIM','LARANJA','VERMELHO'].includes(color)||String(d['Eficiência']||'').includes('⚠'))return {status:'bad',fonte:'oficial'};
 if(['OK','BOM','VERDE'].includes(color)||String(d['Eficiência']||'').includes('✅'))return {status:'good',fonte:'oficial'};
 const p=Number(d.Planejado),r=Number(d.Realizado);
 if(!Number.isFinite(p)||!Number.isFinite(r)||p===0)return {status:'neutral',fonte:'indisponível'};
 const lower=/PMSO|ERRO DE LEITURA|NAO LIDOS|PERDAS NAO TECNICAS|FORA PRAZO/.test(name);
 const threshold=/CAPEX/.test(name)?.9:1;
 return {status:(lower?r<=p*threshold+1e-9:r>=p*threshold-1e-9)?'good':'bad',fonte:'calculada'};
}
// Faixas de outubro/2026: bandas não implicam interpolação exata.
function sscSupFaixa(ind,real,comp){
 if(comp!=='2026-10'||!Number.isFinite(Number(real)))return null;
 const v=Number(real),name=supNormalize(ind);
 let points=null,dir='higher';
 if(name.includes('CAPEX')){points=[1146.05,1206.36,1266.68];dir='lower';}
 else if(name.includes('PMSO')){points=[766.19,806.52,846.85];dir='lower';}
 else if(name.includes('UNITIZACAO'))points=[919.59,1019,1098.26];
 else if(name.includes('ARRECADACAO'))points=[97.34,97.70,98.06];
 else if(name.includes('ERRO DE LEITURA')){
  // As faixas de realizado são referenciais e não reproduzem a pontuação oficial.
  // Pontuação máxima exige Avanço = Planejado / Realizado >= 1,10.
  return '15 somente se avanço ≥ 110%';
 }
 else if(name.includes('NAO LIDOS')){points=[6.14,6.43,6.66];dir='lower';}
 if(!points)return null;
 const [a,b,c]=points;
 if(dir==='higher')return v<a?'0':v<b?'5–10':v<c?'10–15':'15';
 return v<a?'15':v<b?'10–15':v<c?'5–10':'0';
}
function sscSupErroLeituraMetaMax(d){
 const p=Number(d?.Planejado),r=Number(d?.Realizado);
 if(!Number.isFinite(p)||!Number.isFinite(r)||r<=0)return null;
 const avanco=p/r;
 return {avanco,atingiu:avanco>=1.10-1e-10,limiteRealizado:p/1.10};
}
function montarSuperintendencia(comps){
 if(!acessoCompleto())return;
 if(!$('view-superintendencia')){
  addSection('superintendencia','Cards',`<div class="page-head"><div class="page-title"><h1>Superintendência · Cards</h1><p>Nota oficial, evolução e diagnóstico das regionais e coordenações relacionadas aos indicadores.</p></div><div class="filters"><div class="filter"><label>Período</label><select id="sscSuperPeriodo" aria-label="Período da Superintendência"></select></div></div></div><div id="sscSuperResultados"></div>`);
  const nav=document.querySelector('.side-nav'),entry=nav.querySelector('[data-view="superintendencia"]');
  // Menu expansível no mesmo padrão de Calendário.
  const group=document.createElement('div');group.className='cal-sidebar-group ssc-sup-sidebar-group';
  const parent=document.createElement('button');parent.type='button';parent.className='nav-item cal-sidebar-parent ssc-sup-sidebar-parent';
  parent.title='Expandir ou recolher páginas da Superintendência';parent.setAttribute('aria-controls','sscSupSidebarChildren');parent.setAttribute('aria-expanded','false');
  parent.innerHTML='<span class="nav-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 20h18M6 20V9l6-5 6 5v11M9 12h6M9 16h6"/></svg></span><span class="ssc-nav-label">Superintendência</span><svg class="cal-sidebar-chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';
  const children=document.createElement('div');children.id='sscSupSidebarChildren';children.className='cal-sidebar-children';children.hidden=true;
  entry.className='nav-item cal-sidebar-child ssc-sup-child';entry.innerHTML='<span class="cal-child-dot" aria-hidden="true"></span><span class="ssc-nav-label">Cards</span>';
  entry.title='Cards da Superintendência';
  children.appendChild(entry);group.append(parent,children);nav.insertBefore(group,nav.firstChild);
  const expand=open=>{group.classList.toggle('expanded',Boolean(open));parent.setAttribute('aria-expanded',String(Boolean(open)));children.hidden=!open};
  parent.addEventListener('click',()=>expand(!group.classList.contains('expanded')));
  entry.addEventListener('click',()=>{expand(true);group.classList.add('cal-current')});
  window.__SSC_SUP_SIDEBAR_SYNC=view=>{const on=view==='superintendencia'||String(view).startsWith('sup-');group.classList.toggle('cal-current',on);if(on)expand(true)};

 }
 const select=$('sscSuperPeriodo');
 const options=[...new Set(notasMensais.filter(x=>x.nivel==='Superintendência').map(x=>x.competencia))].sort().reverse();
 select.innerHTML=options.map(c=>'<option value="'+escapeHTML(c)+'">'+escapeHTML(competenciaLabel(c))+'</option>').join('');
 select.addEventListener('change',renderSuperintendencia);
 renderSuperintendencia();
}
async function renderSuperintendencia(){
 const box=$('sscSuperResultados'),select=$('sscSuperPeriodo');
 if(!box||!select||!acessoCompleto())return;
 const req=++sscSupRequest,comp=select.value;
 const history=notasMensais.filter(x=>x.nivel==='Superintendência').sort((a,b)=>a.competencia.localeCompare(b.competencia));
 const num=v=>v===null||v===undefined||v===''?null:Number.isFinite(Number(v))?Number(v):null;
 const notes=history.filter(x=>num(x.score)!==null);
 const entry=history.find(x=>x.competencia===comp);
 const previous=notes.filter(x=>x.competencia<comp).at(-1);
 const score=num(entry?.score),prevScore=num(previous?.score),delta=score===null||prevScore===null?null:score-prevScore;
 const official=superIndicadores.filter(x=>x.competencia===comp&&x.indicador!=='SCORE DO CARD');
 const two=v=>num(v)===null?'—':Number(v).toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2});
 const percentRatio=v=>num(v)===null?'—':two(Number(v)*100)+'%';
 const formatValue=(v,d)=>{
  const n=num(v);if(n===null)return '—';
  const unit=String(d.Unidade||'').toLowerCase();
  if(unit.includes('r$')){
   const mm=unit.includes('1.000.000')?n/1e6:n;
   return 'R$ '+two(mm)+' mi';
  }
  if(unit==='%'||unit.includes('fração'))return two(unit.includes('fração')?n*100:n)+'%';
  return n.toLocaleString('pt-BR',{minimumFractionDigits:0,maximumFractionDigits:2});
 };
 box.innerHTML='<div class="card ssc-sup-loading">Carregando a Superintendência…</div>';
 let regional=[];
 try{regional=await getAll('indicadores_mensais','regiao,coordenacao,indicador,dados',q=>q.eq('competencia',comp).neq('regiao','Superintendência'));}
 catch(e){if(req===sscSupRequest)box.innerHTML='<div class="card">Erro ao consultar os indicadores: '+escapeHTML(e.message)+'</div>';return;}
 if(req!==sscSupRequest)return;
 const rows=official.map(o=>{
  const d=o.dados||{},mapping=sscSupMapImpact(regional,o);
  const bad=mapping.ranked.filter(x=>x.loss>1e-8);
  const classif=sscSupClassificar(o);
  const badOwn=classif.status==='bad';
  return {o,d,mapping,bad,badOwn,classif};
 });
 const withPoint=rows.map(x=>{
   const raw=x.d['Ponto Desemp. Acumulado'];
   const officialPoint=raw===null||raw===undefined||raw===''?null:num(raw);
   return {...x,officialPoint,gap:officialPoint===null?null:Math.max(0,15-officialPoint)};
 });
 // Eficiência: dentro da meta somente quando TODOS os indicadores estão dentro da meta.
 const goodCount=rows.filter(x=>x.classif.status==='good').length;
 const risk=rows.length-goodCount;
 const maxPoints=withPoint.filter(x=>x.officialPoint===15);
 const knownPoints=withPoint.filter(x=>x.officialPoint!==null).length;
 const kpis=[
  ['Nota oficial',score===null?'—':two(score),score===null?'Aguardando resultado oficial':score>=15?'Meta 15 atingida':'Abaixo da Meta 15'],
  ['Mês anterior',prevScore===null?'—':two(prevScore),previous?competenciaLabel(previous.competencia)+(delta===null?'':' · '+(delta>0?'+':'')+two(delta)):'Sem histórico'],
  ['Desempenho',score===null?'—':two(score/15*100)+'%',score===null?'Sem nota oficial':score>=15?'Dentro da meta':'Fora da meta'],
  ['Eficiência',rows.length?goodCount+' / '+rows.length:'—',rows.length?(risk?'Dentro da meta só com todos os indicadores na meta':'Todos os indicadores dentro da meta'):'Sem indicadores'],
  ['Pontuação Máxima',knownPoints?maxPoints.length+' / '+rows.length:'—',knownPoints?(maxPoints.length?maxPoints.map(x=>x.o.indicador).join(' · '):'Nenhum indicador com nota 15'):'Sem pontuação oficial']
 ];
 // Cor do cartão: dentro (verde) ou fora (laranja) da meta.
 const kpiState=[score===null?'':score>=15?'good':'bad',prevScore===null?'':prevScore>=15?'good':'bad',score===null?'':score>=15?'good':'bad',rows.length?(risk?'bad':'good'):'',knownPoints?(maxPoints.length===rows.length?'good':knownPoints===rows.length?'bad':''):''];
 const kpiHTML='<style>#view-superintendencia .ssc-sup-kpis{grid-template-columns:repeat(5,minmax(0,1fr))}@media(max-width:1100px){#view-superintendencia .ssc-sup-kpis{grid-template-columns:repeat(3,minmax(0,1fr))}}@media(max-width:650px){#view-superintendencia .ssc-sup-kpis{grid-template-columns:repeat(2,minmax(0,1fr))}}#view-superintendencia .ssc-sup-table-card td.ssc-sup-points.partial{background:rgba(0,155,145,.055)!important;color:#006F62!important;font-weight:800}body.v50-dark #view-superintendencia .ssc-sup-table-card td.ssc-sup-points.partial{background:rgba(0,155,145,.075)!important;color:#A9FFEC!important}</style><div class="ssc-sup-kpis">'+kpis.map((k,i)=>
   '<div class="ssc-sup-kpi '+kpiState[i]+'"><small>'+escapeHTML(k[0])+'</small><strong>'+escapeHTML(k[1])+'</strong><span>'+escapeHTML(k[2])+'</span></div>').join('')+'</div>';
 const details=(item,index)=>{
  const {o,d,mapping,bad}=item;
  if(!bad.length)return '';
  const label=mapping.link?mapping.link.label:null;
  const intro=label?'Abertura operacional relacionada a '+label+' — '+bad.length+' desvio(s) desfavorável(is).':'Não há vínculo operacional direto validado para este indicador.';
  // Desempenho = atingimento da meta (Realizado/Planejado; invertido quando menor é melhor).
  const lower=Boolean(mapping.link?.lower),thr=mapping.link?.threshold??1;
  const perf=x=>lower?(x.real===0?null:x.plan/x.real):x.ratio;
  const body='<table class="ssc-sup-diagnostic-table"><thead><tr><th>Regional / Coordenação</th><th>Variável de origem</th><th>Planejado</th><th>Realizado</th><th>Desempenho</th><th>Desvio % (+/−)</th><th>Diferença (real − plan.)</th></tr></thead><tbody>'+
    bad.map(x=>{const pf=perf(x),pfOk=pf!==null&&pf>=thr-1e-9;
     return '<tr><td><b>'+escapeHTML(x.reg)+'</b> / '+escapeHTML(x.coord)+'</td><td><b>'+escapeHTML(x.indicador)+'</b></td><td>'+two(x.plan)+'</td><td>'+two(x.real)+'</td>'+
     '<td><span class="ssc-sup-pill '+(pfOk?'good':'bad')+'">'+(pf===null?'—':two(pf*100)+'%')+'</span></td>'+
     '<td><span class="ssc-sup-pill bad">'+(x.deltaPct>=0?'▲ +':'▼ ')+two(x.deltaPct)+'%</span></td>'+
     '<td><span class="ssc-sup-pill bad soft">'+(x.delta>=0?'+':'')+two(x.delta)+'</span></td></tr>'}).join('')+'</tbody></table>';
  return '<tr id="sscSupDetail'+index+'" class="ssc-sup-detail-row" hidden><td colspan="'+13+'"><div class="ssc-sup-detail-panel"><p><b>'+escapeHTML(o.indicador)+'</b> · '+escapeHTML(intro)+'</p>'+body+
   '<div class="ssc-sup-just-open"><h3>Justificativas dos desvios</h3>'+sscSupJustificativas(o,{...mapping,bad},comp)+'</div><small>Desvio % = (Realizado − Planejado) / |Planejado|. O sinal não indica, isoladamente, se a meta foi atingida. Não equivale a pontos perdidos na nota oficial.</small></div></td></tr>';
 };
 // Mesmo layout da tabela de "Indicadores do Mês" (função table() da página), + Diagnóstico e Justificativas.
 const supAvanco=({d,mapping})=>{
  if(d['Avanço']!==undefined&&d['Avanço']!==null&&d['Avanço']!=='')return d['Avanço'];
  const r=num(d.Realizado),p=num(d.Planejado);if(r===null||p===null||p===0)return null;
  return mapping.link?.lower?(r===0?null:p/r):r/p; // calculado quando a base não traz o Avanço
 };
 // Mês Anterior: comparar o Avanço do mês imediatamente anterior do mesmo indicador.
 // O banco só traz essa coluna preenchida a partir de junho/2026; não modificar a fonte oficial.
 const prevComp=(()=>{
  const [y,m]=comp.split('-').map(Number);
  return m===1?(y-1)+'-12':y+'-'+String(m-1).padStart(2,'0');
 })();
 const prevIndicators=new Map(superIndicadores.filter(x=>x.competencia===prevComp&&x.indicador!=='SCORE DO CARD')
   .map(x=>[supNormalize(x.indicador),x.dados||{}]));
 const supRows=rows.map(item=>{
  const previousData=prevIndicators.get(supNormalize(item.o.indicador));
  const currentAvanco=supAvanco(item);
  const previousAvanco=previousData?num(previousData['Avanço']):null;
  const oldValue=item.d['Mês Anterior'];
  const previousValue=oldValue!==null&&oldValue!==undefined&&oldValue!==''?oldValue:previousAvanco;
  // Desempenho utiliza o comparativo já adotado no restante da tabela, sem inventar valor.
  return {...item.d,"Indicador":item.o.indicador,"Região":"Superintendência","Coordenação":"Superintendência",
   "Planejado":formatValue(item.d.Planejado,item.d),"Realizado":formatValue(item.d.Realizado,item.d),
   "Avanço":currentAvanco,"Mês Anterior":previousValue};
 });
 const pointsCell=item=>{
  const raw=item.d['Ponto Desemp. Acumulado'],value=raw===null||raw===undefined||raw===''?null:num(raw);
  return '<td class="ssc-sup-points '+(value===null?'':visualStatus(item))+'" title="Pontuação oficial da variável, mantida conforme Supabase">'+(value===null?'—':two(value))+'</td>';
 };
 const justCell=(item,i)=>{
  if(!item.bad.length)return '<span class="ssc-sup-just-status good">Sem desvios</span>';
  return '<button type="button" class="ssc-sup-just-trigger bad" data-sup-toggle="'+i+'" aria-expanded="false" aria-controls="sscSupDetail'+i+'">'+item.bad.length+' '+(item.bad.length===1?'desvio':'desvios')+' <span aria-hidden="true">⌄</span></button>';
 };
 const officialStatus=item=>item.classif.status;
 const visualStatus=item=>{const status=officialStatus(item),raw=item.d['Ponto Desemp. Acumulado'];const point=raw===null||raw===undefined||raw===''?null:num(raw);return status==='good'&&point!==null&&point<15?'partial':status;};
 const tableHTML=window.__SSC_TABLE?window.__SSC_TABLE(supRows,'Nota oficial',score,{
   extraHead:'<th title="Nota oficial do indicador, entre 0 e 15">Pontuação oficial</th>'+'<th>Justificativas</th>',
   extraCells:(r,i)=>pointsCell(rows[i])+'<td>'+justCell(rows[i],i)+'</td>',
   eficienciaClass:(r,i)=>'ssc-sup-value '+officialStatus(rows[i]),
   eficienciaHTML:(r,i)=>'<span class="ssc-sup-eff" title="'+(rows[i].classif.fonte==='oficial'?'Classificação oficial':'Classificação calculada com Planejado e Realizado')+'">'+(officialStatus(rows[i])==='good'?'Dentro da meta':officialStatus(rows[i])==='bad'?'Fora da meta':'Não disponível')+'</span>',
   indicatorClass:(r,i)=>'ssc-sup-value '+officialStatus(rows[i]),
   realizadoClass:(r,i)=>'ssc-sup-value '+officialStatus(rows[i]),
   afterRow:(r,i)=>rows[i].bad.length?details(rows[i],i):''
  }):'';
 const table='<section class="card ssc-sup-table-card"><div class="ssc-sup-section-head"><div><span class="ssc-sup-eyebrow">INDICADORES DO MÊS</span><h2>Indicadores da Superintendência</h2><p>Indicador, Realizado e Eficiência seguem a mesma regra de meta. Nos meses sem cor oficial, a situação é calculada a partir de Planejado e Realizado; justificativas abrem somente com desvios regionais.</p></div><span class="ssc-sup-count">'+rows.length+' indicadores</span></div>'+
 (rows.length?tableHTML:'<p class="ssc-sup-empty">Sem indicadores publicados nesta competência.</p>')+'</section>';
 const noteworthy=rows.flatMap(x=>x.bad.map(y=>({...y,ind:x.o.indicador}))).sort((a,b)=>b.loss-a.loss);
 // Indicadores que mais afastaram a pontuação máxima (pontos oficiais da variável, 0 a 15).
 const pointRanking=withPoint.filter(x=>x.gap!==null&&x.gap>0).sort((a,b)=>b.gap-a.gap);
 const hasPoints=withPoint.some(x=>x.officialPoint!==null);
 const gapList=pointRanking.map(item=>{
  const idx=rows.indexOf(rows.find(x=>x.o.indicador===item.o.indicador));
  const coords=item.bad.slice(0,3).map((v,i)=>'<li><b>'+(i+1)+'. '+escapeHTML(v.reg)+' · '+escapeHTML(sscShort(v.coord))+'</b><span>'+escapeHTML(v.indicador)+'</span><em>'+(v.deltaPct>=0?'+':'')+two(v.deltaPct)+'%</em></li>').join('');
  return '<details class="ssc-sup-gap"><summary><span class="nm">'+escapeHTML(item.o.indicador)+'</span>'+
   '<span class="bar"><i style="width:'+Math.max(0,Math.min(100,item.officialPoint/15*100))+'%"></i></span>'+
   '<span class="pts">'+two(item.officialPoint)+'</span><span class="gap">−'+two(item.gap)+'</span></summary>'+
   '<div class="ssc-sup-gap-body"><p>Origem operacional: <b>'+escapeHTML(item.mapping.link?.label||'não vinculada')+'</b></p>'+
   (coords?'<ol>'+coords+'</ol>':'<p class="muted">'+(item.mapping.link?'Nenhuma coordenação fora da meta nos dados vinculados.':'Sem variável regional mapeada para este indicador.')+'</p>')+
   (item.bad.length?'<button type="button" data-sup-focus="'+idx+'" class="ssc-sup-gap-open">Abrir desvios na tabela</button>':'')+'</div></details>';
 }).join('');
 const gapPts=score===null?null:Math.max(0,15-score);
 const metaPanel='<section class="card ssc-sup-meta"><div class="ssc-sup-section-head"><div><span class="ssc-sup-eyebrow">META 15</span><h2>Distância da meta</h2><p>Quanto falta e quais indicadores mais afastaram a pontuação máxima.</p></div></div>'+
  '<div class="ssc-sup-meta-hero '+(score===null?'':score>=15?'good':'bad')+'"><div><small>'+(score===null?'Nota indisponível':score>=15?'Meta atingida':'Faltam')+'</small><b>'+(score===null?'—':score>=15?two(score):two(gapPts))+'</b><span>'+(score===null?'':score>=15?'pontos · nota oficial':'pontos para a Meta 15')+'</span></div>'+
  '<div class="ssc-sup-meta-track"><div><i style="width:'+(score===null?0:Math.max(0,Math.min(100,score/15*100)))+'%"></i></div><p><span>Nota <b>'+(score===null?'—':two(score))+'</b></span><span>'+(delta===null?'':(delta>=0?'▲ +':'▼ ')+two(delta)+' vs mês anterior')+'</span><span>Meta <b>15</b></span></p></div></div>'+
  '<h3 class="ssc-sup-meta-sub">Indicadores que mais afastaram a pontuação máxima</h3>'+
  (gapList?'<div class="ssc-sup-gaps">'+gapList+'</div>':'<p class="ssc-sup-meta-empty">'+(hasPoints?'Todos os indicadores com pontuação máxima.':'Pontuação por indicador não publicada nesta competência.')+'</p>')+'</section>';
 const topThree=noteworthy.slice(0,3),maxLoss=Math.max(1,...topThree.map(v=>v.loss));
 const readings='<section class="card ssc-sup-top3"><div class="ssc-sup-section-head"><div><span class="ssc-sup-eyebrow">VISÃO GERENCIAL</span><h2>Top 3 desvios operacionais</h2><p>Coordenações com o maior percentual desfavorável nas variáveis ligadas aos indicadores da Superintendência.</p></div></div>'+
  (topThree.length?'<div class="ssc-sup-top3-grid">'+topThree.map((v,i)=>'<article><span class="rk">'+(i+1)+'º</span><div><small>'+escapeHTML(v.ind)+'</small><h3>'+escapeHTML(v.reg)+' · '+escapeHTML(sscShort(v.coord))+'</h3><p>'+escapeHTML(v.indicador)+'</p>'+
   '<div class="ssc-sup-top3-bar"><i style="width:'+Math.max(6,v.loss/maxLoss*100)+'%"></i></div><b>'+two(v.loss)+'% desfavorável</b></div></article>').join('')+'</div>'
   :'<p class="ssc-sup-meta-empty">Nenhum desvio desfavorável nas correspondências disponíveis.</p>')+'</section>';
 const trends='<section class="card ssc-sup-trend"><div class="ssc-sup-section-head"><div><span class="ssc-sup-eyebrow">EVOLUÇÃO TEMPORAL</span><h2>Histórico da nota oficial</h2><p>Notas mensais publicadas · gráfico interativo com Meta 15 e média histórica.</p></div></div><div class="ssc-sup-trend-legend"><span><i></i>Nota oficial</span><span><em></em>Meta 15</span><span>Média histórica</span></div><div id="sscSupTrendChart" class="ssc-sup-trend-chart v41-lc"></div></section>';
 box.innerHTML=kpiHTML+table+'<div class="ssc-sup-lower-grid">'+trends+metaPanel+'</div>'+readings;
 if(!box.dataset.supDiagBound){
  box.addEventListener('click',event=>{
   const focus=event.target.closest('[data-sup-focus]');
   if(focus){
    const idx=Number(focus.dataset.supFocus);
    const trigger=box.querySelector('[data-sup-toggle="'+idx+'"]');
    if(trigger){if(trigger.getAttribute('aria-expanded')!=='true')trigger.click();trigger.scrollIntoView({behavior:'smooth',block:'center'});}
    return;
   }
   const jb=event.target.closest('[data-sup-just]');
   if(jb){window.__SSC_JUST_API?.open(jb.dataset.supJust);return;}
   const trigger=event.target.closest('[data-sup-toggle]');
   if(!trigger||!box.contains(trigger)||!rows[Number(trigger.dataset.supToggle)]?.bad.length)return;
   const idx=trigger.dataset.supToggle,detail=box.querySelector('#sscSupDetail'+idx);
   if(!detail)return;
   const open=detail.hidden;
   detail.hidden=!open;trigger.setAttribute('aria-expanded',String(open));
   trigger.closest('tr')?.classList.toggle('expanded',open);
  });
  box.dataset.supDiagBound='1';
 }
 const chart=$('sscSupTrendChart');
 if(chart&&window.__SSC_RENDER_SUPER_TREND)
  window.__SSC_RENDER_SUPER_TREND(chart,notes.map(x=>({competencia:x.competencia,score:num(x.score)})));
}

function montarOnepageRR(){
 if(!perfil?.aprovado||!['criador','superint','gerente','coordenador'].includes(perfil.perfil))return;
 const nav=document.querySelector('.side-nav'),main=document.querySelector('.main');
 if(!nav||!main)return;
 if(!$('view-rr-onepage')){
  addSection('rr-onepage','Onepage','<div class="ssc-sup-page">'+sscRelHTML('sscOpRr',{eyebrow:'GESTÃO DE PERFORMANCE · ONEPAGE',titulo:'Informe Executivo',texto:'Onepage publicado da Superintendência.'})+'</div>');
 }
 sscRelPdf('sscOpRr');
 const children=$('sscRRSidebarChildren')||nav.querySelector('.ssc-rr-sidebar-group .cal-sidebar-children');
 if(!children)return;
 let item=nav.querySelector('.nav-item[data-view="rr-onepage"]');
 if(!item){
  item=document.createElement('div');item.dataset.view='rr-onepage';
  item.addEventListener('click',()=>navegar('rr-onepage'));
 }
 item.classList.add('nav-item','cal-sidebar-child','ssc-rr-child');
 item.title='Onepage';
 item.setAttribute('aria-label','Onepage');
 item.innerHTML='<span class="cal-child-dot" aria-hidden="true"></span><span class="ssc-nav-label">Onepage</span>';
 const first=children.querySelector('[data-view="general"]');
 if(first)children.insertBefore(item,first.nextSibling);else children.prepend(item);
}
function montarMenuRRComite(){
 const nav=document.querySelector('.side-nav');
 if(!nav)return;
 montarOnepageRR();
 if(nav.querySelector('.ssc-rr-sidebar-group'))return;
 if(!$('view-rr-speech'))addSection('rr-speech','Speech','<div class="ssc-sup-page" id="sscRrSpeechRoot"></div>');
 if(!$('view-rr-pleitos-orcamento'))addSection('rr-pleitos-orcamento','Pleitos Contratuais e Orçamento',sscPleitosOrcamentoHTML('RR'));
 const keys=[['general','Visão Executiva'],['rr-onepage','Onepage'],['tables','Análise de Indicadores'],['evolution','Evolução Histórica'],['comparison','Paralelo'],['conference','Memória de Cálculo'],['rr-span','Span of Control'],['rr-speech','Speech'],['rr-pleitos-orcamento','Pleitos Contratuais e Orçamento']];
 const group=document.createElement('div');group.className='cal-sidebar-group ssc-rr-sidebar-group';
 const parent=document.createElement('button');parent.type='button';
 parent.className='nav-item cal-sidebar-parent ssc-rr-sidebar-parent';
 parent.setAttribute('aria-expanded','false');parent.setAttribute('aria-controls','sscRRSidebarChildren');
 parent.innerHTML='<span class="nav-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 20V11M10 20V5M16 20V13M22 20V8M2 21h22"/></svg></span><span class="ssc-nav-label">Gestão de Performance</span><svg class="cal-sidebar-chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';
 const children=document.createElement('div');children.className='cal-sidebar-children';children.id='sscRRSidebarChildren';children.hidden=true;
 keys.forEach(([view,label])=>{
  const item=nav.querySelector('.nav-item[data-view="'+view+'"]');if(!item)return;
  item.className='nav-item cal-sidebar-child ssc-rr-child';
  item.innerHTML='<span class="cal-child-dot" aria-hidden="true"></span><span class="ssc-nav-label">'+label+'</span>';
  item.title=label;
  children.appendChild(item);
 });
 const rrFixo=['gerente','coordenador'].includes(perfil?.perfil);
 const expand=on=>{const yes=rrFixo||Boolean(on);group.classList.toggle('expanded',yes);children.hidden=!yes;parent.setAttribute('aria-expanded',String(yes))};
 parent.addEventListener('click',()=>{montarOnepageRR();expand(!group.classList.contains('expanded'));});
 group.append(parent,children);
 if(rrFixo){expand(true);parent.setAttribute('aria-disabled','true');parent.querySelector('.cal-sidebar-chevron')?.remove();}
 const sup=nav.querySelector('.ssc-sup-sidebar-group');
 nav.insertBefore(group,sup?sup.nextSibling:nav.firstChild);
 montarOnepageRR();
 window.__SSC_RR_SIDEBAR_SYNC=view=>{group.classList.toggle('cal-current',keys.some(x=>x[0]===view));if(rrFixo||keys.some(x=>x[0]===view))expand(true)};
 if(!acessoComite())return;
 const committee=document.createElement('div');committee.className='cal-sidebar-group ssc-committee-sidebar-group';
 const button=document.createElement('button');button.type='button';button.className='nav-item cal-sidebar-parent ssc-committee-sidebar-parent';
 button.dataset.view='comite';button.title='Comitê Operacional';
 button.innerHTML='<span class="nav-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 21V7l8-4 8 4v14M8 10h8M8 14h8M8 18h8"/></svg></span><span class="ssc-nav-label">Comitê</span>';
 committee.append(button);nav.insertBefore(committee,group.nextSibling);
 const main=document.querySelector('.main');
 const page=document.createElement('section');page.className='view-section';page.id='view-comite';
 page.innerHTML='<div id="sscComiteRoot" class="ssc-cm"></div>';
 main?.appendChild(page);
 button.addEventListener('click',()=>navegar('comite'));
}
// =====================================================================
// SSC dez/2026 — Superintendência (Onepage, Speech, Span of Control),
// RR (Span of Control), Comitê e Administração.
// Integração com Supabase das partes novas: etapa futura (ver "TODO Supabase").
// =====================================================================
const SSC_REGIONAIS=['Baixada','Centro Sul','Leste','Oeste','Vale'];
const sscShort=c=>c==='Projetos Especiais e Grandes Clientes'?'Grandes Clientes':c;
const sscIniciais=n=>String(n||'?').trim().split(/\s+/).filter(Boolean).slice(0,2).map(p=>p[0]).join('').toUpperCase()||'?';

// Move um item criado por addSection para dentro de um grupo do menu lateral.
function sscMoverParaGrupo(view,label,childrenId,cls){
 const item=document.querySelector('.side-nav .nav-item[data-view="'+view+'"]'),children=$(childrenId);
 if(!item||!children)return;
 item.className='nav-item cal-sidebar-child '+cls;
 item.innerHTML='<span class="cal-child-dot" aria-hidden="true"></span><span class="ssc-nav-label">'+escapeHTML(label)+'</span>';
 item.title=label;children.appendChild(item);
}

// ---------- Relatórios gerenciais privados (Onepage e Span of Control) ----------
// Conteúdo integral dos HTMLs originais armazenado em ssc_relatorios_html com RLS.
// O GitHub hospeda somente a interface, nunca os relatórios confidenciais.
const sscSlug=v=>String(v||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'');
function sscRelHTML(id,{eyebrow,titulo,texto,extra=''}){
 return '<div class="ssc-op-head"><div><div class="ssc-cm-eyebrow">'+escapeHTML(eyebrow)+'</div><h2>'+escapeHTML(titulo)+'</h2><p id="'+id+'Status">'+escapeHTML(texto)+'</p></div>'+
  '<div class="ssc-op-actions">'+extra+'<button type="button" class="ssc-op-btn primary" id="'+id+'Pdf" disabled>Exportar PDF</button></div></div><div id="'+id+'Box"></div>';
}

const SSC_OP_EDITOR={competencia:null,versao:null,doc:null,items:[],request:0};
const SSC_OP_SLOT_NAMES={LPV:'LPV',IPV:'IPV',IPP:'IPP - Performance das Equipes',IQG:'IQG – Índice de Qualidade Geral',CAPEX:'CAPEX (R$ MM)',OPEX:'OPEX (R$ MM)',PRAZO:'% Atendimento no prazo (serv. regulados)',ARREC:'Arrecadação (R$ MM)',ERRO_LEITURA:'Erro de leitura',NAO_LIDOS:'Clientes não lidos',ADERENCIA:'Aderência de entrega de fatura',CORTE:'Corte no disjuntor',PF_PERDAS:'Plano físico – Perdas',PF_CORE:'Plano físico – Core',IEN:'IEN (GWh)','BLOCO:AIS':'AIS% REALIZADO R$',IRL:'IRL'};
async function sscPreferredVersion(comp,opts={}){
 const api=window.__SSC_MONTHLY;
 if(!api?.preferredVersion)throw Error('Módulo de apuração indisponível.');
 return api.preferredVersion(comp,opts);
}
function sscOpCommentNodes(doc,versao){
 // IRL: reutiliza o espaço de justificativa no fim do bloco Segurança.
 const blocoSeg=doc?.querySelector('[data-slot="BLOCO:Segurança"]');
 const legenda=doc?.querySelector('.seg-linha')?.closest('.sec')?.querySelector('.legenda-irl');
 let irl=doc?.querySelector('[data-slot="IRL"]');
 if(!irl&&blocoSeg){
  blocoSeg.dataset.slot='IRL';blocoSeg.dataset.nome='IRL';
 }else if(legenda&&!irl){
  irl=doc.createElement('div');irl.className='slot slot-bloco';irl.dataset.slot='IRL';irl.dataset.nome='IRL';
  legenda.insertAdjacentElement('afterend',irl);
 }else if(legenda&&irl&&!legenda.parentElement.contains(irl)){
  legenda.insertAdjacentElement('afterend',irl);
 }
 const slots=[...(doc?.querySelectorAll('[data-slot]')||[])].filter(el=>Object.hasOwn(SSC_OP_SLOT_NAMES,el.dataset.slot));
 if(slots.length)return slots.map((slot,index)=>{
  const code=slot.dataset.slot,title=SSC_OP_SLOT_NAMES[code];
  let el=slot.querySelector('[data-ssc-monthly-comment]');
  if(!el){
   el=doc.createElement('div');el.dataset.sscMonthlyComment='1';
   el.style.cssText='white-space:pre-wrap;overflow-wrap:anywhere;font:500 11px/1.4 Inter,Arial,sans-serif;background:#FFF4E4;color:#493722;border:1px solid #F3DDBE;border-radius:6px;padding:8px;margin-top:7px;text-align:left;';
   slot.appendChild(el);
  }
  return {el,index,title,key:'mensal:'+versao+':'+code,original:''};
 });
 return [...(doc?.querySelectorAll('.just')||[])].map((el,index)=>{
  const panel=el.closest('.painel,.reg-card,.sec')||el.parentElement;
  const title=panel?.querySelector('.painel-cab .chip,.sec-cab h3,.reg-head h3')?.textContent?.trim()||'Comentário '+(index+1);
  if(el.dataset.sscOriginal===undefined)el.dataset.sscOriginal=el.textContent?.trim()||'';
  return {el,index,title,key:'mensal:'+versao+':'+title.slice(0,125)+'__'+index,original:el.dataset.sscOriginal};
 });
}
function sscOpResize(doc,id='sscOp'){
 const fr=$(id+'Box')?.querySelector('iframe');if(!fr||fr.contentDocument!==doc)return;
 const root=doc.documentElement;fr.style.height=Math.max(620,Math.ceil(root.scrollHeight)+12)+'px';
}
async function sscOpApplyComments(doc,comp,versao){
 const seq=++SSC_OP_EDITOR.request;
 SSC_OP_EDITOR.items=[];SSC_OP_EDITOR.doc=doc;SSC_OP_EDITOR.competencia=comp;SSC_OP_EDITOR.versao=versao;
 const status=$('sscOpCommentStatus');
 if(status)status.textContent='Carregando comentários '+(versao==='total'?'Fechamento':'Parcial')+'…';
 const api=window.__SSC_MONTHLY;
 if(!api?.getOnepageSuggestions)throw Error('Módulo mensal indisponível.');
 const [suggestions,savedResult]=await Promise.all([api.getOnepageSuggestions(comp,versao),db.from('ssc_onepage_justificativas').select('chave,texto,origem').eq('competencia',comp)]);
 if(seq!==SSC_OP_EDITOR.request||$('sscOpBox')?.querySelector('iframe')?.contentDocument!==doc)return;
 if(savedResult.error)throw savedResult.error;
 const saved=new Map((savedResult.data||[]).map(x=>[x.chave,x]));
 const nodes=sscOpCommentNodes(doc,versao);
 SSC_OP_EDITOR.items=nodes.map(({el,index,key,title,original})=>{
  const suggested=suggestions.get(api.monthlyIndicatorKey(title))||'';
  const manual=saved.get(key);
  const reviewed=manual?.origem==='manual';
  const current=reviewed?String(manual.texto||''):(suggested||original);
  el.textContent=current;
  if(el.dataset.sscMonthlyComment==='1')el.hidden=!current;
  el.dataset.sscOpKey=key;
  return {index,key,title,original,suggested,text:current,origem:reviewed?'manual':suggested?'analitico':'arquivo'};
 });
 if(status)status.textContent='Comentários: '+(versao==='total'?'Fechamento':'Parcial')+' · '+SSC_OP_EDITOR.items.filter(i=>i.suggested).length+' indicadores com comentários mensais · sínteses do assistente quando disponíveis. Números e gráficos: HTML publicado.';
 sscOpResize(doc);
 if(perfil?.aprovado&&['criador','superint'].includes(perfil.perfil)){
  const payload={competencia:comp,versao,sugestoes:Object.fromEntries(suggestions),manuais:Object.fromEntries(SSC_OP_EDITOR.items.filter(x=>x.origem==='manual').map(x=>[x.key,x.text])),atualizado_em:new Date().toISOString()};
  const result=await db.from('ssc_onepage_comentarios_publicados').upsert(payload,{onConflict:'competencia,versao'});
  if(result.error){console.error(result.error);if(seq===SSC_OP_EDITOR.request&&status)status.textContent+=' · Falha ao sincronizar a versão de leitura.';}
 }
}
async function sscOpLoadReadOnly(frame,comp,versao){
 const doc=frame.contentDocument;
 const result=await db.from('ssc_onepage_comentarios_publicados').select('versao,sugestoes,manuais').eq('competencia',comp).eq('versao',versao).limit(1);
 if(result.error)throw result.error;
 if($('sscOpRrBox')?.querySelector('iframe')!==frame||frame.contentDocument!==doc)return;
 const report=result.data?.find(r=>r.versao===versao);
 if(!report){$('sscOpRrStatus').textContent+=' · Comentários mensais ainda não publicados.';return;}
 const norm=window.__SSC_MONTHLY?.monthlyIndicatorKey||((v)=>String(v||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/[^A-Z0-9]+/g,' ').trim().replace(/^IQG INDICE DE QUALIDADE GERAL SLA$/,'IQG INDICE DE QUALIDADE GERAL'));
 for(const {el,title,key,original} of sscOpCommentNodes(doc,report.versao)){
  const current=Object.hasOwn(report.manuais||{},key)?String(report.manuais[key]||''):String(report.sugestoes?.[norm(title)]||original);
  el.textContent=current;
  if(el.dataset.sscMonthlyComment==='1')el.hidden=!current;
 }
 $('sscOpRrStatus').textContent+=' · '+(report.versao==='total'?'Fechamento':'Parcial');
 sscOpResize(doc,'sscOpRr');
}
async function sscOpRefreshComments(){
 const frame=$('sscOpBox')?.querySelector('iframe'),comp=$('sscOpStatus')?.dataset.competencia,versao=$('sscOpCommentVersion')?.value;
 if(!frame?.contentDocument||!comp||!versao)return;
 document.getElementById('sscOpEditDialog')?.remove();
 try{await sscOpApplyComments(frame.contentDocument,comp,versao);}
 catch(err){if($('sscOpCommentStatus'))$('sscOpCommentStatus').textContent='Falha ao consultar comentários: '+(err.message||err);console.error(err);}
}
function sscOpEditorOpen(){
 const iframe=$('sscOpBox')?.querySelector('iframe'),doc=iframe?.contentDocument;
 if(!doc||SSC_OP_EDITOR.doc!==doc||!SSC_OP_EDITOR.items.length){alert('Abra o Onepage antes de editar.');return;}
 document.getElementById('sscOpEditDialog')?.remove();
 const overlay=document.createElement('div');overlay.id='sscOpEditDialog';
 overlay.className='ssc-op-editor-overlay';
 const context={doc,comp:SSC_OP_EDITOR.competencia,versao:SSC_OP_EDITOR.versao,items:SSC_OP_EDITOR.items.map(x=>({...x}))};
 const rows=context.items.map((item,i)=>{
  return '<article class="ssc-op-edit-row"><div class="ssc-op-edit-row-head"><b>'+escapeHTML(item.title)+'</b><span>'+escapeHTML(item.origem==='manual'?'Editado':item.suggested?'Consolidação mensal':'Arquivo original')+'</span></div>'+
   '<textarea data-op-edit-index="'+i+'" maxlength="12000" rows="4" aria-label="Justificativa de '+escapeHTML(item.title)+'">'+escapeHTML(item.text)+'</textarea>'+
   '<div class="ssc-op-edit-row-actions">'+(item.suggested?'<button type="button" data-op-use-analitico="'+i+'">Usar justificativa do Analítico</button>':'<small>Sem comentário mensal correspondente; edição manual permitida.</small>')+'</div></article>';
 }).join('');
 overlay.innerHTML='<div class="ssc-op-editor-panel" role="dialog" aria-modal="true" aria-label="Editar justificativas do Onepage">'+
  '<div class="ssc-op-editor-head"><div><h2>Editar justificativas do Onepage</h2><p>Competência '+escapeHTML(sscRelCompLabel(context.comp))+' · '+escapeHTML(context.versao==='total'?'Fechamento':'Parcial')+'. Alterações aparecem no HTML e no PDF, sem modificar a página Analítico.</p></div><button type="button" data-op-close>Fechar</button></div>'+
  '<div class="ssc-op-editor-content">'+rows+'</div><div class="ssc-op-editor-foot"><span id="sscOpEditorMessage" role="status"></span><button type="button" class="ssc-op-btn primary" data-op-save>Salvar justificativas</button></div></div>';
 document.body.appendChild(overlay);
 overlay.addEventListener('click',async event=>{
  if(event.target.closest('[data-op-close]')){overlay.remove();return;}
  const src=event.target.closest('[data-op-use-analitico]');
  if(src){const ix=Number(src.dataset.opUseAnalitico),v=context.items[ix]?.suggested;if(v!==null&&v!==undefined)overlay.querySelector('[data-op-edit-index="'+ix+'"]').value=v;return;}
  const save=event.target.closest('[data-op-save]');if(!save)return;
  save.disabled=true;const status=overlay.querySelector('#sscOpEditorMessage');status.textContent='Salvando no Supabase…';
  if(SSC_OP_EDITOR.doc!==context.doc||SSC_OP_EDITOR.competencia!==context.comp||SSC_OP_EDITOR.versao!==context.versao){overlay.remove();return;}
  const items=context.items.map((item,i)=>({...item,text:overlay.querySelector('[data-op-edit-index="'+i+'"]').value.trim()}));
  const payload=items.filter((item,i)=>item.text!==context.items[i].text).map(item=>({competencia:context.comp,chave:item.key,texto:item.text,origem:item.suggested&&item.text===item.suggested?'analitico':'manual',editado_por:perfil.usuario_id,atualizado_em:new Date().toISOString()}));
  if(!payload.length){overlay.remove();return;}
  const {error}=await db.from('ssc_onepage_justificativas').upsert(payload,{onConflict:'competencia,chave'});
  if(error){save.disabled=false;status.textContent='Falha ao salvar: '+error.message;return;}
  overlay.remove();await sscOpRefreshComments();
 });
}
function sscOpEditorButton(){
 const pdf=$('sscOpPdf');if(!pdf||$('sscOpEdit'))return;
 const controls=document.createElement('span');controls.className='ssc-mon-op-actions';controls.innerHTML='<label>Apuração dos comentários <select id="sscOpCommentVersion"><option value="parcial">Parcial</option><option value="total">Fechamento</option></select></label><button type="button" class="ssc-op-btn" id="sscOpRefreshComments">Atualizar justificativas</button><small id="sscOpCommentStatus" role="status"></small>';pdf.insertAdjacentElement('beforebegin',controls);
 controls.querySelector('select').addEventListener('change',sscOpRefreshComments);controls.querySelector('button').addEventListener('click',sscOpRefreshComments);
 const button=document.createElement('button');button.id='sscOpEdit';button.type='button';button.className='ssc-op-btn';button.textContent='Editar justificativas';
 button.addEventListener('click',sscOpEditorOpen);
 pdf.insertAdjacentElement('beforebegin',button);
}

const sscRelCompLabel=c=>/^\d{4}-\d{2}$/.test(c)?competenciaLabel(c):c;
async function sscRelLoad(id,tipo,rotulo,regiao='',requestedComp=''){
 const box=$(id+'Box'),pdf=$(id+'Pdf'),status=$(id+'Status');if(!box)return;
 const request=(box.__sscRelRequest||0)+1;box.__sscRelRequest=request;
 pdf.disabled=true;
 status.textContent='Carregando '+rotulo+'…';
 box.innerHTML='<div class="ssc-op-empty">Carregando '+escapeHTML(rotulo)+' do Supabase privado…</div>';
 const selected=$('sscSuperPeriodo')?.value||competencia;
 let result;
 try{
  let query=db.from('ssc_relatorios_html').select('competencia,html'+(tipo==='onepage_superintendencia'?',versao':'')).eq('tipo',tipo).eq('publicado',true).order('competencia',{ascending:false}).limit(1);
  if(tipo==='span_regional')query=query.eq('regiao',regiao);
  if(tipo==='onepage_superintendencia'){
   const list=await db.from('ssc_relatorios_html').select('competencia,versao').eq('tipo',tipo).eq('publicado',true).order('competencia',{ascending:false}).limit(2);
   if(box.__sscRelRequest!==request)return false;
   if(list.error)throw list.error;
   const reports=list.data||[];
   if(!reports.length){result={data:null};}
   else{
    const desired=requestedComp||status.dataset.competencia;
    const comp=reports.some(r=>r.competencia===desired)?desired:reports[0].competencia;
    let select=$(id+'Competencia');
    if(!select){
     const label=document.createElement('label');label.textContent='Onepage ';
     select=document.createElement('select');select.id=id+'Competencia';select.setAttribute('aria-label','Selecionar Onepage publicado');
     label.appendChild(select);pdf.insertAdjacentElement('beforebegin',label);
     select.addEventListener('change',()=>sscRelLoad(id,tipo,rotulo,regiao,select.value));
    }
    select.replaceChildren(...reports.map(r=>{const opt=document.createElement('option');opt.value=r.competencia;opt.textContent=sscRelCompLabel(r.competencia)+' · '+(r.versao==='total'?'Fechamento':r.versao==='parcial'?'Parcial':'Apuração não identificada');return opt;}));
    select.value=comp;query=query.eq('competencia',comp);
   }
  }
  if(!result)result=await query.maybeSingle();
 }catch(ex){result={error:ex};}
 if(box.__sscRelRequest!==request)return false;
 if(result.error){
  status.textContent='Falha ao carregar o relatório.';
  box.innerHTML='<div class="ssc-op-empty">Erro ao consultar o relatório protegido: '+escapeHTML(result.error.message||String(result.error))+'</div>';return false;
 }
 const report=result.data;
 if(!report?.html){
  status.textContent='Relatório indisponível.';
  box.innerHTML='<div class="ssc-op-empty">Ainda não foi publicado um arquivo '+escapeHTML(rotulo)+(regiao?' para '+escapeHTML(regiao):'')+'. O usuário não precisa procurar arquivos na pasta pública do GitHub.</div>';return false;
 }
 box.innerHTML='<iframe class="ssc-op-frame" sandbox="allow-scripts allow-same-origin allow-modals" title="'+escapeHTML(rotulo)+'"></iframe>';
 const fr=box.querySelector('iframe');
 fr.addEventListener('load',()=>{try{
  const doc=fr.contentDocument,el=doc.documentElement,w=fr.clientWidth,full=el.scrollWidth;
  const zoom=full>w+4?w/full:1;
  if(zoom<1)doc.body.style.zoom=zoom;
  fr.style.height=Math.max(620,Math.ceil(el.scrollHeight)+12)+'px';
 }catch(ex){console.warn('Ajuste visual do relatório:',ex)}},{once:true});
 fr.__sscHtml=report.html;
 if(tipo==='onepage_superintendencia'&&id==='sscOp'){
  sscOpEditorButton();
  window.__SSC_MONTHLY?.addOnepageButton?.();
  const cv=$('sscOpCommentVersion'),consolidar=$('sscOpConsolidarVersao');
  if(cv)cv.disabled=true;
  fr.addEventListener('load',async()=>{
   try{
    if(box.__sscRelRequest!==request)return;
    const preferred=report.versao;
    if(!['total','parcial'].includes(preferred))throw Error('Apuração do HTML não identificada.');
    if(box.__sscRelRequest!==request)return;
    if(cv){cv.value=preferred;cv.disabled=false;for(const opt of cv.options)opt.disabled=opt.value!==preferred;}
    if(consolidar){consolidar.value=preferred;for(const opt of consolidar.options)opt.disabled=opt.value!==preferred;}
    await sscOpRefreshComments();
   }catch(err){if(box.__sscRelRequest===request){if(cv)cv.disabled=false;const st=$('sscOpCommentStatus');if(st)st.textContent='Falha ao verificar apurações: '+(err.message||err);}}
  },{once:true});
 }
 if(tipo==='onepage_superintendencia'&&id==='sscOpRr'){
  fr.addEventListener('load',async()=>{
   try{await sscOpLoadReadOnly(fr,report.competencia,report.versao);}
   catch(err){console.error(err);if(box.__sscRelRequest===request)status.textContent+=' · Falha ao carregar comentários.';return;}
   if(box.__sscRelRequest===request)pdf.disabled=false;
  },{once:true});
 }else pdf.disabled=false;
 status.dataset.competencia=report.competencia;
 status.dataset.versao=report.versao||'';
 fr.srcdoc=report.html;
 status.textContent=rotulo+' publicado: '+sscRelCompLabel(report.competencia)+(tipo==='onepage_superintendencia'?' · '+(report.versao==='total'?'Fechamento':'Parcial'):'')+(selected!==report.competencia&&tipo==='onepage_superintendencia'?' · competência diferente da seleção dos Cards':'')+'.';
 return true;
}
async function sscOpPrint(frame){
 const source=frame?.contentDocument,main=source?.getElementById('onepage');
 if(!main)throw Error('O conteúdo do Onepage ainda não está disponível.');
 await source.fonts?.ready;
 const clone=source.documentElement.cloneNode(true);
 clone.querySelectorAll('script,#pg-print-css,#sscLongPagePrint,meta[http-equiv="refresh"]').forEach(el=>el.remove());
 clone.querySelector('body').style.removeProperty('zoom');
 const base=clone.querySelector('head');
 const style=source.createElement('style');style.id='sscLongPagePrint';
 style.textContent='html,body{margin:0!important;padding:0!important;height:auto!important;min-height:0!important;overflow:visible!important;zoom:1!important}#onepage{margin:0!important;max-width:none!important;overflow:visible!important}*{-webkit-print-color-adjust:exact!important;print-color-adjust:exact!important}';
 base.appendChild(style);
 const printFrame=document.createElement('iframe');
 printFrame.title='Onepage — impressão';printFrame.setAttribute('sandbox','allow-same-origin allow-modals');
 printFrame.style.cssText='position:fixed;left:-100000px;top:0;border:0;pointer-events:none;width:'+Math.max(1,main.offsetWidth)+'px;height:800px;';
 const cleanup=()=>printFrame.remove();
 try{
  const loaded=new Promise((resolve,reject)=>{printFrame.addEventListener('load',resolve,{once:true});printFrame.addEventListener('error',reject,{once:true});});
  printFrame.srcdoc='<!doctype html>'+clone.outerHTML;
  document.body.appendChild(printFrame);await loaded;
  const doc=printFrame.contentDocument,win=printFrame.contentWindow;
  await doc.fonts?.ready;
  const sheet=doc.getElementById('onepage');
  const rect=sheet.getBoundingClientRect();
  const width=Math.ceil(Math.max(rect.width,sheet.scrollWidth))+8;
  const height=Math.ceil(Math.max(rect.height,sheet.scrollHeight))+8;
  if(!Number.isFinite(width)||!Number.isFinite(height)||width<9||height<9)throw Error('Não foi possível medir o relatório.');
  const printStyle=doc.getElementById('sscLongPagePrint');
  printStyle.textContent+='@page{size:'+width+'px '+height+'px;margin:0!important}@media print{html,body{width:'+width+'px!important;min-width:0!important;height:auto!important;overflow:visible!important;background:none!important}#onepage{break-inside:avoid!important;page-break-inside:avoid!important}}';
  printFrame.style.width=width+'px';printFrame.style.height=height+'px';
  win.addEventListener('afterprint',cleanup,{once:true});
  win.focus();win.print();
 }catch(err){cleanup();throw err;}
}
function sscRelPdf(id){
 const button=$(id+'Pdf');if(!button||button.dataset.bound)return;button.dataset.bound='1';
 button.addEventListener('click',async()=>{
  const frame=$(id+'Box')?.querySelector('iframe'),doc=frame?.contentDocument;if(!doc)return;
  if(id==='sscOp'||id==='sscOpRr'){
   if(id==='sscOp'&&($('sscOpCommentVersion')?.disabled||$('sscOpCommentStatus')?.textContent?.startsWith('Carregando comentários'))){alert('Aguarde a atualização dos comentários antes de exportar.');return;}
   button.disabled=true;
   try{await sscOpPrint(frame)}catch(err){console.error(err);alert('Falha ao exportar o Onepage: '+(err.message||err));}
   finally{button.disabled=false}
   return;
  }
  let old=doc.getElementById('sscLongPagePrint');old?.remove();
  if(id==='sscSpanSup'){
   // PDF de UMA página, extensa, idêntica à tela: congela o layout atual.
   // Remove @page e regras só de impressão do HTML; as regras @media válidas na tela viram regras fixas.
   await doc.fonts?.ready;
   const win=frame.contentWindow;
   const freeze=(owner,list)=>{for(let i=list.length-1;i>=0;i--){const r=list[i];
    if(r.type===CSSRule.PAGE_RULE){owner.deleteRule(i);continue}
    if(r.type===CSSRule.MEDIA_RULE){freeze(r,r.cssRules);
     const txt=r.media.mediaText,on=!/\bprint\b/i.test(txt)&&win.matchMedia(txt).matches;
     const inner=on?[...r.cssRules].map(x=>x.cssText):[];owner.deleteRule(i);
     for(let k=inner.length-1;k>=0;k--){try{owner.insertRule(inner[k],i)}catch(_){}}}}};
   doc.body.style.zoom='';
   for(const sh of [...doc.styleSheets]){try{freeze(sh,sh.cssRules)}catch(_){}}
   const el=doc.documentElement,w=Math.ceil(el.scrollWidth),h=Math.ceil(Math.max(el.scrollHeight,doc.body.scrollHeight));
   const style=doc.createElement('style');style.id='sscLongPagePrint';
   style.textContent='@page{size:'+w+'px '+(h+4)+'px;margin:0}html{width:'+w+'px!important}*{-webkit-print-color-adjust:exact!important;print-color-adjust:exact!important}';
   doc.head.appendChild(style);
   // Depois de imprimir, recarrega o HTML original (layout responsivo e ajuste à largura da página).
   win.addEventListener('afterprint',()=>setTimeout(()=>{if(frame.__sscHtml){frame.addEventListener('load',()=>{try{const d=frame.contentDocument,e=d.documentElement,z=e.scrollWidth>frame.clientWidth+4?frame.clientWidth/e.scrollWidth:1;if(z<1)d.body.style.zoom=z}catch(_){}} ,{once:true});frame.srcdoc=frame.__sscHtml}},50),{once:true});
   win.focus();win.print();
   return;
  }
  if(id==='sscSpanRr'){
   // Usar página de PDF com dimensões calculadas pelo layout HTML, em vez de A3 multipágina.
   const sheet=doc.querySelector('.sheet')||doc.body;
   const oldZoom=doc.body.style.zoom;
   doc.body.style.zoom='';
   await doc.fonts?.ready;
   const width=Math.ceil(Math.max(sheet.scrollWidth,sheet.getBoundingClientRect().width));
   const height=Math.ceil(Math.max(sheet.scrollHeight,sheet.getBoundingClientRect().height));
   const mm=25.4/96;
   const widthMM=Math.min(5000,Math.ceil((width+8)*mm));
   const heightMM=Math.min(5000,Math.ceil((height+16)*mm));
   const style=doc.createElement('style');style.id='sscLongPagePrint';
   style.textContent='@page{size:'+widthMM+'mm '+heightMM+'mm;margin:0!important}'+
    '@media print{html,body{margin:0!important;padding:0!important;width:'+width+'px!important;min-height:0!important;overflow:visible!important;print-color-adjust:exact!important;-webkit-print-color-adjust:exact!important}'+
    '.sheet{width:'+width+'px!important;max-width:none!important;margin:0!important;box-shadow:none!important;overflow:visible!important;break-inside:avoid!important;page-break-inside:avoid!important}'+
    '.hero,.section,.panel,.metric,.reg-card,.coord{break-inside:avoid!important;print-color-adjust:exact!important;-webkit-print-color-adjust:exact!important}}';
   doc.head.appendChild(style);
   const clean=()=>{style.remove();doc.body.style.zoom=oldZoom};
   frame.contentWindow.addEventListener('afterprint',clean,{once:true});
   frame.contentWindow.focus();
   frame.contentWindow.print();
   return;
  }
  frame.contentWindow.focus();frame.contentWindow.print();
 });
}
function renderOnepageSup(){sscRelLoad('sscOp','onepage_superintendencia','Onepage')}
function renderOnepageRR(){if(perfil?.aprovado&&['criador','superint','gerente','coordenador'].includes(perfil.perfil))sscRelLoad('sscOpRr','onepage_superintendencia','Onepage')}
function renderSpanSup(){sscRelLoad('sscSpanSup','span_superintendencia','Span of Control')}
function renderSpanRR(){
 const allowed=acessoCompleto()?SSC_REGIONAIS:[perfil?.regiao].filter(r=>SSC_REGIONAIS.includes(r));
 const reg=$('sscSpanRrReg')?.value||allowed[0];
 if(!allowed.includes(reg)){const box=$('sscSpanRrBox');box.__sscRelRequest=(box.__sscRelRequest||0)+1;box.innerHTML='<div class="ssc-op-empty">Regional não autorizada ou não definida.</div>';$('sscSpanRrPdf').disabled=true;$('sscSpanRrStatus').textContent='Regional indisponível.';return}
 const title=$('sscSpanRrTitulo');if(title)title.textContent='Span of Control — Regional '+reg;
 sscRelLoad('sscSpanRr','span_regional','Span of Control da Regional '+reg,reg);
}
function sscConstrucoesHTML(area,assunto){
 return '<div class="ssc-sup-page"><div class="ssc-op-head"><div><div class="ssc-cm-eyebrow">'+escapeHTML(area.toUpperCase())+'</div>'+
 '<h2>'+escapeHTML(assunto)+'</h2><p>Espaço reservado para os indicadores e acompanhamento do módulo.</p></div></div>'+
 '<section class="card ssc-build-placeholder"><span aria-hidden="true">⚙</span><h3>Em construção</h3><p>'+escapeHTML(assunto)+' — '+escapeHTML(area)+'. Ainda não há dados publicados para este módulo.</p></section></div>';
}
function sscPleitosOrcamentoHTML(area){
 const id=area==='RR'?'rr':'sup';
 return '<div class="ssc-sup-page ssc-contract-budget" data-contract-budget="'+id+'">'+
 '<div class="ssc-op-head"><div><div class="ssc-cm-eyebrow">'+escapeHTML(area.toUpperCase())+'</div>'+
 '<h2>Pleitos Contratuais e Orçamento</h2><p>Dois módulos em uma única página, com informações independentes.</p></div></div>'+
 '<div class="ssc-sp-tabs" role="tablist" aria-label="Pleitos e orçamento">'+
 '<button type="button" role="tab" aria-selected="true" data-contract-tab="pleitos">Pleitos Contratuais</button>'+
 '<button type="button" role="tab" aria-selected="false" data-contract-tab="orcamento">Orçamento</button></div>'+
 '<div data-contract-panel="pleitos" role="tabpanel">'+sscConstrucoesHTML(area,'Pleitos Contratuais')+'</div>'+
 '<div data-contract-panel="orcamento" role="tabpanel" hidden>'+sscConstrucoesHTML(area,'Orçamento')+'</div></div>';
}
document.addEventListener('click',e=>{
 const button=e.target.closest('[data-contract-tab]');if(!button)return;
 const root=button.closest('[data-contract-budget]');if(!root)return;
 root.querySelectorAll('[data-contract-tab]').forEach(tab=>tab.setAttribute('aria-selected',String(tab===button)));
 root.querySelectorAll('[data-contract-panel]').forEach(panel=>{panel.hidden=panel.dataset.contractPanel!==button.dataset.contractTab;});
});
function montarPaginasNovasSuperintendencia(){
 if(!acessoCompleto()||$('view-sup-onepage'))return;
 addSection('sup-onepage','Onepage','<div class="ssc-sup-page">'+sscRelHTML('sscOp',{eyebrow:'SUPERINTENDÊNCIA · ONEPAGE',titulo:'Informe Executivo',
  texto:'Onepage gerado pelo script, com os valores e as justificativas mais recentes.'})+'</div>');
 addSection('sup-speech','Speech','<div class="ssc-sup-page" id="sscSpeechRoot"></div>');
 addSection('sup-pleitos-orcamento','Pleitos Contratuais e Orçamento',sscPleitosOrcamentoHTML('Superintendência'));
 addSection('sup-span','Span of Control','<div class="ssc-sup-page">'+sscRelHTML('sscSpanSup',{eyebrow:'SUPERINTENDÊNCIA · SPAN OF CONTROL',titulo:'Estrutura da Superintendência',
  texto:'Todas as regionais: estrutura, span por regional e por coordenação.'})+'</div>');
 for(const [v,l] of [['sup-onepage','Onepage'],['sup-speech','Speech'],['sup-span','Span of Control'],['sup-pleitos-orcamento','Pleitos Contratuais e Orçamento']])sscMoverParaGrupo(v,l,'sscSupSidebarChildren','ssc-sup-child');
 sscRelPdf('sscOp');sscRelPdf('sscSpanSup');
}
function montarSpanRR(){
 if($('view-rr-span'))return;
 const regs=acessoCompleto()?SSC_REGIONAIS:[perfil.regiao].filter(Boolean);
 const extra='<label for="sscSpanRrReg" style="display:inline-flex;align-items:center;gap:8px;font-size:12px;font-weight:700">Regional <select id="sscSpanRrReg" class="ssc-op-btn" aria-label="Regional"'+(regs.length<=1?' disabled':'')+'>'+regs.map(r=>'<option value="'+escapeHTML(r)+'">'+escapeHTML(r)+'</option>').join('')+'</select></label>';
 addSection('rr-span','Span of Control',sscRelHTML('sscSpanRr',{eyebrow:'RR · SPAN OF CONTROL',titulo:'Span of Control da Regional',
  texto:'Somente os dados da regional, sem comparação com as demais.',extra}));
 const h=document.querySelector('#view-rr-span .ssc-op-head h2');if(h)h.id='sscSpanRrTitulo';
 $('sscSpanRrReg')?.addEventListener('change',renderSpanRR);
 sscRelPdf('sscSpanRr');
}

// ---------- Speech gerencial por variável: Onepage + Supabase ----------
const SSC_SPEECH={supTab:'resumo',cur:'',page:'sup-speech',comp:'2026-11',versao:'total',versionContext:'',reg:'Baixada',edit:'',mode:'indicadores',rows:[],reports:[],history:[],loaded:'',loading:null,error:''};
const sscSpKey=()=>SSC_SPEECH.comp+'|'+SSC_SPEECH.versao+'|'+SSC_SPEECH.page+'|'+SSC_SPEECH.reg;
function sscSpEsc(s){return escapeHTML(String(s??''));}
function sscSpNorm(s){return String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/[^A-Z0-9]+/g,' ').trim();}
function sscSpSource(r){
 const v=r?.valores||{};
 const match=(...keys)=>Object.entries(v).find(([k,val])=>keys.some(x=>sscSpNorm(x)===sscSpNorm(k))&&val!==null&&val!=='')?.[1];
 const cls=Object.keys(v).find(k=>/DESFAVORAVEL|FAVORAVEL|NA META/.test(sscSpNorm(k)));
 return {plan:match('Plan.','Planejado','Meta','Orçado')||'—',real:match('Real','Realizado')||'—',status:cls?(cls+': '+v[cls]):'Sem classificação',kind:cls?/DESFAVORAVEL/.test(sscSpNorm(cls))?'bad':'good':'neutral'};
}
function sscSpHistRows(indicador){
 // O histórico de Avanço acumulado não é equivalente ao valor parcial do Onepage.
 const key=sscSpNorm(indicador),group=new Map();
 // Mapeamento explícito: somente séries conceitualmente equivalentes.
 const equivalents={
  'CAPEX R MM':['CAPEX DA DIRETORIA DE DISTRIBUICAO'],
  'OPEX R MM':['PMSO DA SUPTCIA DE SERVICOS COMERCIAIS'],
  'ERRO DE LEITURA':['ERRO DE LEITURA'],
  'CLIENTES NAO LIDOS':['REDUCAO DE NAO LIDOS'],
  'ARRECADACAO R MM':['ARRECADACAO TOTAL EM 12 MESES']
 };
 const targets=equivalents[key]||[key];
 SSC_SPEECH.history.filter(r=>targets.includes(sscSpNorm(r.indicador))).forEach(r=>{
  const a=r.dados?.['Avanço']==null?NaN:Number(r.dados['Avanço']),p=r.dados?.Planejado==null?NaN:Number(r.dados.Planejado),real=r.dados?.Realizado==null?NaN:Number(r.dados.Realizado);
  const n=Number.isFinite(a)?a:Number.isFinite(p)&&p!==0&&Number.isFinite(real)?real/p:null;
  if(n===null||!Number.isFinite(n))return;
  if(!group.has(r.competencia))group.set(r.competencia,[]);
  group.get(r.competencia).push(n);
 });
 // Não calcular médias entre coordenações diferentes sem ponderação validada.
 return [...group.entries()].filter(([,v])=>v.length===1).map(([competencia,v])=>({competencia,avanco:v[0]})).sort((a,b)=>a.competencia.localeCompare(b.competencia));
}
function sscSpHistText(indicador){
 const series=sscSpHistRows(indicador);
 if(!series.length)return 'Não há série histórica acumulada com nome equivalente e uma única origem para este indicador; nenhuma tendência foi inferida.';
 const lastThree=series.slice(-3),first=lastThree[0],last=lastThree.at(-1);
 const pct=n=>(n*100).toLocaleString('pt-BR',{minimumFractionDigits:1,maximumFractionDigits:1})+'%';
 const diff=(last.avanco-first.avanco)*100,avg=lastThree.reduce((v,r)=>v+r.avanco,0)/lastThree.length;
 const trend=lastThree.length>1?'Variação no avanço entre o primeiro e o último registro do recorte: '+(diff>=0?'+':'')+diff.toLocaleString('pt-BR',{maximumFractionDigits:2})+' pontos percentuais. ':'';
 return 'Histórico acumulado ('+lastThree.length+' competência(s)): '+lastThree.map(x=>x.competencia.slice(5)+'/'+x.competencia.slice(0,4)+' '+pct(x.avanco)).join('; ')+'. Média do avanço no recorte: '+pct(avg)+'. '+trend+'Estes valores são acumulados e não devem ser comparados diretamente com a parcial do Onepage.';
}
function sscSpFallback(r,indicador){
 const name=indicador||r?.indicador||'indicador',history=sscSpHistText(name);
 if(!r)return 'Para '+name+', não há resultado desta apuração no Onepage consolidado. '+history+' Não atribuir causas ou encaminhamentos sem dados validados.';
 const v=sscSpSource(r);
 const intro='Em '+competenciaLabel(SSC_SPEECH.comp)+' ('+(SSC_SPEECH.versao==='total'?'Fechamento':'Parcial')+'), '+name+': realizado '+v.real+' diante de planejado/meta '+v.plan+'. Classificação da fonte: '+v.status+'. ';
 if(v.kind==='good')return intro+'Meta atingida conforme a classificação publicada. Valorizar o resultado e a trajetória, sem cobrar justificativa corretiva. '+history;
 if(v.kind==='bad')return intro+history+' '+(r.justificativa?'Justificativa informada na origem: '+r.justificativa+'.':'Ainda não há justificativa validada para o desvio.')+' Qualquer encaminhamento deverá ser confirmado pela gestão.';
 return intro+history+' A fonte não permite afirmar que a meta foi atingida ou descumprida. '+(r.justificativa?'Comentário informado na origem: '+r.justificativa+'.':'');
}
async function sscSpLoad(){
 const key=sscSpKey();if(SSC_SPEECH.loaded===key)return;
 if(SSC_SPEECH.loading){await SSC_SPEECH.loading;if(key!==sscSpKey()||SSC_SPEECH.loaded===key)return;return sscSpLoad();}
 const comp=SSC_SPEECH.comp,versao=SSC_SPEECH.versao,scope=SSC_SPEECH.page==='rr-speech'?SSC_SPEECH.reg:'Superintendência';
 SSC_SPEECH.loading=(async()=>{
  const [reports,monthly,historical]=await Promise.all([
   db.from('ssc_speech').select('competencia,versao,escopo,indicador,discurso,positivo,atencao,encaminhamento,ordem,origem,revisado,editado,atualizado_em')
    .eq('competencia',comp).eq('versao',versao),
   db.from('ssc_mensal_consolidado').select('competencia,versao,indicador,ordem,valores,justificativa').eq('competencia',comp).eq('versao',versao).order('ordem'),
   db.from('indicadores_mensais').select('competencia,regiao,coordenacao,indicador,dados').eq('regiao',scope).lt('competencia',comp).order('competencia',{ascending:false}).limit(900)
  ]);
  if(reports.error)throw reports.error;if(monthly.error)throw monthly.error;if(historical.error)throw historical.error;
  if(key!==sscSpKey())return;
  SSC_SPEECH.reports=reports.data||[];SSC_SPEECH.rows=monthly.data||[];SSC_SPEECH.history=historical.data||[];SSC_SPEECH.loaded=key;SSC_SPEECH.error='';
 })();
 try{await SSC_SPEECH.loading}finally{SSC_SPEECH.loading=null;}
}
function sscSpIndicators(scope){
 const items=new Map(),add=(name,ord,row=null)=>{
  if(!name)return;const k=sscSpNorm(name);
  if(!items.has(k))items.set(k,{name,order:ord,row});
 };
 if(scope==='Superintendência'){
  SSC_SPEECH.rows.forEach((r,i)=>add(r.indicador,r.ordem||i+1,r));
  superIndicadores.filter(x=>x.competencia===SSC_SPEECH.comp&&x.indicador!=='SCORE DO CARD').forEach((r,i)=>add(r.indicador,100+i));
 }else{
  const api=window.__SSC_JUST_API,rr=api?.rows?.()||[];
  rr.filter(r=>r['Região']===scope).forEach((r,i)=>add(r['Indicador'],i+1));
 }
 SSC_SPEECH.reports.filter(x=>x.escopo===scope&&x.indicador!==SSC_EXEC_KEY).forEach(x=>add(x.indicador,x.ordem||999));
 return [...items.values()].sort((a,b)=>a.order-b.order);
}
function sscSpItems(scope){
 return sscSpIndicators(scope).map(x=>{
  const report=SSC_SPEECH.reports.find(v=>v.escopo===scope&&sscSpNorm(v.indicador)===sscSpNorm(x.name));
  // O consolidado mensal é da Superintendência: não atribuir os valores às regionais.
  const source=scope==='Superintendência'?(x.row||SSC_SPEECH.rows.find(v=>sscSpNorm(v.indicador)===sscSpNorm(x.name))):null;
  const manuallyEdited=Boolean(report?.editado||report?.revisado);
  return {...x,report,source,discurso:report?.discurso?.trim()?report.discurso:sscSpFallback(source,x.name)};
 });
}
function sscSpDocument(items,scope){
 const count=items.length,approved=items.filter(x=>x.report?.revisado).length;
 return '<article class="ssc-sp-document"><header><small>SUPERINTENDÊNCIA DE SERVIÇOS COMERCIAIS · SPEECH</small><h1>Discurso gerencial — '+sscSpEsc(competenciaLabel(SSC_SPEECH.comp))+'</h1>'+
 '<p>'+sscSpEsc(scope)+' · Apuração '+sscSpEsc(SSC_SPEECH.versao==='total'?'Fechamento':'Parcial')+'</p></header>'+
 '<section><h2>Abertura da reunião</h2><p>Apresentaremos '+count+' indicadores da competência, distinguindo resultados e justificativas provenientes das fontes mensais. Há '+approved+' discursos revisados e '+(count-approved)+' pendentes de validação.</p></section>'+
 items.map((x,i)=>'<section class="ssc-sp-document-item"><small>INDICADOR '+(i+1)+' · '+(x.report?.revisado?'APROVADO':'RASCUNHO NÃO REVISADO')+'</small>'+
 '<h2>'+sscSpEsc(x.name)+'</h2><p>'+sscSpEsc(x.discurso).replaceAll('\n','<br>')+'</p>'+
 (x.report?.encaminhamento?'<p><strong>Encaminhamento:</strong> '+sscSpEsc(x.report.encaminhamento)+'</p>':'')+'</section>').join('')+
 '<section><h2>Encerramento</h2><p>Resultados acima da meta não exigem justificativa corretiva. O histórico acumulado é apenas uma referência de trajetória e só é apresentado quando há correspondência segura. Encaminhamentos são ações gerenciais opcionais.</p></section></article>';
}
let sscRrSpeechSeq=0,sscSpeechPreferenceSeq=0;
async function sscSpeechPrefer(scope){
 const comp=SSC_SPEECH.comp,context=scope+'|'+comp;
 if(SSC_SPEECH.versionContext===context)return true;
 const seq=++sscSpeechPreferenceSeq;
 const version=await sscPreferredVersion(comp,{regiao:scope==='Superintendência'?null:scope,speechScope:scope});
 if(seq!==sscSpeechPreferenceSeq||SSC_SPEECH.comp!==comp)return false;
 SSC_SPEECH.versao=version;SSC_SPEECH.versionContext=context;SSC_SPEECH.loaded='';
 return true;
}
async function renderSpeech(pagina='sup-speech'){
 if(pagina!=='rr-speech')return renderSpeechSup();
 const root=$('sscRrSpeechRoot');if(!root)return;
 const scopes=acessoCompleto()?SSC_REGIONAIS:[perfil?.regiao].filter(Boolean);
 if(!scopes.length){root.textContent='Nenhuma regional disponível para este perfil.';return;}
 if(SSC_SPEECH.page!==pagina){SSC_SPEECH.page=pagina;SSC_SPEECH.loaded='';SSC_SPEECH.edit='';}
 if(!scopes.includes(SSC_SPEECH.reg))SSC_SPEECH.reg=scopes[0];
 const scope=SSC_SPEECH.reg;
 try{if(!await sscSpeechPrefer(scope))return;}catch(e){root.textContent='Não foi possível consultar apurações: '+(e.message||e);return;}
 if(SSC_SPEECH.page!==pagina||SSC_SPEECH.reg!==scope)return;
 const comp=SSC_SPEECH.comp,versao=SSC_SPEECH.versao,seq=++sscRrSpeechSeq;
 const opts=[...new Set([comp,'2026-11',...(typeof competenciasDisponiveis!=='undefined'?competenciasDisponiveis:[]),...notasMensais.map(x=>x.competencia)])].filter(Boolean).sort().reverse();
 const option=(v,label,selected)=>'<option value="'+sscSpEsc(v)+'"'+(v===selected?' selected':'')+'>'+sscSpEsc(label)+'</option>';
 root.innerHTML='<div class="sp2 spx"><div class="sp2-head"><div><span class="sp2-eyebrow">RR · SPEECH REGIONAL</span><h2>Resumo executivo — '+sscSpEsc(scope)+' · '+sscSpEsc(competenciaLabel(comp))+'</h2><p>Síntese regional dos resultados e justificativas da competência.</p></div><button type="button" class="sp2-pdf" data-rr-pdf disabled>Exportar PDF</button></div><div class="sp2-bar"><label>Regional<select data-rr-field="reg">'+scopes.map(v=>option(v,v,scope)).join('')+'</select></label><label>Competência<select data-rr-field="comp">'+opts.map(v=>option(v,competenciaLabel(v),comp)).join('')+'</select></label><label>Apuração<select data-rr-field="versao">'+option('parcial','Parcial',versao)+option('total','Fechamento',versao)+'</select></label></div><div class="spx-screen" aria-live="polite">Carregando resumo regional…</div><div class="ssc-sp-print-zone" hidden></div></div>';
 root.onchange=e=>{const t=e.target,k=t.dataset.rrField;if(!['reg','comp','versao'].includes(k))return;if(k==='reg'&&!scopes.includes(t.value))return;SSC_SPEECH[k]=t.value;SSC_SPEECH.loaded='';renderSpeech(pagina);};
 root.onclick=e=>{const b=e.target.closest('[data-rr-pdf]');if(!b||b.disabled)return;document.body.classList.add('ssc-speech-print');window.addEventListener('afterprint',()=>document.body.classList.remove('ssc-speech-print'),{once:true});window.print();};
 try{
  const {data,error}=await db.from('ssc_speech').select('discurso,revisado').eq('competencia',comp).eq('versao',versao).eq('escopo',scope).eq('indicador',SSC_EXEC_KEY).maybeSingle();
  if(seq!==sscRrSpeechSeq||SSC_SPEECH.page!==pagina)return;
  if(error)throw error;
  const body=sscSpNarrative(data,'Não há resumo executivo gerado para esta regional, competência e apuração.');
  root.querySelector('.spx-screen').innerHTML=body;
  if(data?.discurso){root.querySelector('.ssc-sp-print-zone').innerHTML='<article class="ssc-sp-document"><header><small>RR · SPEECH REGIONAL</small><h1>'+sscSpEsc(scope)+' — '+sscSpEsc(competenciaLabel(comp))+'</h1><p>Apuração '+sscSpEsc(versao==='total'?'Fechamento':'Parcial')+'</p></header>'+body+'</article>';root.querySelector('[data-rr-pdf]').disabled=false;}
 }catch(e){if(seq===sscRrSpeechSeq&&SSC_SPEECH.page===pagina)root.querySelector('.spx-screen').textContent='Não foi possível carregar o resumo: '+(e.message||e);}
}

// ---------- Speech da Superintendência · layout em duas colunas ----------
// Lista de indicadores à esquerda e o discurso do indicador escolhido à direita (modo apresentação).
// RR usa somente o resumo executivo regional.
async function sscSpSave(item,page,{discurso,encaminhamento,aprovado}){
 const payload={competencia:SSC_SPEECH.comp,versao:SSC_SPEECH.versao,escopo:'Superintendência',indicador:item.name,
  discurso,encaminhamento,positivo:item.report?.positivo||'',atencao:item.report?.atencao||'',
  ordem:item.order||999,origem:'manual',editado:true,revisado:aprovado,
  autor_id:perfil.usuario_id,fonte_referencia:'Onepage e Analítico Mensal',atualizado_em:new Date().toISOString()};
 const {data,error}=await db.from('ssc_speech').upsert(payload,{onConflict:'competencia,versao,escopo,indicador'}).select().single();
 if(error)throw error;
 SSC_SPEECH.reports=SSC_SPEECH.reports.filter(r=>!(r.escopo==='Superintendência'&&sscSpNorm(r.indicador)===sscSpNorm(item.name))).concat(data||payload);
}

const SSC_EXEC_KEY='__SSC_RESUMO_EXECUTIVO__';
function sscSpExecutiveBody(){
 const r=SSC_SPEECH.reports.find(x=>x.escopo==='Superintendência'&&x.indicador===SSC_EXEC_KEY&&x.competencia===SSC_SPEECH.comp&&x.versao===SSC_SPEECH.versao);
 return sscSpNarrative(r,'Não há resumo executivo gerado por IA para esta competência e apuração.');
}
function sscSpNarrative(r,empty){
 if(!r?.discurso)return '<article class="spx-narrative"><p>'+sscSpEsc(empty)+'</p></article>';
 const format=t=>sscSpEsc(t).replace(/\[\[(verde|laranja|negrito)\|([^\[\]]+)\]\]/g,(_,k,v)=>'<strong class="spx-mark-'+k+'">'+v+'</strong>');
 return '<article class="spx-narrative">'+String(r.discurso).split(/\n\s*\n/).filter(p=>p.trim()).map(p=>'<p>'+format(p.trim())+'</p>').join('')+'<footer>Gerado por IA a partir dos discursos e justificativas existentes · '+(r.revisado?'Revisado':'Pendente de revisão')+'</footer></article>';
}

async function renderSpeechSup(){
 const root=$('sscSpeechRoot');if(!root)return;
 if(!acessoCompleto()){root.innerHTML='';return;}
 if(SSC_SPEECH.page!=='sup-speech'){SSC_SPEECH.page='sup-speech';SSC_SPEECH.loaded='';SSC_SPEECH.edit='';SSC_SPEECH.mode='indicadores';SSC_SPEECH.supTab='resumo';}
 try{if(!await sscSpeechPrefer('Superintendência'))return;}catch(e){root.textContent='Não foi possível consultar apurações: '+(e.message||e);return;}
 if(SSC_SPEECH.page!=='sup-speech')return;
 const key=sscSpKey();
 if(SSC_SPEECH.loaded!==key){
  root.innerHTML='<div class="sp2-loading">Carregando discursos e informações mensais…</div>';
  try{await sscSpLoad()}catch(e){root.innerHTML='<div class="ssc-op-empty">Erro ao carregar Speech: '+sscSpEsc(e.message)+'</div>';return;}
  if(key!==sscSpKey())return;
 }
 const items=sscSpItems('Superintendência'),approved=items.filter(x=>x.report?.revisado).length;
 if(!items.some(x=>x.name===SSC_SPEECH.cur))SSC_SPEECH.cur=items[0]?.name||'';
 const i=items.findIndex(x=>x.name===SSC_SPEECH.cur),cur=items[i];
 const opts=[...new Set(['2026-11',...notasMensais.filter(x=>x.nivel==='Superintendência').map(x=>x.competencia),...SSC_SPEECH.rows.map(x=>x.competencia)])].sort().reverse();
 const state=x=>x.report?.revisado?['ok','Aprovado']:x.report?['draft','Rascunho salvo']:['new','Prévia automática'];
 const list=items.map((x,k)=>{const src=x.source?sscSpSource(x.source):null,[st,stl]=state(x);
  return '<button type="button" class="sp2-li'+(x.name===SSC_SPEECH.cur?' on':'')+'" data-sp2-sel="'+sscSpEsc(x.name)+'"><span class="n">'+(k+1)+'</span>'+
   '<span class="t"><b>'+sscSpEsc(x.name)+'</b><small><i class="dot '+st+'"></i>'+stl+'</small></span>'+(src?'<span class="r '+src.kind+'"></span>':'')+'</button>'}).join('');
 let stage='<div class="sp2-empty">Não há indicadores nesta competência e apuração.</div>';
 if(cur){
  const src=cur.source?sscSpSource(cur.source):null,[st,stl]=state(cur),editing=SSC_SPEECH.edit===cur.name;
  stage='<article class="sp2-stage" data-sp2-name="'+sscSpEsc(cur.name)+'"><header><span class="sp2-eyebrow">INDICADOR '+(i+1)+' DE '+items.length+'</span><h3>'+sscSpEsc(cur.name)+'</h3><span class="sp2-state '+st+'">'+stl+'</span></header>'+
   (src?'<div class="sp2-metrics"><div><small>Planejado</small><b>'+sscSpEsc(src.plan)+'</b></div><div><small>Realizado</small><b>'+sscSpEsc(src.real)+'</b></div><div class="'+src.kind+'"><small>Situação</small><b>'+sscSpEsc(src.status)+'</b></div></div>':'<div class="sp2-metrics none"><div><small>Fonte mensal</small><b>Sem resultado desta apuração no Onepage</b></div></div>')+
   (editing?'<label class="sp2-field">Discurso gerencial<textarea data-sp2-text="discurso" rows="9" maxlength="12000">'+sscSpEsc(cur.discurso)+'</textarea></label>'+
     '<label class="sp2-field">Encaminhamento <small>(ação gerencial opcional)</small><textarea data-sp2-text="encaminhamento" rows="3" maxlength="5000">'+sscSpEsc(cur.report?.encaminhamento||'')+'</textarea></label>'
    :'<div class="sp2-speech">'+sscSpEsc(cur.discurso).replaceAll('\n','<br>')+'</div>'+
     (cur.report?.encaminhamento?'<div class="sp2-enc"><small>ENCAMINHAMENTO</small><p>'+sscSpEsc(cur.report.encaminhamento)+'</p></div>':''))+
   '<footer><div class="sp2-step"><button type="button" data-sp2-step="-1"'+(i<=0?' disabled':'')+'>← Anterior</button><button type="button" data-sp2-step="1"'+(i>=items.length-1?' disabled':'')+'>Próximo →</button></div>'+
   '<div class="sp2-act">'+(editing?'<button type="button" data-sp2-cancel>Cancelar</button><button type="button" data-sp2-save="rascunho">Salvar rascunho</button><button type="button" class="primary" data-sp2-save="aprovado">Aprovar discurso</button>'
     :'<button type="button" data-sp2-edit>Editar</button>'+(cur.report?.revisado?'':'<button type="button" class="primary" data-sp2-approve>Aprovar</button>'))+'</div></footer>'+
   '<p class="sp2-msg" role="status">'+sscSpEsc(SSC_SPEECH.error)+'</p></article>';
 }
 const pct=items.length?Math.round(approved/items.length*100):0;
 const resumo=SSC_SPEECH.supTab==='resumo';
 const tabs='<div class="spx-tabs" role="group" aria-label="Visão do Speech"><button type="button" data-spx-tab="resumo" aria-pressed="'+resumo+'" class="'+(resumo?'on':'')+'">Resumo</button><button type="button" data-spx-tab="indicadores" aria-pressed="'+(!resumo)+'" class="'+(!resumo?'on':'')+'">Por Indicadores</button><button type="button" data-sp2-refresh>Atualizar Speech</button></div>';
 root.innerHTML=resumo?tabs+'<div class="sp2 spx"><div class="sp2-head"><div><span class="sp2-eyebrow">SUPERINTENDÊNCIA · SPEECH</span><h2>Resumo executivo — '+sscSpEsc(competenciaLabel(SSC_SPEECH.comp))+'</h2><p>Síntese integrada por IA dos discursos e justificativas da competência.</p></div><button type="button" class="sp2-pdf" data-sp2-pdf>Exportar PDF</button></div><div class="sp2-bar"><label>Competência<select data-sp2-comp>'+opts.map(c=>'<option value="'+sscSpEsc(c)+'"'+(c===SSC_SPEECH.comp?' selected':'')+'>'+sscSpEsc(competenciaLabel(c))+'</option>').join('')+'</select></label><label>Apuração<select data-sp2-version><option value="parcial"'+(SSC_SPEECH.versao==='parcial'?' selected':'')+'>Parcial</option><option value="total"'+(SSC_SPEECH.versao==='total'?' selected':'')+'>Fechamento</option></select></label><div class="sp2-progress"><div><b>'+approved+'</b> de <b>'+items.length+'</b> discursos aprovados</div><span><i style="width:'+pct+'%"></i></span></div></div><div class="spx-screen">'+sscSpExecutiveBody(items)+'</div><div class="ssc-sp-print-zone" hidden><article class="ssc-sp-document"><header><small>SUPERINTENDÊNCIA DE SERVIÇOS COMERCIAIS · SPEECH</small><h1>Resumo executivo — '+sscSpEsc(competenciaLabel(SSC_SPEECH.comp))+'</h1><p>Apuração '+sscSpEsc(SSC_SPEECH.versao==='total'?'Fechamento':'Parcial')+' · '+approved+' de '+items.length+' discursos aprovados</p></header>'+sscSpExecutiveBody(items)+'</article></div></div>':tabs+'<div class="sp2"><div class="sp2-head"><div><span class="sp2-eyebrow">SUPERINTENDÊNCIA · SPEECH</span><h2>Speech gerencial — '+sscSpEsc(competenciaLabel(SSC_SPEECH.comp))+'</h2><p>Um discurso por indicador, com resultado, justificativa e encaminhamento. Os textos revisados ficam salvos.</p></div>'+
  '<div class="sp2-head-act"><div class="sp2-seg" role="group" aria-label="Modo"><button type="button" data-sp2-mode="indicadores" class="'+(SSC_SPEECH.mode!=='consolidado'?'on':'')+'">Por indicador</button><button type="button" data-sp2-mode="consolidado" class="'+(SSC_SPEECH.mode==='consolidado'?'on':'')+'">Roteiro consolidado</button></div><button type="button" class="sp2-pdf" data-sp2-pdf>Exportar PDF</button></div></div>'+
  '<div class="sp2-bar"><label>Competência<select data-sp2-comp>'+opts.map(c=>'<option value="'+sscSpEsc(c)+'"'+(c===SSC_SPEECH.comp?' selected':'')+'>'+sscSpEsc(competenciaLabel(c))+'</option>').join('')+'</select></label>'+
  '<label>Apuração<select data-sp2-version><option value="parcial"'+(SSC_SPEECH.versao==='parcial'?' selected':'')+'>Parcial</option><option value="total"'+(SSC_SPEECH.versao==='total'?' selected':'')+'>Fechamento</option></select></label>'+
  '<div class="sp2-progress"><div><b>'+approved+'</b> de <b>'+items.length+'</b> discursos aprovados</div><span><i style="width:'+pct+'%"></i></span></div></div>'+
  (SSC_SPEECH.mode==='consolidado'?'<div class="ssc-sp-print-zone">'+sscSpDocument(items,'Superintendência')+'</div>'
   :'<div class="sp2-grid"><nav class="sp2-list" aria-label="Indicadores">'+list+'</nav>'+stage+'</div><div class="ssc-sp-print-zone" hidden>'+sscSpDocument(items,'Superintendência')+'</div>')+'</div>';
 if(root.dataset.sp2)return;root.dataset.sp2='1';
 root.addEventListener('change',e=>{
  const t=e.target;
  if(t.matches('[data-sp2-comp]')){SSC_SPEECH.comp=t.value;SSC_SPEECH.loaded='';SSC_SPEECH.edit='';SSC_SPEECH.error='';renderSpeechSup();}
  if(t.matches('[data-sp2-version]')){SSC_SPEECH.versao=t.value;SSC_SPEECH.loaded='';SSC_SPEECH.edit='';SSC_SPEECH.error='';renderSpeechSup();}
 });
 root.addEventListener('click',async e=>{
  const b=e.target.closest('button');if(!b)return;
  if(b.matches('[data-sp2-refresh]')){SSC_SPEECH.loaded='';SSC_SPEECH.error='';await renderSpeechSup();return;}
  if(b.dataset.spxTab){if(SSC_SPEECH.edit&&!confirm('Descartar a edição em andamento?'))return;SSC_SPEECH.supTab=b.dataset.spxTab;SSC_SPEECH.edit='';SSC_SPEECH.error='';renderSpeechSup();return;}
  const all=sscSpItems('Superintendência'),cur=all.find(x=>x.name===SSC_SPEECH.cur);
  if(b.dataset.sp2Sel!==undefined){if(SSC_SPEECH.edit&&!confirm('Descartar a edição em andamento?'))return;SSC_SPEECH.cur=b.dataset.sp2Sel;SSC_SPEECH.edit='';SSC_SPEECH.error='';renderSpeechSup();return}
  if(b.dataset.sp2Step){if(SSC_SPEECH.edit&&!confirm('Descartar a edição em andamento?'))return;const k=all.findIndex(x=>x.name===SSC_SPEECH.cur)+Number(b.dataset.sp2Step);if(all[k]){SSC_SPEECH.cur=all[k].name;SSC_SPEECH.edit='';SSC_SPEECH.error='';renderSpeechSup()}return}
  if(b.dataset.sp2Mode){SSC_SPEECH.mode=b.dataset.sp2Mode;SSC_SPEECH.edit='';renderSpeechSup();return}
  if(b.matches('[data-sp2-edit]')){SSC_SPEECH.edit=SSC_SPEECH.cur;SSC_SPEECH.error='';renderSpeechSup();return}
  if(b.matches('[data-sp2-cancel]')){SSC_SPEECH.edit='';renderSpeechSup();return}
  if(b.matches('[data-sp2-pdf]')){
   if(!all.length){alert('Não há indicadores para exportar.');return}
   if(SSC_SPEECH.edit){alert('Salve ou cancele o texto antes de exportar.');return}
   if(all.some(x=>!x.report?.revisado)&&!confirm('Há discursos ainda não aprovados. O PDF indicará os rascunhos. Deseja continuar?'))return;
   document.body.classList.add('ssc-speech-print');window.addEventListener('afterprint',()=>document.body.classList.remove('ssc-speech-print'),{once:true});window.print();return}
  if(!cur)return;
  let discurso=cur.discurso,enc=cur.report?.encaminhamento||'',aprovado=false;
  if(b.matches('[data-sp2-save]')){const st=root.querySelector('.sp2-stage');discurso=st.querySelector('[data-sp2-text="discurso"]').value.trim();enc=st.querySelector('[data-sp2-text="encaminhamento"]').value.trim();aprovado=b.dataset.sp2Save==='aprovado'}
  else if(b.matches('[data-sp2-approve]'))aprovado=true;else return;
  if(!discurso){SSC_SPEECH.error='Preencha o discurso antes de salvar.';renderSpeechSup();return}
  b.disabled=true;b.textContent='Salvando…';
  try{await sscSpSave(cur,'sup-speech',{discurso,encaminhamento:enc,aprovado});SSC_SPEECH.edit='';SSC_SPEECH.error=aprovado?'Discurso aprovado.':'Rascunho salvo.'}
  catch(err){SSC_SPEECH.error='Falha ao salvar: '+(err.message||err)}
  renderSpeechSup();
 });
}

// ---------- Comitê (reunião de resultados) ----------
// Desvios contados UMA vez por regional + indicador (ver __SSC_COMITE_DATA no index).
// TODO Supabase: encaminhamentos em ssc_comite_encaminhamentos (substituídos a cada mês).
const SSC_COMITE={sel:null,enc:[],seq:0,open:new Set(),attention:new Set(),request:0};
function sscComiteOnepage(html,comp,consolidado){
 if(!html)return [];
 const doc=new DOMParser().parseFromString(html,'text/html');
 const norm=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/[^A-Z0-9]+/g,' ').trim();
 const reg=s=>({'BAIXADA':'Baixada','C SUL':'Centro Sul','CENTRO SUL':'Centro Sul','LESTE':'Leste','OESTE':'Oeste','VALE':'Vale'})[norm(s)];
 const num=s=>{let t=String(s??'').trim().replace(/−/g,'-');if(!/^-?[\d.,]+\s*(%|mi)?$/i.test(t))return null;const pct=t.includes('%');t=t.replace(/%|mi/gi,'').trim().replace(/\./g,'').replace(',','.');const n=Number(t);return Number.isFinite(n)?(pct?n/100:n):null};
 const out=[],comments=new Map(consolidado.map(r=>[norm(r.indicador),r.justificativa||'']));
 const add=(regiao,indicador,plan,real,adv,extra={})=>{if(!regiao||(!Number.isFinite(real)&&!Number.isFinite(adv)))return;out.push({competencia:comp,dados:{"Região":regiao,"Coordenação":"Gerência","Indicador":indicador,"Planejado Mês":plan,"Realizado Mês":real,"Avanço Mês":adv,...extra,__origem:"Onepage mensal · valores publicados no gráfico",__justGeral:comments.get(norm(indicador))||""}})};
 for(const panel of doc.querySelectorAll('.painel')){
  const ind=panel.querySelector('.painel-cab .chip')?.textContent?.trim();if(!ind)continue;
  for(const svg of panel.querySelectorAll('svg[aria-label$="por regional"]')){
   const labels=[...svg.querySelectorAll('text.reg')];
   if(!labels.some(t=>reg(t.textContent)))continue;
   const txt=[...svg.querySelectorAll('text')],x=t=>Number(t.getAttribute('x'));
   const global=num(svg.querySelector('text.rot-dir')?.textContent);
   for(const lab of labels){
    const region=reg(lab.textContent);if(!region)continue;
    const cx=x(lab),near=txt.filter(t=>Math.abs(x(t)-cx)<=5),get=sel=>near.find(t=>t.matches(sel))?.textContent;
    const budget=/CAPEX|OPEX/.test(norm(ind));
    let plan=num(get('.rot-meta')),real=num(get('.rot:not(.rot-meta):not(.rot-extra)')),adv=null;
    if(budget){
     adv=num(get('.rot-forte'));real=num(get('.rot-extra'));plan=null;
    }else if(plan===null){plan=global;}
    const badge=near.find(t=>t.matches('.badge-txt'));
    const status=badge?.classList.contains('t-falta')?'bad':badge?.classList.contains('t-ok')?'good':'';
    add(region,ind,plan,real,adv,{__metaDisplay:budget?(global===null?'—':(global*100).toLocaleString('pt-BR')+'%'):null,__realDisplay:budget?get('.rot-extra'):null,__status:status});
   }
  }
 }
 for(const tile of doc.querySelectorAll('.seg-reg:not(.seg-total) .topo')){
  const b=tile.querySelector('b');if(!b)continue;const clone=tile.cloneNode(true);clone.querySelector('b')?.remove();
  add(reg(clone.textContent),'IRL',.25,num(b.textContent),null);
 }
 return out;
}
async function abrirComite(){
 if(!acessoComite())return;
 const root=$('sscComiteRoot');if(!root)return;
 const seq=++SSC_COMITE.request;
 root.innerHTML='<div class="ssc-op-empty">Consultando apuração mensal e justificativas…</div>';
 try{
  const monthly=window.__SSC_MONTHLY?.state;
  const comp=monthly?.comp||competencia,versao=await sscPreferredVersion(comp),prev=competenciaAnterior(comp);
  if(seq!==SSC_COMITE.request||!acessoComite())return;
  const model=await window.__SSC_MONTHLY.getCommittee(comp,versao);
  if(seq!==SSC_COMITE.request||!acessoComite())return;
  window.__SSC_COMITE_MONTH={comp,versao,model};
  SSC_COMITE.attention.clear();SSC_COMITE.open.clear();renderComite();
 }catch(e){if(seq===SSC_COMITE.request)root.innerHTML='<div class="ssc-op-empty">Não foi possível consultar os dados mensais: '+escapeHTML(e.message)+'</div>';}
}
const SSC_BLOCOS=['Segurança','Qualidade','Leitura','Orçamento','Cliente','Plano Operacional','Encerramento de projetos'];
function renderComite(){
 if(!acessoComite())return;
 const root=$('sscComiteRoot');if(!root)return;
 const d=window.__SSC_COMITE_MONTH?.model;
 if(!d){root.innerHTML='<div class="ssc-op-empty">Carregando…</div>';return}
 const regs=d.regionais;
 if(!regs.length){root.innerHTML='<div class="ssc-op-empty">Sem regionais disponíveis.</div>';return}
 if(!regs.some(r=>r.regiao===SSC_COMITE.sel))SSC_COMITE.sel=regs[0].regiao;
 const sel=regs.find(r=>r.regiao===SSC_COMITE.sel),idx=regs.indexOf(sel);
 const nota=v=>v!==null&&v!==undefined&&v!==''&&Number.isFinite(Number(v))?formatarNota(Number(v)):'—';
 const tot=regs.reduce((a,r)=>a+r.desvios.length,0);
 const pendTot=regs.reduce((a,r)=>a+r.desvios.filter(x=>!x.justificado).length,0);
 const foraTot=regs.reduce((a,r)=>a+r.desvios.filter(x=>x.fora).length,0);
 const monthlyScores=regs.map(r=>r.nota).filter(v=>v!==null&&v!==undefined&&Number.isFinite(Number(v))).map(Number);
 const supNota=monthlyScores.length===regs.length?monthlyScores.reduce((a,b)=>a+b,0)/monthlyScores.length:null;
 const supGap=supNota===null?null:Math.max(0,10-supNota);
 const supRows=d.summaries||[];
 // Placar das regionais (pauta da reunião)
 const board=regs.map((r,i)=>{
  const n=r.desvios.length,pend=r.desvios.filter(x=>!x.justificado).length,pct=n?Math.round((n-pend)/n*100):100;
  const dlt=r.nota!=null&&r.notaAnt!=null&&Number.isFinite(Number(r.nota))&&Number.isFinite(Number(r.notaAnt))?Number(r.nota)-Number(r.notaAnt):null;
  return '<button type="button" class="cm2-reg'+(r.regiao===SSC_COMITE.sel?' on':'')+(i<idx?' done':'')+'" data-cm-sel="'+escapeHTML(r.regiao)+'">'+
   '<span class="cm2-reg-ord">'+(i+1)+'</span><span class="cm2-reg-nm">'+escapeHTML(r.regiao)+'</span>'+
   '<b class="cm2-reg-nota '+(Number(r.nota)>=10?'good':'bad')+'">'+nota(r.nota)+'</b>'+ (r.situacao==='PARCIAL'?'<small>Nota incompleta</small>':'')+
   '<small class="cm2-reg-dlt">'+(dlt===null?'&nbsp;':(dlt>=0?'▲ +':'▼ ')+nota(Math.abs(dlt))+' vs mês anterior')+'</small>'+
   '<span class="cm2-reg-meta"><span><b>'+n+'</b> indicadores com desvio</span><span class="'+(pend?'warn':'ok')+'">'+(pend?pend+' sem justificativa':'tudo justificado')+'</span></span>'+
   '<span class="cm2-reg-bar"><i style="width:'+pct+'%"></i></span></button>';
 }).join('');
 // Lista de desvios da regional em pauta (um por indicador)
 const encOf=x=>SSC_COMITE.enc.filter(e=>e.regiao===x.regiao&&e.indicador===x.indicador);
 const itemHTML=(x)=>{
  const key=x.regiao+'|'+x.indicador,open=SSC_COMITE.open.has(key),encs=encOf(x);
  const flags=(x.fora?'<span class="cm2-flag bad">Fora da meta</span>':'')+(x.queda?'<span class="cm2-flag warn">Queda · Mês anterior: '+escapeHTML(x.anterior)+'</span>':'')+(x.gerenciaNaMeta?'<span class="cm2-flag info">Gerência na meta · coordenação fora</span>':'');
  const coords=x.coords.map(c=>'<div class="cm2-coord"><div class="cm2-coord-h"><b>'+escapeHTML(sscShort(c.coordenacao))+'</b>'+
    '<span>Meta <b>'+escapeHTML(c.meta)+'</b></span><span>Realizado <b>'+escapeHTML(c.realizado)+'</b></span><span class="cm2-adv '+(c.fora?'bad':'ok')+'">'+escapeHTML(c.avanco)+'</span>'+
    (c.queda?'<span class="cm2-flag warn">Queda · Mês anterior: '+escapeHTML(c.anterior)+'</span>':'')+'</div>'+
    (c.justificativa?'<p class="cm2-quote">“'+escapeHTML(c.justificativa)+'”</p>':'<p class="cm2-pend">Sem justificativa mensal registrada para este indicador e coordenação</p>')+'</div>').join('');
  return '<article class="cm2-item'+(open?' open':'')+(x.justificado?' just':'')+'">'+
   '<button type="button" class="cm2-item-h" data-cm-open="'+escapeHTML(key)+'" aria-expanded="'+open+'">'+
    '<span class="cm2-bloco">'+escapeHTML(x.bloco)+'</span>'+
    '<span class="cm2-ind"><b>'+escapeHTML(x.indicador)+'</b><small>'+(x.nivel==='Gerência'?'Gerência':'Coordenação')+' · Meta '+escapeHTML(x.meta)+' · Realizado '+escapeHTML(x.realizado)+(x.queda?' · Queda · Mês anterior: '+escapeHTML(x.anterior):'')+'</small></span>'+
    '<span class="cm2-adv '+(x.fora?'bad':'ok')+'">'+escapeHTML(x.avanco)+'</span>'+
    '<span class="cm2-status '+(x.justificado?'ok':'warn')+'">'+(x.justificado?'Justificado':x.pendentes+' pendente'+(x.pendentes>1?'s':''))+'</span>'+
    '<span class="cm2-chev" aria-hidden="true">⌄</span></button>'+
   (open?'<div class="cm2-item-b"><div class="cm2-flags">'+flags+'</div>'+
    (x.nivel==='Gerência'&&!x.gerenciaNaMeta?'<div class="cm2-coord cm2-ger"><div class="cm2-coord-h"><b>Gerência (consolidado)</b><span>Meta <b>'+escapeHTML(x.meta)+'</b></span><span>Realizado <b>'+escapeHTML(x.realizado)+'</b></span><span class="cm2-adv '+(x.fora?'bad':'ok')+'">'+escapeHTML(x.avanco)+'</span>'+(x.queda?'<span class="cm2-flag warn">Queda · Mês anterior: '+escapeHTML(x.anterior)+'</span>':'')+'</div>'+
     (x.justificativa?'<p class="cm2-quote">“'+escapeHTML(x.justificativa)+'”</p>':x.justGeral?'<p class="cm2-quote"><b>Justificativa mensal consolidada · Superintendência:</b> '+escapeHTML(x.justGeral)+'</p>':'<p class="cm2-pend">Sem comentário mensal vinculado a esta regional</p>')+'</div>':'')+
    (coords?'<div class="cm2-sub">Coordenações que puxaram o resultado</div>'+coords:'')+
    (encs.length?'<div class="cm2-encs">'+encs.map(e=>'<div><span>➜ '+escapeHTML(e.texto)+'</span><small>'+escapeHTML(e.responsavel||'—')+(e.prazo?' · '+escapeHTML(e.prazo.split('-').reverse().join('/')):'')+'</small></div>').join('')+'</div>':'')+
    (acessoCompleto()?'<form class="cm2-enc" data-cm-enc="'+escapeHTML(JSON.stringify({regiao:x.regiao,indicador:x.indicador}))+'"><input name="texto" placeholder="Novo encaminhamento" required><input name="responsavel" placeholder="Responsável"><input name="prazo" type="date"><button type="submit">Registrar</button></form>':'')+
   '</div>':'')+'</article>';
 };
 const items=sel.desvios.map(itemHTML).join('');
 const risks=sel.atencao||[],attentionKey=d.competencia+'|'+sel.regiao,attentionOpen=SSC_COMITE.attention.has(attentionKey);
 const attention='<article class="cm2-item'+(attentionOpen?' open':'')+'"><button type="button" class="cm2-item-h" data-cm-attention="'+escapeHTML(attentionKey)+'" aria-expanded="'+attentionOpen+'"><span class="cm2-bloco">ATENÇÃO</span><span class="cm2-ind"><b>Merecem Atenção</b><small>Dentro da meta · em queda · margem de até 5%</small></span><span class="cm2-adv ok">'+risks.length+'</span><span class="cm2-status warn">'+risks.length+' indicador(es)</span><span class="cm2-chev">⌄</span></button>'+(attentionOpen?'<div class="cm2-item-b">'+(risks.map(itemHTML).join('')||'<p class="cm2-muted">Nenhum indicador nesta faixa.</p>')+'</div>':'')+'</article>';
 const blocoCount=SSC_BLOCOS.map(b=>[b,sel.desvios.filter(x=>x.bloco===b).length]).filter(x=>x[1]);
 const maxB=Math.max(1,...blocoCount.map(x=>x[1]));
 const selEnc=SSC_COMITE.enc.filter(e=>e.regiao===sel.regiao);
 const heat=regs.map(r=>'<button type="button" class="cm2-heat-row'+(r.regiao===SSC_COMITE.sel?' on':'')+'" data-cm-sel="'+escapeHTML(r.regiao)+'"><b>'+escapeHTML(r.regiao)+'</b>'+
  SSC_BLOCOS.map(b=>{const n=r.desvios.filter(x=>x.bloco===b).length;return '<span class="h'+Math.min(3,n)+'">'+(n||'·')+'</span>'}).join('')+'</button>').join('');
 const ata=SSC_COMITE.enc.map(e=>'<div class="cm2-ata-row"><span><b>'+escapeHTML(e.regiao)+'</b> · '+escapeHTML(e.indicador)+' — '+escapeHTML(e.texto)+'</span><span>'+escapeHTML(e.responsavel||'—')+'</span><span>'+escapeHTML(e.prazo?e.prazo.split('-').reverse().slice(0,2).join('/'):'—')+'</span>'+(acessoCompleto()?'<button type="button" data-cm-enc-del="'+e.id+'" aria-label="Excluir encaminhamento">✕</button>':'<span></span>')+'</div>').join('');
 root.innerHTML='<div class="cm2">'+
  '<header class="cm2-top"><div class="cm2-title"><span class="cm2-eyebrow">COMITÊ OPERACIONAL · REUNIÃO DE RESULTADOS</span><h1>'+escapeHTML(competenciaLabel(d.competencia))+' · '+escapeHTML(window.__SSC_COMITE_MONTH?.versao==='total'?'Fechamento':'Parcial')+'</h1>'+
   '<p><b>'+tot+'</b> indicadores com desvio nas regionais · <b>'+foraTot+'</b> fora da meta · <b>'+pendTot+'</b> sem comentário mensal vinculado</p></div>'+
   '<div class="cm2-sup"><small>SUPERINTENDÊNCIA'+(regs.some(r=>r.situacao==='PARCIAL')?' · nota incompleta':'')+'</small><b class="'+(supNota===null?'':supNota>=10?'good':'bad')+'">'+nota(supNota)+'</b><div class="cm2-sup-track"><i style="width:'+(supNota===null?0:Math.min(100,supNota/10*100))+'%"></i></div><span>'+(supGap===null?'nota indisponível':supGap>0?'faltam '+nota(supGap)+' para a Meta 10':'Meta 10 atingida')+'</span></div>'+
   '<div class="cm2-nav"><button type="button" data-cm-step="-1">← Anterior</button><button type="button" class="primary" data-cm-step="1">Próxima regional →</button><button type="button" data-cm-present title="Modo apresentação" aria-label="Modo apresentação">⛶</button></div></header>'+
  '<section class="cm2-board" aria-label="Pauta das regionais">'+board+'</section>'+
  '<section class="cm2-focus"><div class="cm2-list"><div class="cm2-list-h"><div><span class="cm2-eyebrow">EM PAUTA · '+(idx+1)+' DE '+regs.length+'</span><h2>'+escapeHTML(sel.regiao)+'</h2></div>'+
   '<p>'+sel.desvios.length+' indicadores com desvio · '+sel.desvios.filter(x=>x.justificado).length+' justificados · clique para ver as coordenações e justificativas</p></div>'+
   (d.semDados?'<div class="cm2-empty">Ainda não há resultados mensais por regional/coordenação publicados nesta competência. Os acumulados não são utilizados.</div>':(items||'<div class="cm2-empty">Nenhum indicador fora da meta nesta regional.</div>'))+attention+'</div>'+
   '<aside class="cm2-side"><div class="cm2-card"><h3>Pontuação mensal por coordenação</h3>'+((sel.notasCoords||[]).map(c=>'<div class="cm2-supind-row"><span>'+escapeHTML(c.coord)+'</span><b>'+nota(c.nota)+(c.situacao==='PARCIAL'?' · incompleta':'')+'</b></div>').join('')||'<p class="cm2-muted">Sem memória de cálculo disponível.</p>')+'</div><details class="cm2-card"><summary>Todos os indicadores mensais</summary>'+((sel.indicadores||[]).map(x=>'<div class="cm2-supind-row"><span>'+escapeHTML(x.indicador)+' · '+escapeHTML(x.coordenacao)+'<small style="display:block">Meta '+escapeHTML(x.meta)+' · Realizado '+escapeHTML(x.realizado)+' · '+escapeHTML(x.avanco)+'</small></span><b>'+ (x.score===null?'Sem pontuação':nota(x.score)+' pts')+'</b></div>').join(''))+'</details><div class="cm2-card"><h3>Desvios por bloco</h3>'+(blocoCount.length?blocoCount.map(([b,n])=>'<div class="cm2-bloco-row"><span>'+escapeHTML(b)+'</span><i><u style="width:'+(n/maxB*100)+'%"></u></i><b>'+n+'</b></div>').join(''):'<p class="cm2-muted">Sem desvios.</p>')+'</div>'+
   '<div class="cm2-card"><h3>Encaminhamentos · '+escapeHTML(sel.regiao)+'</h3>'+(selEnc.length?selEnc.map(e=>'<div class="cm2-side-enc"><span>'+escapeHTML(e.indicador)+'</span><b>'+escapeHTML(e.texto)+'</b><small>'+escapeHTML(e.responsavel||'—')+(e.prazo?' · '+escapeHTML(e.prazo.split('-').reverse().join('/')):'')+'</small></div>').join(''):'<p class="cm2-muted">Abra um desvio para registrar um encaminhamento.</p>')+'</div>'+
   (supRows.length?'<details class="cm2-card cm2-supind"><summary><h3>Indicadores da Superintendência</h3><span>'+supRows.filter(x=>x.status==='good').length+'/'+supRows.length+' na meta</span></summary>'+supRows.map(x=>'<div class="cm2-supind-row"><span>'+escapeHTML(x.nome)+'</span><b class="'+x.status+'">'+(x.pts===null?(x.status==='good'?'Na meta':x.status==='bad'?'Fora':'—'):nota(x.pts)+' pts')+'</b></div>'+(x.justificativa?'<p class="cm2-quote">'+escapeHTML(x.justificativa)+'</p>':'')).join('')+'<button type="button" class="cm2-link" data-cm-onepage>Abrir Onepage</button></details>':'')+
   '</aside></section>'+
  '<section class="cm2-lower"><div class="cm2-card"><div class="cm2-card-h"><h3>Mapa de desvios · regional × bloco</h3><span>um desvio por indicador · clique na linha para abrir a regional</span></div><div class="cm2-heat"><div class="cm2-heat-row head"><span></span>'+SSC_BLOCOS.map(b=>'<span>'+escapeHTML(b.slice(0,6))+'.</span>').join('')+'</div>'+heat+'</div></div>'+
   '<div class="cm2-card"><div class="cm2-card-h"><h3>Ata · encaminhamentos</h3><button type="button" class="cm2-btn" data-cm-ata>Exportar ata (PDF)</button></div>'+(ata||'<p class="cm2-muted">Os encaminhamentos registrados nos desvios aparecem aqui.</p>')+'</div></section>'+
  '<div class="ssc-cm-ata-print"><h2>Ata do Comitê Operacional — '+escapeHTML(competenciaLabel(competencia))+'</h2>'+SSC_COMITE.enc.map(e=>'<p><b>'+escapeHTML(e.regiao)+' · '+escapeHTML(e.indicador)+'</b>: '+escapeHTML(e.texto)+' — '+escapeHTML(e.responsavel||'')+' '+escapeHTML(e.prazo||'')+'</p>').join('')+'</div></div>';
 if(root.dataset.bound)return;root.dataset.bound='1';
 root.addEventListener('click',e=>{
  if(e.target.closest('[data-cm-onepage]')){navegar('sup-onepage');return}
  const att=e.target.closest('[data-cm-attention]');if(att){const k=att.dataset.cmAttention;SSC_COMITE.attention.has(k)?SSC_COMITE.attention.delete(k):SSC_COMITE.attention.add(k);renderComite();return}
  const op=e.target.closest('[data-cm-open]');if(op){const k=op.dataset.cmOpen;SSC_COMITE.open.has(k)?SSC_COMITE.open.delete(k):SSC_COMITE.open.add(k);renderComite();return}
  const s=e.target.closest('[data-cm-sel]');if(s){SSC_COMITE.sel=s.dataset.cmSel;renderComite();return}
  const st=e.target.closest('[data-cm-step]');if(st){const d2=window.__SSC_COMITE_MONTH.model.regionais,i=d2.findIndex(r=>r.regiao===SSC_COMITE.sel);SSC_COMITE.sel=d2[(i+Number(st.dataset.cmStep)+d2.length)%d2.length].regiao;renderComite();root.scrollIntoView({block:'start'});return}
  const del=e.target.closest('[data-cm-enc-del]');if(del){SSC_COMITE.enc=SSC_COMITE.enc.filter(x=>String(x.id)!==del.dataset.cmEncDel);renderComite();return}
  if(e.target.closest('[data-cm-ata]')){document.body.classList.add('ssc-cm-print');const end=()=>document.body.classList.remove('ssc-cm-print');window.addEventListener('afterprint',end,{once:true});window.print();setTimeout(end,1500);return}
  if(e.target.closest('[data-cm-present]')){const v=$('view-comite');const on=!v.classList.contains('ssc-cm-present');v.classList.toggle('ssc-cm-present',on);try{on?v.requestFullscreen?.():document.fullscreenElement&&document.exitFullscreen()}catch(_){}}
 });
 root.addEventListener('submit',e=>{
  const f=e.target.closest('form[data-cm-enc]');if(!f)return;e.preventDefault();
  const base=JSON.parse(f.dataset.cmEnc),v=Object.fromEntries(new FormData(f).entries());
  if(!String(v.texto||'').trim())return;
  SSC_COMITE.enc.push({...base,id:++SSC_COMITE.seq,texto:String(v.texto).trim(),responsavel:String(v.responsavel||'').trim(),prazo:v.prazo||''}); // TODO Supabase
  renderComite();
 });
 document.addEventListener('fullscreenchange',()=>{if(!document.fullscreenElement)$('view-comite')?.classList.remove('ssc-cm-present')});
}
window.__SSC_ON_JUST_CHANGE=()=>{
 const a=document.querySelector('.view-section.active')?.id;
 if(a==='view-comite')abrirComite();
 if(a==='view-superintendencia')renderSuperintendencia();
};

// ---------- Administração (novo layout; usa as RPCs já existentes) ----------

const ADM={users:[],pre:[],contacts:[],confirmed:new Map(),filtro:'todos',busca:'',aberto:null};
function sscRecoveryDialog(title,description){
 const dialog=document.createElement('dialog');dialog.className='ssc-recovery-dialog';
 dialog.innerHTML='<h2></h2><p></p><div class="ssc-rec-body"></div><p class="ssc-rec-status" role="status"></p><button type="button" class="ssc-rec-close">Fechar</button>';
 dialog.querySelector('h2').textContent=title;dialog.querySelector('p').textContent=description;
 dialog.querySelector('.ssc-rec-close').onclick=()=>dialog.close();
 dialog.addEventListener('close',()=>{dialog.querySelectorAll('input').forEach(i=>i.value='');dialog.remove()},{once:true});
 document.body.append(dialog);dialog.showModal();return dialog;
}
async function admEmitirRecuperacao(u,button){
 if(perfil?.perfil!=='criador'||!u.aprovado||!['superint','gerente','coordenador'].includes(u.perfil))return;
 if(!confirm('Confirme que verificou a identidade de '+u.email+' diretamente pelo Teams corporativo (ou pessoalmente) e que a solicitação é legítima. O código dá acesso à conta e deve ser entregue exclusivamente ao titular.'))return;
 button.disabled=true;
 try{
  const {data,error}=await db.functions.invoke('ssc-recuperacao-assistida',{body:{usuario_id:u.usuario_id,identidade_verificada:true}});
  if(error){let message='Não foi possível emitir o código.';try{message=(await error.context.json()).error||message}catch{}throw Error(message);}
  if(!data?.codigo)throw Error('Código indisponível.');
  const d=sscRecoveryDialog('Código de recuperação','Entregue somente ao titular '+u.email+' por conversa privada no Teams corporativo. O código é de uso único, possui validade limitada e permite recuperar a conta. Não o encaminhe em grupos.');
  const body=d.querySelector('.ssc-rec-body'),input=document.createElement('input');input.type='text';input.readOnly=true;input.value=data.codigo;input.setAttribute('aria-label','Código de recuperação');input.autocomplete='off';body.append(input);
  const copy=document.createElement('button');copy.type='button';copy.textContent='Copiar código';body.append(copy);
  copy.onclick=async()=>{try{await navigator.clipboard.writeText(input.value);d.querySelector('.ssc-rec-status').textContent='Código copiado. Envie somente ao titular.'}catch{input.select();d.querySelector('.ssc-rec-status').textContent='Selecione e copie o código manualmente.'}};
 }catch(e){alert(e.message||'Não foi possível emitir o código.')}finally{button.disabled=false;}
}

const ADM_ROLE_TXT={criador:'Criador',superint:'Superintendência',gerente:'Gerente',coordenador:'Coordenador',pendente:'Pendente'};
const admPessoa = u=>'<span class="adm-av">'+escapeHTML(sscIniciais(u.nome||u.email))+'</span><div><b>'+escapeHTML(u.nome||u.email)+'</b><small>'+escapeHTML(u.email||'Sem e-mail')+'</small></div>';
const admNotice=t=>{const e=$('admNotice');if(e)e.textContent=t||'';};
function montarAdministracao(comps){
 const tl=[...comps].sort().slice(-12);
 addSection('administracao','Administração',
  '<div class="adm-hero"><div><div class="adm-eyebrow">ADMINISTRAÇÃO · CRIADOR</div><h1>Gestão de Pessoas e Acessos</h1><p>Pré-autorizados, usuários ativos, contatos e solicitações: permissões controladas pelo Criador.</p></div><div class="adm-kpis" id="admKpis"></div></div>'+
  '<p id="admNotice" class="adm-status" role="status"></p>'+
  '<div class="adm-layout"><div class="adm-main">'+
   '<div class="adm-card"><h2>1. Pré-autorizados</h2><p>Defina e-mail, função e lotação. O acesso é liberado automaticamente somente após a confirmação do e-mail. Não é necessário aprovar novamente.</p>'+
   '<form id="admPreForm" class="adm-pre-form"><label>Nome<input id="admPreName" type="text" required minlength="2" maxlength="160" placeholder="Nome completo"></label>'+
   '<label>E-mail<input id="admPreEmail" type="email" required maxlength="254" placeholder="pessoa@empresa.com"></label>'+
   '<label>Função<select id="admPreRole"><option value="superint">Superintendência</option><option value="criador">Criador</option><option value="gerente">Gerente</option><option value="coordenador">Coordenador</option></select></label>'+
   '<label id="admPreRegWrap">Regional<select id="admPreReg">'+selectOpts(REGIONAIS,'Baixada')+'</select></label>'+
   '<label id="admPreCoordWrap">Coordenação<select id="admPreCoord"></select></label>'+
   '<div class="adm-pre-actions"><button type="submit" class="adm-btn ok" id="admPreSave">Salvar pré-autorização</button><button type="button" class="adm-btn" id="admPreClear">Limpar</button></div></form>'+
   '<p id="admPreStatus" class="adm-status" role="status"></p><div class="adm-table" id="admPreList"></div></div>'+
   '<div class="adm-card"><div class="adm-tools"><h2 style="margin:0">2. Usuários autorizados</h2><label class="adm-search"><span aria-hidden="true">⌕</span><input id="admBusca" type="search" placeholder="Buscar por nome, e-mail ou regional" aria-label="Buscar usuários"></label><div class="adm-chips" id="admChips"></div></div><div class="adm-table" id="admTable"></div></div>'+
   '<div class="adm-card"><h2>3. Somente contatos</h2><p>Contatos do calendário podem receber tarefas sem ter acesso à plataforma. Autorizar acesso reutiliza o mesmo e-mail, sem duplicar a pessoa.</p><div class="adm-table" id="admContactList"></div></div>'+
   '<div class="adm-card pend" id="admPendCard"><h2>4. Solicitações pendentes</h2><p>Cadastros de pessoas não pré-autorizadas exigem confirmação do e-mail e aprovação do Criador. Use Analisar para definir a função e a lotação.</p><div class="adm-pend-grid" id="admPend"></div></div>'+
  '</div><div class="adm-side">'+
   '<div class="adm-card"><h2>Liberação de pontuações</h2><p>Gerentes e coordenadores veem as pontuações somente até o mês liberado. A liberação não altera a base.</p>'+
   '<div class="adm-timeline" id="admTimeline">'+tl.map(c=>'<div class="adm-tl" data-comp="'+escapeHTML(c)+'"><i>'+(c<=liberado?'✓':'')+'</i><small>'+escapeHTML(competenciaLabel(c).slice(0,3)+'/'+c.slice(2,4))+'</small></div>').join('')+'</div>'+
   '<select class="adm-select" id="su-release" aria-label="Competência a liberar">'+comps.map(c=>'<option value="'+escapeHTML(c)+'">'+escapeHTML(competenciaLabel(c))+'</option>').join('')+'</select>'+
   '<button type="button" class="adm-btn main" id="su-release-btn">Liberar ranking até a competência</button><p class="adm-status" id="su-release-status"></p></div>'+
   '<div class="adm-card danger"><h2>Limpeza do histórico semanal</h2><p>Só depois do ranking divulgado e da carga da competência seguinte. Não há backup automático.</p>'+
   '<select class="adm-select" id="su-clean" aria-label="Competência a limpar">'+comps.map(c=>'<option value="'+escapeHTML(c)+'">'+escapeHTML(competenciaLabel(c))+'</option>').join('')+'</select>'+
   '<button type="button" class="adm-btn del" id="su-clean-btn">Excluir semanas da competência</button><p class="adm-status" id="su-clean-status"></p></div>'+
  '</div></div>');
 $('su-release').value=liberado;admTimelineSync();
 $('su-release-btn').addEventListener('click',liberarRanking);
 $('su-clean-btn').addEventListener('click',limparSemanas);
 $('admBusca').addEventListener('input',e=>{ADM.busca=e.target.value;admRenderUsuarios()});
 $('admChips').addEventListener('click',e=>{const c=e.target.closest('[data-f]');if(!c)return;ADM.filtro=c.dataset.f;admRenderUsuarios()});
 $('admPreRole').addEventListener('change',admConfigPre);
 $('admPreReg').addEventListener('change',admConfigPre);
 $('admPreClear').addEventListener('click',admClearPre);
 $('admPreForm').addEventListener('submit',admSalvarPre);
 admConfigPre();
 listarUsuarios().catch(e=>{console.error('Administração:',e);admNotice('Erro ao carregar pessoas: '+e.message)});
}
function admTimelineSync(){document.querySelectorAll('#admTimeline .adm-tl').forEach(el=>{const ok=el.dataset.comp<=liberado;el.classList.toggle('ok',ok);el.querySelector('i').textContent=ok?'✓':''})}
function admConfigPre(){
 const role=$('admPreRole').value,reg=$('admPreReg').value,coord=$('admPreCoord'),selected=coord.value;
 $('admPreRegWrap').hidden=['criador','superint'].includes(role);$('admPreCoordWrap').hidden=role!=='coordenador';
 const opts=coordsDaRegional(reg);
 coord.innerHTML=selectOpts(opts,opts.includes(selected)?selected:opts[0]);
}
function admClearPre(){
 $('admPreForm').reset();$('admPreEmail').readOnly=false;$('admPreStatus').textContent='';
 admConfigPre();
}
async function admSalvarPre(e){
 e.preventDefault();
 const form=$('admPreForm'),button=$('admPreSave');
 if(!form.reportValidity()||button.disabled)return;
 const payload={p_acao:'salvar',p_email:$('admPreEmail').value.trim().toLowerCase(),
 p_nome:$('admPreName').value.trim(),p_perfil:$('admPreRole').value,
 p_regiao:['criador','superint'].includes($('admPreRole').value)?null:$('admPreReg').value,
 p_coordenacao:$('admPreRole').value==='coordenador'?$('admPreCoord').value:null};
 button.disabled=true;$('admPreStatus').textContent='Salvando…';
 try{
  const {error}=await db.rpc('ssc_admin_gerenciar_preautorizado',payload);
  if(error)throw error;
  admClearPre();await listarUsuarios();admNotice('Pré-autorização salva. O titular terá acesso após confirmar o e-mail.');
 }catch(err){$('admPreStatus').textContent='Falha: '+err.message}
 finally{button.disabled=false;}
}
function admEditor(u){
 const role=u.aprovado?u.perfil:(u.solicitacao_perfil||'pendente'),reg=u.aprovado?u.regiao:u.solicitacao_regiao,coord=u.aprovado?u.coordenacao:u.solicitacao_coordenacao;
 return '<div class="adm-edit" data-uid="'+escapeHTML(u.usuario_id)+'"><label>Função<select class="adm-f-role">'+selectOpts(['pendente','criador','superint','gerente','coordenador'],role)+'</select></label>'+
 '<label class="adm-f-reg-wrap">Regional<select class="adm-f-reg">'+selectOpts(REGIONAIS,reg)+'</select></label>'+
 '<label class="adm-f-coord-wrap">Coordenação<select class="adm-f-coord" data-coord="'+escapeHTML(coord||'')+'"></select></label>'+
 '<button type="button" class="adm-btn ok" data-adm-save>'+(u.aprovado?'Salvar permissões':'Aprovar acesso')+'</button>'+
 (u.aprovado&&['superint','gerente','coordenador'].includes(u.perfil)?'<button type="button" class="adm-btn" data-adm-recover>Emitir código de recuperação</button>':'')+
 (u.aprovado&&u.usuario_id!==perfil.usuario_id?'<button type="button" class="adm-btn no" data-adm-revoke>Revogar acesso</button>':'')+
 (u.usuario_id===perfil.usuario_id?'':'<button type="button" class="adm-btn no" data-adm-del>Excluir conta</button>')+
 '<span class="adm-status" role="status"></span></div>';
}
function admConfigEditor(box){
 const role=box.querySelector('.adm-f-role'),reg=box.querySelector('.adm-f-reg'),co=box.querySelector('.adm-f-coord');
 box.querySelector('.adm-f-reg-wrap').hidden=!['gerente','coordenador'].includes(role.value);
 box.querySelector('.adm-f-coord-wrap').hidden=role.value!=='coordenador';
 const items=coordsDaRegional(reg.value),chosen=items.includes(co.value)?co.value:co.dataset.coord;
 co.innerHTML=selectOpts(items,items.includes(chosen)?chosen:items[0]);
 co.dataset.coord=co.value;
}
async function admSalvar(u,t,reg,co,status){
 if(t==='pendente'){status.textContent='Selecione a função antes de aprovar.';return;}
 if((t==='gerente'&&!reg)||(t==='coordenador'&&(!reg||!co))){status.textContent='Selecione regional e coordenação';return;}
 if(u.usuario_id===perfil.usuario_id&&t!=='criador'){status.textContent='Não é possível remover seu próprio acesso de criador';return;}
 status.textContent='Salvando…';
 const {error}=await db.rpc('admin_aprovar',{p_usuario:u.usuario_id,p_perfil:t,p_regiao:['gerente','coordenador'].includes(t)?reg:null,p_coordenacao:t==='coordenador'?co:null,p_aprovado:true});
 if(error){status.textContent=error.message;return;}
 ADM.aberto=null;await listarUsuarios();admNotice(u.aprovado?'Permissões atualizadas.':'Solicitação aprovada com sucesso.');
}
function admRenderUsuarios(){
 const users=ADM.users,pend=users.filter(u=>!u.aprovado),ok=users.filter(u=>u.aprovado);
 const cnt=r=>ok.filter(u=>u.perfil===r).length;
 $('admKpis').innerHTML=[['AUTORIZADOS',ok.length],['PRÉ-AUTORIZADOS',ADM.pre.length],['SOMENTE CONTATOS',ADM.contacts.length],['PENDENTES',pend.length,pend.length?'warn':'']]
  .map(k=>'<div class="adm-kpi '+(k[2]||'')+'"><small>'+k[0]+'</small><b>'+k[1]+'</b></div>').join('');
 const roles=['todos','criador','superint','gerente','coordenador'];
 $('admChips').innerHTML=roles.map(r=>'<button type="button" class="adm-chip'+(ADM.filtro===r?' on':'')+'" data-f="'+r+'">'+(r==='todos'?'Todos ('+ok.length+')':escapeHTML(ADM_ROLE_TXT[r])+' ('+cnt(r)+')')+'</button>').join('');
 const q=supNormalize(ADM.busca);
 const matches=u=>!q||supNormalize([u.nome,u.email,u.regiao,u.coordenacao,u.cargo,u.origem].join(' ')).includes(q);
 const list=ok.filter(u=>(ADM.filtro==='todos'||u.perfil===ADM.filtro)&&matches(u));
 $('admTable').innerHTML='<div class="adm-row h"><span>PESSOA</span><span>FUNÇÃO</span><span>REGIONAL</span><span>COORDENAÇÃO</span><span>AÇÃO</span></div>'+
 (list.map(u=>'<div class="adm-row" data-uid="'+escapeHTML(u.usuario_id)+'"><div class="adm-person">'+admPessoa(u)+'</div>'+
 '<span><i class="adm-role '+escapeHTML(u.perfil)+'" style="font-style:normal">'+escapeHTML(ADM_ROLE_TXT[u.perfil]||u.perfil)+'</i></span><span>'+escapeHTML(u.regiao||'—')+'</span><span>'+escapeHTML(u.coordenacao?sscShort(u.coordenacao):'—')+'</span>'+
 '<span><button type="button" class="adm-btn" data-adm-adj>'+(ADM.aberto===u.usuario_id?'Fechar':'Editar')+'</button></span>'+(ADM.aberto===u.usuario_id?admEditor(u):'')+'</div>').join('')||'<div class="adm-row"><span>Nenhum usuário encontrado.</span></div>');
 $('admPreList').innerHTML='<div class="adm-row h"><span>PESSOA</span><span>FUNÇÃO</span><span>REGIONAL</span><span>COORDENAÇÃO</span><span>AÇÕES</span></div>'+
 (ADM.pre.filter(matches).map(u=>'<div class="adm-row" data-pre-email="'+escapeHTML(u.email)+'"><div class="adm-person">'+admPessoa(u)+'</div>'+
 '<span>'+escapeHTML(ADM_ROLE_TXT[u.perfil]||u.perfil)+'</span><span>'+escapeHTML(u.regiao||'—')+'</span><span>'+escapeHTML(u.coordenacao||'—')+'</span>'+
 '<div class="adm-btns"><button type="button" class="adm-btn" data-pre-edit>Editar</button><button type="button" class="adm-btn no" data-pre-del>Excluir</button></div></div>').join('')||'<div class="adm-row"><span>Não há pré-autorizados aguardando cadastro.</span></div>');
 const known=new Set([...users,...ADM.pre].map(x=>String(x.email||'').trim().toLowerCase()));
 const contacts=ADM.contacts.filter(c=>(!c.email||!known.has(String(c.email).trim().toLowerCase()))&&matches(c));
 $('admContactList').innerHTML='<div class="adm-row h"><span>PESSOA</span><span>ORIGEM</span><span>CONTATO</span><span></span><span>AÇÃO</span></div>'+
 (contacts.map(c=>'<div class="adm-row" data-contact-email="'+escapeHTML(c.email||'')+'"><div class="adm-person">'+admPessoa(c)+'</div>'+
 '<span>'+escapeHTML(c.origem)+'</span><span>'+escapeHTML(c.cargo||'—')+'</span><span>Sem acesso</span>'+
 '<span>'+(c.email?'<button type="button" class="adm-btn ok" data-contact-auth>Autorizar acesso</button>':'E-mail necessário')+'</span></div>').join('')||'<div class="adm-row"><span>Não há contatos exclusivos.</span></div>');
 $('admPendCard').hidden=false;
 $('admPend').innerHTML=pend.filter(matches).map(u=>'<div class="adm-pend" data-uid="'+escapeHTML(u.usuario_id)+'"><div class="adm-person">'+admPessoa(u)+'</div>'+
 '<div class="adm-req">'+(ADM.confirmed.get(u.usuario_id)?'E-mail confirmado · aguardando aprovação':'Aguardando confirmação do e-mail')+'</div>'+
 '<div class="adm-btns"><button type="button" class="adm-btn ok" data-adm-adj>'+(ADM.aberto===u.usuario_id?'Fechar':'Analisar / aprovar')+'</button>'+
 '<button type="button" class="adm-btn no" data-adm-del>Excluir solicitação</button></div>'+
 (ADM.aberto===u.usuario_id?admEditor(u):'')+'</div>').join('')||'<p class="adm-status">Nenhuma solicitação pendente.</p>';
 document.querySelectorAll('#view-administracao .adm-edit').forEach(admConfigEditor);
}
async function listarUsuarios(){
 const [users,pr,st,agenda,sec]=await Promise.all([
  getAll('perfis'),
  db.rpc('ssc_admin_listar_preautorizados'),
  db.rpc('ssc_admin_status_confirmacao'),
  getAll('ssc_agenda_contatos','id,nome,email,cargo,ativo',q=>q.eq('ativo',true)),
  getAll('ssc_calendario_secundario_pessoas','id,nome,email,cargo,ativo',q=>q.eq('ativo',true))
 ]);
 if(pr.error)throw pr.error;if(st.error)throw st.error;
 ADM.users=users.sort((a,b)=>String(a.nome||a.email).localeCompare(String(b.nome||b.email),'pt-BR'));
 ADM.pre=pr.data||[];ADM.confirmed=new Map((st.data||[]).map(x=>[x.usuario_id,x.confirmado]));
 const seen=new Set();
 ADM.contacts=[...agenda.map(x=>({...x,origem:'Agenda'})),...sec.map(x=>({...x,origem:'Calendário secundário'}))]
  .filter(x=>{const email=String(x.email||'').trim().toLowerCase(),k=email||'id:'+x.origem+':'+x.id;
   if(seen.has(k))return false;seen.add(k);return true;})
  .sort((x,y)=>String(x.nome).localeCompare(String(y.nome),'pt-BR'));
 admRenderUsuarios();
 const root=$('view-administracao');
 if(root.dataset.bound)return;root.dataset.bound='1';
 root.addEventListener('change',e=>{const ed=e.target.closest('.adm-edit');if(ed&&e.target.matches('select'))admConfigEditor(ed)});
 root.addEventListener('click',async e=>{
  const pre=e.target.closest('[data-pre-email]');
  if(pre){
   const p=ADM.pre.find(x=>x.email===pre.dataset.preEmail);if(!p)return;
   if(e.target.closest('[data-pre-edit]')){
    $('admPreName').value=p.nome;$('admPreEmail').value=p.email;$('admPreEmail').readOnly=true;
    $('admPreRole').value=p.perfil;$('admPreReg').value=p.regiao||'Baixada';
    admConfigPre();if(p.coordenacao&&[...$('admPreCoord').options].some(x=>x.value===p.coordenacao))$('admPreCoord').value=p.coordenacao;
    $('admPreForm').scrollIntoView({behavior:'smooth',block:'center'});$('admPreName').focus();return;
   }
   if(e.target.closest('[data-pre-del]')){
    if(!confirm('Excluir a pré-autorização de '+p.email+'? Contatos e histórico do calendário serão preservados.'))return;
    const {error}=await db.rpc('ssc_admin_gerenciar_preautorizado',{p_acao:'desativar',p_email:p.email});
    if(error)admNotice('Erro: '+error.message);else{await listarUsuarios();admNotice('Pré-autorização excluída.');}return;
   }
  }
  const contact=e.target.closest('[data-contact-email]');
  if(contact&&e.target.closest('[data-contact-auth]')){
   const person=ADM.contacts.find(x=>String(x.email||'').toLowerCase()===contact.dataset.contactEmail.toLowerCase());
   if(!person)return;
   admClearPre();$('admPreName').value=person.nome;$('admPreEmail').value=person.email;
   $('admPreForm').scrollIntoView({behavior:'smooth',block:'center'});$('admPreRole').focus();
   $('admPreStatus').textContent='Defina função e lotação e salve para autorizar este contato.';return;
  }
  const host=e.target.closest('[data-uid]');if(!host||!e.target.closest('button'))return;
  const u=ADM.users.find(x=>x.usuario_id===host.dataset.uid);if(!u)return;
  const status=(e.target.closest('.adm-edit')||host).querySelector('.adm-status')||{textContent:''};
  if(e.target.closest('[data-adm-adj]')){ADM.aberto=ADM.aberto===u.usuario_id?null:u.usuario_id;admRenderUsuarios();return}
  if(e.target.closest('[data-adm-recover]')){await admEmitirRecuperacao(u,e.target.closest('[data-adm-recover]'));return}
  if(e.target.closest('[data-adm-save]')){
   const ed=e.target.closest('.adm-edit');
   await admSalvar(u,ed.querySelector('.adm-f-role').value,ed.querySelector('.adm-f-reg').value,ed.querySelector('.adm-f-coord').value,status);return;
  }
  if(e.target.closest('[data-adm-revoke]')){
   if(u.usuario_id===perfil.usuario_id||!confirm('Revogar o acesso de '+u.email+'? O contato do calendário será preservado.'))return;
   const {error}=await db.rpc('admin_aprovar',{p_usuario:u.usuario_id,p_perfil:'pendente',p_aprovado:false});
   if(error)status.textContent=error.message;else{ADM.aberto=null;await listarUsuarios();admNotice('Acesso revogado.');}return;
  }
  if(e.target.closest('[data-adm-del]')){
   if(u.usuario_id===perfil.usuario_id)return;
   if(!confirm('Excluir a conta de '+u.email+' e retirar seu acesso? O contato do calendário será mantido.'))return;
   status.textContent='Excluindo…';
   const {error}=await db.rpc('admin_excluir_usuario',{p_usuario:u.usuario_id});
   if(error){status.textContent=error.message;return}
   ADM.aberto=null;await listarUsuarios();admNotice('Conta excluída e acesso removido.');
  }
 });
}

// ---------- Cards da Superintendência: atingimento e justificativas ----------
// Justificativas vêm dos comentários das variáveis regionais ligadas (SUPER_LINKS).
function sscSupJustificativas(o,mapping,comp){
 const api=window.__SSC_JUST_API;if(!api)return '—';
 if(mapping.link){
  const alvo=mapping.bad||[];
  if(!alvo.length)return '';
  const itens=alvo.slice(0,2).map(x=>{
   const j=api.latestAny(x.reg,x.coord,x.indicador);
   return '<p><span class="src">'+escapeHTML(x.reg)+' · '+escapeHTML(sscShort(x.coord))+' · '+escapeHTML(x.indicador)+'</span>'+(j?escapeHTML(j.justificativa):'<span class="pend">Sem justificativa da regional</span>')+'</p>';
  }).join('');
  const resto=alvo.length>2?'<span class="src">+'+(alvo.length-2)+' outros desvios identificados</span>':'';
  return '<div class="ssc-sup-just">'+(itens?itens+resto:'<span class="src">Sem desvio nas variáveis regionais ligadas.</span>')+'</div>';
 }
 return '<div class="ssc-sup-just"><span class="src">Sem variável regional ligada a este indicador.</span></div>';
}

function montarSecoes(comps){
  montarSuperintendencia(comps);
  montarPaginasNovasSuperintendencia();
  montarSpanRR();
  montarMenuRRComite();
  if($('view-administracao'))return;
  if(perfil.perfil==='criador')montarAdministracao(comps);
}
function populate(id,values,keep){
  const el=$(id);if(!el)return;
  const old=keep?el.value:null;
  el.innerHTML=values.map(v=>`<option value="${escapeHTML(v)}">${escapeHTML(v)}</option>`).join('');
  if(values.includes(old))el.value=old;
}
function renderSemanas(changed){
  if(!$('su-reg'))return;
  populate('su-reg',[...new Set(semanas.map(r=>r.regiao))].sort(),changed!=='su-comp');
  const reg=$('su-reg').value;
  populate('su-coord',[...new Set(semanas.filter(r=>r.regiao===reg).map(r=>r.coordenacao))].sort(),changed!=='su-reg');
  const coord=$('su-coord').value;
  populate('su-ind',[...new Set(semanas.filter(r=>r.regiao===reg&&r.coordenacao===coord).map(r=>r.indicador))].sort(),changed!=='su-coord');
  const ind=$('su-ind').value;
  const rows=semanas.filter(r=>r.regiao===reg&&r.coordenacao===coord&&r.indicador===ind).sort((a,b)=>a.inicio_semana.localeCompare(b.inicio_semana));
  const view=$('su-visao').value;
  if(!rows.length){$('su-grafico').innerHTML='<p class="su-muted">Sem fotografias semanais.</p>';$('su-tabela').innerHTML='';return}
  const extract=(r,k)=>{const n=Number(r.dados[k]);return Number.isFinite(n)&&r.dados[k]!==null&&r.dados[k]!==''?n:null};
  const vals=rows.map(r=>({semana:`${r.inicio_semana.slice(8,10)}/${r.inicio_semana.slice(5,7)}–${r.fim_semana.slice(8,10)}/${r.fim_semana.slice(5,7)}`,score:extract(r,'Score'),avanco:extract(r,'Avanço'),real:extract(r,'Realizado'),plan:extract(r,'Planejado'),bruto:r.dados['Avanço']}));
  let series=view==='Score'?[['Score','score']]:view==='Avanço'?[['Avanço','avanco']]:[['Realizado','real'],['Planejado','plan']];
  const available=vals.flatMap(v=>series.map(([_,key])=>v[key]).filter(Number.isFinite));
  const min=available.length?Math.min(...available):0,max=available.length?Math.max(...available):1,range=Math.max(max-min,.001);
  const colors=['#009b91','#efaa41'];
  const w=800,h=260;
  let svg=`<svg viewBox="0 0 ${w} ${h}" style="max-width:100%;background:white;border:1px solid #e5ecea;border-radius:10px" role="img" aria-label="Gráfico de evolução semanal"><path d="M50 15V220H780" stroke="#b5ceca" fill="none"/>`;
  series.forEach(([label,key],si)=>{
    const p=vals.map((v,i)=>v[key]===null?null:[55+(i*710/Math.max(1,vals.length-1)),210-((v[key]-min)/range)*175]);
    svg+=`<polyline points="${p.filter(Boolean).map(a=>a.join(',')).join(' ')}" fill="none" stroke="${colors[si]}" stroke-width="3"/>`;
    p.forEach((point,i)=>{if(point)svg+=`<circle cx="${point[0]}" cy="${point[1]}" r="5" fill="${colors[si]}"><title>${vals[i].semana}: ${label} ${fmt(vals[i][key])}</title></circle>`});
  });
  vals.forEach((v,i)=>svg+=`<text x="${55+i*710/Math.max(1,vals.length-1)}" y="241" text-anchor="middle" font-size="13" fill="#47635d">${v.semana}</text>`);
  svg+='</svg>';
  const legend=series.map(([label],i)=>`<span style="margin-right:18px;color:${colors[i]}">● ${label}</span>`).join('');
  $('su-grafico').innerHTML=svg+`<p class="su-muted">${legend}</p>`;
  const headers=view==='Realizado'?'<th>Planejado</th><th>Realizado</th>':`<th>${view}</th><th>Variação</th>`;
  $('su-tabela').innerHTML=`<table><thead><tr><th>Semana</th>${headers}</tr></thead><tbody>${vals.map((v,i)=>{
    const key=view==='Score'?'score':'avanco',current=v[key],previous=vals[i-1]?.[key];
    return `<tr><td>${v.semana}</td>${view==='Realizado'?`<td>${fmt(v.plan)}</td><td>${fmt(v.real)}</td>`:`<td>${view==='Avanço'&&current===null?escapeHTML(v.bruto):fmt(current)}</td><td>${i&&current!==null&&previous!==null?fmt(current-previous):'—'}</td>`}</tr>`
  }).join('')}</tbody></table>`;
}
function renderHistorico(changed){
  if(!$('su-hist-reg'))return;
  const regioes=[...new Set(notasMensais.map(r=>r.regiao))].sort();
  populate('su-hist-reg',regioes,changed!=='reg');
  const reg=$('su-hist-reg').value;
  const coords=[...new Set(notasMensais.filter(r=>r.regiao===reg).map(r=>r.coordenacao))].sort();
  populate('su-hist-coord',coords,changed!=='reg');
  const coord=$('su-hist-coord').value;
  const rows=notasMensais.filter(r=>r.regiao===reg&&r.coordenacao===coord).sort((a,b)=>a.competencia.localeCompare(b.competencia));
  if(!rows.length){$('su-hist-plot').innerHTML='Sem notas oficiais disponíveis';$('su-hist-table').innerHTML='';return}
  const values=rows.map(r=>Number(r.score));
  const min=Math.min(...values),max=Math.max(...values),delta=Math.max(max-min,.1);
  const width=800,height=255;
  const pt=(v,i)=>[50+i*710/Math.max(rows.length-1,1),205-(v-min)/delta*165];
  const pts=values.map(pt);
  let svg=`<svg viewBox="0 0 ${width} ${height}" style="max-width:100%;background:white;border:1px solid #e5ecea;border-radius:10px"><path d="M45 20 V215 H780" fill="none" stroke="#b5ceca"/><polyline points="${pts.map(p=>p.join(',')).join(' ')}" fill="none" stroke="#009b91" stroke-width="3"/>`;
  pts.forEach((p,i)=>{svg+=`<circle cx="${p[0]}" cy="${p[1]}" r="4" fill="#009b91"><title>${escapeHTML(rows[i].competencia)}: ${fmt(values[i])}</title></circle><text x="${p[0]}" y="239" text-anchor="middle" font-size="10" fill="#47635d">${escapeHTML(rows[i].competencia.slice(5))}</text>`});
  $('su-hist-plot').innerHTML=svg+'</svg>';
  $('su-hist-table').innerHTML='<table><thead><tr><th>Competência</th><th>Nota oficial</th><th>Origem</th></tr></thead><tbody>'+rows.map(r=>`<tr><td>${escapeHTML(r.competencia)}</td><td>${fmt(Number(r.score))}</td><td>${r.competencia<='2026-09'?'Registro histórico':'Calculada'}</td></tr>`).join('')+'</tbody></table>';
}
function renderRanking(){
  if(!$('su-mes-rank'))return;
  const ok=ranking.filter(r=>acessoCompleto()||r.competencia<=liberado);
  const meses=[...new Set(ok.map(r=>r.competencia))].sort().reverse();
  populate('su-mes-rank',meses,true);
  const mes=$('su-mes-rank').value;
  const sorted=ok.filter(r=>r.competencia===mes).sort((a,b)=>Number(b.score)-Number(a.score));
  $('su-rank-content').innerHTML=sorted.length?`<table><thead><tr><th>Posição</th><th>Regional</th><th>Score</th></tr></thead><tbody>${sorted.map((r,i)=>`<tr><td>${i+1}º</td><td>${escapeHTML(r.regiao)}</td><td>${fmt(Number(r.score))}</td></tr>`).join('')}</tbody></table>`:'<p class="su-muted">Nenhum ranking divulgado.</p>';
}

const REGIONAIS=['Baixada','Centro Sul','Leste','Oeste','Vale'];
const COORDENACOES=['Varejo','Projetos Especiais e Grandes Clientes','Leitura','Construção'];
const coordsDaRegional=r=>COORDENACOES.filter(c=>(r==='Baixada'||c!=='Construção')&&(r!=='Vale'||['Varejo','Leitura'].includes(c)));
const selectOpts=(items,selected)=>'<option value="">Selecione</option>'+items.map(v=>'<option value="'+escapeHTML(v)+'" '+(v===selected?'selected':'')+'>'+escapeHTML(v)+'</option>').join('');
async function liberarRanking(){
  const comp=$('su-release').value;
  if(!confirm(`Liberar as pontuações até ${comp} para todos os perfis autorizados?`))return;
  const {error}=await db.rpc('admin_liberar_ranking',{p_competencia:comp});
  $('su-release-status').textContent=error?error.message:`Liberado até ${comp}.`;
  if(!error){liberado=comp;admTimelineSync();configurarMesComparacao();await mostrarRankingAutorizado();renderRanking();}
}
async function limparSemanas(){
  const comp=$('su-clean').value;
  if(!confirm(`EXCLUIR o histórico semanal de ${comp}? Não há backup automático.`))return;
  const {data,error}=await db.rpc('admin_limpar_semanas',{p_competencia:comp});
  $('su-clean-status').textContent=error?error.message:`${data} registros semanais excluídos.`;
  if(!error&&comp===competencia){semanas=[];renderSemanas()}
}
$('su-form').addEventListener('submit',async e=>{
  e.preventDefault();msg.textContent='Autenticando...';
  const {error}=await db.auth.signInWithPassword({email:$('su-email').value.trim(),password:$('su-pass').value});
  if(error){err(error);return}
  try{await iniciar()}catch(ex){err(ex)}
});

$('su-cadastrar').addEventListener('click',()=>{
  $('su-form').hidden=true;$('su-cadastrar').hidden=true;$('su-recuperar').hidden=true;$('su-solicitacao').hidden=false;msg.textContent='';
});
$('su-voltar').addEventListener('click',()=>{
  $('su-form').hidden=false;$('su-cadastrar').hidden=false;$('su-recuperar').hidden=false;$('su-solicitacao').hidden=true;msg.textContent='';
});

let sscCadastroEncontrado=null;
const sscMsgCadastro=text=>{const el=$('su-email-identificado');if(el)el.textContent=text};
function sscLimparCadastro(){
 sscCadastroEncontrado=null;
 for(const id of ['su-nome','su-funcao','su-regional','su-coordenacao'])$(id).value='';
 $('su-nome').disabled=false;$('su-nome').removeAttribute('aria-disabled');
}
async function sscIdentificarEmail(){
 sscLimparCadastro();
 const email=$('su-email-novo').value.trim().toLowerCase();
 if(!email||!$('su-email-novo').checkValidity()){sscMsgCadastro('');return null}
 sscMsgCadastro('Verificando pré-autorização…');
 try{
  const {data,error}=await db.rpc('consultar_cadastro_ssc_v2',{p_email:email});
  if(error)throw error;
  if(email!==$('su-email-novo').value.trim().toLowerCase())return null;
  if(!data){
   sscCadastroEncontrado={email,pendente:true};
   sscMsgCadastro('E-mail não pré-autorizado. Informe seu nome; após confirmar o endereço, a solicitação dependerá da aprovação do Criador.');
   return sscCadastroEncontrado;
  }
  if(data.ja_cadastrado){sscMsgCadastro('E-mail já cadastrado. Se ainda não confirmou, use Reenviar confirmação. Caso já esteja confirmado, volte ao login.');return null}
  sscCadastroEncontrado={...data,email,pendente:false};
  $('su-nome').value=data.nome||'';$('su-nome').disabled=true;$('su-nome').setAttribute('aria-disabled','true');
  $('su-funcao').value=data.cargo||'';$('su-regional').value=data.regiao||'';$('su-coordenacao').value=data.coordenacao||'';
  sscMsgCadastro('Pré-autorização localizada. Após confirmar o e-mail, o perfil será liberado automaticamente.');
  return sscCadastroEncontrado;
 }catch(ex){sscMsgCadastro('Não foi possível verificar o cadastro: '+ex.message);return null}
}
$('su-email-novo').addEventListener('input',()=>{sscLimparCadastro();sscMsgCadastro('')});
$('su-email-novo').addEventListener('blur',sscIdentificarEmail);
$('su-resend-confirmation').addEventListener('click',async()=>{
 const button=$('su-resend-confirmation');
 const email=$('su-email-novo').value.trim().toLowerCase();
 if(!email||!$('su-email-novo').checkValidity()){
  msg.textContent='Informe seu e-mail acima para solicitar uma nova confirmação.';
  $('su-email-novo').focus();return;
 }
 if(button.disabled)return;
 button.disabled=true;
 msg.textContent='Solicitando novo e-mail de confirmação…';
 try{
  const {error}=await db.auth.resend({type:'signup',email,options:{emailRedirectTo:location.origin+location.pathname}});
  if(error)throw error;
  msg.textContent='Se houver uma conta aguardando confirmação, um novo e-mail será enviado. Utilize apenas a mensagem mais recente. Se o link já tiver sido usado, tente entrar pelo login.';
 }catch(error){
  console.error('Reenvio da confirmação:',error);
  msg.textContent='Não foi possível reenviar: '+(error.message||String(error));
 }finally{button.disabled=false;}
});

let sscRecoveryClient=null;
function sscMostrarRedefinicao(){
 sscRecoveryMode=true;
 document.body.classList.remove('auth-ok');
 auth.style.display='grid';
 $('su-form').hidden=true;
 $('su-cadastrar').hidden=true;
 $('su-solicitacao').hidden=true;
 $('su-recuperar').hidden=true;
 $('su-reset-form').hidden=false;
 msg.textContent='Informe e confirme a nova senha.';
}
$('su-recuperar').addEventListener('click',()=>{
 const d=sscRecoveryDialog('Recuperar senha','Solicite um código ao responsável (perfil Criador) da plataforma, por conversa privada no Teams corporativo ou pessoalmente. Após a validação da sua identidade, informe aqui o código recebido. Não há envio de e-mail.');
 const body=d.querySelector('.ssc-rec-body'),form=document.createElement('form');
 form.innerHTML='<label for="ssc-recovery-code">Código de recuperação</label><input id="ssc-recovery-code" type="password" required autocomplete="off" maxlength="512" placeholder="Cole o código recebido"><button type="submit">Validar código</button>';
 body.append(form);
 form.onsubmit=async e=>{
  e.preventDefault();const status=d.querySelector('.ssc-rec-status'),input=form.querySelector('input'),button=form.querySelector('button'),token=input.value.trim();
  if(!token)return;
  button.disabled=true;status.textContent='Validando código…';
  try{
   const client=createClient(conf.SUPABASE_URL,conf.SUPABASE_PUBLISHABLE_KEY,{auth:{storageKey:'ssc-recovery-transient',persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
   const {data,error}=await client.auth.verifyOtp({token_hash:token,type:'recovery'});
   input.value='';
   if(error||!data?.session)throw Error('Código inválido, utilizado ou expirado. Solicite um novo código.');
   if(!d.isConnected){await client.auth.signOut({scope:'local'});return;}
   sscRecoveryClient=client;d.close();sscMostrarRedefinicao();
  }catch(e){status.textContent=e.message||'Não foi possível validar o código.';}finally{button.disabled=false;}
 };
});
db.auth.onAuthStateChange(event=>{
 if(event==='PASSWORD_RECOVERY'){
  sscRecoveryMode=true;
  setTimeout(sscMostrarRedefinicao,0);
 }
});
$('su-reset-form').addEventListener('submit',async e=>{
 e.preventDefault();
 const pass=$('su-reset-pass').value;
 if(pass.length<8){msg.textContent='A senha deve ter pelo menos 8 caracteres.';return}
 if(pass!==$('su-reset-confirm').value){msg.textContent='As senhas não coincidem.';return}
 const button=e.currentTarget.querySelector('[type=submit]');
 const client=sscRecoveryClient||db;
 button.disabled=true; try{
  const {error}=await client.auth.updateUser({password:pass});
  if(error)throw error;
  msg.textContent='Senha atualizada com sucesso. Entre novamente com a nova senha.';
  $('su-reset-form').hidden=true;
  $('su-form').hidden=false;
  $('su-cadastrar').hidden=false;
  $('su-recuperar').hidden=false;
  await client.auth.signOut({scope:'global'});
  $('su-reset-form').reset();sscRecoveryClient=null;sscRecoveryMode=false;
 }catch(ex){msg.textContent='Falha ao redefinir senha: '+(ex.message||ex)}
 finally{button.disabled=false}
});
$('su-solicitacao').addEventListener('submit',async e=>{
 e.preventDefault();
 const form=e.currentTarget,button=form.querySelector('button[type="submit"]');
 if(button.disabled)return;
 const email=$('su-email-novo').value.trim().toLowerCase();
 const enteredName=$('su-nome').value.trim();
 if(!sscCadastroEncontrado||sscCadastroEncontrado.email!==email){
  const checked=await sscIdentificarEmail();
  if(!checked)return;
  if(checked.pendente&&!$('su-nome').value.trim())$('su-nome').value=enteredName;
 }
 if($('su-nome').value.trim().length<2){msg.textContent='Informe seu nome para solicitar acesso.';return;}
 const external=sscCadastroEncontrado?.pendente===true;
 button.disabled=true;
 msg.textContent='Criando cadastro e enviando confirmação de e-mail…';
 try{
  const {data,error}=await db.auth.signUp({
   email,password:$('su-pass-novo').value,
   options:{emailRedirectTo:location.origin+location.pathname,data:{nome:$('su-nome').value.trim()}}
  });
  if(error)throw error;
  if(data?.user&&Array.isArray(data.user.identities)&&data.user.identities.length===0){
   msg.textContent='Este e-mail já possui cadastro. Volte ao login ou utilize Recuperar senha.';return;
  }
  if(data?.session)await db.auth.signOut();
  msg.textContent=external?
   'Solicitação registrada. Confirme o e-mail pelo link recebido; depois aguarde a aprovação do Criador. Se o link falhar, utilize Reenviar confirmação.':
   'Cadastro registrado. Confirme o e-mail pelo link recebido. O acesso de pré-autorizados será liberado automaticamente após a confirmação.';
  form.reset();sscLimparCadastro();sscMsgCadastro('');
 }catch(ex){
  const text=String(ex?.message||ex);
  msg.textContent=/already registered|already exists|user already|already been registered/i.test(text)?
   'E-mail já cadastrado. Volte à página de login.':'Não foi possível concluir o cadastro: '+text;
 }finally{button.disabled=false;}
});
$('su-sair').addEventListener('click',async()=>{await db.auth.signOut();document.body.classList.remove('auth-ok');auth.style.display='grid';location.reload()});
const {data:{session}}=await db.auth.getSession();
if(session&&!sscRecoveryMode){try{await iniciar()}catch(ex){err(ex);auth.style.display='grid'}}