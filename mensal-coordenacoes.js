// Detalhamento mensal por coordenação. Sem credenciais privilegiadas.
export function monthlyResult(r,sit,norm){
 const v=r.valores||{};
 if(v.Pendente===true||v['Situacao fonte']==='PENDENTE')return {kind:'neutral',label:'Pendente',advance:'—',rule:'Aguardando preenchimento'};
 if(r.fonte==='python'&&norm(r.indicador)==='IRL'){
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
 const deviations=coords.filter(c=>same(c,row)&&monthlyIndicatorKey(c.indicador)===monthlyIndicatorKey(row.indicador)&&classify(c).kind==='bad').map(c=>{
  const j=justs.find(j=>same(j,c)&&j.coordenacao===c.coordenacao&&j.indicador===c.indicador);
  const status=classify(c);
  return {coordenacao:c.coordenacao,indicador:c.indicador,avanco:status.advance,justificativa:String(j?.justificativa||'').trim()};
 });
 const regionalStatus=classify(row).kind;
 const detail=deviations.map(d=>d.coordenacao+(d.indicador!==row.indicador?' ('+d.indicador+')':'')+' — fora da meta'+(d.avanco&&d.avanco!=='—'?' ('+d.avanco+')':'')+': '+(d.justificativa||'justificativa pendente.') );
 const intro=deviations.length?(regionalStatus==='good'?'Meta regional atingida, porém há desvios nas coordenações.':'Desvios nas coordenações.'):'';
 return {manual,regionalStatus,deviations,childText:[intro,...detail].filter(Boolean).join('\n')};
}

export function monthlyOnepageSuggestions(regional,coords,justs,classify){
 const result=new Map();
 const compact=t=>{const s=String(t||'').replace(/\s+/g,' ').trim();return s.length<=300?s:s.slice(0,297).replace(/\s+\S*$/,'')+'…';};
 const byIndicator=new Map();
 for(const r of regional){
  const summary=monthlyRegionalSummary(r,coords,justs,classify);
  const parts=[];
  if(summary.manual&&summary.regionalStatus==='bad')parts.push(compact(summary.manual));
  if(summary.deviations.length){
   const items=summary.deviations.map(d=>d.coordenacao+(d.indicador!==r.indicador?' ('+d.indicador+')':'')+(d.avanco&&d.avanco!=='—'?' ('+d.avanco+')':'')+': '+(d.justificativa?compact(d.justificativa):'justificativa pendente.'));
   parts.push((summary.regionalStatus==='good'?'Meta regional atingida, mas houve desvios: ':'Desvios: ')+items.join('; '));
  }
  if(!parts.length)continue;
  const k=monthlyIndicatorKey(r.indicador);if(!byIndicator.has(k))byIndicator.set(k,[]);
  byIndicator.get(k).push({regiao:r.regiao,bad:summary.regionalStatus==='bad',text:parts.join(' | ')});
 }
 for(const [k,items] of byIndicator)result.set(k,items.sort((a,b)=>Number(b.bad)-Number(a.bad)||a.regiao.localeCompare(b.regiao,'pt-BR')).map(x=>x.regiao+': '+x.text).join('\n'));
 return result;
}

export function monthlyAiSources(regional,coords,justs,classify,indicator,regiao=null){
 const k=monthlyIndicatorKey(indicator);
 return regional.filter(r=>monthlyIndicatorKey(r.indicador)===k&&(!regiao||r.regiao===regiao)).sort((a,b)=>a.regiao.localeCompare(b.regiao,'pt-BR')||a.indicador.localeCompare(b.indicador,'pt-BR')).map(r=>{
  const summary=monthlyRegionalSummary(r,coords,justs,classify),v=r.valores||{},st=classify(r);
  const plan=v['Plan.']??v.Meta??v['Orçado']??v.Planejado??null,real=v.Real??v.Realizado??null;
  return {regional:r.regiao,indicador:r.indicador,planejado:plan,realizado:real,situacao:st.kind,avanco:st.advance,justificativaRegional:summary.regionalStatus==='bad'?summary.manual:'',desvios:summary.deviations.sort((a,b)=>a.coordenacao.localeCompare(b.coordenacao,'pt-BR')||a.indicador.localeCompare(b.indicador,'pt-BR'))};
 });
}

export function monthlyAiHasFacts(sources){return sources.some(r=>r.justificativaRegional||r.desvios.some(d=>d.justificativa))}

export function monthlyAiKey(indicator){return '__IA_MENSAL__:'+monthlyIndicatorKey(indicator)}

export async function monthlyAiFingerprint(comp,versao,scope,sources){
 const bytes=new TextEncoder().encode(JSON.stringify({schema:1,comp,versao,scope,sources}));
 const hash=await crypto.subtle.digest('SHA-256',bytes);
 return Array.from(new Uint8Array(hash),x=>x.toString(16).padStart(2,'0')).join('');
}

export async function monthlyAiCached(rows,comp,versao,scope,indicator,sources){
 if(!monthlyAiHasFacts(sources))return null;
 const row=rows.find(r=>r.competencia===comp&&r.versao===versao&&r.regiao===scope&&r.coordenacao===''&&r.indicador===monthlyAiKey(indicator)&&r.origem==='ia_mensal');
 if(!row||!row.texto||row.resultados?.assinatura!==await monthlyAiFingerprint(comp,versao,scope,sources))return null;
 return row;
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
 const plan=r=>r.fonte==='python'&&norm(r.indicador)==='IRL'&&!isPending(r)?'≤ 0,25 (ref.)':display(r,planned(r.valores||{}));
 const real=r=>display(r,realized(r.valores||{}));
 const values=r=>{const s=result(r);return '<td class="planned-cell">'+esc(plan(r))+'</td><td>'+esc(real(r))+'</td><td><span class="advance-badge '+(s.kind==='good'?'advance-ok':s.kind==='bad'?'advance-bad':'')+'">'+esc(s.advance)+'</span></td><td><span class="ssc-mon-sit '+s.kind+'">'+esc(s.label)+'</span></td>';};
 function mount(root,regional,coords,justs){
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
  const button=canEdit(r)&&status==='bad'?'<button type="button" class="'+(has?'ssc-mon-open':'ssc-just-btn')+'" style="display:block;margin-top:6px" data-mc-just="'+i+'">'+(has?'Editar':'Justificar')+'</button>':'';
  const summary=!r.coordenacao?monthlyRegionalSummary(r,coords,justs,result):null;
  const child=summary?.childText?'<div class="ssc-mon-just-preview" style="white-space:pre-wrap!important;overflow-wrap:anywhere;margin-top:8px"><strong>Consolidação das coordenações</strong><div style="white-space:pre-wrap!important">'+esc(summary.childText)+'</div></div>':'';
  return '<td class="ssc-mon-just-td">'+origin+visible+(!has?'<span class="ssc-mon-nojust">'+(status==='good'?'Meta atingida':isPending(r)?'Aguardando preenchimento':status==='bad'?'Sem justificativa registrada':'Sem justificativa')+'</span>':'')+child+button+'</td>';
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
 root.onclick=e=>{const btn=e.target.closest('[data-mc-just]');if(!btn)return;const r=references[Number(btn.dataset.mcJust)];if(!r||!canEdit(r))return;
  if(!r.coordenacao){openRegional(r.indicador);return;}
  open(r,jmap.get(key(r)),saved=>{if(!root.isConnected)return;jmap.set(key(r),saved);mount(root,regional,coords,[...jmap.values()]);});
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
