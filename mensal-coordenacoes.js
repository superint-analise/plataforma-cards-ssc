// Detalhamento mensal por coordenação. Sem credenciais privilegiadas.
export function monthlyResult(r,sit,norm){
 const v=r.valores||{};
 if(v.Pendente===true||v['Situacao fonte']==='PENDENTE')return {kind:'neutral',label:'Pendente',advance:'—',rule:'Aguardando preenchimento'};
 if(norm(r.indicador)==='IRL'){
  const a=v['Realizado origem'];
  if(typeof a!=='number')return {kind:'neutral',label:'Sem classificação',advance:'—',rule:'Realizado indisponível'};
  const good=a<=.25;
  return {kind:good?'good':'bad',label:good?'Dentro da meta':'Fora da meta',advance:v['Classe IRL']||'—',rule:'IRL ≤ 0,25'};
 }
 return sit(r);
}

export function monthlyIndicatorKey(value){
 const n=String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/[^A-Z0-9]+/g,' ').trim();
 return n==='IQG INDICE DE QUALIDADE GERAL SLA'?'IQG INDICE DE QUALIDADE GERAL':n;
}

export function monthlyRegionalSummary(row,coords,justs,classify){
 const same=(a,b)=>a.competencia===b.competencia&&a.versao===b.versao&&a.regiao===b.regiao;
 const own=String(row.justificativa||'').trim();
 const manual=row.justificativa_origem==='demonstrativa'?'':own;
 const deviations=coords.filter(c=>same(c,row)&&monthlyIndicatorKey(c.indicador)===monthlyIndicatorKey(row.indicador)&&classify(c).kind!=='good').map(c=>{
  const j=justs.find(j=>same(j,c)&&j.coordenacao===c.coordenacao&&j.indicador===c.indicador);
  const status=classify(c);
  return {coordenacao:c.coordenacao,indicador:c.indicador,avanco:status.advance,kind:status.kind,justificativa:String(j?.justificativa||'').trim()};
 }).filter(d=>d.kind==='bad'||d.justificativa);
 const regionalStatus=classify(row).kind;
 const detail=deviations.map(d=>d.coordenacao+(d.indicador!==row.indicador?' ('+d.indicador+')':'')+(d.kind==='bad'?' — fora da meta':' — dados pendentes')+(d.avanco&&d.avanco!=='—'?' ('+d.avanco+')':'')+': '+(d.justificativa||'justificativa pendente.') );
 const intro=deviations.length?(deviations.some(d=>d.kind==='bad')?(regionalStatus==='good'?'Meta regional atingida, porém há desvios nas coordenações.':'Desvios nas coordenações.'):'Dados pendentes nas coordenações.'):'';
 return {manual,regionalStatus,deviations,childText:[intro,...detail].filter(Boolean).join('\n')};
}

