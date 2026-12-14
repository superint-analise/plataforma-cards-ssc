function calendarPlan(start,end,frequency,weekdays){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(start)||!end||end<start)return [];
 const anchor=new Date(start+'T12:00:00Z'),limit=new Date(end+'T12:00:00Z'),out=[];
 if(!Number.isFinite(+anchor)||!Number.isFinite(+limit)||+limit-+anchor>370*86400000)return [];
 for(let d=new Date(anchor);d<=limit;d.setUTCDate(d.getUTCDate()+1)){
  const weekday=(d.getUTCDay()+6)%7+1;
  const monthEnd=new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,0)).getUTCDate();
  if(frequency==='Semanal'&&weekdays.includes(weekday)||frequency==='Mensal'&&d.getUTCDate()===Math.min(anchor.getUTCDate(),monthEnd))out.push(d.toISOString().slice(0,10));
 }
 return out;
}
function rioHolidays(y){
 const map=new Map([['01-01','Confraternização Universal'],['01-20','São Sebastião (Rio)'],['04-21','Tiradentes'],['04-23','São Jorge'],['05-01','Dia do Trabalho'],['09-07','Independência'],['10-12','Nossa Senhora Aparecida'],['11-02','Finados'],['11-15','Proclamação da República'],['11-20','Consciência Negra'],['12-25','Natal']].map(([k,v])=>[y+'-'+k,v]));
 const a=y%19,b=Math.floor(y/100),c=y%100,d=Math.floor(b/4),e=b%4,f=Math.floor((b+8)/25),g=Math.floor((b-f+1)/3),h=(19*a+b-d-g+15)%30,i=Math.floor(c/4),k=c%4,l=(32+2*e+2*i-h-k)%7,m=Math.floor((a+11*h+22*l)/451),n=h+l-7*m+114;
 const easter=new Date(Date.UTC(y,Math.floor(n/31)-1,n%31+1,12));
 for(const [delta,name] of [[-47,'Carnaval (terça-feira)'],[-2,'Paixão de Cristo'],[60,'Corpus Christi']]){
  const dt=new Date(easter);dt.setUTCDate(dt.getUTCDate()+delta);map.set(dt.toISOString().slice(0,10),name);
 }
 return map;
}

function adjustBusinessDay(day,direction,holiday){
 const d=new Date(day+'T12:00:00Z');if(!Number.isFinite(+d))return null;
 if(direction==='cancelar')return null;
 if(direction==='manter')return day;
 const delta=direction==='anterior'?-1:1;
 do{d.setUTCDate(d.getUTCDate()+delta);}while([0,6].includes(d.getUTCDay())||holiday(d.toISOString().slice(0,10)));
 return d.toISOString().slice(0,10);
}

