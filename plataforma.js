// Dados protegidos exclusivamente no Supabase com RLS. Sem chaves privilegiadas neste arquivo.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.84.0';
const conf = window.PLATAFORMA_CONFIG || {};
const $ = id => document.getElementById(id);
const auth = $('su-auth'), msg = $('su-msg');
if (!conf.SUPABASE_URL || conf.SUPABASE_URL.includes('SEU-NOVO') || !conf.SUPABASE_PUBLISHABLE_KEY || conf.SUPABASE_PUBLISHABLE_KEY.includes('SUBSTITUIR')) {
  msg.textContent = 'Configure site/config.js com a URL e a chave PUBLICÁVEL do NOVO Supabase.';
  throw Error('Configuração ausente');
}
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
  if(pe)throw pe;
  if(!data?.aprovado)throw Error('Acesso ainda não habilitado. Confirme seu e-mail de cadastro ou procure o suporte da plataforma.');
  perfil=data;
  window.__SSC_PERFIL=data; // usado pelas justificativas (permissão de escrita)
  $('su-quem').textContent=`${data.nome || data.email} · ${nomes[data.perfil] || data.perfil}`;
}
async function iniciar(){
  await loadProfile();
  const [notas,historico,fotografias]=await Promise.all([
    getAll('notas_mensais','competencia,nivel,regiao,coordenacao,score'),
    getAll('indicadores_mensais','competencia,dados'),
    getAll('indicadores_semanais','competencia,inicio_semana,fim_semana,regiao,coordenacao,indicador,dados',q=>q.order('inicio_semana',{ascending:true}))
  ]);
  notasMensais=notas;
  // A RLS impede usuários regionais e coordenadores de ler indicadores da Superintendência.
  if(['criador','superint'].includes(perfil.perfil)){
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
    const choices=field==='sscPeriodMemory'?comps.slice(0,2):comps;
    element.innerHTML=choices.map(c=>`<option value="${c}">${texto(c)}</option>`).join('');
    element.addEventListener('change',async e=>{
      const value=e.target.value,old=competencia;
      try{await trocarCompetencia(value)}
      catch(ex){e.target.value=old;err(ex)}
    });
  }
  window.__SSC_OPEN_MEMORY=async()=>{
    if(!comps.includes(competencia)||!comps.slice(0,2).includes(competencia)){
      await trocarCompetencia(comps[0]);
    }
  };
  if(!comps.length)throw Error('Conta aprovada. Ainda não há indicadores publicados.');
  const {data:ctl,error:e}=await db.from('controle_publicacao').select('ranking_liberado_ate').eq('id',1).single();
  if(e)throw e;
  liberado=ctl.ranking_liberado_ate;
  competencia=comps[0];
  configurarMesComparacao();
  document.body.classList.add('auth-ok');auth.style.display='none';
  await trocarCompetencia(competencia);
  montarSecoes(comps);
  try{
    const {mountMonthlyConsolidation}=await import('./mensal-consolidacao.js?v=20261203-visual-v3');
    mountMonthlyConsolidation({db,perfil});
    await window.__SSC_MONTHLY?.render?.('#sscMensalConsolidacao');
  }catch(error){console.error('Módulo mensal independente:',error)}
  // Calendário SSC: código e tabela próprios, sem interferir na lógica dos Cards.
  try{
    const {mountCalendar}=await import('./calendario/calendario.js?v=20261201-painel-v1');
    await mountCalendar({db,perfil,navegar});
  }catch(calendarError){console.error('Falha isolada ao iniciar Calendário SSC:',calendarError)}
  try{
    const {mountSecondaryCalendar}=await import('./calendario/calendario-secundario.js?v=20261202-responsaveis-v2');
    await mountSecondaryCalendar({db,perfil,navegar});
  }catch(error){console.error('Falha isolada no Calendário Secundário:',error)}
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
  semanas=s;
  ranking=r;
  window.__SSC_SET_CONTEXT?.(comp,semanas);
  window.__CARREGAR_DADOS_SEGUROS(m.map(x=>x.dados),perfil.perfil);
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
  document.body.classList.toggle('ssc-calendar-active',String(view).startsWith('calendario-'));
  document.querySelectorAll('.view-section').forEach(el=>el.classList.remove('active'));
  document.querySelectorAll('.nav-item').forEach(el=>el.classList.remove('active'));
  const sec=$('view-'+view);if(sec)sec.classList.add('active');
  if(view==='comparison')renderComparacaoHistorica();
  window.__SSC_SUP_SIDEBAR_SYNC?.(view);
  window.__SSC_RR_SIDEBAR_SYNC?.(view);
  if(view==='superintendencia')renderSuperintendencia();
  if(view==='comite')renderComite();
  if(view==='sup-speech'||view==='rr-speech')renderSpeech(view);
  if(view==='sup-onepage')renderOnepageSup();
  if(view==='tables'&&window.__SSC_MONTHLY?.state?.rows){window.__SSC_MONTHLY.render('#sscMensalConsolidacao').catch(console.error);}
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
const acessoCompleto=()=>perfil&&['criador','superint'].includes(perfil.perfil);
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
async function mostrarRankingAutorizado(){
  const box=$('sscAuthorizedRanking');
  const sec=box?.closest('.ranking-section');
  const sections=document.querySelectorAll('#view-general .ranking-section');
  const restrito=!acessoCompleto();
  if(sections.length){
    sections.forEach((el,i)=>{
      if(restrito && i>0)el.style.display='none';
      else el.style.removeProperty('display');
    });
  }
  if(!box||!sec)return;
  sec.classList.toggle('ssc-historical-mode',restrito);
  box.hidden=!restrito;
  if(!restrito)return;
  const mes=mesesComparaveis()[0];
  if(!mes){box.innerHTML='<h2>Ranking oficial</h2><p>Nenhum mês liberado para comparação entre Regionais.</p>';return}
  box.innerHTML='<h2>Ranking das Gerências · '+escapeHTML(competenciaLabel(mes))+'</h2><p class="ssc-rank-caption">Ranking divulgado. As suas notas e indicadores operacionais permanecem no mês selecionado.</p><p>Carregando classificação autorizada…</p>';
  try{
    const data=await buscarHistoricoAutorizado(mes);
    if(!acessoCompleto()&&mes!==mesesComparaveis()[0])return;
    const content=linhasRankingHistorico(data.resultados,perfil.regiao);
    box.innerHTML='<h2>Ranking oficial das Gerências · '+escapeHTML(competenciaLabel(mes))+'</h2>'+
      '<p class="ssc-rank-caption">Classificação compartilhada após liberação. Indicadores e notas da sua área seguem o período selecionado.</p>'+
      (content?'<div class="ssc-rank-list">'+content+'</div>':'<p>Nenhum resultado autorizado para este período.</p>');
  }catch(e){
    console.error('Ranking autorizado:',e);
    box.innerHTML='<h2>Ranking oficial</h2><p>Não foi possível consultar o ranking liberado: '+escapeHTML(e.message)+'</p>';
  }
}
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
 const risk=rows.filter(x=>x.badOwn||x.bad.length>0).length;
 const goodCount=rows.length-risk;
 const kpis=[
  ['Nota oficial',score===null?'—':two(score),score===null?'Aguardando resultado oficial':score>=15?'Meta 15 atingida':'Abaixo da Meta 15'],
  ['Mês anterior',prevScore===null?'—':two(prevScore),previous?competenciaLabel(previous.competencia)+(delta===null?'':' · '+(delta>0?'+':'')+two(delta)):'Sem histórico'],
  ['Desempenho',score===null?'—':two(score/15*100)+'%',score===null?'Sem nota oficial':score>=15?'Dentro da meta':'Fora da meta'],
  ['Eficiência',rows.length?goodCount+' / '+rows.length:'—',rows.length?'Indicadores dentro da meta (oficial ou calculada)':'Sem indicadores']
 ];
 const kpiHTML='<div class="ssc-sup-kpis">'+kpis.map((k,i)=>
   '<div class="ssc-sup-kpi"><small>'+escapeHTML(k[0])+'</small><strong style="color:'+(i===0||i===2?score===null?'var(--v-ink,#183b37)':score>=15?'#009B91':'#F5AA41':i===3&&risk?'#F5AA41':'var(--v-ink,#183b37)')+'">'+escapeHTML(k[1])+'</strong><span>'+escapeHTML(k[2])+'</span></div>').join('')+'</div>';
 const details=(item,index)=>{
  const {o,d,mapping,bad}=item;
  if(!bad.length)return '';
  const label=mapping.link?mapping.link.label:null;
  const intro=label?'Abertura operacional relacionada a '+label+' — '+bad.length+' desvio(s) desfavorável(is).':'Não há vínculo operacional direto validado para este indicador.';
  const body='<table class="ssc-sup-diagnostic-table"><thead><tr><th>Regional / Coordenação</th><th>Variável de origem</th><th>Planejado</th><th>Realizado</th><th>Desvio % (+/−)</th><th>Diferença (realizado − planejado)</th></tr></thead><tbody>'+
    bad.map(x=>'<tr><td><b>'+escapeHTML(x.reg)+'</b> / '+escapeHTML(x.coord)+'</td><td><b>'+escapeHTML(x.indicador)+'</b></td><td>'+two(x.plan)+'</td><td>'+two(x.real)+'</td><td class="ssc-sup-negative">'+(x.deltaPct>=0?'+':'')+two(x.deltaPct)+'%</td><td class="ssc-sup-negative">'+(x.delta>=0?'+':'')+two(x.delta)+'</td></tr>').join('')+'</tbody></table>';
  return '<tr id="sscSupDetail'+index+'" class="ssc-sup-detail-row" hidden><td colspan="'+(comp==='2026-10'?13:12)+'"><div class="ssc-sup-detail-panel"><p><b>'+escapeHTML(o.indicador)+'</b> · '+escapeHTML(intro)+'</p>'+body+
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
  if(comp!=='2026-10')return '';
  const raw=item.d['Ponto Desemp. Acumulado'],value=raw===null||raw===undefined||raw===''?null:num(raw);
  return '<td class="ssc-sup-points '+(value===null?'':value>=15?'good':'bad')+'" title="Pontuação oficial da variável, mantida conforme Supabase">'+(value===null?'—':two(value))+'</td>';
 };
 const justCell=(item,i)=>{
  if(!item.bad.length)return '<span class="ssc-sup-just-status good">Sem desvios</span>';
  return '<button type="button" class="ssc-sup-just-trigger bad" data-sup-toggle="'+i+'" aria-expanded="false" aria-controls="sscSupDetail'+i+'">'+item.bad.length+' '+(item.bad.length===1?'desvio':'desvios')+' <span aria-hidden="true">⌄</span></button>';
 };
 const officialStatus=item=>item.classif.status;
 const tableHTML=window.__SSC_TABLE?window.__SSC_TABLE(supRows,'Nota oficial',score,{
   extraHead:(comp==='2026-10'?'<th title="Nota oficial do indicador, entre 0 e 15">Pontuação oficial</th>':'')+'<th>Justificativas</th>',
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
 const octoberRanking=comp==='2026-10'?withPoint.filter(x=>x.gap!==null&&x.gap>0).sort((a,b)=>b.gap-a.gap):[];
 const impactList=octoberRanking.map(item=>{
  const ranked=item.bad.slice(0,5);
  const hasMapping=Boolean(item.mapping.link);
  const detail=ranked.length?'<div class="ssc-sup-impact-coords">'+ranked.map((v,i)=>
   '<div class="ssc-sup-impact-coord"><b>'+(i+1)+'. '+escapeHTML(v.reg)+' · '+escapeHTML(v.coord)+'</b>'+
   '<span>Variável: '+escapeHTML(v.indicador)+'</span><span>Desvio (realizado − planejado): '+(v.deltaPct>=0?'+':'')+two(v.deltaPct)+'%</span><span>Diferença: '+(v.delta>=0?'+':'')+two(v.delta)+'</span></div>').join('')+'</div>':
   '<p class="ssc-sup-impact-no-data">'+(hasMapping?'Nenhuma coordenação fora da meta identificada nos dados vinculados.':'Não há variável regional diretamente mapeada. É necessário validar a origem antes de atribuir impacto.')+'</p>';
  const indIndex=rows.indexOf(rows.find(x=>x.o.indicador===item.o.indicador));
  return '<details class="ssc-sup-impact-item"><summary><span class="ssc-sup-impact-nm">'+escapeHTML(item.o.indicador)+'</span>'+
    '<span class="ssc-sup-impact-numbers"><b>'+two(item.officialPoint)+'</b><small>Distância individual: '+two(item.gap)+'</small></span></summary>'+
    '<p>Origem operacional: '+escapeHTML(item.mapping.link?.label||'Não vinculada')+'. Valores abaixo são percentuais de desvio, não pontos da nota oficial.</p>'+
    detail+(ranked.length?'<button type="button" data-sup-focus="'+indIndex+'" class="ssc-sup-impact-open">Abrir justificativas na tabela</button>':'')+'</details>';
 }).join('');
 const totalIndividual=octoberRanking.reduce((v,item)=>v+item.gap,0);
 const note='<p class="ssc-sup-impact-explainer">As distâncias individuais somam '+two(totalIndividual)+' pontos, mas <b>não representam o rateio da nota da Superintendência</b>. O afastamento oficial é '+(score===null?'—':two(Math.max(0,15-score)))+' pontos. Coordenadas regionais estão ordenadas pelo percentual desfavorável, não por pontos atribuídos.</p>';
 const impactBlock=octoberRanking.length?'<div class="ssc-sup-impact-detail"><h3>Indicadores que mais afastaram a pontuação máxima</h3>'+
    '<p>Abra um indicador para ver as variáveis de origem e as coordenações com desvios relacionados.</p>'+impactList+note+'</div>':'';
 const topThree=noteworthy.slice(0,3);
 const movements=[
  {kind:delta===null?'target':delta>=0?'up':'down',
   text:delta===null?'A nota oficial deste mês ainda não foi informada.':('A nota oficial '+(delta>=0?'subiu':'caiu')+' <b>'+two(Math.abs(delta))+'</b> frente ao último registro.')},
  {kind:topThree.length?'warn':'up',
   text:topThree.length?'<b>Top 3 desvios operacionais:</b> '+topThree.map((v,i)=>(i+1)+'. '+escapeHTML(v.ind)+' → '+escapeHTML(v.reg)+' / '+escapeHTML(v.coord)+' ('+two(v.loss)+'%)').join('; '):'Nenhum desvio negativo foi identificado nas correspondências disponíveis.'},
  {kind:score===null?'target':score>=15?'up':'warn',
   text:score===null?'Meta oficial: <b>15</b>. A nota da competência selecionada ainda não foi disponibilizada.':score>=15?'Meta <b>15</b> atingida.':'Faltam <b>'+two(15-score)+'</b> pontos para a Meta 15.'}
 ];
 const icons={up:'<path d="m4 16 6-6 4 4 6-7"/><path d="M15 7h5v5"/>',down:'<path d="m4 8 6 6 4-4 6 7"/><path d="M15 17h5v-5"/>',warn:'<path d="M12 4 2.8 19h18.4z"/><path d="M12 10v4M12 17h.01"/>',target:'<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="4"/><circle cx="12" cy="12" r=".8"/>'};
 const readings='<section class="card ssc-sup-readings"><div class="ssc-sup-section-head"><div><span class="ssc-sup-eyebrow">VISÃO GERENCIAL</span><h2>Leituras do mês</h2><p>Resumo gerencial; os detalhes por indicador estão na tabela acima.</p></div></div><ul class="v50-ins">'+movements.map(x=>'<li class="'+x.kind+'"><svg viewBox="0 0 24 24">'+icons[x.kind]+'</svg><span>'+x.text+'</span></li>').join('')+'</ul>'+impactBlock+'</section>';
 const trends='<section class="card ssc-sup-trend"><div class="ssc-sup-section-head"><div><span class="ssc-sup-eyebrow">EVOLUÇÃO TEMPORAL</span><h2>Histórico da nota oficial</h2><p>Notas mensais publicadas · gráfico interativo com Meta 15 e média histórica.</p></div></div><div class="ssc-sup-trend-legend"><span><i></i>Nota oficial</span><span><em></em>Meta 15</span><span>Média histórica</span></div><div id="sscSupTrendChart" class="ssc-sup-trend-chart v41-lc"></div></section>';
 box.innerHTML=kpiHTML+table+'<div class="ssc-sup-lower-grid">'+trends+readings+'</div>';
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

function montarMenuRRComite(){
 const nav=document.querySelector('.side-nav');
 if(!nav||nav.querySelector('.ssc-rr-sidebar-group'))return;
 if(!$('view-rr-speech'))addSection('rr-speech','Speech','<div class="ssc-sup-page" id="sscRrSpeechRoot"></div>');
 if(!$('view-rr-pleitos-orcamento'))addSection('rr-pleitos-orcamento','Pleitos Contratuais e Orçamento',sscPleitosOrcamentoHTML('RR'));
 const keys=[['general','Visão Geral'],['tables','Analítico'],['evolution','Evolução Temporal'],['comparison','Comparação'],['conference','Memória de Cálculo'],['rr-span','Span of Control'],['rr-speech','Speech'],['rr-pleitos-orcamento','Pleitos Contratuais e Orçamento']];
 const group=document.createElement('div');group.className='cal-sidebar-group ssc-rr-sidebar-group';
 const parent=document.createElement('button');parent.type='button';
 parent.className='nav-item cal-sidebar-parent ssc-rr-sidebar-parent';
 parent.setAttribute('aria-expanded','false');parent.setAttribute('aria-controls','sscRRSidebarChildren');
 parent.innerHTML='<span class="nav-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 20V11M10 20V5M16 20V13M22 20V8M2 21h22"/></svg></span><span class="ssc-nav-label">RR</span><svg class="cal-sidebar-chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';
 const children=document.createElement('div');children.className='cal-sidebar-children';children.id='sscRRSidebarChildren';children.hidden=true;
 keys.forEach(([view,label])=>{
  const item=nav.querySelector('.nav-item[data-view="'+view+'"]');if(!item)return;
  item.className='nav-item cal-sidebar-child ssc-rr-child';
  item.innerHTML='<span class="cal-child-dot" aria-hidden="true"></span><span class="ssc-nav-label">'+label+'</span>';
  item.title=label;
  children.appendChild(item);
 });
 const expand=on=>{const yes=Boolean(on);group.classList.toggle('expanded',yes);children.hidden=!yes;parent.setAttribute('aria-expanded',String(yes))};
 parent.addEventListener('click',()=>expand(!group.classList.contains('expanded')));
 group.append(parent,children);
 const sup=nav.querySelector('.ssc-sup-sidebar-group');
 nav.insertBefore(group,sup?sup.nextSibling:nav.firstChild);
 window.__SSC_RR_SIDEBAR_SYNC=view=>{group.classList.toggle('cal-current',keys.some(x=>x[0]===view));if(keys.some(x=>x[0]===view))expand(true)};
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

const SSC_OP_EDITOR={competencia:null,items:[],loaded:false};
function sscOpCommentNodes(doc){
 return [...(doc?.querySelectorAll('.just')||[])].map((el,index)=>{
  const panel=el.closest('.painel,.reg-card,.sec')||el.parentElement;
  const title=panel?.querySelector('.painel-cab .chip,.sec-cab h3,.reg-head h3')?.textContent?.trim()||'Comentário '+(index+1);
  const slot=panel?.querySelector('[data-slot]')?.getAttribute('data-slot');
  const key=(slot||title).trim().slice(0,150)+'__'+index;
  return {el,index,key,title};
 });
}
function sscOpAnaliticoSuggestion(title){
 const api=window.__SSC_JUST_API;
 if(!api?.rows||!api?.latestAny)return null;
 const norm=v=>String(v||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/[^A-Z0-9]+/g,' ').trim();
 const searched=norm(title);
 if(!searched)return null;
 const rows=(api.rows()||[]).filter(r=>{
  const ind=norm(r['Indicador']);
  return ind===searched || (searched.length>=6&&ind.length>=6&&(ind.startsWith(searched+' ')||searched.startsWith(ind+' ')));
 });
 const comments=[];
 for(const r of rows){
  const j=api.latestAny(r['Região'],r['Coordenação'],r['Indicador']);
  if(j?.justificativa?.trim()){
   const value=String(j.justificativa).trim(),line=r['Região']+' / '+r['Coordenação']+': '+value;
   if(!comments.includes(line))comments.push(line);
  }
 }
 return comments.length?comments.join('\n'):null;
}
async function sscOpApplyComments(doc,comp){
 const nodes=sscOpCommentNodes(doc);
 SSC_OP_EDITOR.competencia=comp;
 if(!nodes.length){SSC_OP_EDITOR.items=[];return;}
 const {data,error}=await db.from('ssc_onepage_justificativas').select('chave,texto,origem').eq('competencia',comp);
 if(error){console.error('Justificativas do Onepage:',error);return;}
 const saved=new Map((data||[]).map(x=>[x.chave,x]));
 SSC_OP_EDITOR.items=nodes.map(({el,index,key,title})=>{
  const original=el.textContent?.trim()||'';
  const suggested=sscOpAnaliticoSuggestion(title);
  const manual=saved.get(key);
  const current=manual?manual.texto:(suggested||original);
  el.textContent=current;
  el.setAttribute('data-ssc-op-key',key);
  return {index,key,title,original,suggested,text:current,origem:manual?.origem||(suggested?'analitico':'arquivo')};
 });
}
function sscOpEditorOpen(){
 const iframe=$('sscOpBox')?.querySelector('iframe'),doc=iframe?.contentDocument;
 if(!doc||!SSC_OP_EDITOR.items.length){alert('Abra o Onepage antes de editar.');return;}
 document.getElementById('sscOpEditDialog')?.remove();
 const overlay=document.createElement('div');overlay.id='sscOpEditDialog';
 overlay.className='ssc-op-editor-overlay';
 const rows=SSC_OP_EDITOR.items.map((item,i)=>{
  return '<article class="ssc-op-edit-row"><div class="ssc-op-edit-row-head"><b>'+escapeHTML(item.title)+'</b><span>'+escapeHTML(item.origem==='manual'?'Editado':item.suggested?'Analítico':'Arquivo original')+'</span></div>'+
   '<textarea data-op-edit-index="'+i+'" maxlength="6000" rows="3" aria-label="Justificativa de '+escapeHTML(item.title)+'">'+escapeHTML(item.text)+'</textarea>'+
   '<div class="ssc-op-edit-row-actions">'+(item.suggested?'<button type="button" data-op-use-analitico="'+i+'">Usar justificativa do Analítico</button>':'<small>Sem comentário correspondente disponível no Analítico; edição manual permitida.</small>')+'</div></article>';
 }).join('');
 overlay.innerHTML='<div class="ssc-op-editor-panel" role="dialog" aria-modal="true" aria-label="Editar justificativas do Onepage">'+
  '<div class="ssc-op-editor-head"><div><h2>Editar justificativas do Onepage</h2><p>Competência '+escapeHTML(sscRelCompLabel(SSC_OP_EDITOR.competencia))+'. Alterações aparecem no HTML e no PDF, sem modificar a página Analítico.</p></div><button type="button" data-op-close>Fechar</button></div>'+
  '<div class="ssc-op-editor-content">'+rows+'</div><div class="ssc-op-editor-foot"><span id="sscOpEditorMessage" role="status"></span><button type="button" class="ssc-op-btn primary" data-op-save>Salvar justificativas</button></div></div>';
 document.body.appendChild(overlay);
 overlay.addEventListener('click',async event=>{
  if(event.target.closest('[data-op-close]')){overlay.remove();return;}
  const src=event.target.closest('[data-op-use-analitico]');
  if(src){const ix=Number(src.dataset.opUseAnalitico),v=SSC_OP_EDITOR.items[ix]?.suggested;if(v!==null&&v!==undefined)overlay.querySelector('[data-op-edit-index="'+ix+'"]').value=v;return;}
  const save=event.target.closest('[data-op-save]');if(!save)return;
  save.disabled=true;const status=overlay.querySelector('#sscOpEditorMessage');status.textContent='Salvando no Supabase…';
  const items=SSC_OP_EDITOR.items.map((item,i)=>({...item,text:overlay.querySelector('[data-op-edit-index="'+i+'"]').value.trim()}));
  const payload=items.map(item=>({competencia:SSC_OP_EDITOR.competencia,chave:item.key,texto:item.text,origem:item.suggested&&item.text===item.suggested?'analitico':'manual',editado_por:perfil.usuario_id,atualizado_em:new Date().toISOString()}));
  const {error}=await db.from('ssc_onepage_justificativas').upsert(payload,{onConflict:'competencia,chave'});
  if(error){save.disabled=false;status.textContent='Falha ao salvar: '+error.message;return;}
  const live=sscOpCommentNodes(doc);
  for(const [i,item] of items.entries()){if(live[i])live[i].el.textContent=item.text;}
  SSC_OP_EDITOR.items=items.map(item=>({...item,origem:item.suggested&&item.text===item.suggested?'analitico':'manual'}));
  overlay.remove();
 });
}
function sscOpEditorButton(){
 const pdf=$('sscOpPdf');if(!pdf||$('sscOpEdit'))return;
 const button=document.createElement('button');button.id='sscOpEdit';button.type='button';button.className='ssc-op-btn';button.textContent='Editar justificativas';
 button.addEventListener('click',sscOpEditorOpen);
 pdf.insertAdjacentElement('beforebegin',button);
}

const sscRelCompLabel=c=>/^\d{4}-\d{2}$/.test(c)?competenciaLabel(c):c;
async function sscRelLoad(id,tipo,rotulo,regiao=''){
 const box=$(id+'Box'),pdf=$(id+'Pdf'),status=$(id+'Status');if(!box)return;
 pdf.disabled=true;
 box.innerHTML='<div class="ssc-op-empty">Carregando '+escapeHTML(rotulo)+' do Supabase privado…</div>';
 const selected=$('sscSuperPeriodo')?.value||competencia;
 let query=db.from('ssc_relatorios_html').select('competencia,html').eq('tipo',tipo).eq('publicado',true).order('competencia',{ascending:false}).limit(1);
 if(tipo==='span_regional')query=query.eq('regiao',regiao);
 let result;
 try{result=await query.maybeSingle();}catch(ex){result={error:ex};}
 if(result.error){
  box.innerHTML='<div class="ssc-op-empty">Erro ao consultar o relatório protegido: '+escapeHTML(result.error.message||String(result.error))+'</div>';return false;
 }
 const report=result.data;
 if(!report?.html){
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
 fr.srcdoc=report.html;
 if(tipo==='onepage_superintendencia'){
  sscOpEditorButton();
  window.__SSC_MONTHLY?.addOnepageButton?.();
  fr.addEventListener('load',async()=>{try{
   await sscOpApplyComments(fr.contentDocument,report.competencia);
   await window.__SSC_MONTHLY?.applyToOnepage?.(fr.contentDocument,report.competencia,'parcial');
  }catch(err){console.error('Aplicação do Onepage mensal:',err)}},{once:true});
 }
 pdf.disabled=false;
 status.dataset.competencia=report.competencia;
 status.textContent=rotulo+' publicado: '+sscRelCompLabel(report.competencia)+(selected!==report.competencia&&tipo==='onepage_superintendencia'?' · competência diferente da seleção dos Cards':'')+'.';
 return true;
}
function sscRelPdf(id){
 const button=$(id+'Pdf');if(!button||button.dataset.bound)return;button.dataset.bound='1';
 button.addEventListener('click',async()=>{
  const frame=$(id+'Box')?.querySelector('iframe'),doc=frame?.contentDocument;if(!doc)return;
  if(id==='sscOp' && doc.fonts?.ready)await doc.fonts.ready;
  let old=doc.getElementById('sscLongPagePrint');old?.remove();
  if(id==='sscSpanSup'||id==='sscSpanRr'){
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
function renderSpanSup(){sscRelLoad('sscSpanSup','span_superintendencia','Span of Control')}
function renderSpanRR(){
 const reg=$('sscSpanRrReg')?.value||perfil.regiao;
 if(!reg){$('sscSpanRrBox').innerHTML='<div class="ssc-op-empty">Perfil sem regional definida.</div>';return}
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
 const extra=regs.length>1?'<select id="sscSpanRrReg" class="ssc-op-btn" aria-label="Regional">'+regs.map(r=>'<option>'+escapeHTML(r)+'</option>').join('')+'</select>':'';
 addSection('rr-span','Span of Control',sscRelHTML('sscSpanRr',{eyebrow:'RR · SPAN OF CONTROL',titulo:'Span of Control da Regional',
  texto:'Somente os dados da regional, sem comparação com as demais.',extra}));
 const h=document.querySelector('#view-rr-span .ssc-op-head h2');if(h)h.id='sscSpanRrTitulo';
 $('sscSpanRrReg')?.addEventListener('change',renderSpanRR);
 sscRelPdf('sscSpanRr');
}

// ---------- Speech gerencial por variável: Onepage + Supabase ----------
const SSC_SPEECH={page:'sup-speech',comp:'2026-11',versao:'parcial',reg:'Baixada',edit:'',mode:'indicadores',rows:[],reports:[],regionalRows:[],loaded:'',loading:null,error:''};
const sscSpKey=()=>SSC_SPEECH.comp+'|'+SSC_SPEECH.versao+'|'+SSC_SPEECH.page+'|'+SSC_SPEECH.reg;
function sscSpEsc(s){return escapeHTML(String(s??''));}
function sscSpNorm(s){return String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/[^A-Z0-9]+/g,' ').trim();}
function sscSpSource(r){
 const v=r?.valores||{};
 const match=(...keys)=>Object.entries(v).find(([k,val])=>keys.some(x=>sscSpNorm(x)===sscSpNorm(k))&&val!==null&&val!=='')?.[1];
 const cls=Object.keys(v).find(k=>/DESFAVORAVEL|FAVORAVEL|NA META/.test(sscSpNorm(k)));
 return {plan:match('Plan.','Planejado','Meta','Orçado')||'—',real:match('Real','Realizado')||'—',status:cls?(cls+': '+v[cls]):'Sem classificação',kind:cls?/DESFAVORAVEL/.test(sscSpNorm(cls))?'bad':'good':'neutral'};
}

const SSC_SP_MAPPING=[
 [/^CAPEX/,/CAPEX R MM/],
 [/^OPEX/,/OPEX R MM/],
 [/^ERRO DE LEITURA/,/ERRO DE LEITURA/],
 [/^CLIENTES NAO LIDOS/,/CLIENTES NAO LIDOS/],
 [/^ADERENCIA DE ENTREGA/,/ADERENCIA/],
 [/^CORTE NO DISJUNTOR/,/CORTE NO DISJUNTOR/],
 [/^ARRECADACAO/,/ARRECADACAO R MM/],
 [/^IQG/,/IQG/],
 [/^IPP/,/IPP/],
 [/^LPV$/, /^LPV$/],
 [/^IPV$/, /^IPV$/],
 [/^PLANO FISICO.*PERDAS/,/PLANO FISICO.*PERDAS/],
 [/^PLANO FISICO.*CORE/,/PLANO FISICO.*CORE/],
 [/^ATENDIMENTO NO PRAZO/,/ATENDIMENTO NO PRAZO/]
];
function sscSpMatchIndicator(source,requested){
 const label=sscSpNorm(requested),candidate=sscSpNorm(source);
 const map=SSC_SP_MAPPING.find(([from])=>from.test(label));
 return map?map[1].test(candidate):label===candidate;
}
const sscSpNum=v=>{if(v===null||v===undefined||v==='')return null;const n=Number(v);return Number.isFinite(n)?n:null;};
const sscSpFmt=(v,d=1)=>v?.toLocaleString('pt-BR',{minimumFractionDigits:d,maximumFractionDigits:d})??'—';
function sscSpLower(ind){
 const n=sscSpNorm(ind);return /OPEX|ERRO DE LEITURA|CLIENTES NAO LIDOS|NAO LIDOS|RECLAMAC|FORA PRAZO/.test(n);
}
function sscSpThreshold(ind){return /CAPEX/.test(sscSpNorm(ind))?.9:1}
function sscSpBreakdown(ind,scope){
 const valid=SSC_SPEECH.regionalRows.filter(r=>
  (scope==='Superintendência'||r.regiao===scope)&&
  r.coordenacao!=='Gerência'&&sscSpMatchIndicator(r.indicador,ind));
 const output=valid.map(r=>{
  const p=sscSpNum(r.dados?.Planejado),real=sscSpNum(r.dados?.Realizado);
  const ratio=p!==null&&p!==0&&real!==null?real/p:sscSpNum(r.dados?.['Avanço']);
  if(ratio===null)return null;
  const lower=sscSpLower(ind),threshold=sscSpThreshold(ind),good=lower?ratio<=threshold+1e-9:ratio>=threshold-1e-9;
  const gap=lower?Math.max(0,ratio-threshold):Math.max(0,threshold-ratio);
  const pts=sscSpNum(r.dados?.Pontos),peso=sscSpNum(r.dados?.Peso);
  // Pontos perdidos apenas na régua da própria coordenação; não na nota oficial consolidada.
  const loss=pts!==null&&peso!==null&&pts>=0&&pts<=1&&peso>=0?Math.max(0,(1-pts)*peso*10):null;
  return {reg:r.regiao,coord:r.coordenacao,name:r.indicador,ratio,good,gap,plan:p,real,loss,peso};
 }).filter(Boolean);
 // Evitar ranking duplicado de mesmo indicador na mesma coordenação.
 const unique=new Map();output.forEach(x=>unique.set(x.reg+'|'+x.coord+'|'+sscSpNorm(x.name),x));
 return [...unique.values()];
}
function sscSpCoordText(ind,scope){
 const all=sscSpBreakdown(ind,scope);
 if(!all.length)return 'Leitura por coordenação: não há dados desagregados para '+competenciaLabel(SSC_SPEECH.comp)+' ('+SSC_SPEECH.versao+') vinculáveis com segurança a este indicador. Não é possível classificar coordenações, nem atribuir o resultado consolidado a elas.';
 const good=all.filter(x=>x.good),bad=all.filter(x=>!x.good);
 const sortBest=[...all].sort((a,b)=>(sscSpLower(ind)?a.ratio-b.ratio:b.ratio-a.ratio));
 const sortBad=[...bad].sort((a,b)=>b.gap-a.gap);
 const format=x=>x.reg+' / '+x.coord+' ('+sscSpFmt(x.ratio*100)+'% do planejado; meta '+(sscSpLower(ind)?'≤':'≥')+sscSpFmt(sscSpThreshold(ind)*100)+'%)';
 let text='Análise das '+all.length+' coordenações com dados comparáveis: '+good.length+' dentro da meta e '+bad.length+' fora. ';
 text+='Melhor desempenho: '+format(sortBest[0])+'. ';
 if(bad.length){
  text+='Maior desvio desfavorável: '+format(sortBad[0])+'; distância de '+sscSpFmt(sortBad[0].gap*100)+' p.p. até o limite. ';
  text+='Áreas prioritárias: '+sortBad.slice(0,3).map(format).join('; ')+'. ';
 }else text+='Nenhuma das coordenações comparáveis ficou fora da meta. ';
 const loss=bad.filter(x=>x.loss!==null).sort((a,b)=>b.loss-a.loss);
 if(loss.length){
  text+='Impacto na pontuação própria das coordenações (peso × pontos não obtidos, sem inferir perda na nota oficial da Superintendência): '+loss.slice(0,3).map(x=>x.reg+' / '+x.coord+': '+sscSpFmt(x.loss,2)+' ponto(s)').join('; ')+'. ';
 }
 // Participação operacional só em quantidades aditivas e com categorias únicas, sem percentuais/índices.
 const additive=/CAPEX|OPEX|ARRECADACAO R MM|CORTE NO DISJUNTOR|ERRO DE LEITURA|PLANO FISICO/.test(sscSpNorm(ind));
 const aligned=all.filter(x=>x.real!==null&&x.plan!==null);
 const sum=aligned.reduce((v,x)=>v+x.real,0);
 if(additive&&aligned.length===all.length&&sum>0){
  const ranked=[...aligned].sort((a,b)=>b.real-a.real);
  text+='Participação no volume realizado das coordenações comparáveis: '+ranked.slice(0,3).map(x=>x.reg+' / '+x.coord+' '+sscSpFmt(x.real/sum*100)+'%').join('; ')+'. ';
  const lower=sscSpLower(ind),threshold=sscSpThreshold(ind);
  const gaps=aligned.map(x=>({...x,deficit:lower?Math.max(0,x.real-x.plan*threshold):Math.max(0,x.plan*threshold-x.real)}));
  const totalDeficit=gaps.reduce((v,x)=>v+x.deficit,0);
  if(totalDeficit>0){
   const ranking=gaps.filter(x=>x.deficit>0).sort((a,b)=>b.deficit-a.deficit).slice(0,3);
   text+='Concentração do desvio absoluto desfavorável entre as coordenações comparáveis: '+ranking.map(x=>x.reg+' / '+x.coord+' '+sscSpFmt(x.deficit/totalDeficit*100)+'%').join('; ')+'. Trata-se de participação no desvio operacional, não de rateio comprovado da nota oficial. ';
  }
 }
 return text;
}
function sscSpFallback(r,indicador,scope){
 const name=indicador||r?.indicador||'indicador',regional=sscSpCoordText(name,scope);
 if(!r)return 'Diagnóstico gerencial de '+name+'. '+regional+' Não há resultado consolidado desta apuração para estabelecer causas ou contribuição à nota oficial.';
 const v=sscSpSource(r);
 const intro='Resultado consolidado de '+name+' em '+competenciaLabel(SSC_SPEECH.comp)+' ('+SSC_SPEECH.versao+'): '+v.status+'. ';
 const positive=v.kind==='good'?'Meta atingida; não é necessário exigir justificativa corretiva. ':'';
 const concern=v.kind==='bad'?'O indicador ficou abaixo da meta e requer atenção às áreas com maior desvio. ':'';
 const justification=v.kind==='bad'?(r.justificativa?'Informação registrada pela área: '+r.justificativa+'. ':'Justificativa de causa ainda não validada. '):'';
 const coverage=SSC_SPEECH.regionalRows.some(x=>sscSpMatchIndicator(x.indicador,name)&&(scope==='Superintendência'||x.regiao===scope));
 return intro+positive+concern+regional+' '+justification+(coverage?'Conclusão: atuar prioritariamente nas coordenações que concentram os desvios desfavoráveis identificados, respeitando as metas e a régua da própria variável.':'Conclusão gerencial: o resultado consolidado já está disponível, mas a responsabilidade por coordenação permanece indeterminada até a publicação da desagregação da mesma competência.');
}
async function sscSpLoad(){
 const key=sscSpKey();if(SSC_SPEECH.loaded===key)return;
 if(SSC_SPEECH.loading)return SSC_SPEECH.loading;
 const comp=SSC_SPEECH.comp,versao=SSC_SPEECH.versao,scope=SSC_SPEECH.page==='rr-speech'?SSC_SPEECH.reg:'Superintendência';
 SSC_SPEECH.loading=(async()=>{
  const [reports,monthly,regional]=await Promise.all([
   db.from('ssc_speech').select('competencia,versao,escopo,indicador,discurso,positivo,atencao,encaminhamento,ordem,origem,revisado,editado,atualizado_em')
    .eq('competencia',comp).eq('versao',versao),
   db.from('ssc_mensal_consolidado').select('competencia,versao,indicador,ordem,valores,justificativa').eq('competencia',comp).eq('versao',versao).order('ordem'),
   db.from('indicadores_mensais').select('competencia,regiao,coordenacao,indicador,dados').eq('competencia',comp).neq('regiao','Superintendência').limit(2000)
  ]);
  if(reports.error)throw reports.error;if(monthly.error)throw monthly.error;if(regional.error)throw regional.error;
  if(key!==sscSpKey())return;
  SSC_SPEECH.reports=reports.data||[];SSC_SPEECH.rows=monthly.data||[];SSC_SPEECH.regionalRows=regional.data||[];SSC_SPEECH.loaded=key;SSC_SPEECH.error='';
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
  // Speech se fundamenta no Analítico por regional e coordenação, não nos Cards.
  SSC_SPEECH.regionalRows.filter(r=>r.coordenacao!=='Gerência').forEach((r,i)=>add(r.indicador,100+i));
 }else{
  // A origem de RR deve pertencer à competência escolhida; não reaproveitar mês anterior.
  SSC_SPEECH.regionalRows.filter(r=>r.regiao===scope).forEach((r,i)=>add(r.indicador,i+1));
 }
 SSC_SPEECH.reports.filter(x=>x.escopo===scope).forEach(x=>add(x.indicador,x.ordem||999));
 return [...items.values()].sort((a,b)=>a.order-b.order);
}
function sscSpItems(scope){
 return sscSpIndicators(scope).map(x=>{
  const report=SSC_SPEECH.reports.find(v=>v.escopo===scope&&sscSpNorm(v.indicador)===sscSpNorm(x.name));
  // O consolidado mensal é da Superintendência: não atribuir os valores às regionais.
  const source=scope==='Superintendência'?(x.row||SSC_SPEECH.rows.find(v=>sscSpNorm(v.indicador)===sscSpNorm(x.name))):null;
  const manuallyEdited=Boolean(report?.editado||report?.revisado);
  return {...x,report,source,discurso:manuallyEdited&&report?.discurso?report.discurso:sscSpFallback(source,x.name,scope)};
 });
}

function sscSpExecutiveText(items,scope){
 const classified=items.filter(x=>x.source).map(x=>({name:x.name,...sscSpSource(x.source)}));
 const good=classified.filter(x=>x.kind==='good'),bad=classified.filter(x=>x.kind==='bad'),unknown=classified.filter(x=>x.kind==='neutral');
 const lines=['A apuração '+SSC_SPEECH.versao+' de '+competenciaLabel(SSC_SPEECH.comp)+' reúne '+classified.length+' indicadores com dados consolidados: '+good.length+' favoráveis, '+bad.length+' desfavoráveis e '+unknown.length+' sem classificação conclusiva.'];
 if(bad.length)lines.push('A atenção gerencial concentra-se em '+bad.map(x=>x.name).slice(0,6).join('; ')+(bad.length>6?' e outros '+(bad.length-6)+' indicadores':'')+'.');
 if(good.length)lines.push('Os resultados favoráveis, que não exigem cobrança de justificativa, incluem '+good.map(x=>x.name).slice(0,6).join('; ')+'.');
 const comparable=SSC_SPEECH.regionalRows.filter(r=>scope==='Superintendência'||r.regiao===scope);
 if(!comparable.length)lines.push('A base desta competência não contém registros de coordenações para o escopo selecionado. Por isso, nenhum nome de coordenação será apontado como responsável e não haverá rateio da nota oficial.');
 else {
  const ranked=items.flatMap(x=>sscSpBreakdown(x.name,scope).filter(r=>!r.good).map(r=>({...r,indicator:x.name})));
  const counts=new Map();
  ranked.forEach(x=>{const key=x.reg+' / '+x.coord;counts.set(key,(counts.get(key)||0)+1);});
  const most=[...counts].sort((a,b)=>b[1]-a[1]).slice(0,5);
  if(most.length)lines.push('Coordenações com maior recorrência de indicadores fora da meta nesta competência: '+most.map(([name,n])=>name+' ('+n+' indicador(es))').join('; ')+'. Esta contagem é recorrência, não contribuição ponderada à nota oficial.');
 }
 return lines.join(' ');
}
function sscSpDocument(items,scope){
 const count=items.length,approved=items.filter(x=>x.report?.revisado).length;
 return '<article class="ssc-sp-document"><header><small>SUPERINTENDÊNCIA DE SERVIÇOS COMERCIAIS · SPEECH</small><h1>Diagnóstico gerencial — '+sscSpEsc(competenciaLabel(SSC_SPEECH.comp))+'</h1>'+
 '<p>'+sscSpEsc(scope)+' · Apuração '+sscSpEsc(SSC_SPEECH.versao)+'</p></header>'+
 '<section><h2>Leitura executiva</h2><p>'+sscSpEsc(sscSpExecutiveText(items,scope))+'</p></section>'+
 items.map((x,i)=>'<section class="ssc-sp-document-item"><small>INDICADOR '+(i+1)+' · '+(x.report?.revisado?'APROVADO':'RASCUNHO NÃO REVISADO')+'</small>'+
 '<h2>'+sscSpEsc(x.name)+'</h2><p>'+sscSpEsc(x.discurso).replaceAll('\n','<br>')+'</p>'+
 (x.report?.encaminhamento?'<p><strong>Encaminhamento:</strong> '+sscSpEsc(x.report.encaminhamento)+'</p>':'')+'</section>').join('')+
 '<section><h2>Síntese de gestão</h2><p>Metas atingidas são valorizadas sem cobrança de justificativas. Desvios são investigados no nível das coordenações somente com dados da competência e apuração correspondentes. A participação operacional não equivale automaticamente à contribuição na nota oficial. Encaminhamentos são ações gerenciais a validar.</p></section></article>';
}
async async function renderSpeech(pagina='sup-speech'){
 // Mesma interface para Superintendência e RR; não chamar função removida.
 const rr=pagina==='rr-speech',page=rr?'rr-speech':'sup-speech';
 const root=$(rr?'sscRrSpeechRoot':'sscSpeechRoot');if(!root)return;
 if(SSC_SPEECH.page!==page){SSC_SPEECH.page=page;SSC_SPEECH.loaded='';SSC_SPEECH.edit='';SSC_SPEECH.mode='indicadores';}
 const scopes=rr?(acessoCompleto()?SSC_REGIONAIS:[perfil.regiao].filter(Boolean)):['Superintendência'];
 if(rr&&!scopes.includes(SSC_SPEECH.reg)){SSC_SPEECH.reg=scopes[0]||'';SSC_SPEECH.loaded='';}
 const scope=rr?SSC_SPEECH.reg:'Superintendência',requestKey=sscSpKey();
 if(SSC_SPEECH.loaded!==requestKey){
  root.innerHTML='<div class="ssc-op-empty">Carregando discursos e informações mensais…</div>';
  try{await sscSpLoad()}catch(e){root.innerHTML='<div class="ssc-op-empty">Erro ao carregar Speech: '+sscSpEsc(e.message)+'</div>';return;}
  if(requestKey!==sscSpKey())return;
 }
 const items=sscSpItems(scope),approved=items.filter(x=>x.report?.revisado).length;
 const opts=[...new Set(['2026-11',...notasMensais.filter(x=>x.nivel==='Superintendência').map(x=>x.competencia),...SSC_SPEECH.rows.map(x=>x.competencia)])].sort().reverse();
 const choices=opts.map(c=>'<option value="'+sscSpEsc(c)+'"'+(c===SSC_SPEECH.comp?' selected':'')+'>'+sscSpEsc(competenciaLabel(c))+'</option>').join('');
 const controls='<div class="ssc-sp-controls"><label>Competência<select data-sp-comp>'+choices+'</select></label>'+
  '<label>Apuração<select data-sp-version><option value="parcial"'+(SSC_SPEECH.versao==='parcial'?' selected':'')+'>Parcial</option><option value="total"'+(SSC_SPEECH.versao==='total'?' selected':'')+'>Total</option></select></label>'+
  (rr?'<label>Regional<select data-sp-region>'+scopes.map(e=>'<option'+(e===scope?' selected':'')+'>'+sscSpEsc(e)+'</option>').join('')+'</select></label>':'')+'</div>';
 const speechHighlights=items.map(x=>({name:x.name,breakdown:sscSpBreakdown(x.name,scope)}));
 const critical=speechHighlights.flatMap(x=>x.breakdown.filter(c=>!c.good).map(c=>({...c,indicador:x.name}))).sort((a,b)=>b.gap-a.gap);
 const covered=speechHighlights.filter(x=>x.breakdown.length).length;
 const kpiStrip='<div class="ssc-sp-kpis">'+
  '<div class="ssc-sp-kpi"><small>Indicadores analisados</small><strong>'+items.length+'</strong><span>'+covered+' com abertura por coordenação</span></div>'+
  '<div class="ssc-sp-kpi"><small>Coordenações fora da meta</small><strong>'+critical.length+'</strong><span>Ocorrências de indicador × coordenação</span></div>'+
  '<div class="ssc-sp-kpi"><small>Discursos aprovados</small><strong>'+approved+'</strong><span>'+Math.max(0,items.length-approved)+' para revisão</span></div></div>';
 const priorityHTML='<div class="ssc-sp-priorities"><h3>Prioridades por coordenação · '+sscSpEsc(scope)+'</h3><p>Desvios operacionais do Analítico, por competência. Não são notas dos Cards.</p>'+
 (critical.length?critical.slice(0,6).map((x,i)=>'<div class="ssc-sp-priority"><span class="num">'+(i+1).toString().padStart(2,'0')+'</span><div><b>'+sscSpEsc(x.reg)+' / '+sscSpEsc(x.coord)+'</b><small>'+sscSpEsc(x.indicador)+'</small></div><strong>'+sscSpFmt(x.gap*100,1)+' p.p.</strong></div>').join(''):'<p>Nenhuma coordenação fora da meta nos indicadores comparáveis.</p>')+'</div>';
 const cards=items.map(x=>{
  const active=SSC_SPEECH.edit===x.name,src=x.source?sscSpSource(x.source):null,report=x.report;
  if(active)return '<article class="ssc-sp-work-card" data-sp-name="'+sscSpEsc(x.name)+'"><h3>'+sscSpEsc(x.name)+'</h3>'+
   '<p class="ssc-sp-work-note">Revisão individual · '+sscSpEsc(SSC_SPEECH.comp)+' · '+sscSpEsc(SSC_SPEECH.versao)+'</p>'+
   '<label>Discurso gerencial<textarea data-sp-text="discurso" rows="8" maxlength="12000">'+sscSpEsc(x.discurso)+'</textarea></label>'+
   '<label>Encaminhamento (ação gerencial opcional)<textarea data-sp-text="encaminhamento" rows="3" maxlength="5000">'+sscSpEsc(report?.encaminhamento||'')+'</textarea></label>'+
   '<div class="ssc-sp-work-actions"><button type="button" data-sp-cancel>Cancelar</button><button type="button" data-sp-save="rascunho">Salvar rascunho</button><button type="button" data-sp-save="aprovado" class="primary">Aprovar discurso</button></div></article>';
  return '<article class="ssc-sp-work-card"><div class="ssc-sp-work-head"><h3>'+sscSpEsc(x.name)+'</h3><span class="'+(report?.revisado?'approved':'pending')+'">'+(report?.revisado?'Aprovado':'Revisão pendente')+'</span></div>'+
   (src?'<div class="ssc-sp-work-metrics"><span>Planejado <b>'+sscSpEsc(src.plan)+'</b></span><span>Realizado <b>'+sscSpEsc(src.real)+'</b></span><span>'+sscSpEsc(src.status)+'</span></div>':'')+
   '<p class="ssc-sp-work-discourse">'+sscSpEsc(x.discurso).replaceAll('\n','<br>')+'</p>'+
   (report?.encaminhamento?'<p class="ssc-sp-work-note"><b>Encaminhamento:</b> '+sscSpEsc(report.encaminhamento)+'</p>':'')+
   '<div class="ssc-sp-work-actions"><small>'+(report?'Salvo no Supabase':'Prévia gerada a partir da fonte · não salva')+'</small>'+
   '<button type="button" data-sp-edit="'+sscSpEsc(x.name)+'">Editar / revisar</button></div></article>';
 }).join('');
 root.innerHTML='<div class="ssc-op-head"><div><div class="ssc-cm-eyebrow">'+(rr?'RR · SPEECH REGIONAL':'SUPERINTENDÊNCIA · SPEECH')+'</div>'+
 '<h2>Speech gerencial — '+sscSpEsc(competenciaLabel(SSC_SPEECH.comp))+'</h2>'+
 '<p>Leitura gerencial por indicador e coordenação, com ranking de resultados, concentração de desvios e impacto operacional quando calculável. Sem dados da competência, a contribuição das áreas permanece indeterminada.</p></div>'+
 '<div class="ssc-op-actions"><button class="ssc-op-btn" data-sp-mode="indicadores">Por indicador</button>'+
 '<button class="ssc-op-btn primary" data-sp-mode="consolidado">Speech consolidado</button><button class="ssc-op-btn" data-sp-pdf>Exportar PDF</button></div></div>'+
 controls+kpiStrip+'<p class="ssc-sp-work-note">'+sscSpEsc(sscSpExecutiveText(items,scope))+'</p><div class="ssc-sp-summary"><b>'+items.length+'</b> indicadores · <b>'+approved+'</b> aprovados · <b>'+(items.length-approved)+'</b> em revisão</div>'+
 '<p class="ssc-sp-work-error" role="status">'+sscSpEsc(SSC_SPEECH.error)+'</p>'+
 (SSC_SPEECH.mode==='consolidado'?'<div class="ssc-sp-print-zone">'+sscSpDocument(items,scope)+'</div>':
 '<div class="ssc-sp-workspace"><aside class="ssc-sp-sidebar">'+priorityHTML+'</aside><div class="ssc-sp-work-grid">'+(cards||'<p>Não há indicadores disponíveis nesta competência e apuração.</p>')+'</div></div>'+
 '<div class="ssc-sp-print-zone" hidden>'+sscSpDocument(items,scope)+'</div>');
 if(root.dataset.bound)return;
 root.dataset.bound='1';
 root.addEventListener('change',e=>{
  const t=e.target;
  if(t.matches('[data-sp-comp]')){SSC_SPEECH.comp=t.value;SSC_SPEECH.loaded='';SSC_SPEECH.edit='';renderSpeech(page);}
  if(t.matches('[data-sp-version]')){SSC_SPEECH.versao=t.value;SSC_SPEECH.loaded='';SSC_SPEECH.edit='';renderSpeech(page);}
  if(t.matches('[data-sp-region]')&&rr&&(acessoCompleto()?SSC_REGIONAIS:[perfil.regiao].filter(Boolean)).includes(t.value)){SSC_SPEECH.reg=t.value;SSC_SPEECH.loaded='';SSC_SPEECH.edit='';renderSpeech(page);}
 });
 root.addEventListener('click',async e=>{
  const btn=e.target.closest('button');if(!btn)return;
  if(btn.dataset.spEdit!==undefined){SSC_SPEECH.edit=btn.dataset.spEdit;SSC_SPEECH.mode='indicadores';renderSpeech(page);return;}
  if(btn.matches('[data-sp-cancel]')){SSC_SPEECH.edit='';renderSpeech(page);return;}
  if(btn.dataset.spMode){SSC_SPEECH.mode=btn.dataset.spMode;SSC_SPEECH.edit='';renderSpeech(page);return;}
  if(btn.matches('[data-sp-pdf]')){
   if(!items.length){alert('Não há indicadores para exportar.');return;}
   if(SSC_SPEECH.edit){alert('Salve ou cancele o texto antes de exportar.');return;}
   if(items.some(x=>!x.report?.revisado)&&!confirm('Há discursos ainda não aprovados. O PDF indicará os rascunhos. Deseja continuar?'))return;
   document.body.classList.add('ssc-speech-print');
   window.addEventListener('afterprint',()=>document.body.classList.remove('ssc-speech-print'),{once:true});
   window.print();return;
  }
  if(!btn.matches('[data-sp-save]'))return;
  const card=btn.closest('[data-sp-name]');if(!card)return;
  const name=card.dataset.spName,discurso=card.querySelector('[data-sp-text="discurso"]').value.trim();
  const action=card.querySelector('[data-sp-text="encaminhamento"]').value.trim();
  if(!discurso){SSC_SPEECH.error='Preencha o discurso antes de salvar.';renderSpeech(page);return;}
  const currentScope=rr?SSC_SPEECH.reg:'Superintendência';
  if(rr&&!(acessoCompleto()?SSC_REGIONAIS:[perfil.regiao].filter(Boolean)).includes(currentScope))return;
  const original=sscSpItems(currentScope).find(x=>x.name===name);
  const previous=original?.report;
  const payload={competencia:SSC_SPEECH.comp,versao:SSC_SPEECH.versao,escopo:currentScope,indicador:name,
   discurso,encaminhamento:action,positivo:previous?.positivo||'',atencao:previous?.atencao||'',
   ordem:original?.order||999,origem:'manual',editado:true,revisado:btn.dataset.spSave==='aprovado',
   autor_id:perfil.usuario_id,fonte_referencia:'Onepage e Analítico Mensal',atualizado_em:new Date().toISOString()};
  btn.disabled=true;btn.textContent='Salvando…';
  const {data,error}=await db.from('ssc_speech').upsert(payload,{onConflict:'competencia,versao,escopo,indicador'}).select().single();
  if(error){btn.disabled=false;btn.textContent='Tentar novamente';SSC_SPEECH.error='Falha ao salvar: '+error.message;root.querySelector('.ssc-sp-work-error').textContent=SSC_SPEECH.error;return;}
  SSC_SPEECH.reports=SSC_SPEECH.reports.filter(r=>!(r.escopo===currentScope&&sscSpNorm(r.indicador)===sscSpNorm(name))).concat(data);
  SSC_SPEECH.edit='';SSC_SPEECH.error='Texto salvo em '+SSC_SPEECH.comp+' · '+SSC_SPEECH.versao;
  renderSpeech(page);
 });
}

// ---------- Comitê ----------
// TODO Supabase: encaminhamentos em ssc_comite_encaminhamentos (substituídos a cada mês).
const SSC_COMITE={sel:null,enc:[],seq:0};
const SSC_BLOCOS=['Segurança','Perdas','Cliente','Qualidade','Produtividade','Orçamento','Leitura','Cobrança'];
const SSC_SEAT_POS={'Baixada':'left:0%','Centro Sul':'left:20%','Leste':'left:40%','Oeste':'left:60%','Vale':'left:80%'};
function renderComite(){
 const root=$('sscComiteRoot');if(!root)return;
 const d=window.__SSC_COMITE_DATA?.();
 if(!d){root.innerHTML='<div class="ssc-op-empty">Carregando…</div>';return}
 // Pontuação do Comitê calculada por competência no index.html, usando as faixas e pesos
 // da Memória de Cálculo; as notas oficiais/acumuladas não são reaproveitadas.
 const regs=d.regionais;
 if(!regs.length){root.innerHTML='<div class="ssc-op-empty">Sem regionais disponíveis.</div>';return}
 if(!regs.some(r=>r.regiao===SSC_COMITE.sel))SSC_COMITE.sel=regs[0].regiao;
 const sel=regs.find(r=>r.regiao===SSC_COMITE.sel),idx=regs.indexOf(sel);
 const tot=regs.reduce((a,r)=>a+r.desvios.length,0),just=regs.reduce((a,r)=>a+r.desvios.filter(x=>x.justificativa).length,0);
 const quedas=regs.reduce((a,r)=>a+r.desvios.filter(x=>x.queda).length,0);
 const fora=regs.reduce((a,r)=>a+r.desvios.filter(x=>x.fora).length,0);
 // Exclusivo do Comitê: nota da Superintendência = média aritmética das notas regionais válidas.
 // Não altera a pontuação oficial usada nos Cards nem nas outras páginas.
 const notasRegionais=regs.map(r=>r.nota).filter(v=>v!==null&&v!==undefined&&v!==''&&Number.isFinite(Number(v))).map(Number);
 const supNota=notasRegionais.length===regs.length&&notasRegionais.length===5?notasRegionais.reduce((total,nota)=>total+nota,0)/notasRegionais.length:null;
 const supGap=supNota===null?null:Math.max(0,10-supNota);
 // Os indicadores dos Cards são acumulados e não pertencem ao cálculo mensal do Comitê.
 const supIndicadores=[];
 const supScores=supIndicadores.map(x=>{
  const d=x.dados||{},p=Number(d['Ponto Desemp. Acumulado']),v=Number(d.Realizado);
  const grade=d['Ponto Desemp. Acumulado']!==null&&d['Ponto Desemp. Acumulado']!==undefined&&d['Ponto Desemp. Acumulado']!==''&&Number.isFinite(p)?p:null;
  const classification=sscSupClassificar(x);
  const max= supNormalize(x.indicador).includes('ERRO DE LEITURA')?sscSupErroLeituraMetaMax(d):null;
  return {nome:x.indicador,nota:grade,realizado:Number.isFinite(v)?v:null,status:classification.status,faixa:sscSupFaixa(x.indicador,d.Realizado,competencia),max,unit:d.Unidade};
 });
 const nota=v=>v!==null&&v!==undefined&&v!==''&&Number.isFinite(Number(v))?formatarNota(Number(v)):'—';
 const supRowHTML=supScores.map(x=>'<div class="ssc-cm-onepage-row"><span>'+escapeHTML(x.nome)+'</span><strong class="'+x.status+'">'+(x.nota===null?'Sem pontuação publicada':nota(x.nota)+' pontos')+'</strong><small>'+ (x.max?'Avanço '+nota(x.max.avanco*100)+'% / 110% para 15 pontos · ':x.faixa?'Faixa: '+escapeHTML(x.faixa)+' pontos · ':'')+(x.status==='good'?'Dentro da meta':x.status==='bad'?'Fora da meta':'Não classificado')+'</small></div>').join('');

 const agenda=regs.map((r,i)=>'<button type="button" data-cm-sel="'+escapeHTML(r.regiao)+'" class="'+(i<idx?'done':i===idx?'on':'')+'"><i></i>'+escapeHTML(r.regiao)+'</button>').join('');
 const seats=regs.map(r=>{
  const n=r.desvios.length,j=r.desvios.filter(x=>x.justificativa).length,pct=n?Math.round(j/n*100):100,on=r.regiao===SSC_COMITE.sel,sz=on?112:92,inner=on?96:78;
  return '<button type="button" class="ssc-cm-seat'+(on?' on':'')+'" style="'+(SSC_SEAT_POS[r.regiao]||'left:40%;bottom:0')+'" data-cm-sel="'+escapeHTML(r.regiao)+'" aria-label="Abrir desvios de '+escapeHTML(r.regiao)+'">'+
   '<span class="ssc-cm-ring" style="width:'+sz+'px;height:'+sz+'px;background:conic-gradient(#2FD3C6 0 '+pct+'%,#F5AA41 '+pct+'% 100%)"><span class="ssc-cm-core" style="width:'+inner+'px;height:'+inner+'px"><b>'+nota(r.nota)+'</b></span></span>'+
   '<span class="nm">'+escapeHTML(r.regiao)+'</span><span class="sb" style="'+(on?'':(n-j?'color:#FFC56E':'color:#5CEADF'))+'">'+(on?'EM PAUTA · '+n+' desvios':n+' desvios · '+(n-j)+' pend.')+'</span></button>';
 }).join('');
 const items=sel.desvios.map(x=>{
  const encs=SSC_COMITE.enc.filter(e=>e.regiao===x.regiao&&e.indicador===x.indicador&&e.coordenacao===x.coordenacao);
  return '<div class="ssc-cm-item'+(x.justificativa?' just':'')+'"><div class="ssc-cm-item-h"><b>'+escapeHTML(x.indicador)+'</b><small>'+escapeHTML(sscShort(x.coordenacao))+' · '+escapeHTML(x.bloco)+'</small><span class="ssc-cm-chip">'+(x.justificativa?'JUSTIFICADO':'PENDENTE')+'</span></div>'+
   '<div class="ssc-cm-vals"><span>Meta <b>'+escapeHTML(x.meta)+'</b></span><span>Realizado <b class="r">'+escapeHTML(x.realizado)+'</b></span><span>'+escapeHTML(x.avanco)+'</span><span>'+(x.fora?'fora da meta':'')+(x.fora&&x.queda?' · ':'')+(x.queda?'caiu desde a semana anterior':'')+'</span></div>'+
   (x.justificativa?'<div class="ssc-cm-quote">“'+escapeHTML(x.justificativa)+'”</div>':'')+
   (encs.length?encs.map(e=>'<div class="ssc-cm-vals"><span>➜ <b>'+escapeHTML(e.texto)+'</b></span><span>'+escapeHTML(e.responsavel||'—')+'</span><span>'+escapeHTML(e.prazo||'')+'</span></div>').join(''):'')+
   '<div class="ssc-cm-acts">'+(x.justificativa?'':'<span class="ssc-cm-chip" style="background:none;border:1px dashed #F5AA41;color:#FFC56E">Aguardando justificativa no Analítico da regional</span>')+
   (acessoCompleto()?'<button type="button" data-cm-enc-open>+ Encaminhamento</button>':'')+'</div>'+
   (acessoCompleto()?'<form class="ssc-cm-enc" hidden data-cm-enc="'+escapeHTML(JSON.stringify({regiao:x.regiao,coordenacao:x.coordenacao,indicador:x.indicador}))+'"><input name="texto" placeholder="Encaminhamento" required><input name="responsavel" placeholder="Responsável"><input name="prazo" type="date"><button type="submit" class="adm-btn ok">Salvar</button></form>':'')+'</div>';
 }).join('');
 const heat=regs.map(r=>'<button type="button" class="ssc-cm-heat-row" data-cm-sel="'+escapeHTML(r.regiao)+'"><b style="'+(r.regiao===SSC_COMITE.sel?'color:#FFC56E':'')+'">'+escapeHTML(r.regiao)+'</b>'+
  SSC_BLOCOS.map(b=>{const n=r.desvios.filter(x=>x.bloco===b).length;return '<span class="h'+Math.min(3,n)+'">'+n+'</span>'}).join('')+'</button>').join('');
 const ata=SSC_COMITE.enc.map(e=>'<div class="ssc-cm-ata-row"><span><b>'+escapeHTML(e.regiao)+'</b> · '+escapeHTML(e.indicador)+' — '+escapeHTML(e.texto)+'</span><span>'+escapeHTML(e.responsavel||'—')+'</span><span style="color:#FFC56E">'+escapeHTML(e.prazo?e.prazo.split('-').reverse().slice(0,2).join('/'):'—')+'</span>'+(acessoCompleto()?'<button type="button" data-cm-enc-del="'+e.id+'" aria-label="Excluir encaminhamento">✕</button>':'<span></span>')+'</div>').join('');
 const sem='Indicadores do mês selecionado e comparação com o anterior · Não é extração direta do HTML do Onepage';
 root.innerHTML='<div class="ssc-cm-top"><div style="flex:1 1 320px"><div class="ssc-cm-eyebrow">COMITÊ OPERACIONAL · REUNIÃO DE RESULTADOS</div><h1>'+escapeHTML(competenciaLabel(competencia))+'</h1>'+
  '<div class="ssc-cm-sub">'+fora+' fora da meta · '+quedas+' quedas mensais · '+tot+' situações para análise · '+just+' justificadas · '+(tot-just)+' pendentes · '+escapeHTML(sem)+'</div></div>'+
  '<div class="ssc-cm-agenda"><div class="ssc-cm-sub">Pauta · <b style="color:#fff">'+(idx+1)+' de '+regs.length+'</b> · '+escapeHTML(sel.regiao)+'</div><div class="ssc-cm-agenda-row" style="grid-template-columns:repeat('+regs.length+',minmax(0,1fr))">'+agenda+'</div></div>'+
  '<div class="ssc-cm-nav"><button type="button" data-cm-step="-1">← Anterior</button><button type="button" class="primary" data-cm-step="1">Próxima regional →</button><button type="button" data-cm-present aria-label="Modo apresentação">⛶</button></div></div>'+
  '<div class="ssc-cm-card ssc-cm-flow-card"><div class="ssc-cm-card-h"><strong>Contribuições regionais · Meta 10</strong><span>Notas calculadas por competência usando as faixas e pesos da Memória de Cálculo; sem reaproveitar o score acumulado.</span></div>'+
  '<div class="ssc-cm-flow-top"><div class="ssc-cm-flow-super"><span>SUPERINTENDÊNCIA · MÉDIA MENSAL DAS 5 REGIONAIS</span><b>'+nota(supNota)+'</b><small>Meta: 10,00 · '+(supGap===null?'nota indisponível':supGap>0?'faltam '+nota(supGap)+' pontos':'meta atingida')+'</small></div></div>'+
  '<div class="ssc-cm-connectors"><svg viewBox="0 0 1000 148" preserveAspectRatio="none" aria-hidden="true"><defs><marker id="sscCmArrowMonth" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10Z" fill="#50EBE1"/></marker></defs>'+
  regs.map((r,i)=>'<path d="M'+(100+200*i)+' 145 C'+(100+200*i)+' 72 500 105 500 2" fill="none" stroke="'+(r.regiao===SSC_COMITE.sel?'#F5AA41':'#50EBE1')+'" stroke-width="'+(r.regiao===SSC_COMITE.sel?4:2)+'" stroke-opacity=".75" marker-end="url(#sscCmArrowMonth)"/>').join('')+'</svg></div>'+
  '<div class="ssc-cm-flow-seats">'+seats+'</div>'+
  '<div class="ssc-cm-flow-footer">'+fora+' fora da meta · '+quedas+' quedas frente ao mês anterior · '+just+' justificadas</div></div>'+
  '<div class="ssc-cm-card ssc-cm-onepage-card"><div class="ssc-cm-card-h"><strong>Indicadores consolidados · Base do Onepage</strong><span>Notas oficiais disponíveis, faixas estimadas de outubro quando aplicável. Relatório HTML publicado separadamente.</span><button type="button" class="adm-btn ok" data-cm-onepage>Abrir Onepage</button></div>'+
  (supScores.length?'<div class="ssc-cm-onepage-grid">'+supRowHTML+'</div>':'<div class="ssc-cm-empty">Sem indicadores oficiais da Superintendência para a competência selecionada.</div>')+'</div>'+
  '<div class="ssc-cm-panel"><div class="ssc-cm-panel-h"><span class="ssc-cm-dot"></span><strong>'+escapeHTML(sel.regiao)+' justifica</strong><span>'+sel.desvios.length+' desvios · '+sel.desvios.filter(x=>x.justificativa).length+' justificados</span></div>'+
  (items?'<div class="ssc-cm-items">'+items+'</div>':'<div class="ssc-cm-empty">Nenhum desvio ou queda mensal identificado nesta regional.</div>')+'</div>'+
  '<div class="ssc-cm-lower"><div class="ssc-cm-card"><div class="ssc-cm-card-h"><strong>Mapa de desvios · regional × bloco</strong><span>clique na linha para abrir a regional</span></div><div class="ssc-cm-heat">'+
  '<div class="ssc-cm-heat-row"><span></span>'+SSC_BLOCOS.map(b=>'<span class="h0" style="background:none">'+b.slice(0,6)+'.</span>').join('')+'</div>'+heat+'</div></div>'+
  '<div class="ssc-cm-card"><div class="ssc-cm-card-h"><strong>Ata · encaminhamentos</strong><button type="button" class="adm-btn ok" data-cm-ata>Exportar ata (PDF)</button></div>'+(ata||'<div class="ssc-cm-empty">Os encaminhamentos registrados nos desvios aparecem aqui.</div>')+'</div></div>'+
  '<div class="ssc-cm-ata-print"><h2>Ata do Comitê Operacional — '+escapeHTML(competenciaLabel(competencia))+'</h2>'+SSC_COMITE.enc.map(e=>'<p><b>'+escapeHTML(e.regiao)+' · '+escapeHTML(e.indicador)+'</b>: '+escapeHTML(e.texto)+' — '+escapeHTML(e.responsavel||'')+' '+escapeHTML(e.prazo||'')+'</p>').join('')+'</div>';
 if(!root.dataset.bound){root.dataset.bound='1';
  root.addEventListener('click',e=>{
   if(e.target.closest('[data-cm-onepage]')){navegar('sup-onepage');return}
   const s=e.target.closest('[data-cm-sel]');if(s){SSC_COMITE.sel=s.dataset.cmSel;renderComite();return}
   const st=e.target.closest('[data-cm-step]');if(st){const d2=window.__SSC_COMITE_DATA().regionais,i=d2.findIndex(r=>r.regiao===SSC_COMITE.sel);SSC_COMITE.sel=d2[(i+Number(st.dataset.cmStep)+d2.length)%d2.length].regiao;renderComite();return}
   const o=e.target.closest('[data-cm-enc-open]');if(o){const f=o.closest('.ssc-cm-item').querySelector('form');if(f)f.hidden=!f.hidden;return}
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
}
window.__SSC_ON_JUST_CHANGE=()=>{
 const a=document.querySelector('.view-section.active')?.id;
 if(a==='view-comite')renderComite();
 if(a==='view-superintendencia')renderSuperintendencia();
};

// ---------- Administração (novo layout; usa as RPCs já existentes) ----------
const ADM={users:[],filtro:'todos',busca:'',aberto:null};
const ADM_ROLE_TXT={criador:'Criador',superint:'Superintendência',gerente:'Gerente',coordenador:'Coordenador',pendente:'Pendente'};
function montarAdministracao(comps){
 const tl=[...comps].sort().slice(-12);
 addSection('administracao','Administração',
  '<div class="adm-hero"><div><div class="adm-eyebrow">ADMINISTRAÇÃO · CRIADOR</div><h1>Acessos e publicação</h1><p>Aprovação de cadastros, perfis, liberação do ranking e limpeza do histórico semanal.</p></div><div class="adm-kpis" id="admKpis"></div></div>'+
  '<div class="adm-layout"><div class="adm-main">'+
   '<div class="adm-card pend" id="admPendCard"><h2>Solicitações pendentes</h2><p>Confira os dados do cadastro. <b>Ajustar</b> abre a função, a regional e a coordenação antes de aprovar.</p><div class="adm-pend-grid" id="admPend"></div></div>'+
   '<div class="adm-card"><div class="adm-tools"><h2 style="margin:0">Usuários</h2><label class="adm-search"><span aria-hidden="true">⌕</span><input id="admBusca" type="search" placeholder="Buscar por nome, e-mail ou regional" aria-label="Buscar usuários"></label>'+
   '<div class="adm-chips" id="admChips"></div></div><div class="adm-table" id="admTable"></div></div>'+
  '</div><div class="adm-side">'+
   '<div class="adm-card"><h2>Liberação do ranking</h2><p>Gerentes e coordenadores veem o ranking só até o mês liberado. A liberação não altera a base.</p>'+
   '<div class="adm-timeline" id="admTimeline">'+tl.map(c=>'<div class="adm-tl" data-comp="'+escapeHTML(c)+'"><i>'+(c<=liberado?'✓':'')+'</i><small>'+escapeHTML(competenciaLabel(c).slice(0,3)+'/'+c.slice(2,4))+'</small></div>').join('')+'</div>'+
   '<select class="adm-select" id="su-release" aria-label="Competência a liberar">'+comps.map(c=>'<option value="'+escapeHTML(c)+'">'+escapeHTML(competenciaLabel(c))+'</option>').join('')+'</select>'+
   '<button type="button" class="adm-btn main" id="su-release-btn">Liberar ranking até a competência</button><p class="adm-status" id="su-release-status"></p></div>'+
   '<div class="adm-card danger"><h2>Limpeza do histórico semanal</h2><p>Só depois do ranking divulgado e da carga da competência seguinte. Não há backup automático.</p>'+
   '<select class="adm-select" id="su-clean" aria-label="Competência a limpar">'+comps.map(c=>'<option value="'+escapeHTML(c)+'">'+escapeHTML(competenciaLabel(c))+'</option>').join('')+'</select>'+
   '<button type="button" class="adm-btn del" id="su-clean-btn">Excluir semanas da competência</button><p class="adm-status" id="su-clean-status"></p></div>'+
   // TODO Supabase: limpeza mensal automática (manter só mês atual e anterior) via RPC admin_limpar_competencia.
  '</div></div>');
 $('su-release').value=liberado;admTimelineSync();
 $('su-release-btn').addEventListener('click',liberarRanking);
 $('su-clean-btn').addEventListener('click',limparSemanas);
 $('admBusca').addEventListener('input',e=>{ADM.busca=e.target.value;admRenderUsuarios()});
 $('admChips').addEventListener('click',e=>{const c=e.target.closest('[data-f]');if(!c)return;ADM.filtro=c.dataset.f;admRenderUsuarios()});
 listarUsuarios().catch(err);
}
function admTimelineSync(){document.querySelectorAll('#admTimeline .adm-tl').forEach(el=>{const ok=el.dataset.comp<=liberado;el.classList.toggle('ok',ok);el.querySelector('i').textContent=ok?'✓':''})}
function admEditor(u){
 const role=u.aprovado?u.perfil:(u.solicitacao_perfil||'pendente'),reg=u.aprovado?u.regiao:u.solicitacao_regiao,coord=u.aprovado?u.coordenacao:u.solicitacao_coordenacao;
 return '<div class="adm-edit" data-uid="'+escapeHTML(u.usuario_id)+'"><label>Função<select class="adm-f-role">'+selectOpts(['pendente','criador','superint','gerente','coordenador'],role)+'</select></label>'+
  '<label class="adm-f-reg-wrap">Regional<select class="adm-f-reg">'+selectOpts(REGIONAIS,reg)+'</select></label>'+
  '<label class="adm-f-coord-wrap">Coordenação<select class="adm-f-coord" data-coord="'+escapeHTML(coord||'')+'"></select></label>'+
  '<button type="button" class="adm-btn ok" data-adm-save>Salvar / aprovar</button>'+
  (u.usuario_id===perfil.usuario_id?'':'<button type="button" class="adm-btn no" data-adm-del>Excluir conta</button>')+'<span class="adm-status"></span></div>';
}
function admConfigEditor(box){
 const role=box.querySelector('.adm-f-role'),reg=box.querySelector('.adm-f-reg'),co=box.querySelector('.adm-f-coord');
 box.querySelector('.adm-f-reg-wrap').hidden=!['gerente','coordenador'].includes(role.value);
 box.querySelector('.adm-f-coord-wrap').hidden=role.value!=='coordenador';
 const items=coordsDaRegional(reg.value),chosen=items.includes(co.value)?co.value:co.dataset.coord;
 co.innerHTML=selectOpts(items,chosen);
}
async function admSalvar(u,t,reg,co,status){
 if(t==='gerente'&&!reg||t==='coordenador'&&(!reg||!co)){status.textContent='Selecione regional e coordenação';return}
 if(u.usuario_id===perfil.usuario_id&&t!=='criador'){status.textContent='Não é possível remover seu próprio acesso de criador';return}
 status.textContent='Salvando…';
 const {error}=await db.rpc('admin_aprovar',{p_usuario:u.usuario_id,p_perfil:t,p_regiao:['gerente','coordenador'].includes(t)?reg:null,p_coordenacao:t==='coordenador'?co:null,p_aprovado:t!=='pendente'});
 if(error){status.textContent=error.message;return}
 ADM.aberto=null;await listarUsuarios();
}
function admRenderUsuarios(){
 const users=ADM.users,pend=users.filter(u=>!u.aprovado),ok=users.filter(u=>u.aprovado);
 const cnt=r=>ok.filter(u=>u.perfil===r).length;
 $('admKpis').innerHTML=[['USUÁRIOS',ok.length],['PENDENTES',pend.length,pend.length?'warn':''],['GERENTES',cnt('gerente')],['COORDENADORES',cnt('coordenador')]]
  .map(k=>'<div class="adm-kpi '+(k[2]||'')+'"><small>'+k[0]+'</small><b>'+k[1]+'</b></div>').join('');
 $('admPendCard').hidden=!pend.length;
 $('admPend').innerHTML=pend.map(u=>'<div class="adm-pend" data-uid="'+escapeHTML(u.usuario_id)+'"><div class="adm-person"><span class="adm-av">'+escapeHTML(sscIniciais(u.nome||u.email))+'</span><div><b>'+escapeHTML(u.nome||u.email)+'</b><small>'+escapeHTML(u.email)+'</small></div></div>'+
  '<div class="adm-req">Pediu: <b>'+escapeHTML(ADM_ROLE_TXT[u.solicitacao_perfil]||u.solicitacao_perfil||'perfil não informado')+'</b>'+(u.solicitacao_regiao?' · '+escapeHTML(u.solicitacao_regiao):'')+(u.solicitacao_coordenacao?' · '+escapeHTML(sscShort(u.solicitacao_coordenacao)):'')+'</div>'+
  (ADM.aberto===u.usuario_id?admEditor(u):'<div class="adm-btns"><button type="button" class="adm-btn ok" data-adm-ok>Aprovar</button><button type="button" class="adm-btn" data-adm-adj>Ajustar</button><button type="button" class="adm-btn no" data-adm-del>Recusar</button></div><span class="adm-status"></span>')+'</div>').join('');
 const roles=['todos','criador','superint','gerente','coordenador'];
 $('admChips').innerHTML=roles.map(r=>'<button type="button" class="adm-chip'+(ADM.filtro===r?' on':'')+'" data-f="'+r+'">'+(r==='todos'?'Todos ('+ok.length+')':escapeHTML(ADM_ROLE_TXT[r])+' ('+cnt(r)+')')+'</button>').join('');
 const q=supNormalize(ADM.busca);
 const list=ok.filter(u=>(ADM.filtro==='todos'||u.perfil===ADM.filtro)&&(!q||supNormalize([u.nome,u.email,u.regiao,u.coordenacao].join(' ')).includes(q)));
 $('admTable').innerHTML='<div class="adm-row h"><span>PESSOA</span><span>FUNÇÃO</span><span>REGIONAL</span><span>COORDENAÇÃO</span><span></span></div>'+
  (list.map(u=>'<div class="adm-row" data-uid="'+escapeHTML(u.usuario_id)+'"><div class="adm-person"><span class="adm-av">'+escapeHTML(sscIniciais(u.nome||u.email))+'</span><div><b>'+escapeHTML(u.nome||u.email)+'</b><small>'+escapeHTML(u.email)+'</small></div></div>'+
   '<span><i class="adm-role '+escapeHTML(u.perfil)+'" style="font-style:normal">'+escapeHTML(ADM_ROLE_TXT[u.perfil]||u.perfil)+'</i></span><span>'+escapeHTML(u.regiao||'—')+'</span><span>'+escapeHTML(u.coordenacao?sscShort(u.coordenacao):'—')+'</span>'+
   '<span><button type="button" class="adm-btn" data-adm-adj>'+(ADM.aberto===u.usuario_id?'Fechar':'Editar')+'</button></span>'+(ADM.aberto===u.usuario_id?admEditor(u):'')+'</div>').join('')||'<div class="adm-row"><span>Nenhum usuário encontrado.</span></div>');
 document.querySelectorAll('#view-administracao .adm-edit').forEach(admConfigEditor);
}
async function listarUsuarios(){
 ADM.users=await getAll('perfis');
 ADM.users.sort((a,b)=>String(a.nome||a.email).localeCompare(String(b.nome||b.email),'pt-BR'));
 admRenderUsuarios();
 const root=$('view-administracao');
 if(root.dataset.bound)return;root.dataset.bound='1';
 root.addEventListener('change',e=>{const ed=e.target.closest('.adm-edit');if(ed&&e.target.matches('select'))admConfigEditor(ed)});
 root.addEventListener('click',async e=>{
  const host=e.target.closest('[data-uid]');if(!host||!e.target.closest('button'))return;
  const u=ADM.users.find(x=>x.usuario_id===host.dataset.uid);if(!u)return;
  const status=(e.target.closest('.adm-edit')||host).querySelector('.adm-status')||{textContent:''};
  if(e.target.closest('[data-adm-adj]')){ADM.aberto=ADM.aberto===u.usuario_id?null:u.usuario_id;admRenderUsuarios();return}
  if(e.target.closest('[data-adm-ok]')){await admSalvar(u,u.solicitacao_perfil||'pendente',u.solicitacao_regiao,u.solicitacao_coordenacao,status);return}
  if(e.target.closest('[data-adm-save]')){const ed=e.target.closest('.adm-edit');await admSalvar(u,ed.querySelector('.adm-f-role').value,ed.querySelector('.adm-f-reg').value,ed.querySelector('.adm-f-coord').value,status);return}
  if(e.target.closest('[data-adm-del]')){
   if(u.usuario_id===perfil.usuario_id)return;
   if(!confirm((u.aprovado?'Excluir definitivamente a conta ':'Recusar e excluir o cadastro de ')+u.email+'? Esta operação remove o cadastro e o acesso.'))return;
   status.textContent='Excluindo…';
   const {error}=await db.rpc('admin_excluir_usuario',{p_usuario:u.usuario_id});
   if(error){status.textContent=error.message;return}
   ADM.aberto=null;await listarUsuarios();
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
  const ok=ranking.filter(r=>['criador','superint'].includes(perfil.perfil)||r.competencia<=liberado);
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
  if(!confirm(`Liberar o ranking geral até ${comp} para todos os perfis autorizados?`))return;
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
const sscMsgCadastro=(text)=>{const el=$('su-email-identificado');if(el)el.textContent=text};
function sscLimparCadastro(){
 sscCadastroEncontrado=null;
 for(const id of ['su-nome','su-funcao','su-regional','su-coordenacao'])$(id).value='';
}
async function sscIdentificarEmail(){
 sscLimparCadastro();
 const email=$('su-email-novo').value.trim().toLowerCase();
 if(!email||!$('su-email-novo').checkValidity()){sscMsgCadastro('');return null}
 sscMsgCadastro('Consultando e-mail autorizado…');
 try{
  const {data,error}=await db.rpc('consultar_cadastro_ssc_v2',{p_email:email});
  if(error)throw error;
  // Evitar que uma resposta antiga preencha dados de outro e-mail.
  if(email!==$('su-email-novo').value.trim().toLowerCase())return null;
  const person=data;
  if(!person){sscMsgCadastro('Email não identificado');return null}
  if(person.ja_cadastrado){sscMsgCadastro('Email já cadastrado. Caso tenha esquecido as credenciais, volte à página inicial e clique em recuperar senha.');msg.textContent='';return null}
  sscCadastroEncontrado={...person,email};
  $('su-nome').value=person.nome||'';
  $('su-funcao').value=person.cargo||'';
  $('su-regional').value=person.regiao||'';
  $('su-coordenacao').value=person.coordenacao||'';
  sscMsgCadastro('E-mail identificado. Confira os dados preenchidos e crie sua senha.');
  return sscCadastroEncontrado;
 }catch(e){sscMsgCadastro('Não foi possível verificar este e-mail. Tente novamente.');console.error('Cadastro SSC',e);return null}
}
$('su-email-novo').addEventListener('input',()=>{sscLimparCadastro();sscMsgCadastro('')});
$('su-email-novo').addEventListener('blur',sscIdentificarEmail);
$('su-recuperar').addEventListener('click',async()=>{
 const email=$('su-email').value.trim().toLowerCase();
 if(!email||!$('su-email').checkValidity()){msg.textContent='Informe seu e-mail na tela de login para recuperar a senha.';return}
 msg.textContent='Enviando instruções de recuperação de senha…';
 try{
  const {error}=await db.auth.resetPasswordForEmail(email,{redirectTo:location.origin+location.pathname});
  if(error)throw error;
  msg.textContent='Se a conta estiver cadastrada, você receberá um e-mail com instruções para redefinir a senha.';
 }catch(e){msg.textContent='Não foi possível enviar a recuperação: '+(e.message||e)}
});
db.auth.onAuthStateChange(event=>{
 if(event==='PASSWORD_RECOVERY'){
  setTimeout(()=>{
   document.body.classList.remove('auth-ok');
   auth.style.display='grid';
   $('su-form').hidden=true;
   $('su-cadastrar').hidden=true;
   $('su-solicitacao').hidden=true;
   $('su-recuperar').hidden=true;
   $('su-reset-form').hidden=false;
   msg.textContent='Informe e confirme a nova senha.';
  },0);
 }
});
$('su-reset-form').addEventListener('submit',async e=>{
 e.preventDefault();
 const pass=$('su-reset-pass').value;
 if(pass.length<8){msg.textContent='A senha deve ter pelo menos 8 caracteres.';return}
 const button=e.currentTarget.querySelector('[type=submit]');
 button.disabled=true; try{
  const {error}=await db.auth.updateUser({password:pass});
  if(error)throw error;
  msg.textContent='Senha atualizada com sucesso. Entre novamente com a nova senha.';
  $('su-reset-form').hidden=true;
  $('su-form').hidden=false;
  $('su-cadastrar').hidden=false;
  $('su-recuperar').hidden=false;
  await db.auth.signOut();
 }catch(ex){msg.textContent='Falha ao redefinir senha: '+(ex.message||ex)}
 finally{button.disabled=false}
});
$('su-solicitacao').addEventListener('submit',async e=>{
 e.preventDefault();
 const form=e.currentTarget,button=form.querySelector('button[type="submit"]');
 if(button.disabled)return;
 const email=$('su-email-novo').value.trim().toLowerCase();
 if(!sscCadastroEncontrado||sscCadastroEncontrado.email!==email){
  const checked=await sscIdentificarEmail();
  if(!checked){return}
 }
 button.disabled=true;
 msg.textContent='Criando conta e enviando e-mail de confirmação…';
 try{
  const response=await db.auth.signUp({
   email,password:$('su-pass-novo').value,
   options:{emailRedirectTo:location.origin+location.pathname}
  });
  if(response.error)throw response.error;
  if(response.data?.user&&Array.isArray(response.data.user.identities)&&response.data.user.identities.length===0){
   msg.textContent='Email já cadastrado. Caso tenha esquecido as credenciais, volte à página inicial e clique em recuperar senha.';return;
  }
  if(response.data?.session){
   await db.auth.signOut();
   msg.textContent='Cadastro criado. Consulte seu e-mail e siga as instruções de confirmação.';
  }else{
   msg.textContent='Cadastro registrado. Confirme o e-mail em até 10 minutos. Se o prazo expirar, sua conta não será ativada e você precisará se cadastrar novamente.';
  }
  form.reset();sscLimparCadastro();sscMsgCadastro('');
 }catch(ex){
  const errorText=String(ex?.message||ex);
  msg.textContent=/Email não identificado/i.test(errorText)?'Email não identificado':/already registered|already exists|user already|already been registered/i.test(errorText)?'Email já cadastrado. Caso tenha esquecido as credenciais, volte à página inicial e clique em recuperar senha.':'Não foi possível concluir o cadastro: '+errorText;
 }finally{button.disabled=false}
});
$('su-sair').addEventListener('click',async()=>{await db.auth.signOut();document.body.classList.remove('auth-ok');auth.style.display='grid';location.reload()});
const {data:{session}}=await db.auth.getSession();
if(session){try{await iniciar()}catch(ex){err(ex);auth.style.display='grid'}}