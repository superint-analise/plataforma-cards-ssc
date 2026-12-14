// Detalhamento mensal por coordenação. Sem credenciais privilegiadas.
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
 const result=r=>{if(isPending(r))return {kind:'neutral',label:'Pendente',advance:'—',rule:'Aguardando preenchimento'};if(r.fonte==='python'&&norm(r.indicador)==='IRL'){const a=r.valores?.['Realizado origem'];if(typeof a!=='number')return {kind:'neutral',label:'Sem classificação',advance:'—',rule:'Realizado indisponível'};const good=a<=.25;return {kind:good?'good':'bad',label:good?'Dentro da meta':'Fora da meta',advance:r.valores?.['Classe IRL']||'—',rule:'IRL ≤ 0,25'};}return sit(r);};
 const plan=r=>r.fonte==='python'&&norm(r.indicador)==='IRL'&&!isPending(r)?'≤ 0,25 (ref.)':display(r,planned(r.valores||{}));
 const real=r=>display(r,realized(r.valores||{}));
 const values=r=>{const s=result(r);return '<td class="planned-cell">'+esc(plan(r))+'</td><td>'+esc(real(r))+'</td><td><span class="advance-badge '+(s.kind==='good'?'advance-ok':s.kind==='bad'?'advance-bad':'')+'">'+esc(s.advance)+'</span></td><td><span class="ssc-mon-sit '+s.kind+'">'+esc(s.label)+'</span></td>';};
 function mount(root,regional,coords,justs){
  const jmap=new Map(justs.map(j=>[key(j),j]));
  const groups=new Map(regional.map(r=>[r.indicador,{r,children:[]}]));
  coords.forEach(c=>{if(!groups.has(c.indicador))groups.set(c.indicador,{r:null,children:[]});groups.get(c.indicador).children.push(c)});
  const items=[...groups.entries()];
  const coordIndex=new Map(coords.map((c,i)=>[key(c),i]));
  const blocks=items.map(([name,g],i)=>{
   const representative=g.r||g.children[0];
   const kids=g.children;
   const needed=kids.filter(c=>result(c).kind==='bad');
   const done=needed.filter(c=>jmap.get(key(c))?.justificativa?.trim()).length;
   const count=kids.length;
   const button=count?'<button type="button" data-mc-expand="'+i+'" aria-expanded="false" style="font:inherit;color:inherit;border:0;background:transparent;cursor:pointer;text-align:left;padding:0">▸ '+esc(name)+' <small>('+count+')</small></button>':esc(name);
   const legacy=count&&g.r?.justificativa?.trim()?' <button type="button" class="ssc-mon-open" data-mc-regional="'+i+'">Justificativa regional</button>':'';
   const note=count?'<span>'+done+'/'+needed.length+' desvios justificados</span>':g.r&&(g.r.justificativa?.trim()||result(g.r).kind==='bad')?'<button type="button" class="ssc-mon-open" data-mc-regional="'+i+'">Justificativa regional</button>':g.r&&result(g.r).kind==='good'?'Meta atingida':'—';
   return '<tr><td class="block-label">'+esc(representative.valores?.Bloco||blocoOf(representative))+'</td><td class="indicator-name">'+button+'</td>'+(g.r?values(g.r):'<td>—</td><td>—</td><td>—</td><td>Sem valor regional</td>')+'<td class="ssc-mon-just-td">'+note+legacy+'</td></tr>'+
    kids.map(c=>{const j=jmap.get(key(c));const s=result(c);const label=j?.justificativa?.trim()?'Ver justificativa':s.kind==='bad'?'Justificar':s.kind==='good'?'Meta atingida · Justificativa':'Justificativa';return '<tr data-mc-child="'+i+'" hidden style="background:rgba(0,155,145,.045)"><td></td><td style="padding-left:24px">↳ '+esc(c.coordenacao)+'</td>'+values(c)+'<td><button type="button" class="ssc-mon-open" data-mc-just="'+coordIndex.get(key(c))+'">'+label+'</button>'+(j?.justificativa?.trim()?'<div class="ssc-mon-just-preview">'+esc(j.justificativa.slice(0,160))+'</div>':'')+'</td></tr>';}).join('');
  }).join('');
  root.innerHTML='<section class="card all-tables-card ssc-mon-card"><div class="v41-thead"><div class="v41-thead-t"><strong>Indicadores mensais</strong><small>'+regional.length+' indicadores regionais · '+coords.length+' registros de coordenação</small></div><div class="v41-thead-r"><button type="button" class="ssc-mon-secondary" data-mc-all>Expandir todos</button></div></div><div class="table-wrap"><table class="ssc-mon-grid"><thead><tr><th>Bloco</th><th>Indicador / Coordenação</th><th>Planejado</th><th>Realizado</th><th>Avanço</th><th>Situação</th><th>Justificativas</th></tr></thead><tbody>'+blocks+'</tbody></table></div><p class="ssc-mon-foot">Valores regionais e de coordenação vêm da base mensal. Não são calculados por soma de percentuais. Indicadores pendentes permanecem sem classificação.</p></section>';
  const toggle=(i,open)=>{const b=root.querySelector('[data-mc-expand="'+i+'"]');if(!b)return;b.setAttribute('aria-expanded',String(open));b.firstChild.textContent=(open?'▾ ':'▸ ')+items[i][0]+' ';root.querySelectorAll('[data-mc-child="'+i+'"]').forEach(row=>{row.hidden=!open;row.style.display=open?'table-row':'none';});};
  root.querySelectorAll('[data-mc-child]').forEach(r=>r.style.display='none');
  root.onclick=e=>{const expand=e.target.closest('[data-mc-expand]'),all=e.target.closest('[data-mc-all]'),regionalButton=e.target.closest('[data-mc-regional]'),just=e.target.closest('[data-mc-just]');
   if(expand){toggle(Number(expand.dataset.mcExpand),expand.getAttribute('aria-expanded')!=='true');return;}
   if(all){const open=all.textContent==='Expandir todos';items.forEach((_,i)=>toggle(i,open));all.textContent=open?'Recolher todos':'Expandir todos';return;}
   if(regionalButton){const r=items[Number(regionalButton.dataset.mcRegional)]?.[1].r;if(r)openRegional(r.indicador);return;}
   if(just){const c=coords[Number(just.dataset.mcJust)];if(c)open(c,jmap.get(key(c)),saved=>{const openIds=[...root.querySelectorAll('[data-mc-expand][aria-expanded="true"]')].map(x=>Number(x.dataset.mcExpand));if(!root.isConnected)return;jmap.set(key(c),saved);mount(root,regional,coords,[...jmap.values()]);openIds.forEach(i=>{const b=root.querySelector('[data-mc-expand="'+i+'"]');if(b)b.click()});});}
  };
 }
 function open(c,old,after){
  const s=result(c),dialog=document.createElement('dialog');
  dialog.className='ssc-mon-detail-dialog';
  dialog.innerHTML='<form class="ssc-mon-detail-body"><div class="ssc-mon-detail-head"><div><small>'+esc(c.regiao)+' · '+esc(c.coordenacao)+' · '+esc(c.competencia)+' · '+esc(c.versao)+'</small><h2>'+esc(c.indicador)+'</h2></div><button type="button" data-close aria-label="Fechar">✕</button></div><p>Planejado: '+esc(plan(c))+' · Realizado: '+esc(real(c))+' · '+esc(s.advance)+' · '+esc(s.label)+'</p><label>Motivo do desvio<textarea name="justificativa" rows="4" maxlength="12000">'+esc(old?.justificativa||'')+'</textarea></label><label>Ação corretiva<textarea name="acao_corretiva" rows="3" maxlength="12000">'+esc(old?.acao_corretiva||'')+'</textarea></label><label>Responsável<input name="responsavel" maxlength="200" value="'+esc(old?.responsavel||'')+'"></label><label>Prazo<input name="prazo" type="date" value="'+esc(old?.prazo||'')+'"></label><p role="status"></p><div class="ssc-mon-detail-foot"><button type="button" data-close>Cancelar</button><button type="submit">Salvar justificativa</button></div></form>';
  document.body.append(dialog);dialog.addEventListener('close',()=>dialog.remove(),{once:true});dialog.querySelectorAll('[data-close]').forEach(b=>b.onclick=()=>dialog.close());
  const form=dialog.querySelector('form'),msg=dialog.querySelector('[role=status]'),btn=form.querySelector('[type=submit]');
  const allowed=perfil?.aprovado&&(['criador','superint'].includes(perfil.perfil)||perfil.regiao===c.regiao&&(perfil.perfil==='gerente'||perfil.perfil==='coordenador'&&(perfil.coordenacao===c.coordenacao||(perfil.coordenacoes||[]).includes(c.coordenacao))));
  if(!allowed){btn.hidden=true;form.querySelectorAll('textarea,input').forEach(el=>el.disabled=true);}
  let saving=false;dialog.addEventListener('cancel',e=>{if(saving)e.preventDefault()});
  form.onsubmit=async e=>{e.preventDefault();if(!allowed||saving)return;const data=new FormData(form);const patch={justificativa:String(data.get('justificativa')||'').trim(),acao_corretiva:String(data.get('acao_corretiva')||'').trim(),responsavel:String(data.get('responsavel')||'').trim(),prazo:data.get('prazo')||null,atualizado_por:perfil.usuario_id,atualizado_em:new Date().toISOString()};
   const scope={competencia:c.competencia,versao:c.versao,regiao:c.regiao,coordenacao:c.coordenacao,indicador:c.indicador};saving=true;btn.disabled=true;dialog.querySelectorAll('[data-close]').forEach(b=>b.disabled=true);msg.textContent='Salvando…';
   try{let q;if(old){q=db.from('ssc_mensal_justificativas').update(patch);for(const [k,v] of Object.entries(scope))q=q.eq(k,v);q=q.eq('atualizado_em',old.atualizado_em);}else q=db.from('ssc_mensal_justificativas').insert({...scope,...patch});const {data:saved,error}=await q.select('*').maybeSingle();if(error)throw error;if(!saved)throw Error('Registro alterado por outro usuário. Atualize a página.');dialog.close();after(saved);}
   catch(error){msg.textContent='Falha ao salvar: '+(error.message||error);saving=false;btn.disabled=false;dialog.querySelectorAll('[data-close]').forEach(b=>b.disabled=false);}
  };dialog.showModal();
 }
 return {mount};
}
