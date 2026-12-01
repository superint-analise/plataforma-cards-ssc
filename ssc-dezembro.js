// Módulos adicionais, sem substituir os indicadores e menus existentes.
export function mountDecemberPages({db,perfil,navegar,getCompetencia}){
 const full=perfil.aprovado&&['criador','superint'].includes(perfil.perfil);
 const main=document.querySelector('.main');
 if(!main||document.getElementById('view-ssc-speech'))return;
 const esc=x=>String(x??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');
 const regs=['Baixada','Centro Sul','Leste','Oeste','Vale'];
 let scope='Superintendência',region=full?'Baixada':perfil.regiao,spanRegion=region;
 function create(id,label,selector,render){
  const section=document.createElement('section');section.id='view-'+id;section.className='view-section ssc-dec';section.innerHTML='<div class="ssc-dec-root"></div>';main.appendChild(section);
  const menu=document.querySelector(selector);
  if(menu){
   const link=document.createElement('button');link.className='nav-item cal-sidebar-child';link.type='button';link.dataset.view=id;
   link.innerHTML='<span class="cal-child-dot"></span><span class="ssc-nav-label">'+esc(label)+'</span>';
   link.addEventListener('click',()=>{navegar(id);render(section.querySelector('.ssc-dec-root')).catch(e=>{section.querySelector('.ssc-dec-root').textContent='Falha: '+e.message;console.error(e)})});
   menu.appendChild(link);
  }
 }
 const box=(title,subtitle)=>'<div class="ssc-dec-top"><h2>'+esc(title)+'</h2><p>'+esc(subtitle)+'</p></div>';
 async function speech(root){
  const options=full?['Superintendência',...regs]:[perfil.regiao];
  if(!options.includes(scope))scope=options[0];
  const c=getCompetencia();
  const [a,b]=await Promise.all([
   db.from('indicadores_mensais').select('indicador,coordenacao').eq('competencia',c).eq('regiao',scope).limit(1000),
   db.from('ssc_speech').select('*').eq('competencia',c).eq('escopo',scope).limit(1000)
  ]);
  if(a.error||b.error)throw a.error||b.error;
  const names=[...new Set((a.data||[]).filter(x=>scope==='Superintendência'||x.coordenacao==='Gerência').map(x=>x.indicador).filter(x=>x!=='SCORE DO CARD'))].sort();
  const saved=new Map((b.data||[]).map(x=>[x.indicador,x]));
  root.innerHTML=box('Speech · '+c,'Positivo e Atenção por indicador, armazenados no Supabase.')+
    '<div class="ssc-dec-tabs">'+options.map(x=>'<button data-scope="'+esc(x)+'" class="'+(x===scope?'on':'')+'">'+esc(x)+'</button>').join('')+'</div>'+
    '<div class="ssc-dec-grid">'+names.map(name=>{
     const v=saved.get(name)||{};
     return '<article class="ssc-dec-card"><h3>'+esc(name)+'</h3><label>Positivo<textarea data-pos>'+esc(v.positivo||'')+'</textarea></label><label>Atenção<textarea data-att>'+esc(v.atencao||'')+'</textarea></label><footer><small>'+(v.atualizado_em?'Atualizado '+new Date(v.atualizado_em).toLocaleString('pt-BR'):'Sem registro')+'</small><button data-save="'+esc(name)+'">Salvar</button></footer></article>';
    }).join('')+'</div>'+(names.length?'':'<p>Não há indicadores nesta regional/competência.</p>');
  root.querySelectorAll('[data-scope]').forEach(x=>x.addEventListener('click',()=>{scope=x.dataset.scope;speech(root).catch(console.error)}));
  root.querySelectorAll('[data-save]').forEach(x=>x.addEventListener('click',async()=>{
   const card=x.closest('.ssc-dec-card');x.disabled=true;
   const {error}=await db.from('ssc_speech').upsert({
    competencia:c,escopo:scope,indicador:x.dataset.save,
    positivo:card.querySelector('[data-pos]').value.trim(),atencao:card.querySelector('[data-att]').value.trim(),
    origem:'manual',editado:true,atualizado_em:new Date().toISOString()
   },{onConflict:'competencia,escopo,indicador'});
   x.disabled=false;if(error){alert('Falha ao salvar: '+error.message);return}
   card.querySelector('footer small').textContent='Salvo no Supabase';
  }));
 }
 async function comite(root){
  const c=getCompetencia();
  const [yy,mm]=c.split('-').map(Number),meses=['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'];
  const periodo=meses[mm-1]+'/'+yy;
  const [data,notes,actions,marks]=await Promise.all([
   db.from('indicadores_mensais').select('regiao,coordenacao,indicador,dados').eq('competencia',c).neq('regiao','Superintendência').limit(2500),
   db.from('superintendencia_justificativas').select('id,regiao,coordenacao,indicador,justificativa,atualizado_em').in('periodo',[c,periodo]).eq('visao','acumulado').eq('apagado',false).limit(2500),
   db.from('ssc_comite_encaminhamentos').select('*').eq('competencia',c).limit(1500),
   db.from('notas_mensais').select('regiao,score').eq('nivel','Gerência').eq('competencia',c)
  ]);
  for(const result of [data,notes,actions,marks])if(result.error)throw result.error;
  const cache=new Map();for(const x of (notes.data||[]).sort((a,b)=>String(a.atualizado_em).localeCompare(String(b.atualizado_em))))cache.set(x.regiao+'|'+x.coordenacao+'|'+x.indicador,x.justificativa);
  const deviations=(data.data||[]).filter(x=>regs.includes(x.regiao)&&x.dados&&(Number(x.dados.Pontos)<1||String(x.dados['Eficiência']||'').match(/⚠|❌/)));
  const idx=regs.indexOf(region),rows=deviations.filter(x=>x.regiao===region),entries=(actions.data||[]).filter(x=>x.regiao===region);
  root.innerHTML=box('Comitê Operacional · '+c,'Pauta '+(idx+1)+' de 5 · '+deviations.length+' indicadores com atenção')+
    '<div class="ssc-dec-nav"><button data-step="-1">← Anterior</button><button data-step="1">Próxima regional →</button><button data-full>Tela cheia</button></div>'+
    '<div class="ssc-dec-tabs">'+regs.map(r=>'<button data-reg="'+esc(r)+'" class="'+(r===region?'on':'')+'">'+esc(r)+'<small>'+deviations.filter(x=>x.regiao===r).length+' desvios · Nota '+esc((marks.data||[]).find(x=>x.regiao===r)?.score??'—')+'</small></button>').join('')+'</div>'+
    '<div class="ssc-dec-two"><article class="ssc-dec-card"><h3>'+esc(region)+' · desvios</h3>'+rows.map(x=>
     '<div class="ssc-dec-line"><strong>'+esc(x.indicador)+'</strong><small>'+esc(x.coordenacao)+' · Meta '+esc(x.dados.Planejado)+' · Realizado '+esc(x.dados.Realizado)+'</small><p>'+esc(cache.get(x.regiao+'|'+x.coordenacao+'|'+x.indicador)||'Justificativa pendente')+'</p>'+
     '<button data-just="'+esc(x.indicador)+'" data-coord="'+esc(x.coordenacao)+'">Justificar</button> <button data-add="'+esc(x.indicador)+'" data-coord="'+esc(x.coordenacao)+'">+ Encaminhamento</button></div>').join('')+'</article>'+
    '<article class="ssc-dec-card"><h3>Ata e encaminhamentos</h3>'+entries.map(x=>
     '<div class="ssc-dec-line"><strong>'+esc(x.indicador)+'</strong><p>'+esc(x.texto)+'</p><small>'+esc(x.responsavel)+' · '+esc(x.prazo||'Sem prazo')+'</small><button data-delete="'+esc(x.id)+'">Excluir</button></div>').join('')+
    '<button data-print>Exportar ata (PDF)</button></article></div>'+
    '<article class="ssc-dec-card"><h3>Mapa de desvios por regional</h3>'+regs.map(r=>'<p>'+esc(r)+' · '+deviations.filter(x=>x.regiao===r).length+' desvios</p>').join('')+'</article>';
  root.querySelectorAll('[data-reg]').forEach(x=>x.addEventListener('click',()=>{region=x.dataset.reg;comite(root).catch(console.error)}));
  root.querySelectorAll('[data-step]').forEach(x=>x.addEventListener('click',()=>{region=regs[(idx+Number(x.dataset.step)+5)%5];comite(root).catch(console.error)}));
  root.querySelector('[data-full]').addEventListener('click',()=>root.closest('section').requestFullscreen?.().catch(()=>{}));
  root.querySelector('[data-print]').addEventListener('click',()=>window.print());
  root.querySelectorAll('[data-just]').forEach(x=>x.addEventListener('click',async()=>{
   const record=(notes.data||[]).find(y=>y.regiao===region&&y.coordenacao===x.dataset.coord&&y.indicador===x.dataset.just);
   const value=prompt('Justificativa acumulada (30 a 350 caracteres):',record?.justificativa||'');
   if(value===null)return;
   const txt=value.trim();if(txt.length<30||txt.length>350){alert('A justificativa deve ter entre 30 e 350 caracteres.');return}
   const payload={periodo,semana_inicio:null,semana_fim:null,regiao:region,coordenacao:x.dataset.coord,indicador:x.dataset.just,justificativa:txt,visao:'acumulado',data_atualizacao:new Date().toISOString(),atualizado_em:new Date().toISOString(),autor_nome:perfil.nome||perfil.email,apagado:false};
   const req=record?.id?db.from('superintendencia_justificativas').update(payload).eq('id',record.id):db.from('superintendencia_justificativas').insert(payload);
   const {error}=await req;if(error){alert('Falha ao salvar justificativa: '+error.message);return}comite(root).catch(console.error);
  }));
  root.querySelectorAll('[data-add]').forEach(x=>x.addEventListener('click',async()=>{
   const value=prompt('Encaminhamento para '+x.dataset.add);if(!value?.trim())return;
   const owner=prompt('Responsável (opcional)')||'';
   const {error}=await db.from('ssc_comite_encaminhamentos').insert({competencia:c,regiao:region,coordenacao:x.dataset.coord,indicador:x.dataset.add,texto:value.trim(),responsavel:owner.trim()});
   if(error)alert(error.message);else comite(root).catch(console.error);
  }));
  root.querySelectorAll('[data-delete]').forEach(x=>x.addEventListener('click',async()=>{
   if(!confirm('Excluir encaminhamento?'))return;
   const {error}=await db.from('ssc_comite_encaminhamentos').delete().eq('id',x.dataset.delete);
   if(error)alert(error.message);else comite(root).catch(console.error);
  }));
 }
 async function viewer(root,kind){
  const title=kind==='super'?'Span de Controle · Superintendência':kind==='onepage'?'Onepage · Superintendência':'Span de Controle · '+spanRegion;
  root.innerHTML=box(title,'Abra o HTML gerado pelo script local. Nenhum arquivo é publicado no GitHub.')+
    (kind==='rr'&&full?'<select id="sscDecReg">'+regs.map(x=>'<option '+(x===spanRegion?'selected':'')+'>'+esc(x)+'</option>').join('')+'</select>':'')+
    '<label class="ssc-dec-file">Abrir arquivo<input type="file" accept=".html,.htm,text/html" id="sscDecFile" hidden></label> <button id="sscDecPrint" disabled>Exportar PDF</button><div id="sscDecPreview">Nenhum arquivo selecionado</div>';
  // Carregamento direto do Storage privado; o Supabase valida a permissão por RLS.
  const slugByReg={'Baixada':'baixada','Centro Sul':'centro-sul','Leste':'leste','Oeste':'oeste','Vale':'vale'};
  const targetPath=kind==='rr'
   ?'span/regionais/'+slugByReg[spanRegion]+'/'+getCompetencia()+'/span_regional_'+spanRegion.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]/g,'')+'.html'
   :kind==='onepage'?'onepage/superintendencia/'+getCompetencia()+'/onepage_teste_light.html'
   :'span/superintendencia/'+getCompetencia()+'/onepage_teste_light.html';
  const {data:online,error:storageError}=await db.storage.from('ssc-documentos-gerenciais').createSignedUrl(targetPath,300);
  if(online?.signedUrl){
   const preview=root.querySelector('#sscDecPreview');
   const frame=document.createElement('iframe');frame.className='ssc-dec-frame';frame.title=title;
   frame.src=online.signedUrl;frame.setAttribute('sandbox','allow-same-origin allow-modals');
   preview.replaceChildren(frame);
   root.querySelector('#sscDecPrint').disabled=false;
  }else if(storageError){
   root.querySelector('#sscDecPreview').textContent='Arquivo ainda não publicado para esta competência/regional. Use Abrir arquivo até a primeira publicação.';
  }
  root.querySelector('#sscDecReg')?.addEventListener('change',e=>{spanRegion=e.target.value;viewer(root,kind)});
  root.querySelector('#sscDecFile').addEventListener('change',async e=>{
   const file=e.target.files?.[0];if(!file)return;
   const content=await file.text();
   const name=(content.match(/<title>([\s\S]*?)<\/title>/i)||[])[1]||'';
   if(kind==='rr'&&!name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').includes(spanRegion.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,''))){alert('O título do arquivo não corresponde à regional selecionada.');return}
   const fr=document.createElement('iframe');fr.className='ssc-dec-frame';fr.title=title;fr.setAttribute('sandbox','allow-same-origin allow-modals');fr.srcdoc=content;
   root.querySelector('#sscDecPreview').replaceChildren(fr);root.querySelector('#sscDecPrint').disabled=false;
  });
  root.querySelector('#sscDecPrint').addEventListener('click',()=>{const f=root.querySelector('iframe');if(f)try{f.contentWindow.focus();f.contentWindow.print()}catch{alert('Abra o HTML original e use Imprimir > Salvar como PDF.')}});
 }
 if(full){
  create('ssc-speech','Speech','.ssc-sup-sidebar-group .cal-sidebar-children',speech);
  create('ssc-onepage','Onepage','.ssc-sup-sidebar-group .cal-sidebar-children',x=>viewer(x,'onepage'));
  create('ssc-span-super','Span of Control','.ssc-sup-sidebar-group .cal-sidebar-children',x=>viewer(x,'super'));
  create('ssc-comite','Comitê','.ssc-nonexistent-comite-submenu',comite); // O menu principal existente abre esta página.
 }
 window.__SSC_DEC_RENDER_COMITE=()=>{const root=document.querySelector('#view-ssc-comite .ssc-dec-root');if(root)comite(root).catch(console.error)};
 create('ssc-span-regional','Span of Control','.ssc-rr-sidebar-group .cal-sidebar-children',x=>viewer(x,'rr'));
 const css=document.createElement('style');
 css.textContent='.ssc-dec{padding:18px;overflow:auto}.ssc-dec-root{max-width:1500px;margin:auto;color:var(--v-ink,#173d39);font:13px Arial,sans-serif}.ssc-dec-top h2{font-size:24px;margin-bottom:5px}.ssc-dec-top p{opacity:.75}.ssc-dec-tabs,.ssc-dec-nav{display:flex;gap:8px;flex-wrap:wrap;margin:18px 0}.ssc-dec button,.ssc-dec-file{border:1px solid #009b9150;padding:9px 12px;border-radius:8px;background:var(--v-surface,#fff);color:var(--v-ink,#173d39);cursor:pointer}.ssc-dec-tabs button.on{background:#009b91;color:white}.ssc-dec-tabs small{display:block;font-size:10px}.ssc-dec-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:12px}.ssc-dec-card{background:var(--v-surface,#fff);color:var(--v-ink,#173d39);border:1px solid #009b9130;border-radius:12px;padding:16px;min-width:0;margin-bottom:12px}.ssc-dec-card h3{font-size:15px}.ssc-dec-card label{display:block;margin:11px 0}.ssc-dec-card textarea{display:block;width:100%;min-height:88px;padding:9px;background:var(--v-surface,#fff);color:inherit;border:1px solid #009b9140;border-radius:7px}.ssc-dec-card footer{display:flex;justify-content:space-between;gap:8px}.ssc-dec-two{display:grid;grid-template-columns:minmax(0,1.5fr) minmax(260px,1fr);gap:12px}.ssc-dec-line{border-top:1px solid #009b9130;padding:12px 0}.ssc-dec-line strong,.ssc-dec-line small{display:block}.ssc-dec-frame{width:100%;height:75vh;border:0;background:white}#sscDecPreview{padding:14px;min-height:250px;border:1px solid #009b9120;margin-top:15px}@media(max-width:850px){.ssc-dec-two{grid-template-columns:1fr}}';
 document.head.appendChild(css);
}