// Redação gerencial local para novos comentários quando ainda não existe uma síntese revisada.
const regionalIntro={'Baixada':'Na Baixada','Centro Sul':'No Centro Sul','Leste':'Na Leste','Oeste':'Na Oeste','Vale':'No Vale'};
const preservedProper=/^(?:[A-ZÁÉÍÓÚÇ]{2,}(?:\b|$)|Baixada\b|Centro Sul\b|Leste\b|Oeste\b|Vale\b|Core\b|Migração\b|Radar\b|Centro\b|Sul\b|Superintendência\b|Planejamento\b|Brasil\b|Light\b)/;
function lowerCommon(s){return preservedProper.test(s)?s:s.charAt(0).toLocaleLowerCase('pt-BR')+s.slice(1);}
function managerialClause(raw){
 let s=String(raw||'').trim().replace(/^[“"]+|[”"]+$/g,'').replace(/\s+/g,' ').replace(/\s+([,.;])/g,'$1').replace(/,\s*e\s+/gi,' e ');
 if(!s)return '';
 // Não reproduzir saudações, nomes de regional redundantes ou a primeira pessoa do relato original.
 s=s.replace(/^(?:Na|No|Em)\s+(?:regional\s+)?(?:Baixada|Centro Sul|Leste|Oeste|Vale)\s*[,;:\-]\s*/i,'')
 .replace(/\bA regional (?:Baixada|Centro Sul|Leste|Oeste|Vale)\b/gi,'A regional')
 .replace(/\bestamos seguindo com\b/gi,'estão em andamento')
 .replace(/\bestamos trabalhando\b/gi,'a regional trabalha')
 .replace(/\bestamos com\b/gi,'a regional informa')
 .replace(/\bestamos\b/gi,'a regional está')
 .replace(/\bseguimos\b/gi,'a regional segue')
 .replace(/\btivemos\b/gi,'houve')
 .replace(/\btemos\b/gi,'há')
 .replace(/\bidentificamos\b/gi,'a regional identificou')
 .replace(/\bpriorizamos\b/gi,'a regional priorizou')
 .replace(/\brealizamos\b/gi,'a regional realizou')
 .replace(/\bfizemos\b/gi,'a regional realizou')
 .replace(/\bconseguimos\b/gi,'a regional conseguiu')
 .replace(/\bpretendemos\b/gi,'a regional pretende')
 .replace(/\bnossas equipes\b/gi,'as equipes da regional')
 .replace(/\bnosso resultado\b/gi,'o resultado da regional')
 .replace(/\bnossa regional\b/gi,'a regional')
 .replace(/\bnossas metas\b/gi,'as metas da regional')
 .replace(/\bnossos processos\b/gi,'os processos da regional')
 .replace(/\bnós\s+(?=a regional\b)/gi,'')
 .replace(/\bnós\b/gi,'a regional')
 .replace(/\bAgenda de Reuniões\b/gi,'agenda de reuniões')
 .replace(/^agenda de reuniões\b/i,'o relato aponta a agenda de reuniões')
 .replace(/^(Mobilização|Realocação|Redução|Suspensão|Interrupção|Paralisação|Priorização)\b/i,(_,w)=>'o relato destaca a '+w.toLocaleLowerCase('pt-BR'))
 .replace(/^(Baixa|Falta de|Perda de|Demandas emergenciais)\b/i,(_,w)=>'o relato aponta '+w.toLocaleLowerCase('pt-BR'))
 .replace(/^Indicador em ajuste\b/i,'a apuração permanece em ajuste')
 .replace(/\bfoi necessária a realização de\b/gi,'foi necessário realizar')
 .replace(/\bfoi necessário realizar alguns ajustes na meta\b/gi,'a programação da meta exigiu ajustes')
 .replace(/\bO resultado apresentado corresponde a uma apuração parcial, considerando que o ciclo mensal ainda está em andamento\b/gi,'a apuração mensal ainda está em andamento')
 .replace(/\bO indicador ainda se encontra em período de apuração\b/gi,'a apuração permanece em andamento')
 .replace(/\bDurante o acompanhamento, foi identificada a necessidade de\b/gi,'foi identificada a necessidade de')
 .replace(/\bO não atingimento da meta de\b/gi,'O desvio na meta de')
 .replace(/\bocorreu em função de\b/gi,'decorreu de')
 .replace(/\bO resultado foi influenciado pela\b/gi,'O resultado refletiu a')
 .replace(/\bA produção do período foi impactada pela\b/gi,'A produção foi afetada pela')
 .replace(/\bcom reflexo na produção e no desempenho do indicador\b/gi,'afetando a produção')
 .replace(/\bEssa condição refletiu diretamente no volume de execução e, consequentemente, no resultado do indicador\b/gi,'O volume executado foi reduzido')
 .replace(/\bcom foco no cumprimento dos processos e no fortalecimento das boas práticas operacionais\b/gi,'para melhoria dos processos operacionais')
 .replace(/\bvisando minimizar impactos nos resultados\b/gi,'para reduzir impactos')
 .replace(/:\s*-\s*/g,': ').replace(/,\s*-\s*/g,', ')
 .replace(/,\s+([A-ZÁÀÂÃÉÊÍÓÔÕÚÇ][a-záàâãéêíóôõúç]*\b)/g,(_,w)=>', '+lowerCommon(w))
 .replace(/^\s*(Reforçar|Realizar|Ajustar|Monitorar|Acompanhar|Intensificar|Priorizar|Executar|Garantir|Reduzir|Melhorar|Avaliar|Reavaliar|Regularizar|Concluir|Manter|Revisar|Implementar|Cobrar|Orientar)\b/i,(_,w)=>'a ação indicada é '+w.toLocaleLowerCase('pt-BR'));
 // Separação de frases sem cortar decimais ou milhares; remove repetições literais.
 const pieces=s.split(/(?<=[.!?])\s+(?=[A-ZÁÀÂÃÉÊÍÓÔÕÚÇ])/u).map(x=>x.trim().replace(/[.!?]+$/,'')).filter(Boolean);
 const seen=new Set(),out=[];
 for(const x of pieces){const k=x.toLocaleLowerCase('pt-BR').replace(/[^\p{L}\p{N}]+/gu,' ').trim();if(seen.has(k))continue;seen.add(k);out.push(x);}
 return out.join('. ').replace(/[.!?]+$/,'');
}
export function monthlyOnepageSuggestions(regional,coords,justs,classify,reviewedByScope=new Map()){
 const result=new Map(),groups=new Map();
 const normText=t=>String(t||'').toLocaleLowerCase('pt-BR').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
 const order=['Baixada','Centro Sul','Leste','Oeste','Vale'];
 for(const r of [...regional].sort((a,b)=>order.indexOf(a.regiao)-order.indexOf(b.regiao))){
  if(classify(r).kind==='good')continue;
  const k=monthlyIndicatorKey(r.indicador),summary=monthlyRegionalSummary(r,coords,justs,classify);
  const reviewed=reviewedByScope.get(r.regiao+'|'+k);
  let regionalText=reviewed?String(reviewed).trim():'';
  if(!regionalText){
   const parts=[],seen=new Set();
   const add=(raw,label='')=>{const t=managerialClause(raw);const n=normText(t);if(!n||seen.has(n))return;seen.add(n);parts.push(label?label+': '+lowerCommon(t):t);};
   if(summary.manual)add(summary.manual);
   for(const d of summary.deviations.filter(d=>d.justificativa))add(d.justificativa,k==='PLANO FISICO CORE'?'':d.coordenacao);
   if(!parts.length)continue;
   const prefix=regionalIntro[r.regiao]||'Na regional '+r.regiao;
   regionalText=prefix+', '+lowerCommon(parts.join('. '))+'.';
  }
  if(!groups.has(k))groups.set(k,[]);
  groups.get(k).push(regionalText);
 }
 for(const [k,items] of groups)result.set(k,items.join(' '));
 return result;
}