export async function mountCalendar({db,perfil,navegar}){
 if(document.getElementById('view-calendario'))return;
 const admin=perfil?.aprovado===true&&perfil?.perfil==='criador';
 const canSeeSuperint=perfil?.aprovado===true&&(window.__SSC_DEMO_ACCESS===true||['criador','superint'].includes(perfil?.perfil));
 const $=id=>document.getElementById(id);
 const esc=v=>String(v??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');
 const pad=n=>String(n).padStart(2,'0');
 const iso=d=>d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate());
 const date=s=>new Date(s+'T12:00:00');
 const month=d=>iso(d).slice(0,7);
 const advance=(m,n)=>{const d=date(m+'-01');return month(new Date(d.getFullYear(),d.getMonth()+n,1))};
 const current=month(new Date()),next=advance(current,1),today=iso(new Date());
 const allowed=m=>m===current||m===next;
 const holidayCache=new Map();const holiday=day=>{const y=Number(day.slice(0,4));if(!holidayCache.has(y))holidayCache.set(y,rioHolidays(y));return holidayCache.get(y).get(day)||'';};
 const fmt=s=>s?date(s).toLocaleDateString('pt-BR'):'A definir';
 const monthText=m=>date(m+'-01').toLocaleDateString('pt-BR',{month:'long',year:'numeric'});
 const monday=s=>{const d=date(s);d.setDate(d.getDate()-(d.getDay()+6)%7);return d};
 const offset=(d,n)=>{const x=new Date(d);x.setDate(x.getDate()+n);return x};
 const tabs=[['monthly','Visão mensal'],['weekly','Visão semanal'],['schedule','Cronograma'],['people','Pessoas'],['onepage','One Page da Agenda'],['catalog','Catálogo de Reports']];
 const cats=['Operação','Indicadores','Qualidade','Orçamento','Gestão'];
 const models=[
 ['Card RR','Indicadores','Mensal','Fechamento mensal','Marco de referência: 6º dia útil.'],
 ['Plano de Ação da RR','Qualidade','Mensal','Fechamento mensal','Marco de referência: 9º dia útil, até 14h.'],
 ['RR Técnica da Superintendência','Gestão','Mensal','Fechamento mensal','Marco de referência: 13º dia útil.'],
 ['One Page de Indicadores | 1ª quinzena','Indicadores','Quinzenal','Parcial','Acompanhamento da primeira quinzena.'],
 ['One Page de Indicadores | 2ª quinzena','Indicadores','Quinzenal','Fechamento mensal','Acompanhamento da segunda quinzena.'],
 ['Painel IPP','Indicadores','Mensal','Fechamento mensal','Indicadores de eficiência e utilização.'],
 ['Card ACTIO','Qualidade','Mensal','Fechamento mensal','Consolidação e registro das entregas.'],
 ['PEX','Gestão','Mensal','Fechamento mensal','Material de acompanhamento executivo.'],
 ['Consolidação dos Operativos','Operação','Mensal','Fechamento mensal','Síntese dos operativos realizados.'],
 ['Report de Mobilização de Equipes','Operação','Semanal','Parcial','Mobilização e efetivo das equipes.'],
 ['Plano de Ação','Qualidade','Semanal','Parcial','Acompanhamento dos planos de ação.'],
 ['Plano Aporte','Operação','Semanal','Parcial','Acompanhamento do aporte.'],
 ['Report de Contingência','Operação','Semanal','Parcial','Acompanhamento de contingência.'],
 ['Anexo VI','Qualidade','Semanal','Parcial','Entrega de controle periódico.'],
 ['Plano de Horas Extras','Gestão','Semanal','Parcial','Acompanhamento semanal de horas extras.'],
 ['Gestão Financeira | OPEX / CAPEX','Orçamento','Mensal','Parcial','Aderência financeira, realizado e projeções.']];
 const state={month:current,day:today,week:iso(monday(today)),tab:'monthly',masters:[],data:[],category:'',status:'',search:'',edit:null,busy:false,visibility:canSeeSuperint?'todos':'geral',person:'',peopleMode:'person',peopleSearch:''};
 let registeredParticipants=[],agendaContacts=[],accountParticipants=[],preauthorizedParticipants=[];
 async function loadParticipants(){
  if(!admin)return;
  const [accounts,contacts,preauthorized]=await Promise.all([
   db.from('perfis').select('nome,email,aprovado').eq('aprovado',true).order('nome'),
   db.from('ssc_agenda_contatos').select('id,nome,email,cargo,regiao,coordenacao,telefone,observacoes,ativo').order('nome'),
   db.rpc('ssc_admin_listar_preautorizados')
  ]);
  if(accounts.error||contacts.error||preauthorized.error)throw Error('Não foi possível consultar o diretório de pessoas: '+(accounts.error||contacts.error||preauthorized.error).message);
  accountParticipants=(accounts.data||[]).filter(p=>p.email).map(p=>({nome:p.nome||p.email,email:p.email.toLowerCase().trim(),tipo:'Conta da plataforma'}));
  agendaContacts=contacts.data||[];
  preauthorizedParticipants=(preauthorized.data||[]).map(p=>({nome:p.nome||p.email,email:String(p.email).toLowerCase().trim(),tipo:'Pré-autorizado'}));
  const all=new Map(accountParticipants.map(p=>[p.email,p]));
  for(const p of preauthorizedParticipants){if(p.email&&!all.has(p.email))all.set(p.email,p);}
  for(const c of agendaContacts.filter(c=>c.ativo)){
   const email=c.email.toLowerCase().trim();
   if(!all.has(email))all.set(email,{nome:c.nome,email,tipo:'Contato da Agenda'});
  }
  registeredParticipants=[...all.values()].sort((x,y)=>x.nome.localeCompare(y.nome,'pt-BR'));
 }
 if(admin){try{await loadParticipants()}catch(e){console.error(e)}}
 const nav=document.querySelector('.side-nav'),main=document.querySelector('.main');
 if(!nav||!main)throw Error('A estrutura principal da plataforma não foi encontrada.');
 // O Calendário é um grupo de navegação com CINCO páginas reais (view-section).
 // Apenas o conteúdo compartilhado é movimentado para a página selecionada.
 const group=document.createElement('div');
 group.className='cal-sidebar-group';
 const navButton=document.createElement('button');
 navButton.type='button';
 navButton.className='nav-item cal-sidebar-parent';
 navButton.title='Expandir ou recolher páginas do Calendário';
 navButton.setAttribute('aria-expanded','false');
 navButton.setAttribute('aria-controls','calSidebarChildren');
 navButton.innerHTML='<span class="nav-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4M17 3v4M3 10h18M8 14h3M14 14h3M8 18h3"/></svg></span><span class="ssc-nav-label">Calendário</span><svg class="cal-sidebar-chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';
 const submenu=document.createElement('div');
 submenu.id='calSidebarChildren';
 submenu.className='cal-sidebar-children';
 submenu.hidden=true;
 const pages=new Map();
 for(const [tab,label] of tabs){
   const key='calendario-'+tab;
   const item=document.createElement('button');
   item.type='button';item.className='nav-item cal-sidebar-child';
   item.dataset.view=key;
   item.setAttribute('aria-label',label+' — Calendário');
   item.title=label;
   item.innerHTML='<span class="cal-child-dot" aria-hidden="true"></span><span class="ssc-nav-label">'+label+'</span>';
   submenu.appendChild(item);
   const page=document.createElement('section');
   page.id='view-'+key;
   page.className='view-section cal-page';
   page.dataset.calendarPage=tab;
   page.setAttribute('aria-label','Calendário — '+label);
   main.appendChild(page);
   pages.set(tab,page);
 }
 group.append(navButton,submenu);
 // Posição fixa: logo depois de Memória de Cálculo, antes dos itens adicionais.
 const committee=nav.querySelector('.ssc-committee-sidebar-group');
 const rr=nav.querySelector('.ssc-rr-sidebar-group');
 const memoryItem=nav.querySelector('[data-view="conference"]');
 const afterItem=committee||rr;
 nav.insertBefore(group,afterItem?afterItem.nextSibling:(memoryItem?.parentElement===nav?memoryItem.nextSibling:null));
 const panel=document.createElement('div');panel.id='view-calendario';panel.className='cal-module';
 panel.innerHTML='<div class="cal-headline">'+
  '<div class="cal-headline-art" aria-hidden="true"><svg viewBox="0 0 1000 250" preserveAspectRatio="xMidYMid slice"><g fill="none" stroke="#9FF2E4" stroke-width="1.4" opacity=".21"><path d="M0 160 Q180 126 360 146 T720 125 T1100 145"/><path d="M0 180 Q180 145 360 165 T720 145 T1100 162"/><path d="M520 250 548 38h35l28 212M541 75h47M532 126h65M527 184h77M548 38l63 212M583 38l-63 212"/></g><circle cx="720" cy="125" r="5" fill="#F5AA41"/></svg></div>'+
  '<div class="cal-headline-main"><div class="cal-kicker">SSC · GOVERNANÇA DOS REPORTS</div><h1>Uma agenda. <em>Todas as entregas.</em></h1><p>Acompanhe quando a informação deve chegar, qual período ela representa e quando o material precisa estar disponível para a gestão.</p><div class="cal-hero-tags"><span>Operação</span><span>Indicadores</span><span>Qualidade</span><span>Orçamento</span></div></div>'+
  '<div class="cal-headline-stats" id="calHeroStats"></div></div>'+
  '<div class="cal-page-heading"><div><div class="cal-kicker cal-light-kicker">SUPERINTENDÊNCIA DE SERVIÇOS COMERCIAIS</div><h2 id="calPageHeading">Visão mensal</h2><p id="calPageSubtitle">Calendário de entregas, responsáveis e orientações</p></div>'+
  '<div class="cal-bar cal-actions"><span class="cal-role">'+(admin?'Administração · edição habilitada':'Consulta · somente leitura')+'</span><button class="cal-btn" data-ca="print">Imprimir / PDF</button>'+(admin?'<button class="cal-btn" data-ca="maildiag">Diagnóstico de e-mails</button><button class="cal-btn" data-ca="people">Pessoas / Contatos</button><button class="cal-btn primary" data-ca="new">+ Novo report</button>':'')+'</div></div>'+
  '<div class="cal-month"><button class="cal-btn" data-ca="prev" aria-label="Mês anterior">‹</button><strong id="calMonthTitle"></strong><button class="cal-btn" data-ca="next" aria-label="Próximo mês">›</button><select id="calMonthPicker" aria-label="Selecionar mês"><option value="'+current+'">'+esc(monthText(current))+'</option><option value="'+next+'">'+esc(monthText(next))+'</option></select>'+
  (canSeeSuperint?'<div class="cal-month-visibility"><div class="cal-segments" role="group" aria-label="Visibilidade dos reports"><button type="button" data-cal-visibility="geral" aria-pressed="false">Geral</button><button type="button" data-cal-visibility="todos" aria-pressed="true">Geral + Superint</button><button type="button" data-cal-visibility="superint" aria-pressed="false">Superint</button></div></div>':'<span class="cal-month-visibility cal-general-only">Visão: Geral</span>')+'</div>'+
  '<div class="cal-bar cal-filters"><label class="cal-search-wrap"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><circle cx="10.5" cy="10.5" r="7"/><path d="m16 16 5 5"/></svg><input id="calSearch" type="search" placeholder="Buscar report ou responsável" aria-label="Buscar"></label><select id="calCategory" aria-label="Frente de atuação"><option value="">Todas as frentes</option>'+cats.map(c=>'<option>'+c+'</option>').join('')+'</select><select id="calStatus" aria-label="Situação"><option value="">Todas as situações</option><option value="done">Concluídos</option><option value="late">Atrasados</option><option value="scheduled">Programados</option><option value="ongoing">Em andamento</option><option value="unscheduled">A programar</option></select></div>'+
  '<p id="calMessage" class="cal-feedback" aria-live="polite"></p><div id="calMetrics" class="cal-metrics"></div><div id="calOutput"></div><div id="calModal"></div>';
 pages.get(state.tab).appendChild(panel);
 function expandGroup(yes){
   const open=Boolean(yes);
   group.classList.toggle('expanded',open);
   navButton.setAttribute('aria-expanded',String(open));
   submenu.hidden=!open;
 }
 function goToPage(tab){
   if(!pages.has(tab))return;
   state.tab=tab;
   pages.get(tab).appendChild(panel);
   navegar('calendario-'+tab);
   document.body.classList.add('ssc-calendar-active');
   group.classList.add('cal-current');
   expandGroup(true);
   render();
   load();
 }
 navButton.addEventListener('click',()=>expandGroup(!group.classList.contains('expanded')));
 submenu.querySelectorAll('.cal-sidebar-child').forEach((item,i)=>{
   item.addEventListener('click',()=>goToPage(tabs[i][0]));
 });
 // Ao abrir outro módulo, só o submenu deixa de ter destaque, mas seu estado pode ser reaberto.
 document.querySelectorAll('.side-nav > .nav-item').forEach(item=>{
   item.addEventListener('click',()=>group.classList.remove('cal-current'));
 });

 const dayNum=x=>{const [y,m,d]=x.split('-').map(Number);return Math.floor(Date.UTC(y,m-1,d)/86400000)};
 const isoDay=d=>(d.getDay()+6)%7+1;
 function occursOn(r,day){
  const start=r.publish_due;if(!start||day<start||r.repeat_until&&day>r.repeat_until)return false;
  if(!r.recurring)return day===start;
  const diff=dayNum(day)-dayNum(start),every=Math.max(1,Number(r.repeat_every)||1);
  if(r.frequency==='Semanal'){
   const days=(Array.isArray(r.repeat_weekdays)&&r.repeat_weekdays.length?r.repeat_weekdays:[isoDay(date(start))]).map(Number);
   const week=Math.floor((diff+isoDay(date(start))-1)/7);
   return week%every===0&&days.includes(isoDay(date(day)));
  }
  if(r.frequency==='Diário')return diff%every===0;
  if(r.frequency==='Quinzenal')return diff%(14*every)===0;
  if(r.frequency==='Mensal'){
   const a=date(start),b=date(day),months=(b.getFullYear()-a.getFullYear())*12+b.getMonth()-a.getMonth();
   const last=new Date(b.getFullYear(),b.getMonth()+1,0).getDate();
   return months>=0&&months%every===0&&b.getDate()===Math.min(a.getDate(),last);
  }
  return day===start;
 }
 function expandAgenda(masters,checks){
  const min=iso(offset(date(current+'-01'),-7));
  const last=date(next+'-01'),end=iso(offset(new Date(last.getFullYear(),last.getMonth()+1,0),7));
  const seen=new Map;
  for(const r of masters){
   if(!r.recurring||!r.publish_due){seen.set(r.id+'|'+(r.publish_due||''),r);continue}
   for(let d=date(min);iso(d)<=end;d=offset(d,1)){
    const when=iso(d);if(!occursOn(r,when))continue;
    const marked=checks.get(r.id+'|'+when);
    seen.set(r.id+'|'+when,{...r,publish_due:when,report_month:when.slice(0,7),
      done:marked===undefined?(when===r.publish_due?Boolean(r.done):false):Boolean(marked.done),
      done_at:marked===undefined?(when===r.publish_due?r.done_at:null):marked.done_at,
      series_date:r.publish_due,occurrence_date:when,virtual:when!==r.publish_due});
   }
  }
  return [...seen.values()];
 }
 const visibleRows=()=>state.data.filter(r=>{
   if(!canSeeSuperint)return !r.atividade_superint;
   return state.visibility==='todos'||(state.visibility==='superint'?Boolean(r.atividade_superint):!r.atividade_superint);
 });
 const rows=()=>visibleRows().filter(r=>r.report_month===state.month);
 const audienceBadge=r=>r.atividade_superint
  ?'<span class="cal-audience cal-audience-superint" title="Atividade restrita à Superintendência">Superint</span>'
  :'<span class="cal-audience cal-audience-general" title="Atividade Geral">Geral</span>';
 const status=r=>r.done?(r.done_at&&r.publish_due&&iso(new Date(r.done_at))>r.publish_due?['donelate','Concluído com atraso']:['done','Concluído']):r.publish_due&&r.publish_due<today?['late','Com atraso']:r.recurring?['ongoing','Em andamento']:r.publish_due?['scheduled','Programado']:['unscheduled','A programar'];
 const STATUS_ORDER=[['late','Com atraso'],['unscheduled','A programar'],['scheduled','Programado'],['ongoing','Em andamento'],['donelate','Concluído com atraso'],['done','Concluído']];
 // Responsável = pessoas que recebem a tarefa. Registros antigos: usa o texto de info_owner.
 const owners=r=>{
  const byMail=(r.participant_emails||[]).map(e=>registeredParticipants.find(p=>p.email===String(e).toLowerCase())?.nome||String(e)).filter(Boolean);
  if(byMail.length)return byMail;
  return String(r.info_owner||'').split(/\s*[,;]\s*/).map(x=>x.trim()).filter(Boolean);
 };
 const ownerText=r=>owners(r).join(', ')||'Responsável a definir';
 const initials=n=>String(n||'?').trim().split(/\s+/).filter(Boolean).slice(0,2).map(p=>p[0]).join('').toUpperCase()||'?';
 const avatars=(r,max=3)=>{const o=owners(r);return o.length?'<span class="cal-avs">'+o.slice(0,max).map(n=>'<i title="'+esc(n)+'">'+esc(initials(n))+'</i>').join('')+(o.length>max?'<i>+'+(o.length-max)+'</i>':'')+'</span>':''};
 const filtered=()=>rows().filter(r=>(!state.category||r.category===state.category)&&(!state.status||status(r)[0]===state.status)&&(!state.search||[r.name,ownerText(r),r.notes,r.category].join(' ').toLowerCase().includes(state.search.toLowerCase()))).sort((a,b)=>(a.publish_due||'9999').localeCompare(b.publish_due||'9999')||a.name.localeCompare(b.name,'pt-BR'));
 const badge=r=>'<span class="cal-state '+status(r)[0]+'">'+status(r)[1]+'</span>';
 const edit=r=>admin?'<button class="cal-btn" data-ca="edit" data-id="'+esc(r.id)+'">Editar</button>':'';
 const note=(msg,error=false)=>{
   const el=$('calMessage');if(el){el.textContent=msg;el.style.color=error?'#a94242':'#496f65'}
   const modal=$('calFormMessage');
   if(modal){modal.textContent=error?msg:'';modal.hidden=!error}
 };
 async function load(){
  if(state.busy)return false;state.busy=true;note('Carregando eventos e recorrências…');
  try{
   const fields='id,report_month,name,category,frequency,info_type,period_start,period_end,info_owner,publish_due,recurring,repeat_weekdays,repeat_until,repeat_every,participant_emails,done,done_at,notes,atividade_superint,updated_at';
   const [monthly,series,occurrences]=await Promise.all([
    db.from('ssc_agenda_reports').select(fields).in('report_month',[current,next]).limit(3000),
    db.from('ssc_agenda_reports').select(fields).eq('recurring',true).not('publish_due','is',null).lt('publish_due',advance(next,1)+'-01').limit(3000),
    db.from('ssc_agenda_ocorrencias').select('report_id,occurrence_date,done,done_at').gte('occurrence_date',iso(offset(date(current+'-01'),-7))).lte('occurrence_date',iso(offset(date(advance(next,1)+'-01'),6))).limit(5000)
   ]);
   for(const r of [monthly,series,occurrences])if(r.error)throw r.error;
   const map=new Map;for(const r of [...(monthly.data||[]),...(series.data||[])])map.set(r.id,r);
   state.masters=[...map.values()];
   const checks=new Map((occurrences.data||[]).map(x=>[x.report_id+'|'+x.occurrence_date,x]));
   state.data=expandAgenda(state.masters,checks);
   render();note('Dados sincronizados. Recorrências projetadas automaticamente nos meses visíveis.');return true;
  }catch(e){note('Erro ao consultar Agenda: '+(e.message||e),true);return false}
  finally{state.busy=false}
 }
 function hero(){
  const rs=rows(),completed=rs.filter(r=>r.done).length,pct=rs.length?Math.round(completed/rs.length*100):0;
  const late=rs.filter(r=>status(r)[0]==='late').length;
  const nextUp=rs.filter(r=>!r.done&&r.publish_due&&r.publish_due>=today).sort((a,b)=>a.publish_due.localeCompare(b.publish_due)).slice(0,3);
  const radius=47,circ=2*Math.PI*radius;
  $('calHeroStats').innerHTML='<div class="cal-progress-ring" role="img" aria-label="'+pct+'% concluído">'+
    '<svg viewBox="0 0 120 120" aria-hidden="true"><circle class="cal-ring-track" cx="60" cy="60" r="'+radius+'"/><circle class="cal-ring-value" cx="60" cy="60" r="'+radius+'" stroke-dasharray="'+(circ*pct/100).toFixed(2)+' '+circ.toFixed(2)+'" transform="rotate(-90 60 60)"/></svg>'+
    '<span class="cal-ring-center"><b>'+pct+'%</b><small>CONCLUÍDO</small></span></div>'+
    '<div class="cal-upcoming"><header>PRÓXIMAS ENTREGAS <small>'+esc(monthText(state.month))+'</small></header>'+
    (nextUp.length?nextUp.map(r=>'<div class="cal-upcoming-row"><span class="cal-next-date"><b>'+r.publish_due.slice(8)+'</b><small>'+esc(date(r.publish_due).toLocaleDateString('pt-BR',{month:'short'}).replace('.',''))+'</small></span><span class="cal-next-description"><strong>'+esc(r.name)+'</strong><small>'+esc(ownerText(r))+'</small></span></div>').join(''):'<p class="cal-no-upcoming">Nenhuma entrega pendente a partir de hoje neste mês.</p>')+
    '<footer><span>'+completed+' de '+rs.length+' concluídos</span><span class="'+(late?'has-late':'')+'">'+(late?late+' com atraso':'Sem atrasos')+'</span></footer></div>';
 }
 function metrics(){
   const rs=filtered(),count=rs.length||1;
   const values=[
    {value:rs.length,label:'Reports no mês',sub:'Registros no filtro atual',tone:'#009B91',icon:'▤'},
    {value:rs.filter(r=>r.done).length,label:'Reports concluídos',sub:'Entregas marcadas como feitas',tone:'#007C73',icon:'✓'},
    {value:rs.filter(r=>status(r)[0]==='late').length,label:'Com atraso',sub:'Data passou e não foi concluído',tone:'#C4453D',icon:'!'},
    {value:rs.filter(r=>!r.done&&!r.publish_due).length,label:'Sem data',sub:'Ainda a programar',tone:'#F5AA41',icon:'?'}
   ];
   $('calMetrics').innerHTML=values.map((x,i)=>'<div class="cal-metric" style="--tone:'+x.tone+';--tone-soft:'+x.tone+'19"><div class="cal-metric-icon" aria-hidden="true">'+x.icon+'</div><div class="cal-metric-info"><b class="cal-num">'+x.value+'</b><strong>'+x.label+'</strong><span>'+x.sub+'</span><div class="cal-metric-meter"><i style="width:'+(i===0?100:Math.round(x.value/count*100))+'%"></i></div></div></div>').join('');
 }
 function quickDone(r){return admin&&r.publish_due?'<button type="button" class="cal-quick" data-cal-quick="'+esc(r.id)+'" data-date="'+esc(r.publish_due)+'" data-checked="'+(!r.done)+'">'+(r.done?'Reabrir':'Marcar como concluída')+'</button>':''}
 function monthly(){
  const d=date(state.month+'-01'),off=(d.getDay()+6)%7,n=new Date(d.getFullYear(),d.getMonth()+1,0).getDate(),cells=Math.ceil((off+n)/7)*7;
  const all=filtered();
  const head='<div class="cal-day-head">'+['SEG','TER','QUA','QUI','SEX','SÁB','DOM'].map(t=>'<span>'+t+'</span>').join('')+'</div>';
  const days=Array.from({length:cells},(_,i)=>{const x=offset(d,i-off),ds=iso(x),ev=all.filter(r=>r.publish_due===ds);
   const holidayName=holiday(ds);
   const pills=STATUS_ORDER.map(([k])=>[k,ev.filter(r=>status(r)[0]===k).length]).filter(p=>p[1]).map(([k,c])=>'<span class="cal-pill '+k+'">'+c+'</span>').join('');
   return '<button class="cal-day '+(ds.slice(0,7)!==state.month?'dim ':'')+(ds===today?'today ':'')+(ds===state.day?'chosen':'')+'" data-cal-day="'+ds+'"><span class="cal-day-top"><span class="cal-day-num">'+x.getDate()+'</span><span class="cal-pills">'+pills+'</span></span>'+
    (holidayName?'<span style="display:block;font-size:10px;font-weight:700;color:#B45309;line-height:1.2" title="Feriado: '+esc(holidayName)+'">'+esc(holidayName)+'</span>':'')+ev.slice(0,3).map(r=>'<span class="cal-event cal-chip '+status(r)[0]+(r.atividade_superint?' superint':'')+'" title="'+esc((r.atividade_superint?'Superint · ':'Geral · ')+status(r)[1]+' · '+r.name+' · '+ownerText(r))+'">'+(r.done?'✓ ':'')+esc(r.name)+(r.recurring?' ↻':'')+(r.atividade_superint?' ◆':'')+'</span>').join('')+(ev.length>3?'<small>+'+(ev.length-3)+' entregas</small>':'')+'</button>'
  }).join('');
  const selected=all.filter(r=>r.publish_due===state.day);
  const grupos=STATUS_ORDER.map(([k,l])=>[k,l,selected.filter(r=>status(r)[0]===k)]).filter(g=>g[2].length);
  const legend='<div class="cal-legend">'+STATUS_ORDER.map(([k,l])=>'<span><i class="cal-pill '+k+'"></i>'+l+'</span>').join('')+'</div>';
  const semData=all.filter(r=>!r.publish_due&&!r.done);
  return '<div class="cal-month-layout"><div class="cal-panel"><div class="cal-panel-title"><div><h3>Mapa mensal de entregas</h3><p>Selecione uma data para ver os reports, agrupados por situação.</p></div>'+legend+'</div><div style="overflow-x:auto"><div style="min-width:590px">'+head+'<div class="cal-grid">'+days+'</div></div></div></div>'+
   '<aside class="cal-panel cal-side"><h3>'+fmt(state.day)+'</h3>'+(holiday(state.day)?'<p style="color:#B45309;font-weight:700">Feriado · '+esc(holiday(state.day))+'</p>':'')+'<p style="font-size:11px">'+selected.length+' report(s) para o dia</p>'+
   (grupos.length?grupos.map(([k,l,rs])=>'<div class="cal-side-group"><h4><span class="cal-pill '+k+'">'+rs.length+'</span>'+esc(l)+'</h4>'+rs.map(r=>'<div class="cal-item"><div class="cal-item-h"><strong>'+esc(r.name)+'</strong>'+audienceBadge(r)+'</div><div class="cal-item-f">'+avatars(r)+'<small>'+esc(ownerText(r))+'</small></div><div class="cal-item-a">'+quickDone(r)+edit(r)+'</div></div>').join('')+'</div>').join(''):'<div class="cal-empty">Sem entregas nesta data.</div>')+
   (semData.length?'<div class="cal-side-group"><h4><span class="cal-pill unscheduled">'+semData.length+'</span>Sem data no mês</h4>'+semData.slice(0,6).map(r=>'<div class="cal-item"><strong>'+esc(r.name)+'</strong><small>'+esc(ownerText(r))+'</small><div class="cal-item-a">'+edit(r)+'</div></div>').join('')+'</div>':'')+
   (admin?'<button class="cal-btn primary" data-ca="newday">+ Agendar neste dia</button>':'')+'</aside></div>';
 }
 // Pessoas: atividades por pessoa e semana da equipe. A lista vem dos responsáveis das tarefas visíveis.
 function peopleIndex(){
  const map=new Map;
  for(const r of visibleRows().filter(r=>allowed(r.report_month)))for(const n of owners(r)){const k=n.toLocaleLowerCase('pt-BR');if(!map.has(k))map.set(k,{nome:n,items:[]});map.get(k).items.push(r)}
  return [...map.values()].sort((a,b)=>a.nome.localeCompare(b.nome,'pt-BR'));
 }
 function people(){
  const idx=peopleIndex(),q=state.peopleSearch.toLocaleLowerCase('pt-BR');
  const seg='<div class="cal-segments" role="group" aria-label="Modo"><button type="button" data-cal-pmode="person" class="'+(state.peopleMode==='person'?'active':'')+'">Por pessoa</button><button type="button" data-cal-pmode="team" class="'+(state.peopleMode==='team'?'active':'')+'">Semana da equipe</button></div>';
  if(!idx.length)return '<div class="cal-panel"><div class="cal-panel-title"><div><h3>Pessoas</h3><p>Nenhuma tarefa com responsável no mês atual e no próximo.</p></div>'+seg+'</div></div>';
  if(state.peopleMode==='team'){
   const start=monday(state.week),ds=Array.from({length:7},(_,i)=>iso(offset(start,i)));
   const lanes=idx.filter(p=>!q||p.nome.toLocaleLowerCase('pt-BR').includes(q)).map(p=>'<div class="cal-lane"><div class="cal-lane-who"><i>'+esc(initials(p.nome))+'</i><b>'+esc(p.nome)+'</b></div>'+ds.map(d=>{const rs=p.items.filter(r=>r.publish_due===d);return '<div class="cal-lane-day'+(d===today?' today':'')+'">'+rs.map(r=>'<span class="cal-chip '+status(r)[0]+'" title="'+esc(status(r)[1]+' · '+r.name)+'">'+(r.done?'✓ ':'')+esc(r.name)+'</span>').join('')+'</div>'}).join('')+'</div>').join('');
   return '<div class="cal-panel"><div class="cal-panel-title"><div><h3>Semana da equipe</h3><p>'+fmt(ds[0])+' a '+fmt(ds[6])+'</p></div><div class="cal-bar">'+seg+'<button class="cal-btn" data-ca="weekprev">Anterior</button><button class="cal-btn" data-ca="weeknow">Atual</button><button class="cal-btn" data-ca="weeknext">Próxima</button></div></div>'+
    '<div class="cal-week-scroll"><div class="cal-lanes"><div class="cal-lane cal-lane-h"><div></div>'+ds.map(d=>'<div>'+esc(date(d).toLocaleDateString('pt-BR',{weekday:'short',day:'2-digit',month:'2-digit'}))+'</div>').join('')+'</div>'+(lanes||'<p class="cal-empty">Ninguém encontrado.</p>')+'</div></div></div>';
  }
  const lista=idx.filter(p=>!q||p.nome.toLocaleLowerCase('pt-BR').includes(q));
  const sel=idx.find(p=>p.nome===state.person)||lista[0];
  const its=sel?[...sel.items].sort((a,b)=>(a.publish_due||'9999').localeCompare(b.publish_due||'9999')):[];
  const cnt=k=>its.filter(r=>status(r)[0]===k).length;
  return '<div class="cal-panel"><div class="cal-panel-title"><div><h3>Pessoas</h3><p>Atividades de cada responsável no mês atual e no próximo.</p></div>'+seg+'</div>'+
   '<div class="cal-people-layout"><div class="cal-people-col">'+lista.map(p=>{const late=p.items.filter(r=>status(r)[0]==='late').length;return '<button type="button" class="cal-person-btn'+(sel&&p.nome===sel.nome?' on':'')+'" data-cal-person="'+esc(p.nome)+'"><i>'+esc(initials(p.nome))+'</i><span><b>'+esc(p.nome)+'</b><small>'+p.items.length+' atividade(s)'+(late?' · <em>'+late+' atrasada(s)</em>':'')+'</small></span></button>'}).join('')+'</div>'+
   (sel?'<div class="cal-people-detail"><div class="cal-person-head"><i>'+esc(initials(sel.nome))+'</i><div><h3>'+esc(sel.nome)+'</h3><p>'+its.length+' atividades · '+cnt('late')+' com atraso · '+(cnt('done')+cnt('donelate'))+' concluídas · '+cnt('unscheduled')+' sem data</p></div></div>'+
    its.map(r=>'<div class="cal-person-item"><span class="cal-person-date"><b>'+(r.publish_due?r.publish_due.slice(8):'—')+'</b><small>'+(r.publish_due?esc(date(r.publish_due).toLocaleDateString('pt-BR',{month:'short'}).replace('.','')):'s/ data')+'</small></span><div><strong>'+esc(r.name)+'</strong>'+audienceBadge(r)+'<small>'+esc(r.category)+' · '+esc(r.frequency)+(owners(r).length>1?' · com '+esc(owners(r).filter(n=>n!==sel.nome).join(', ')):'')+'</small></div>'+badge(r)+quickDone(r)+'</div>').join('')+'</div>':'')+'</div></div>';
 }
 function weekly(){
  const start=monday(state.week),end=offset(start,6);
  const days=Array.from({length:7},(_,i)=>{const d=offset(start,i),key=iso(d),rs=visibleRows().filter(r=>r.publish_due===key).filter(r=>(!state.category||r.category===state.category)&&(!state.status||status(r)[0]===state.status)&&(!state.search||[r.name,ownerText(r),r.notes].join(' ').toLowerCase().includes(state.search.toLowerCase())));
   return '<div class="cal-week-day'+(key===today?' cal-week-today':'')+'"><h4>'+esc(d.toLocaleDateString('pt-BR',{weekday:'short',day:'2-digit',month:'2-digit'}))+' <span class="cal-week-count">'+rs.length+'</span></h4>'+(rs.length?rs.map(r=>'<div class="cal-week-entry '+status(r)[0]+(r.atividade_superint?' superint':'')+'"><strong>'+esc(r.name)+'</strong>'+audienceBadge(r)+(r.recurring?' <span class="cal-recurring-tag">↻ Recorrente</span>':'')+'<br>'+avatars(r)+esc(ownerText(r))+'<br>'+badge(r)+(r.notes?'<p>'+esc(r.notes)+'</p>':'')+edit(r)+'</div>').join(''):'<small>Sem entregas</small>')+(admin&&allowed(key.slice(0,7))?'<button class="cal-btn" data-ca="newday" data-date="'+key+'">+ Report</button>':'')+'</div>'
  }).join('');
  return '<div class="cal-panel"><div class="cal-panel-title"><div><h3>Visão semanal</h3><p>'+fmt(iso(start))+' a '+fmt(iso(end))+'</p></div><div class="cal-bar"><button class="cal-btn" data-ca="weekprev">Anterior</button><button class="cal-btn" data-ca="weeknow">Atual</button><button class="cal-btn" data-ca="weeknext">Próxima</button><button class="cal-btn" data-ca="print">PDF / Imprimir</button></div></div><div class="cal-week-scroll"><div class="cal-week">'+days+'</div></div></div>';
 }
 function schedule(){
  const rs=filtered();
  return '<div class="cal-panel"><div class="cal-panel-title"><div><h3>Cronograma detalhado</h3><p>Dados de reporte, responsáveis, status e observações.</p></div><div class="cal-bar">'+(admin?'<button class="cal-btn" data-ca="copy">Copiar para próximo mês</button><button class="cal-btn primary" data-ca="new">+ Report</button>':'')+'</div></div><div class="cal-table-scroll"><table><thead><tr><th>REPORT / MATERIAL</th><th>TIPO / PERÍODO</th><th>DATA DO REPORT</th><th>RESPONSÁVEL</th><th>CONCLUÍDO</th><th>OBSERVAÇÕES / ORIENTAÇÕES</th>'+(admin?'<th>AÇÕES</th>':'')+'</tr></thead><tbody>'+(rs.length?rs.map(r=>'<tr><td><strong>'+esc(r.name)+'</strong>'+audienceBadge(r)+'<small>'+esc(r.category)+' · '+esc(r.frequency)+'</small></td><td>'+esc(r.info_type)+'<small>'+esc(r.period_start?fmt(r.period_start):'')+(r.period_end?' até '+fmt(r.period_end):'')+'</small></td><td>'+fmt(r.publish_due)+'</td><td>'+esc(ownerText(r))+'</td><td>'+badge(r)+quickDone(r)+'</td><td style="white-space:pre-wrap;overflow-wrap:anywhere;max-width:260px">'+esc(r.notes||'—')+'</td>'+(admin?'<td>'+edit(r)+'</td>':'')+'</tr>').join(''):'<tr><td colspan="7" style="text-align:center;padding:30px">Nenhum report encontrado.</td></tr>')+'</tbody></table></div></div>';
 }
 function onepage(){const rs=filtered();return '<div class="cal-panel"><div class="cal-panel-title"><div><h3>One Page da Agenda</h3><p>Visão executiva para impressão / PDF.</p></div><button class="cal-btn primary" data-ca="print">Gerar PDF</button></div><div class="cal-one-scroll"><div class="cal-onepage"><small>SSC · AGENDA EXECUTIVA</small><h2>'+esc(monthText(state.month))+'</h2><p>'+rs.length+' entregas · '+rs.filter(r=>r.done).length+' concluídas</p><table><thead><tr><th>DATA</th><th>REPORT</th><th>RESPONSÁVEL</th><th>OBSERVAÇÕES</th><th>STATUS</th></tr></thead><tbody>'+(rs.length?rs.map(r=>'<tr><td>'+fmt(r.publish_due)+'</td><td><strong>'+esc(r.name)+'</strong>'+audienceBadge(r)+'<small>'+esc(r.category)+'</small></td><td>'+esc(ownerText(r))+'</td><td style="white-space:pre-wrap">'+esc(r.notes||'—')+'</td><td>'+esc(status(r)[1])+'</td></tr>').join(''):'<tr><td colspan="5">Sem entregas no período.</td></tr>')+'</tbody></table></div></div></div>'}
 function catalog(){return '<div class="cal-panel"><div class="cal-panel-title"><div><h3>Catálogo de Reports</h3><p>Modelos de entregas recorrentes.</p></div>'+(admin?'<button class="cal-btn primary" data-ca="loadmodels">Carregar modelos no mês</button>':'')+'</div><div class="cal-catalog">'+models.map((m,i)=>'<div class="cal-catalog-card"><div class="cal-catalog-icon" aria-hidden="true">'+(m[1]==='Indicadores'?'▥':m[1]==='Operação'?'⚡':m[1]==='Orçamento'?'▤':m[1]==='Qualidade'?'✓':'▣')+'</div><strong>'+esc(m[0])+'</strong><p>'+esc(m[4])+'</p><small>'+esc(m[1])+' · '+esc(m[2])+'</small>'+(admin?'<button class="cal-btn" data-ca="template" data-index="'+i+'">+ Adicionar</button>':'')+'</div>').join('')+'</div></div>'}
 function render(){
  panel.querySelectorAll('[data-cal-visibility]').forEach(b=>{
    const active=b.dataset.calVisibility===state.visibility;
    b.classList.toggle('active',active);
    b.setAttribute('aria-pressed',String(active));
  });
  $('calMonthTitle').textContent=monthText(state.month);$('calMonthPicker').value=state.month;
  panel.querySelector('[data-ca="prev"]').disabled=state.month===current;panel.querySelector('[data-ca="next"]').disabled=state.month===next;
  submenu.querySelectorAll('.cal-sidebar-child').forEach(item=>item.classList.toggle('active',item.dataset.view==='calendario-'+state.tab));
  group.classList.toggle('cal-current',pages.get(state.tab)?.classList.contains('active')||false);
  $('calPageHeading').textContent=tabs.find(x=>x[0]===state.tab)?.[1]||'Agenda de Reports';
  $('calPageSubtitle').textContent=state.tab==='monthly'?'Calendário de entregas, responsáveis e orientações':state.tab==='weekly'?'Acompanhamento das entregas por semana':state.tab==='schedule'?'Prazos, responsáveis, conclusão e observações':state.tab==='people'?'Atividades por pessoa e semana da equipe':state.tab==='onepage'?'Síntese executiva das entregas do mês':'Modelos e referências dos reports recorrentes';
  hero();metrics();$('calOutput').innerHTML=state.tab==='monthly'?monthly():state.tab==='weekly'?weekly():state.tab==='schedule'?schedule():state.tab==='people'?people():state.tab==='onepage'?onepage():catalog();
 }
 const field=(name,title,type='text',value='',more='')=>'<div class="cal-field"><label for="calF_'+name+'">'+esc(title)+'</label><input id="calF_'+name+'" name="'+name+'" type="'+type+'" value="'+esc(value||'')+'" '+more+'></div>';
 const select=(name,title,items,value)=>'<div class="cal-field"><label>'+title+'</label><select name="'+name+'">'+items.map(x=>'<option value="'+esc(x)+'" '+(value===x?'selected':'')+'>'+esc(x)+'</option>').join('')+'</select></div>';
 const check=(name,title,yes)=>'<div class="cal-field cal-check-field"><label class="cal-check-row"><input type="checkbox" name="'+name+'" '+(yes?'checked':'')+'><span>'+title+'</span></label></div>';
 function close(){ $('calModal').innerHTML='';document.body.style.overflow='';state.edit=null }
 function open(record=null,due='',template=null){
  if(!admin)return;
  const r=record||{atividade_superint:false,report_month:(due||state.month+'-01').slice(0,7),name:template?.[0]||'',category:template?.[1]||'Gestão',frequency:template?.[2]||'Mensal',info_type:template?.[3]||'Parcial',period_start:'',period_end:'',publish_due:due||'',info_owner:'',notes:template?.[4]||'',recurring:false,done:false};
  if(!allowed(r.report_month)&&!record)return note('Mês fora da janela operacional.',true);
  state.edit=record?.id||null;
  $('calModal').innerHTML='<div class="cal-overlay"><form id="calForm" class="cal-dialog"><header><h3>'+(record?'Editar report':'Novo report')+'</h3><button type="button" class="cal-btn" data-ca="close">Fechar</button></header><div class="cal-fields">'+
   field('name','Nome do report *','text',r.name,'required maxlength="160"')+
   select('report_month','Mês da agenda',[...new Set([r.report_month,current,next])],r.report_month)+
   select('category','Frente de atuação',cats,r.category)+
   select('frequency','Periodicidade',['Mensal','Quinzenal','Semanal','Diário','Eventual','A definir'],r.frequency)+
   select('info_type','Tipo de informação',['Parcial','Fechamento mensal','Fechamento acumulado'],r.info_type)+
   field('period_start','Referência início','date',r.period_start)+field('period_end','Referência fim','date',r.period_end)+
   field('publish_due','Data do report *','date',r.publish_due,'required')+
   '<fieldset class="cal-field wide cal-assignees"><legend>Responsáveis (recebem a tarefa)</legend><small>Quem for marcado aqui é o responsável e recebe o aviso. Não é necessário ter login. Busque por nome ou e-mail e adicione destinatários avulsos, sem criar acesso à plataforma.'+(r.info_owner&&!(r.participant_emails||[]).length?' Responsável registrado antes: <b>'+esc(r.info_owner)+'</b> (mantido se ninguém for marcado).':'')+'</small><input type="search" id="calRecipientSearch" placeholder="Buscar nome ou e-mail" aria-label="Buscar destinatários" style="width:100%;margin:6px 0"><div style="display:flex;gap:6px;align-items:center;margin-bottom:8px"><input type="email" id="calExtraEmail" placeholder="Adicionar e-mail avulso" aria-label="E-mail avulso" style="flex:1;min-width:0"><button type="button" class="cal-btn" id="calAddEmail">Adicionar</button></div><div class="cal-assignees-list">'+(registeredParticipants.length?registeredParticipants.map(p=>'<label class="cal-assignee-option"><input type="checkbox" name="participant_emails" value="'+esc(p.email)+'" '+((r.participant_emails||[]).some(e=>String(e).toLowerCase()===p.email)?'checked':'')+'><span><strong>'+esc(p.nome)+'</strong><small>'+esc(p.email)+' · '+esc(p.tipo)+'</small></span></label>').join(''):'<p class="cal-empty-assignees">Nenhuma pessoa disponível. Cadastre alguém em Pessoas / Contatos.</p>')+'</div></fieldset>'+
   '<div class="cal-field wide cal-audience-field"><label class="cal-superint-check"><input type="checkbox" name="atividade_superint" '+(r.atividade_superint?'checked':'')+'><span><strong>Atividade Superint</strong><small>Quando marcada, só Criador e Superintendência podem consultar esta atividade. Desmarcada, a atividade é Geral.</small></span></label></div>'+
   check('recurring','Recorrente',r.recurring)+check('done','Concluído',r.done)+
   '<div class="cal-field wide cal-recurrence-options" id="calRecurrenceOptions" hidden>'+(record?'':'<label for="calRepeatMode">Tipo de recorrência</label><select id="calRepeatMode" name="repeat_mode"><option value="padrao">Padrão — série automática</option><option value="manual">Manual — definir cada data</option></select>')+'<label>Repetir nos dias da semana</label><div class="cal-repeat-days">'+['Seg','Ter','Qua','Qui','Sex','Sáb','Dom'].map((n,i)=>'<label><input type="checkbox" name="repeat_weekdays" value="'+(i+1)+'" '+((r.repeat_weekdays||[]).includes(i+1)?'checked':'')+'>'+n+'</label>').join('')+'</div><label for="calF_repeat_until">Repetir até (opcional)</label><input id="calF_repeat_until" name="repeat_until" type="date" value="'+esc(r.repeat_until||'')+'"><small>Sem data final, a série padrão continua nos novos meses. A programação manual ou com exceções gera datas individuais no mês atual e no próximo, sem alterar séries antigas.</small>'+(!record?'<div id="calRecurrencePreview"></div>':'')+'</div>'+(!record?'<div id="calHolidayAlert" class="cal-field wide" hidden></div>':'')+
   (!record?'<div class="cal-field wide" id="calDailyExtra" hidden><label>Datas sem expediente (opcional, DD/MM/AAAA separadas por vírgula)</label><input name="excluded_days" type="text" placeholder="Ex.: 02/11/2026, 25/12/2026"><small>Diário: gera uma ocorrência por dia útil entre as datas de referência.</small></div>':'')+
   '<div class="cal-field wide"><label>Observações e orientações</label><textarea name="notes" rows="4" maxlength="1800">'+esc(r.notes)+'</textarea></div></div>'+
   '<div id="calFormMessage" role="alert" hidden style="padding:10px 14px;color:#B83C38;font-weight:700"></div>'+
   '<footer>'+(record?'<button type="button" class="cal-btn danger" data-ca="delete">Excluir report</button>':'<span></span>')+'<div class="cal-bar"><button type="button" class="cal-btn" data-ca="close">Cancelar</button><button type="submit" class="cal-btn primary">Salvar</button></div></footer></form></div>';
  document.body.style.overflow='hidden';$('calForm').addEventListener('submit',saveForm);
  bindRecipients(r);
  {
   const form=$('calForm');
   const selections=new Map();
   const preview=()=>{const host=$('calRecurrencePreview'),notice=$('calHolidayAlert');if(!host||!notice)return;
    const start=form.elements.namedItem('publish_due').value,freq=form.elements.namedItem('frequency').value,recurrent=form.elements.namedItem('recurring').checked;
    const h=start&&holiday(start);notice.hidden=!h||recurrent;notice.textContent=h?'Feriado: '+h+'. Altere a data do report para um dia útil, se necessário.':'';
    if(!recurrent||!start||!['Semanal','Mensal'].includes(freq)){host.innerHTML='';return;}
    const mode=$('calRepeatMode').value,endMonth=date(advance(next,1)+'-01'),windowEnd=iso(offset(endMonth,-1));
    const until=form.elements.namedItem('repeat_until').value,end=until&&until<windowEnd?until:windowEnd;
    const days=[...form.querySelectorAll('[name="repeat_weekdays"]:checked')].map(x=>Number(x.value));
    const dates=calendarPlan(start,end,freq,days),conflicts=dates.filter(d=>holiday(d)||[0,6].includes(date(d).getDay()));
    if(mode==='padrao'&&!conflicts.length){host.innerHTML='<p style="font-size:12px">Nenhum conflito com feriados ou fins de semana no período visível. Série padrão automática.</p>';return;}
    host.innerHTML='<div style="margin-top:10px;border-top:1px solid #CDD6D3;padding-top:10px"><strong>Prévia das ocorrências</strong><small style="display:block;margin:5px 0">'+(mode==='manual'?'Edite ou cancele cada data.':'Escolha como tratar cada feriado ou fim de semana. Se houver ajustes, será gravada uma programação individual até '+fmt(windowEnd)+', sem série permanente além desse período.')+'</small>'+
     dates.map(d=>{const conflict=conflicts.includes(d),prior=selections.get(d)||{},choice=prior.choice||(conflict?'escolher':'manter'),chosen=prior.date||d;return '<div style="padding:7px 0;border-bottom:1px solid #CCD6D3"><strong>'+fmt(d)+'</strong>'+(conflict?' <small style="color:#B45309">'+esc(holiday(d)||'Fim de semana')+'</small>':'')+((mode==='manual'||conflict)?'<select data-cal-plan="'+d+'" aria-label="Ação para '+fmt(d)+'">'+[['escolher','Escolha a ação'],['manter','Manter data'],['anterior','Dia útil anterior'],['posterior','Próximo dia útil'],['cancelar','Cancelar ocorrência'],...(mode==='manual'?[['personalizar','Escolher outra data']]:[])].map(([v,l])=>'<option value="'+v+'"'+(choice===v?' selected':'')+'>'+l+'</option>').join('')+'</select><input type="date" data-cal-plan-date="'+d+'" value="'+esc(chosen)+'" '+(choice==='personalizar'?'':'hidden')+' aria-label="Nova data para '+fmt(d)+'">':'<small> · Data padrão</small>')+'</div>';}).join('')+'</div>';
   };
   const syncRepeat=()=>{
    const freq=form.elements.namedItem('frequency').value;
    const recurrent=form.elements.namedItem('recurring').checked;
    $('calRecurrenceOptions').hidden=!recurrent;
    $('calRecurrenceOptions').querySelector('.cal-repeat-days').hidden=freq!=='Semanal';
    if($('calDailyExtra'))$('calDailyExtra').hidden=true;
    if(recurrent&&freq==='Semanal'&&!form.querySelector('[name="repeat_weekdays"]:checked')){
     const day=form.elements.namedItem('publish_due').value;
     if(day)form.querySelector('[name="repeat_weekdays"][value="'+isoDay(date(day))+'"]').checked=true;
    }
    preview();
   };
   form.addEventListener('change',e=>{if(e.target.id==='calRepeatMode'||e.target.name==='repeat_weekdays'||e.target.name==='repeat_until')preview();if(e.target.dataset.calPlan){const d=e.target.dataset.calPlan;selections.set(d,{...(selections.get(d)||{}),choice:e.target.value});preview();}if(e.target.dataset.calPlanDate){const d=e.target.dataset.calPlanDate;selections.set(d,{choice:'personalizar',date:e.target.value});}});
   form.elements.namedItem('frequency').addEventListener('change',syncRepeat);
   form.elements.namedItem('recurring').addEventListener('change',syncRepeat);
   form.elements.namedItem('publish_due').addEventListener('change',()=>{
    const due=form.elements.namedItem('publish_due').value;
    if(due&&allowed(due.slice(0,7)))form.elements.namedItem('report_month').value=due.slice(0,7);
    syncRepeat();
   });
   syncRepeat();
  }
 }

 function bindRecipients(r){
  const form=$('calForm'),list=form.querySelector('.cal-assignees-list'),search=$('calRecipientSearch'),extra=$('calExtraEmail');
  const normalize=v=>String(v||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
  const add=email=>{
   email=String(email).toLowerCase().trim();if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)){note('Informe um e-mail válido.',true);return false;}
   const existing=[...list.querySelectorAll('[name="participant_emails"]')].find(el=>el.value===email);
   if(existing){existing.checked=true;return true;}
   const label=document.createElement('label');label.className='cal-assignee-option';label.innerHTML='<input type="checkbox" name="participant_emails" checked value="'+esc(email)+'"><span><strong>'+esc(email)+'</strong><small>E-mail avulso · contato da Agenda</small></span>';list.querySelector('.cal-empty-assignees')?.remove();list.append(label);return true;
  };
  const filter=()=>{const q=normalize(search.value);for(const el of list.querySelectorAll('.cal-assignee-option'))el.style.display=!q||normalize(el.textContent).includes(q)?'':'none';};
  for(const email of r.participant_emails||[])if(!registeredParticipants.some(p=>p.email===String(email).toLowerCase().trim()))add(email);
  search.addEventListener('input',filter);
  const addNow=()=>{if(add(extra.value)){extra.value='';search.value='';filter();note('');}};
  $('calAddEmail').addEventListener('click',addNow);
  extra.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();addNow();}});
 }
 function peopleDirectory(){
  const list=$('calPeopleList');if(!list)return;
  list.innerHTML='<h4>Contatos do Calendário ('+agendaContacts.length+')</h4>'+
    (agendaContacts.length?agendaContacts.map(c=>
      '<div class="cal-person-line"><div><strong>'+esc(c.nome)+'</strong><small>'+esc(c.email)+' · '+(c.ativo?'Ativo':'Inativo')+(c.cargo?' · '+esc(c.cargo):'')+'</small></div>'+
      '<div class="cal-bar"><button type="button" class="cal-btn" data-cal-edit-person="'+esc(c.id)+'">Editar</button>'+
      '<button type="button" class="cal-btn" data-cal-toggle-person="'+esc(c.id)+'">'+(c.ativo?'Desativar':'Ativar')+'</button></div></div>'
    ).join(''):'<p>Nenhum contato cadastrado.</p>')+
    '<h4>Pré-autorizados ('+preauthorizedParticipants.length+')</h4>'+preauthorizedParticipants.map(p=>'<div class="cal-person-line"><div><strong>'+esc(p.nome)+'</strong><small>'+esc(p.email)+' · Aguardando criação de conta</small></div></div>').join('')+
     '<h4>Usuários com acesso aprovado ('+accountParticipants.length+')</h4>'+
    accountParticipants.map(p=>'<div class="cal-person-line"><div><strong>'+esc(p.nome)+'</strong><small>'+esc(p.email)+' · Acesso à plataforma</small></div></div>').join('');
 }
 function openPeople(person=null){
  if(!admin)return;
  const p=person||{nome:'',email:'',cargo:'',regiao:'',coordenacao:'',telefone:'',observacoes:'',ativo:true};
  state.edit=null;
  $('calModal').innerHTML='<div class="cal-overlay"><form id="calPeopleForm" class="cal-dialog"><header><h3>Cadastro de Pessoas / Contatos</h3>'+
    '<button type="button" class="cal-btn" data-ca="close">Fechar</button></header>'+
    '<p class="cal-people-desc">Cadastre pessoas para receber tarefas e notificações, sem criar usuário ou senha. Apenas o perfil Criador pode manter este cadastro.</p>'+
    '<div class="cal-fields">'+
    field('nome','Nome completo *','text',p.nome,'required maxlength="160"')+
    field('email','E-mail *','email',p.email,'required maxlength="254"')+
    field('cargo','Cargo (opcional)','text',p.cargo,'maxlength="120"')+
    field('regiao','Regional (opcional)','text',p.regiao,'maxlength="120"')+
    field('coordenacao','Coordenação (opcional)','text',p.coordenacao,'maxlength="120"')+
    field('telefone','Telefone (opcional)','tel',p.telefone,'maxlength="40"')+
    field('observacoes','Observações (opcional)','text',p.observacoes,'maxlength="500"')+
    '</div><p id="calPeopleStatus" class="cal-feedback" role="status"></p>'+
    '<footer><button type="button" class="cal-btn" data-ca="close">Fechar</button><button type="submit" class="cal-btn primary">'+(person?'Salvar alterações':'Cadastrar pessoa')+'</button></footer>'+
    '<section id="calPeopleList" class="cal-people-list"></section></form></div>';
  document.body.style.overflow='hidden';peopleDirectory();
  const form=$('calPeopleForm');
  form.addEventListener('submit',async e=>{
    e.preventDefault();const btn=form.querySelector('[type=submit]');btn.disabled=true;
    const v=Object.fromEntries(new FormData(form).entries());
    const data={nome:String(v.nome||'').trim(),email:String(v.email||'').trim().toLowerCase(),
      cargo:String(v.cargo||'').trim(),regiao:String(v.regiao||'').trim(),
      coordenacao:String(v.coordenacao||'').trim(),telefone:String(v.telefone||'').trim(),
      observacoes:String(v.observacoes||'').trim(),atualizado_em:new Date().toISOString()};
    const query=person?db.from('ssc_agenda_contatos').update(data).eq('id',person.id):
      db.from('ssc_agenda_contatos').insert(data);
    const {data:saved,error}=await query.select('id');
    if(error||!saved?.length){
      $('calPeopleStatus').textContent=error?.code==='23505'?'Este endereço já está cadastrado como contato.':error?.message||'Não foi possível confirmar o cadastro.';
      btn.disabled=false;return;
    }
    try{await loadParticipants();openPeople();$('calPeopleStatus').textContent='Cadastro salvo. A pessoa já pode ser selecionada em tarefas.'}
    catch(ex){$('calPeopleStatus').textContent='Cadastro gravado, mas a lista não atualizou: '+ex.message}
  });
  form.addEventListener('click',async e=>{
    const editor=e.target.closest('[data-cal-edit-person]');
    if(editor){const c=agendaContacts.find(x=>x.id===editor.dataset.calEditPerson);if(c)openPeople(c);return}
    const toggle=e.target.closest('[data-cal-toggle-person]');
    if(!toggle)return;
    const c=agendaContacts.find(x=>x.id===toggle.dataset.calTogglePerson);if(!c)return;
    toggle.disabled=true;
    const {error}=await db.from('ssc_agenda_contatos').update({ativo:!c.ativo,atualizado_em:new Date().toISOString()}).eq('id',c.id);
    if(error){$('calPeopleStatus').textContent=error.message;toggle.disabled=false;return}
    try{await loadParticipants();openPeople();$('calPeopleStatus').textContent='Situação do contato atualizada.'}
    catch(ex){$('calPeopleStatus').textContent=ex.message}
  });
 }
 async function saveForm(event){
  event.preventDefault();if(!admin)return;
  const form=event.currentTarget,btn=form.querySelector('[type=submit]'),f=new FormData(form),v=Object.fromEntries(f.entries());
  if(btn.disabled)return;
  const due=v.publish_due||'',m=due.slice(0,7);
  if(!due)return note('Escolha uma data para o evento.',true);
  if(!allowed(m)&&!state.edit)return note('Escolha uma data do mês atual ou do próximo mês.',true);
  if(v.period_start&&v.period_end&&v.period_end<v.period_start)return note('O período final não pode preceder o início.',true);
  const emails=[...new Set(f.getAll('participant_emails').map(x=>String(x).trim().toLowerCase()).filter(Boolean))];
  if(emails.some(x=>!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x)))return note('Confira os e-mails dos participantes.',true);
  const recurring=f.has('recurring'),freq=v.frequency;
  if(recurring&&!['Diário','Semanal','Quinzenal','Mensal'].includes(freq))return note('Escolha periodicidade diária, semanal, quinzenal ou mensal para a recorrência.',true);
  const weekdays=[...new Set(f.getAll('repeat_weekdays').map(Number))].filter(n=>n>=1&&n<=7);
  if(recurring&&freq==='Semanal'&&!weekdays.length)return note('Selecione pelo menos um dia da semana.',true);
  if(recurring&&v.repeat_until&&v.repeat_until<due)return note('O fim da recorrência não pode anteceder o primeiro evento.',true);
  const data={
   report_month:m,name:(v.name||'').trim(),category:v.category,frequency:freq,info_type:v.info_type,
   period_start:v.period_start||null,period_end:v.period_end||null,publish_due:due,
   // Responsável único: nomes das pessoas marcadas (texto antigo mantido se ninguém for marcado).
   info_owner:emails.length?emails.map(e=>registeredParticipants.find(p=>p.email===e)?.nome||e).join(', '):String(state.masters.find(x=>x.id===state.edit)?.info_owner||''),participant_emails:emails,
   recurring,repeat_weekdays:recurring&&freq==='Semanal'?weekdays:[],
   repeat_until:recurring?v.repeat_until||null:null,repeat_every:1,
   done:f.has('done'),atividade_superint:f.has('atividade_superint'),
   notes:(v.notes||'').trim(),updated_at:new Date().toISOString()
  };
  if(!data.name)return note('Informe o nome do evento.',true);
  let plannedRows=null;
  if(!state.edit&&recurring&&['Semanal','Mensal'].includes(freq)){
   const endMonth=date(advance(next,1)+'-01'),windowEnd=iso(offset(endMonth,-1)),end=v.repeat_until&&v.repeat_until<windowEnd?v.repeat_until:windowEnd;
   const dates=calendarPlan(due,end,freq,weekdays),mode=v.repeat_mode||'padrao';
   const actions=new Map([...form.querySelectorAll('[data-cal-plan]')].map(el=>[el.dataset.calPlan,el.value]));
   if(mode==='manual'||actions.size){
    if([...actions.values()].includes('escolher'))return note('Escolha uma ação para cada conflito de data.',true);
    const effective=[];
    for(const d of dates){const act=actions.get(d)||'manter',value=act==='personalizar'?form.querySelector('[data-cal-plan-date="'+d+'"]').value:adjustBusinessDay(d,act,holiday);if(act==='cancelar')continue;if(!value||!allowed(value.slice(0,7)))return note('Todas as novas datas devem estar no mês atual ou no próximo.',true);if(act==='personalizar'&&(holiday(value)||[0,6].includes(date(value).getDay())))return note('A data escolhida manualmente deve ser um dia útil.',true);effective.push(value);}
    if(new Set(effective).size!==effective.length)return note('Duas ocorrências ficaram na mesma data. Escolha datas diferentes ou cancele uma delas.',true);
    if(!effective.length)return note('Todas as ocorrências foram canceladas. Nenhum evento foi criado.',true);
    if(!confirm('Gravar '+effective.length+' ocorrência(s) individual(is) até '+fmt(windowEnd)+'? A programação não continuará automaticamente além das datas listadas.'))return;
    plannedRows=effective.map(d=>({...data,publish_due:d,report_month:d.slice(0,7),recurring:false,repeat_weekdays:[],repeat_until:null,done:false}));
   }
  }
  btn.disabled=true;note('');
  try{
   for(const email of emails.filter(e=>!registeredParticipants.some(p=>p.email===e))){
    if(agendaContacts.some(c=>String(c.email).trim().toLowerCase()===email&&!c.ativo))throw Error('Contato inativo: '+email+'. Reative em Pessoas / Contatos.');
    const {error}=await db.from('ssc_agenda_contatos').insert({nome:email,email,ativo:true});if(error)throw error;
   }
   if(emails.some(e=>!registeredParticipants.some(p=>p.email===e)))await loadParticipants();
   const req=state.edit?db.from('ssc_agenda_reports').update(data).eq('id',state.edit):db.from('ssc_agenda_reports').insert(plannedRows||data);
   const {data:saved,error}=await req.select('id,report_month,name,atividade_superint,done');
   if(error)throw error;
   if(saved?.length!==(plannedRows?.length||1))throw Error('O Supabase não confirmou todas as gravações.');
   state.month=allowed(m)?m:state.month;state.day=allowed(m)?due:state.day;state.week=iso(monday(state.day));
   state.visibility=canSeeSuperint?(data.atividade_superint?'superint':'geral'):'geral';
   state.category='';state.status='';state.search='';
   const ok=await load();
   if(!ok)throw Error('Gravado no Supabase, mas não foi possível atualizar a lista. Recarregue a página.');
   if(!saved.every(x=>state.masters.some(r=>r.id===x.id)))throw Error('O evento foi gravado, mas não retornou na consulta.');
   close();
   const notify=emails.length?' Os responsáveis serão notificados pela automação Outlook quando o computador emissor estiver disponível.':'';
   note((plannedRows?plannedRows.length+' ocorrências individuais salvas no Supabase.':'Evento salvo no Supabase.'+(recurring?' Recorrência padrão configurada.':''))+notify);
  }catch(e){note('Falha ao salvar o evento: '+(e.message||e),true)}
  finally{btn.disabled=false}
 }
 async function del(){if(!admin||!state.edit)return;const r=state.data.find(x=>x.id===state.edit);if(!r||!confirm('Excluir o report "'+r.name+'"?'))return;
   const {error}=await db.from('ssc_agenda_reports').delete().eq('id',r.id);if(error)return note('Erro ao excluir: '+error.message,true);close();await load();}
 async function done(id,checked,day){if(!admin)return;
  const master=state.masters.find(x=>x.id===id);if(!master)return;
  const stamp=new Date().toISOString();
  const payload={done:checked,done_at:checked?stamp:null,updated_at:stamp};
  const request=master.recurring&&day
   ?db.from('ssc_agenda_ocorrencias').upsert({report_id:id,occurrence_date:day,...payload},{onConflict:'report_id,occurrence_date'}).select('report_id,occurrence_date,done,done_at')
   :db.from('ssc_agenda_reports').update(payload).eq('id',id).select('id,done,done_at');
  try{const {data,error}=await request;if(error)throw error;if(data?.length!==1||data[0].done!==checked)throw Error('A gravação não foi confirmada.');if(!await load())throw Error('Gravado, mas a consulta falhou; recarregue a página.');note(checked?'Conclusão registrada.':'Atividade reaberta.');}catch(e){note('Erro ao atualizar: '+e.message,true);}
 }
 async function loadModels(){
   if(!admin)return;
   const registered=new Set(rows().filter(r=>!r.atividade_superint).map(r=>r.name.toLocaleLowerCase('pt-BR').trim()));
   const pending=models.filter(m=>!registered.has(m[0].toLocaleLowerCase('pt-BR').trim()));
   if(!pending.length)return note('Todos os modelos do catálogo já estão cadastrados neste mês.');
   if(!confirm('Adicionar '+pending.length+' modelos a '+monthText(state.month)+'? Os prazos ficarão em branco.'))return;
   const data=pending.map(m=>({report_month:state.month,name:m[0],category:m[1],frequency:m[2],info_type:m[3],info_owner:'',period_start:null,period_end:null,publish_due:null,recurring:false,done:false,atividade_superint:false,notes:''}));
   const {error}=await db.from('ssc_agenda_reports').insert(data);
   if(error)return note('Falha ao carregar modelos: '+error.message,true);
   await load();note(data.length+' modelos adicionados sem duplicação.');
 }
 async function copyNext(){if(!admin||state.month!==current)return;const arr=rows();if(!arr.length)return note('Nenhum report para copiar.');
   if(!confirm('Copiar '+arr.length+' reports para '+monthText(next)+'? Datas e checks serão limpos.'))return;
   const existing=new Set(state.data.filter(r=>r.report_month===next).map(r=>r.name.toLocaleLowerCase('pt-BR').trim()+'|'+Boolean(r.atividade_superint)));
   const data=arr.filter(r=>!r.recurring&&!existing.has(r.name.toLocaleLowerCase('pt-BR').trim()+'|'+Boolean(r.atividade_superint))).map(r=>({report_month:next,name:r.name,category:r.category,frequency:r.frequency,info_type:r.info_type,info_owner:r.info_owner,period_start:null,period_end:null,publish_due:null,recurring:false,done:false,atividade_superint:Boolean(r.atividade_superint),notes:''}));
   if(!data.length)return note('Todos os modelos já existem no próximo mês; nenhuma duplicação realizada.');
   const {error}=await db.from('ssc_agenda_reports').insert(data);if(error)return note('Falha na cópia: '+error.message,true);state.month=next;await load();}
 function mailDiagnostic(btn){
  if(!admin)return;
  note('Envios pelo Outlook corporativo. Consulte Itens Enviados e Caixa de Saída no computador emissor. A plataforma não armazena histórico de mensagens.');
 }
 function print(){document.body.classList.add('cal-print');const end=()=>document.body.classList.remove('cal-print');window.addEventListener('afterprint',end,{once:true});window.print();setTimeout(end,1800)}
 panel.addEventListener('click',e=>{
  const day=e.target.closest('[data-cal-day]');if(day){state.day=day.dataset.calDay;render();return}
  const pm=e.target.closest('[data-cal-pmode]');if(pm){state.peopleMode=pm.dataset.calPmode;render();return}
  const pp=e.target.closest('[data-cal-person]');if(pp){state.person=pp.dataset.calPerson;render();return}
  const qd=e.target.closest('[data-cal-quick]');if(qd&&admin){qd.disabled=true;done(qd.dataset.calQuick,qd.dataset.checked==='true',qd.dataset.date).finally(()=>{qd.disabled=false});return}
  const vis=e.target.closest('[data-cal-visibility]');
  if(vis&&canSeeSuperint){state.visibility=vis.dataset.calVisibility;render();return}
  const btn=e.target.closest('[data-ca]');if(!btn)return;const act=btn.dataset.ca;
  if(act==='prev'||act==='next'){state.month=advance(state.month,act==='prev'?-1:1);state.day=state.month+'-01';state.week=iso(monday(state.day));render();return}
  if(act==='weekprev'||act==='weeknext'||act==='weeknow'){
    const ref=act==='weeknow'?today:iso(offset(date(state.week),act==='weekprev'?-7:7));
    state.week=iso(monday(ref));if(allowed(ref.slice(0,7)))state.month=ref.slice(0,7);render();return;
  }
  if(act==='print'){print();return}
  if(act==='maildiag'){mailDiagnostic(btn);return}
  if(!admin)return;
  if(act==='people')openPeople();
  if(act==='new')open();
  if(act==='newday')open(null,btn.dataset.date||state.day);
  if(act==='edit')open(state.masters.find(r=>r.id===btn.dataset.id));
  if(act==='template')open(null,'',models[Number(btn.dataset.index)]);
  if(act==='close')close();
  if(act==='delete')del();
  if(act==='copy')copyNext();
  if(act==='loadmodels')loadModels();
 });
 panel.addEventListener('change',e=>{
  if(e.target.id==='calMonthPicker'){state.month=e.target.value;state.day=state.month+'-01';state.week=iso(monday(state.day));render()}
  if(e.target.id==='calCategory'){state.category=e.target.value;render()}
  if(e.target.id==='calStatus'){state.status=e.target.value;render()}
  if(e.target.matches('[data-cal-done]')&&admin)done(e.target.dataset.calDone,e.target.checked,e.target.dataset.date);
 });
 panel.addEventListener('input',e=>{if(e.target.id==='calSearch'){state.search=e.target.value;state.peopleSearch=e.target.value;render()}});
 // A primeira página será aberta a partir do menu lateral, após a autenticação.
 render();
}