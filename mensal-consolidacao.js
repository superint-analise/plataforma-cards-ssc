// Consolidação mensal independente do acumulado: fonte Onepage HTML ou base Python.
// Somente leitura/edição autenticadas com RLS. Não gravar nem expor relatórios no GitHub.
export function mountMonthlyConsolidation({db,perfil}){
 const permitted=['criador','superint'].includes(perfil?.perfil)&&perfil?.aprovado;
 const table='ssc_mensal_consolidado',repo='ssc_relatorios_html';
 const state={comp:'2026-11',versao:'parcial',rows:[],source:'',stored:false,loading:false,error:'',uploaded:null,generation:0};
 const esc=v=>String(v??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');
 const norm=v=>String(v||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/[^A-Z0-9]+/g,' ').trim();
 const labels={parcial:'Parcial',total:'Total'};
 const monthOptions=Array.from({length:12},(_,i)=>'2026-'+String(i+1).padStart(2,'0'));
 const monthLabel=s=>{const [y,m]=s.split('-').map(Number);return new Date(y,m-1,1).toLocaleDateString('pt-BR',{month:'long',year:'numeric'})};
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
   return {indicador:title,ordem:i+1,valores,justificativa:just,fonte:'onepage_html'};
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
  return '<div class="ssc-mon-controls"><label>Competência<select data-mon-comp>'+options+'</select></label>'+
   '<label>Apuração<select data-mon-versao><option value="parcial"'+(state.versao==='parcial'?' selected':'')+'>Parcial</option><option value="total"'+(state.versao==='total'?' selected':'')+'>Total</option></select></label>'+
   '<label class="ssc-mon-import">Importar HTML do Onepage<input type="file" data-mon-file accept=".html,text/html"></label>'+
   '<button class="ssc-mon-primary" type="button" data-mon-consolidate="onepage">Consolidar mês · Onepage → Analítico</button>'+
   '<button class="ssc-mon-secondary" type="button" data-mon-consolidate="analitico">Consolidar mês · Analítico → Onepage</button></div>';
 };
 const rowHTML=r=>{
  const values=r.valores||{};
  const planned=values['Plan.']||values['Meta']||values['Orçado']||'—';
  const realized=values['Real']||values['Realizado']||'—';
  const delta=Object.entries(values).find(([key])=>/favor[aá]vel|na meta/i.test(key));
  const bad=delta&&/desfavor/i.test(delta[0]),good=delta&&/favorável|na meta/i.test(delta[0]);
  return '<tr><td>'+esc(r.indicador)+'</td><td>'+esc(planned)+'</td><td>'+esc(realized)+'</td><td><span class="ssc-mon-status '+(bad?'bad':good?'good':'neutral')+'">'+esc(delta?delta[0]+' '+delta[1]:'Sem classificação')+'</span></td><td>'+esc(r.justificativa||'—')+'</td></tr>';
 };
 const render=async(root)=>{
  if(typeof root==='string')root=document.querySelector(root);
  if(!root)return;
  if(!state.loading){root.innerHTML='<div class="ssc-mon-shell"><h2>Analítico mensal · Onepage</h2><p>Consultando dados mensais protegidos…</p></div>';await load();}
  root.innerHTML='<div class="ssc-mon-shell"><div class="ssc-mon-heading"><div><span>SUPERINTENDÊNCIA · ANALÍTICO MENSAL</span><h2>'+esc(monthLabel(state.comp))+' · '+esc(labels[state.versao])+'</h2><p>Valores próprios do período de referência. Não utiliza a base acumulada.</p></div><span class="ssc-mon-source">'+esc(state.stored?'Consolidado · '+state.source:state.rows.length?'Prévia do HTML · ainda não consolidada':'Sem publicação')+'</span></div>'+
   actionPanel()+'<div class="ssc-mon-message" role="status">'+esc(state.error)+'</div>'+
   (state.rows.length?'<div class="ssc-mon-table-wrap"><table class="ssc-mon-table"><thead><tr><th>Indicador</th><th>Planejado / Meta</th><th>Realizado</th><th>Situação</th><th>Justificativa</th></tr></thead><tbody>'+state.rows.map(rowHTML).join('')+'</tbody></table></div>'+
    '<p class="ssc-mon-foot">'+state.rows.length+' indicadores · '+(state.stored?'registros persistidos em '+esc(state.comp)+' ('+state.versao+')':'leitura do HTML original, sujeita à confirmação pelo botão Consolidar mês')+'</p>'
    :'<p class="ssc-mon-empty">Nenhum registro de '+esc(monthLabel(state.comp))+' na versão '+esc(state.versao)+'. Importe o HTML ou envie a base pelo Python. A versão total não é preenchida com dados parciais.</p>')+'</div>';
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
   const btn=event.target.closest('[data-mon-consolidate]');
   if(!btn)return;
   await consolidate(btn.dataset.monConsolidate,root);
  });
 };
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
  const rows=state.rows;
  if(direction==='onepage'&&state.versao==='total'&&state.source==='onepage_html'&&state.comp==='2026-11'&&!state.uploaded){
   state.error='O Onepage de novembro publicado corresponde à apuração PARCIAL. Não pode ser salvo como TOTAL. Importe um HTML do fechamento ou a base total pelo Python.';renderView(root);return;
  }
  if(!rows.length){state.error='Nenhum indicador disponível para consolidar.';renderView(root);return;}
  if(direction==='onepage'&&state.stored&&state.source==='python'&&!state.uploaded){
   state.error='Esta versão foi enviada pelo Python. Para substituir a origem pelo Onepage, importe um HTML específico deste período.';renderView(root);return;
  }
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
 async function applyToOnepage(doc,comp,versao){
  const {data,error}=await db.from(table).select('indicador,valores,justificativa,fonte').eq('competencia',comp).eq('versao',versao);
  if(error||!data?.length)return {count:0,error:error?.message||''};
  const lookup=new Map(data.map(r=>[norm(r.indicador),r]));
  let changed=0;
  for(const panel of doc.querySelectorAll('.painel')){
   const title=panel.querySelector('.painel-cab .chip')?.textContent?.trim();
   const row=lookup.get(norm(title));if(!row){panel.remove();continue;}
   const values=row.valores||{};
   // Substituir, não acumular: apagar campos que não existem mais na nova origem.
   for(const item of panel.querySelectorAll('.numeros > div')){
    const key=item.querySelector('small')?.textContent?.trim(),b=item.querySelector('b');
    if(key&&b)b.textContent=Object.hasOwn(values,key)?String(values[key]??''):'—';
   }
   const just=panel.querySelector('.just');
   if(just)just.textContent=String(row.justificativa??'');
   changed++;
  }
  // Não deixar cards de indicadores excluídos após substituição.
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
 window.__SSC_MONTHLY={render,load,applyToOnepage,addOnepageButton,state,parseHTML,
  onNewContext:()=>{if(state.comp!=='2026-11'){state.comp='2026-11';state.versao='parcial';}state.loading=false}};
 return window.__SSC_MONTHLY;
}
