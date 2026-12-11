// Calendário secundário: permissão de visualização por lista controlada exclusivamente pelo Criador.
export async function mountSecondaryCalendar({db,perfil,navegar}){
 if(document.getElementById('view-calendario-secundario'))return;
 const creator=perfil?.aprovado===true&&perfil?.perfil==='criador';
 const uid=perfil?.usuario_id;
 if(!uid||!perfil?.aprovado)return;
 const accessTable='ssc_calendario_secundario_acessos';
 const taskTable='ssc_calendario_secundario_tarefas';
 const peopleTable='ssc_calendario_secundario_pessoas';
 let accessRows=[];
 if(!creator&&window.__SSC_DEMO_ACCESS!==true){
  const {data,error}=await db.from(accessTable).select('usuario_id').eq('usuario_id',uid).maybeSingle();
  if(error){console.error('Falha ao verificar acesso ao calendário secundário:',error);return;}
  if(!data)return;
 }
 const esc=s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');
 const pad=n=>String(n).padStart(2,'0');
 const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()).filter(p=>['year','month','day'].includes(p.type)).reduce((o,p)=>(o[p.type]=p.value,o),{});
 const dateNow=()=>{const d=today();return d.year+'-'+d.month+'-'+d.day;};
 const startOfMonth=m=>m+'-01';
 const shiftMonth=(m,delta)=>{const [y,n]=m.split('-').map(Number);const d=new Date(y,n-1+delta,1);return d.getFullYear()+'-'+pad(d.getMonth()+1)};
 const dateLabel=s=>new Date(s+'T12:00:00').toLocaleDateString('pt-BR',{day:'2-digit',month:'long',year:'numeric'});
 const monthLabel=s=>dateLabel(startOfMonth(s)).replace(/^01 de /,'').replace(/^1 de /,'');
 const currentMonth=()=>dateNow().slice(0,7);
 const allowedMonth=m=>m===currentMonth()||m===shiftMonth(currentMonth(),1);
 const minDate=()=>startOfMonth(currentMonth());
 const maxDate=()=>{const [y,m]=shiftMonth(currentMonth(),1).split('-').map(Number);return y+'-'+pad(m)+'-'+pad(new Date(y,m,0).getDate());};
 const state={month:dateNow().slice(0,7),day:dateNow(),tasks:[],users:[],people:[],agendaContacts:[],preauthorized:[],access:accessRows,editing:null,query:'',busy:false,error:'',loaded:false,contactForm:false};
 const nav=document.querySelector('.side-nav'),main=document.querySelector('.main');
 if(!nav||!main)return;
 const item=document.createElement('button');
 item.type='button';item.className='nav-item cal-sidebar-child ssc-sec-menu';
 item.dataset.view='calendario-secundario';
 item.innerHTML='<span class="cal-child-dot" aria-hidden="true"></span><span class="ssc-nav-label">Secundário</span>';
 item.title=window.__SSC_DEMO_ACCESS===true?'Tarefas secundárias · acesso temporário':'Tarefas secundárias · acesso restrito';
 const calendarSubmenu=document.getElementById('calSidebarChildren');
 if(!calendarSubmenu){console.error('Submenu Calendário não encontrado');return;}
 calendarSubmenu.appendChild(item);
 const page=document.createElement('section');
 page.id='view-calendario-secundario';page.className='view-section ssc-sec-page';
 main.appendChild(page);
 const setMessage=(message,bad=false)=>{
  state.error=message;
  const el=page.querySelector('#sscSecMessage');
  if(el){el.textContent=message;el.dataset.bad=String(bad);}
 };
 async function load(){
  if(!allowedMonth(state.month)){state.month=currentMonth();state.day=dateNow();}
  const beginning=startOfMonth(state.month),ending=startOfMonth(shiftMonth(state.month,1));
  const requests=[db.from(taskTable).select('id,titulo,descricao,data,concluida,criado_em,responsavel_id,responsavel_nome').gte('data',beginning).lt('data',ending).order('data',{ascending:true}).order('titulo'),db.from(peopleTable).select('id,nome,email,cargo,ativo').eq('ativo',true).order('nome')];
  if(creator){
   requests.push(db.from(accessTable).select('usuario_id,concedido_em'));
   requests.push(db.from('perfis').select('usuario_id,nome,email,perfil,regiao,aprovado').eq('aprovado',true).order('nome'));
   requests.push(db.from('ssc_agenda_contatos').select('id,nome,email,cargo,ativo').eq('ativo',true).order('nome'));
   requests.push(db.rpc('ssc_admin_listar_preautorizados'));
  }
  const results=await Promise.all(requests);
  for(const r of results)if(r.error)throw r.error;
  state.tasks=results[0].data||[];
  state.people=results[1].data||[];
  if(creator){state.access=results[2].data||[];state.users=results[3].data||[];state.agendaContacts=results[4].data||[];state.preauthorized=results[5].data||[];}
  state.loaded=true;render();
 }
 function dayView(){
  const rows=state.tasks.filter(x=>x.data===state.day);
  return '<div class="ssc-sec-box"><div class="ssc-sec-box-head"><div><strong>'+esc(dateLabel(state.day))+'</strong><small>'+rows.length+' tarefa(s)</small></div>'+(creator?'<button type="button" data-sec-action="new" class="ssc-sec-primary">+ Nova tarefa</button>':'')+'</div>'+
   (rows.length?rows.map(x=>'<article class="ssc-sec-task'+(x.concluida?' done':'')+'"><div><b>'+esc(x.titulo)+'</b><p>'+esc(x.descricao||'Sem descrição')+'</p><small><strong>Responsável: '+esc(x.responsavel_nome||'Não definido')+'</strong> · '+(x.concluida?'Concluída':'Pendente')+'</small></div>'+
    (creator?'<div class="ssc-sec-task-actions"><button type="button" data-sec-edit="'+esc(x.id)+'">Editar</button><button type="button" data-sec-toggle="'+esc(x.id)+'">'+(x.concluida?'Reabrir':'Concluir')+'</button><button type="button" data-sec-delete="'+esc(x.id)+'">Excluir</button></div>':'')+'</article>').join(''):'<p class="ssc-sec-muted">Nenhuma tarefa prevista para esta data.</p>')+'</div>';
 }
 function calendarView(){
  const [year,month]=state.month.split('-').map(Number),offset=(new Date(year,month-1,1).getDay()+6)%7,last=new Date(year,month,0).getDate();
  const cells=Math.ceil((offset+last)/7)*7;
  const counts=new Map();
  state.tasks.forEach(t=>counts.set(t.data,(counts.get(t.data)||0)+1));
  return '<div class="ssc-sec-box"><div class="ssc-sec-weekdays">'+['Seg','Ter','Qua','Qui','Sex','Sáb','Dom'].map(x=>'<span>'+x+'</span>').join('')+'</div><div class="ssc-sec-days">'+Array.from({length:cells},(_,i)=>{
   const n=i-offset+1;if(n<1||n>last)return '<span class="ssc-sec-blank"></span>';
   const date=state.month+'-'+pad(n),count=counts.get(date)||0;
   const done=state.tasks.filter(t=>t.data===date&&t.concluida).length;
   return '<button type="button" class="ssc-sec-day'+(date===state.day?' selected':'')+(date===dateNow()?' today':'')+'" data-sec-day="'+date+'" aria-pressed="'+(date===state.day)+'"><span class="ssc-sec-date-head"><b>'+n+'</b>'+(date===dateNow()?'<span class="ssc-sec-today-label">Hoje</span>':'')+'</span>'+(count?'<span class="ssc-sec-day-count">'+(count-done?'<small class="sec-pending">'+(count-done)+' pend.</small>':'')+(done?'<small class="sec-done">'+done+' concl.</small>':'')+'</span>':'')+'</button>';
  }).join('')+'</div></div>';
 }
 function userView(){
  if(!creator)return '';
  const allowed=new Set(state.access.map(x=>x.usuario_id));
  const users=state.users.filter(u=>u.usuario_id!==uid&&(!state.query||[u.nome,u.email,u.regiao,u.perfil].join(' ').toLowerCase().includes(state.query.toLowerCase())));
  return '<div class="ssc-sec-box ssc-sec-access"><div class="ssc-sec-box-head"><div><strong>Quem pode visualizar</strong><small>Somente o Criador altera esta lista. Os demais usuários não veem este cadastro.</small></div><span class="ssc-sec-counter">'+state.access.length+' autorizado(s)</span></div>'+
   '<input type="search" id="sscSecSearch" placeholder="Buscar pessoa por nome, e-mail, perfil ou regional" value="'+esc(state.query)+'" aria-label="Buscar pessoas para autorizar">'+
   '<p class="ssc-sec-muted">Acesso de visualização exige uma conta na plataforma. Pessoas sem conta podem ser responsáveis por atividades.</p>'+'<div class="ssc-sec-users">'+(users.length?users.map(u=>{
    const on=allowed.has(u.usuario_id);
    return '<div class="ssc-sec-user"><div><b>'+esc(u.nome||u.email)+'</b><small>'+esc(u.email)+' · '+esc(u.perfil)+(u.regiao?' · '+esc(u.regiao):'')+'</small></div><button type="button" class="'+(on?'ssc-sec-revoke':'ssc-sec-grant')+'" data-sec-user="'+esc(u.usuario_id)+'" data-sec-allow="'+(on?'no':'yes')+'">'+(on?'Retirar acesso':'+ Autorizar')+'</button></div>';
   }).join(''):'<p class="ssc-sec-muted">Nenhuma pessoa encontrada.</p>')+'</div></div>';
 }
 function personView(){
  if(!creator)return '';
  return '<div class="ssc-sec-box ssc-sec-people"><div class="ssc-sec-box-head"><div><strong>Responsáveis pelas atividades</strong><small>Pessoas com ou sem cadastro na plataforma</small></div><button type="button" class="ssc-sec-primary" data-sec-action="newcontact">+ Adicionar pessoa</button></div>'+
  (state.contactForm?'<form id="sscSecContactForm" class="ssc-sec-contact-form"><label>Nome<input name="nome" required minlength="2" maxlength="160"></label><label>E-mail opcional<input type="email" name="email"></label><label>Cargo/Função<input name="cargo" maxlength="120"></label><div class="ssc-sec-editor-actions"><button type="button" data-sec-action="cancelcontact">Cancelar</button><button type="submit" class="ssc-sec-primary">Cadastrar pessoa</button></div></form>':'')+
  '<p class="ssc-sec-muted">'+responsibleOptions().length+' responsável(is) disponível(is) nas listas da plataforma e Pessoas / Contatos. Contatos locais:</p><div class="ssc-sec-users">'+(state.people.length?state.people.map(p=>'<div class="ssc-sec-user"><div><b>'+esc(p.nome)+'</b><small>'+esc([p.cargo,p.email].filter(Boolean).join(' · ')||'Sem e-mail')+'</small></div><button type="button" class="ssc-sec-revoke" data-sec-deactivate="'+esc(p.id)+'">Desativar</button></div>').join(''):'<p class="ssc-sec-muted">Os usuários cadastrados já estão disponíveis na criação da tarefa. Adicione aqui somente pessoas externas.</p>')+'</div></div>';
 }
 function responsibleOptions(){
  const normEmail=e=>String(e||'').trim().toLowerCase();
  const out=state.users.map(u=>({key:'user:'+u.usuario_id,nome:u.nome||u.email,email:u.email||'',cargo:u.perfil||'',contact:state.people.find(p=>normEmail(p.email)&&normEmail(p.email)===normEmail(u.email))}));
  const emails=new Set(out.map(p=>normEmail(p.email)).filter(Boolean));
  for(const p of state.preauthorized){const email=normEmail(p.email);if(email&&emails.has(email))continue;out.push({key:'pre:'+email,nome:p.nome,email:p.email||'',cargo:p.perfil||'Pré-autorizado',contact:state.people.find(q=>email&&normEmail(q.email)===email)});if(email)emails.add(email);}
  for(const p of state.agendaContacts){const email=normEmail(p.email);if(email&&emails.has(email))continue;out.push({key:'agenda:'+p.id,nome:p.nome,email:p.email||'',cargo:p.cargo||'Contato da agenda',contact:state.people.find(q=>email&&normEmail(q.email)===email)});if(email)emails.add(email);}
  for(const p of state.people){const email=normEmail(p.email);if(email&&emails.has(email))continue;out.push({key:'contact:'+p.id,nome:p.nome,email:p.email||'',cargo:p.cargo||'',contact:p});if(email)emails.add(email);}
  return out.sort((a,b)=>a.nome.localeCompare(b.nome,'pt-BR'));
 }
 function editor(){
  if(!creator||!state.editing)return '';
  const x=state.editing,options=responsibleOptions();
  const selected=options.find(p=>p.contact?.id===x.responsavel_id)?.key||'';
  if(x.responsavel_id&&!selected)options.unshift({key:'existing:'+x.responsavel_id,nome:x.responsavel_nome||'Responsável anterior',email:'',cargo:'Cadastro inativo'});
  return '<div class="ssc-sec-overlay"><form id="sscSecForm" class="ssc-sec-editor"><h3>'+(x.id?'Editar tarefa':'Nova tarefa')+'</h3><label>Título<input name="titulo" maxlength="180" required value="'+esc(x.titulo||'')+'"></label><label>Data<input type="date" name="data" required min="'+minDate()+'" max="'+maxDate()+'" value="'+esc(x.data||state.day)+'"></label><label>Descrição<textarea name="descricao" rows="4" maxlength="5000">'+esc(x.descricao||'')+'</textarea></label><label>Responsável<select name="responsavel_id"><option value="">Sem responsável</option>'+options.map(p=>'<option value="'+esc(p.key)+'"'+(p.key===(selected||'existing:'+x.responsavel_id)?' selected':'')+'>'+esc(p.nome+(p.cargo?' · '+p.cargo:'')+(p.email?' · '+p.email:''))+'</option>').join('')+'</select></label><div class="ssc-sec-editor-actions"><button type="button" data-sec-action="cancel">Cancelar</button><button type="submit" class="ssc-sec-primary">Salvar tarefa</button></div></form></div>';
 }
 function render(){
  const complete=state.tasks.filter(x=>x.concluida).length;
  page.innerHTML='<div class="ssc-sec-hero"><div><span>SSC · CALENDÁRIO SECUNDÁRIO</span><h1>Calendário secundário</h1><p>Tarefas complementares, separadas da agenda principal e visíveis às pessoas autorizadas.</p></div><div class="ssc-sec-nav"><button type="button" data-sec-action="prev" aria-label="Mês anterior"'+(state.month===currentMonth()?' disabled':'')+'>‹</button><strong>'+esc(monthLabel(state.month))+'</strong><button type="button" data-sec-action="next" aria-label="Próximo mês"'+(state.month===shiftMonth(currentMonth(),1)?' disabled':'')+'>›</button></div></div>'+
   '<div class="ssc-sec-stats"><span><b>'+state.tasks.length+'</b> tarefas no mês</span><span><b>'+complete+'</b> concluídas</span><span><b>'+(state.tasks.length-complete)+'</b> pendentes</span></div>'+
   '<p id="sscSecMessage" class="ssc-sec-message" role="status"></p><div class="ssc-sec-layout"><div>'+calendarView()+dayView()+'</div>'+(creator?'<aside>'+personView()+userView()+'</aside>':'')+'</div>'+editor();
  if(state.error)setMessage(state.error,true);
 }
 async function saveAccess(userId,grant,btn){
  if(!creator)return;
  btn.disabled=true;
  const {error}=grant
    ?await db.from(accessTable).insert({usuario_id:userId,concedido_por:uid})
    :await db.from(accessTable).delete().eq('usuario_id',userId);
  if(error){btn.disabled=false;setMessage('Erro ao atualizar acesso: '+error.message,true);return;}
  await load();
 }
 async function taskChange(id,action){
  if(!creator)return;
  const row=state.tasks.find(t=>t.id===id);if(!row)return;
  if(action==='delete'&&!confirm('Excluir esta tarefa do calendário secundário?'))return;
  const result=action==='delete'
   ?await db.from(taskTable).delete().eq('id',id)
   :await db.from(taskTable).update({concluida:!row.concluida,atualizado_em:new Date().toISOString()}).eq('id',id);
  if(result.error){setMessage(result.error.message,true);return;}
  await load();
 }
 page.addEventListener('click',async e=>{
  const day=e.target.closest('[data-sec-day]');if(day){state.day=day.dataset.secDay;render();return;}
  const u=e.target.closest('[data-sec-user]');if(u){await saveAccess(u.dataset.secUser,u.dataset.secAllow==='yes',u);return;}
  const ed=e.target.closest('[data-sec-edit]');if(ed&&creator){state.editing={...state.tasks.find(x=>x.id===ed.dataset.secEdit)};render();return;}
  const tog=e.target.closest('[data-sec-toggle]');if(tog){await taskChange(tog.dataset.secToggle,'toggle');return;}
  const del=e.target.closest('[data-sec-delete]');if(del){await taskChange(del.dataset.secDelete,'delete');return;}
  const inactive=e.target.closest('[data-sec-deactivate]');
  if(inactive&&creator){if(!confirm('Desativar esta pessoa? O histórico das atividades será mantido.'))return;const {error}=await db.from(peopleTable).update({ativo:false}).eq('id',inactive.dataset.secDeactivate);if(error)setMessage('Erro: '+error.message,true);else await load();return;}
  const act=e.target.closest('[data-sec-action]');if(!act)return;
  if(act.dataset.secAction==='prev'||act.dataset.secAction==='next'){
   const target=shiftMonth(state.month,act.dataset.secAction==='prev'?-1:1);if(!allowedMonth(target))return;state.month=target;state.day=target===currentMonth()?dateNow():startOfMonth(target);
   try{await load()}catch(ex){setMessage('Erro ao carregar mês: '+ex.message,true);}return;
  }
  if(act.dataset.secAction==='newcontact'&&creator){state.contactForm=true;render();return;}
  if(act.dataset.secAction==='cancelcontact'&&creator){state.contactForm=false;render();return;}
  if(act.dataset.secAction==='new'&&creator){try{await load();state.editing={data:state.day,titulo:'',descricao:''};render();}catch(ex){setMessage('Falha ao consultar responsáveis: '+ex.message,true);}}
  if(act.dataset.secAction==='cancel'){state.editing=null;render();}
 });
 page.addEventListener('input',e=>{if(e.target.id==='sscSecSearch'){state.query=e.target.value;const old=e.target.selectionStart;render();const search=page.querySelector('#sscSecSearch');search?.focus();search?.setSelectionRange(old,old);}});
 page.addEventListener('submit',async e=>{
  if(!creator)return;
  if(e.target.id==='sscSecContactForm'){e.preventDefault();const vals=Object.fromEntries(new FormData(e.target).entries());const nome=String(vals.nome||'').trim(),email=String(vals.email||'').trim()||null,cargo=String(vals.cargo||'').trim();if(nome.length<2)return;const {error}=await db.from(peopleTable).insert({nome,email,cargo,criado_por:uid});if(error){setMessage('Erro ao cadastrar responsável: '+error.message,true);return;}state.contactForm=false;await load();return;}
  if(e.target.id!=='sscSecForm')return;e.preventDefault();
  const values=Object.fromEntries(new FormData(e.target).entries());
  if(!values.titulo?.trim()||!values.data)return;
  if(values.data<minDate()||values.data>maxDate()){setMessage('Somente mês atual e próximo são permitidos.',true);return;}
  const form=e.target,submit=form.querySelector('[type=submit]');if(submit.disabled)return;submit.disabled=true;
  let assigned=null;
  try{
   if(values.responsavel_id.startsWith('existing:')){
    if(state.editing?.responsavel_id!==values.responsavel_id.slice(9))throw Error('Responsável anterior inválido.');
    assigned={id:state.editing.responsavel_id,nome:state.editing.responsavel_nome};
   }else if(values.responsavel_id){
    const option=responsibleOptions().find(p=>p.key===values.responsavel_id);
    if(!option)throw Error('Responsável indisponível. Atualize a lista.');
    assigned=option.contact;
    if(!assigned){
     // Reuse an existing contact, including an inactive one, before creating a link.
     const lookup=await db.from(peopleTable).select('id,nome,email,ativo').ilike('email',String(option.email).replace(/[%_\\]/g,c=>'\\'+c)).limit(1).maybeSingle();
     if(lookup.error)throw lookup.error;
     if(lookup.data){assigned=lookup.data;if(!assigned.ativo){const result=await db.from(peopleTable).update({ativo:true}).eq('id',assigned.id);if(result.error)throw result.error;}}
     else {const result=await db.from(peopleTable).insert({nome:option.nome,email:option.email||null,cargo:option.cargo,criado_por:uid}).select('id,nome').single();if(result.error)throw result.error;assigned=result.data;}
    }
    assigned={...assigned,nome:option.nome};
   }
  }catch(error){submit.disabled=false;setMessage('Falha ao vincular responsável: '+error.message,true);return;}
  const payload={titulo:values.titulo.trim(),descricao:(values.descricao||'').trim(),data:values.data,responsavel_id:assigned?.id||null,responsavel_nome:assigned?.nome||'',atualizado_em:new Date().toISOString()};
  const existing=state.editing;
  const response=existing?.id
   ?await db.from(taskTable).update(payload).eq('id',existing.id)
   :await db.from(taskTable).insert({...payload,criado_por:uid});
  if(response.error){submit.disabled=false;setMessage('Falha ao salvar tarefa: '+response.error.message,true);return;}
  state.editing=null;state.month=values.data.slice(0,7);state.day=values.data;
  await load();
 });
 item.addEventListener('click',async()=>{navegar('calendario-secundario');item.classList.add('active');try{await load()}catch(e){render();setMessage('Falha ao carregar calendário: '+e.message,true);}});
 render();
}