export function createMonthlyBreakdown({db,perfil,esc,norm,blocoOf,sit,planned,realized,openRegional}){
 const key=r=>JSON.stringify([r.indicador,r.coordenacao]);
 const display=(r,x)=>{
  if(x===null||x===undefined||x===''||x==='—')return '—';
  const name=norm(r.indicador),unit=r.valores?.Unidade||'';
  const percent=typeof x==='string'&&x.trim().endsWith('%');
  const raw=typeof x==='number'?x:/^-?\d+(?:\.\d{3})*(?:,\d+)?%?$/.test(String(x).trim())?Number(String(x).trim().replaceAll('.','').replace(',','.').replace('%','')):NaN;
  if(!Number.isFinite(raw))return String(x);
  const count=/^(LPV|IPV|ERRO DE LEITURA|CORTE NO DISJUNTOR)$/.test(name)&&!percent&&unit!=='%';
  const physical=/^PLANO FISICO/.test(name)&&!percent&&unit!=='%';
  const d=count||(physical&&Number.isInteger(raw))?0:2;
  return raw.toLocaleString('pt-BR',{minimumFractionDigits:d,maximumFractionDigits:d})+(percent?'%':'');
 };
 const isPending=r=>r.valores?.Pendente===true||r.valores?.['Situacao fonte']==='PENDENTE';
 const result=r=>monthlyResult(r,sit,norm);
 const plan=r=>norm(r.indicador)==='IRL'&&!isPending(r)?'≤ 0,25 (ref.)':display(r,planned(r.valores||{}));
 const real=r=>display(r,realized(r.valores||{}));
 const values=r=>{const s=result(r);return '<td class="planned-cell">'+esc(plan(r))+'</td><td>'+esc(real(r))+'</td><td><span class="advance-badge '+(s.kind==='good'?'advance-ok':s.kind==='bad'?'advance-bad':'')+'">'+esc(s.advance)+'</span></td><td><span class="ssc-mon-sit '+s.kind+'">'+esc(s.label)+'</span></td>';};
 function mount(root,regional,coords,justs,resumos=[]){
 const jmap=new Map(justs.map(j=>[key(j),j]));
 const order=['Gerência','Varejo','Projetos Especiais e Grandes Clientes','Leitura','Construção'];
 const groups=new Map();
 if(regional.length)groups.set('Gerência',regional);
 for(const r of coords){if(!groups.has(r.coordenacao))groups.set(r.coordenacao,[]);groups.get(r.coordenacao).push(r);}
 const names=[...groups.keys()].sort((a,b)=>(order.includes(a)?order.indexOf(a):99)-(order.includes(b)?order.indexOf(b):99)||a.localeCompare(b,'pt-BR'));
 const references=[];
 const canEdit=r=>perfil?.aprovado&&(['criador','superint'].includes(perfil.perfil)||perfil.regiao===r.regiao&&(perfil.perfil==='gerente'||(perfil.perfil==='coordenador'&&!!r.coordenacao&&(perfil.coordenacao===r.coordenacao||(perfil.coordenacoes||[]).includes(r.coordenacao)))));
 const block=r=>String(r.valores?.Bloco||blocoOf(r)||'Outros').toUpperCase();
 const commentCell=r=>{
  const j=r.coordenacao?jmap.get(key(r)):r;
  const text=String(j?.justificativa||'').trim();
  const has=!!text;
  const origin=!r.coordenacao&&r.justificativa_origem==='demonstrativa'?'<span class="ssc-demo-just">Fictícia · demonstração</span>':'';
  const status=result(r).kind;
  const visible=text?'<div class="ssc-mon-just-preview" style="white-space:pre-wrap!important;overflow-wrap:anywhere">'+esc(text)+'</div>':'';
  const i=references.push(r)-1;
  const button=canEdit(r)&&status!=='good'?'<button type="button" class="'+(has?'ssc-mon-open':'ssc-just-btn')+'" style="display:block;margin-top:6px" data-mc-just="'+i+'">'+(has?'Editar':'Justificar')+'</button>':'';
  const summary=!r.coordenacao?monthlyRegionalSummary(r,coords,justs,result):null;
  const savedSummary=!r.coordenacao?resumos.find(x=>x.regiao===r.regiao&&x.indicador===r.indicador&&x.origem==='analise_assistente'&&x.texto):null;
  const lastSource=Math.max(0,...[r,...coords.filter(c=>monthlyIndicatorKey(c.indicador)===monthlyIndicatorKey(r.indicador)),...justs.filter(j=>monthlyIndicatorKey(j.indicador)===monthlyIndicatorKey(r.indicador))].map(x=>Date.parse(x.atualizado_em||'')||0));
  const reviewedSummary=savedSummary&&Date.parse(savedSummary.atualizado_em)>=lastSource?'<div class="ssc-mon-just-preview" style="white-space:pre-wrap!important;overflow-wrap:anywhere;margin-top:8px"><strong>Síntese gerencial</strong><div>'+esc(savedSummary.texto)+'</div></div>':'';
  const child=summary?.childText?'<div class="ssc-mon-just-preview" style="white-space:pre-wrap!important;overflow-wrap:anywhere;margin-top:8px"><strong>Consolidação das coordenações</strong><div style="white-space:pre-wrap!important">'+esc(summary.childText)+'</div></div>':'';
  return '<td class="ssc-mon-just-td">'+origin+visible+(!has?'<span class="ssc-mon-nojust">'+(status==='good'?'Meta atingida':isPending(r)?'Aguardando preenchimento':status==='bad'?'Sem justificativa registrada':'Sem justificativa')+'</span>':'')+reviewedSummary+child+button+'</td>';
 };
 const html=names.map(name=>{
  const rows=[...groups.get(name)].sort((a,b)=>(a.ordem??0)-(b.ordem??0)||a.indicador.localeCompare(b.indicador,'pt-BR'));
  const bad=rows.filter(r=>result(r).kind==='bad');
  const ok=rows.filter(r=>result(r).kind==='good').length;
  const pending=rows.filter(isPending).length;
  const justified=bad.filter(r=>String((r.coordenacao?jmap.get(key(r)):r)?.justificativa||'').trim()).length;
  const body=rows.map((r,i)=>{
   let cell='';
   if(i===0||block(rows[i-1])!==block(r)){let n=1;while(rows[i+n]&&block(rows[i+n])===block(r))n++;cell='<td class="block-label" rowspan="'+n+'">'+esc(block(r))+'</td>';}
   return '<tr>'+cell+'<td class="indicator-name">'+esc(r.indicador)+'</td>'+values(r)+commentCell(r)+'</tr>';
  }).join('');
  return '<section class="card all-tables-card ssc-mon-card" data-mc-group="'+esc(name)+'"><div class="v41-thead"><div class="v41-thead-t"><strong>'+esc(name==='Projetos Especiais e Grandes Clientes'?'Grandes Clientes':name)+'</strong><small>'+esc(rows[0]?.regiao||'')+' · '+rows.length+' indicadores</small></div><div class="v41-thead-r"><span class="v41-pill ok">'+ok+' dentro da meta</span>'+(bad.length?'<span class="v41-pill bad">'+bad.length+' fora da meta · '+justified+'/'+bad.length+' justificados</span>':'')+(pending?'<span class="ssc-mon-sit neutral">'+pending+' pendentes</span>':'')+'</div></div><div class="data-table-block"><div class="table-wrap"><table class="ssc-mon-grid"><thead><tr><th>Blocos</th><th>Indicador</th><th>Planejado</th><th>Realizado</th><th>Avanço</th><th>Situação</th><th>Justificativas</th></tr></thead><tbody>'+body+'</tbody></table></div></div></section>';
 }).join('');
 root.innerHTML='<div class="ssc-tables-group"><div class="region-boundary start">REGIONAL — '+esc(regional[0]?.regiao||coords[0]?.regiao||'')+'</div>'+html+'</div>';
 root.onclick=e=>{const btn=e.target.closest('[data-mc-just]');if(!btn)return;const r=references[Number(btn.dataset.mcJust)];if(!r||!canEdit(r)||result(r).kind==='good')return;
  if(!r.coordenacao){openRegional(r.indicador);return;}
  open(r,jmap.get(key(r)),saved=>{if(!root.isConnected)return;jmap.set(key(r),saved);mount(root,regional,coords,[...jmap.values()],resumos);});
 };
}
 function open(c,old,after){
  const s=result(c),dialog=document.createElement('dialog');
  dialog.className='ssc-mon-detail-dialog';
  dialog.innerHTML='<form class="ssc-mon-detail-body"><div class="ssc-mon-detail-head"><div><small>'+esc(c.regiao)+' · '+esc(c.coordenacao)+' · '+esc(c.competencia)+' · '+esc(c.versao)+'</small><h2>'+esc(c.indicador)+'</h2></div><button type="button" data-close aria-label="Fechar">✕</button></div><p>Planejado: '+esc(plan(c))+' · Realizado: '+esc(real(c))+' · '+esc(s.advance)+' · '+esc(s.label)+'</p><label>Justificativa<textarea name="justificativa" rows="8" maxlength="12000">'+esc(old?.justificativa||'')+'</textarea></label><p role="status"></p><div class="ssc-mon-detail-foot"><button type="button" data-close>Cancelar</button><button type="submit">Salvar justificativa</button></div></form>';
  document.body.append(dialog);dialog.addEventListener('close',()=>dialog.remove(),{once:true});dialog.querySelectorAll('[data-close]').forEach(b=>b.onclick=()=>dialog.close());
  const form=dialog.querySelector('form'),msg=dialog.querySelector('[role=status]'),btn=form.querySelector('[type=submit]');
  const allowed=perfil?.aprovado&&(['criador','superint'].includes(perfil.perfil)||perfil.regiao===c.regiao&&(perfil.perfil==='gerente'||perfil.perfil==='coordenador'&&(perfil.coordenacao===c.coordenacao||(perfil.coordenacoes||[]).includes(c.coordenacao))));
  if(!allowed){btn.hidden=true;form.querySelectorAll('textarea,input').forEach(el=>el.disabled=true);}
  let saving=false;dialog.addEventListener('cancel',e=>{if(saving)e.preventDefault()});
  form.onsubmit=async e=>{e.preventDefault();if(!allowed||saving)return;const data=new FormData(form);const patch={justificativa:String(data.get('justificativa')||'').trim(),atualizado_por:perfil.usuario_id,atualizado_em:new Date().toISOString()};
   const scope={competencia:c.competencia,versao:c.versao,regiao:c.regiao,coordenacao:c.coordenacao,indicador:c.indicador};saving=true;btn.disabled=true;dialog.querySelectorAll('[data-close]').forEach(b=>b.disabled=true);msg.textContent='Salvando…';
   try{let q;if(old){q=db.from('ssc_mensal_justificativas').update(patch);for(const [k,v] of Object.entries(scope))q=q.eq(k,v);q=q.eq('atualizado_em',old.atualizado_em);}else q=db.from('ssc_mensal_justificativas').insert({...scope,...patch});const {data:saved,error}=await q.select('*').maybeSingle();if(error)throw error;if(!saved)throw Error('Registro alterado por outro usuário. Atualize a página.');dialog.close();after(saved);}
   catch(error){msg.textContent='Falha ao salvar: '+(error.message||error);saving=false;btn.disabled=false;dialog.querySelectorAll('[data-close]').forEach(b=>b.disabled=false);}
  };dialog.showModal();
 }
 return {mount};
}
