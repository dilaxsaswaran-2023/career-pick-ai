const $ = (s) => document.querySelector(s);
let jobs = [];
let profile = {};
let config = {};
let cvs = [];
let editingCvId = '';
let activeJobId = '';
let activitySignature = '';
let activityEntries = [];
let activityBusy = false;
const esc = (value = '') => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const dateLabel = new Intl.DateTimeFormat(undefined, {weekday:'long', month:'long', day:'numeric'});
$('#today').textContent = dateLabel.format(new Date());

async function loadAll(){
  const [j,p,c,cv] = await Promise.all([fetch('/api/jobs').then(r=>r.json()),fetch('/api/profile').then(r=>r.json()),fetch('/api/config').then(r=>r.json()),fetch('/api/cvs').then(r=>r.json())]);
  jobs=j.jobs||[]; profile=p; config=c; cvs=cv.cvs||[]; $('#threadId').value=c.current_thread||'';
  $('#currentCodex').disabled=!c.codex_available;
  $('#newCodex').disabled=!c.codex_available;
  refreshChromeState();
  drawJobs(); populateProfile(); drawCvList(); $('#cvCount').textContent=cvs.length;
}
async function refreshChromeState(){try{const s=await fetch('/api/automation/status').then(r=>r.json());$('#chromeState').textContent=s.extension_online?'Chrome extension connected. Searches use your current signed-in profile.':'Waiting for Chrome extension. Install it once, then searches start automatically.';await renderActivity(s)}catch{}}
async function renderActivity(knownStatus){
  if(activityBusy)return;activityBusy=true;
  try{
    const [a,e]=await Promise.all([knownStatus?Promise.resolve(knownStatus):fetch('/api/automation/status').then(r=>r.json()),fetch('/api/email/status').then(r=>r.json())]);
    const task=a.task||{}, online=!!a.extension_online, state=task.status||'idle', message=task.message||'';
    let stage=-1;
    if(state==='queued')stage=0;
    else if(state==='running')stage=/opening .*job details/i.test(message)?3:/searching foundit/i.test(message)?2:/searching jobstreet/i.test(message)?1:0;
    else if(state==='needs_sign_in')stage=1;
    else if(state==='error')stage=0;
    if(e.status==='queued'||e.status==='running')stage=4;
    if(state==='done'&&e.status!=='queued'&&e.status!=='running')stage=5;
    const finalState=state==='error'||state==='needs_sign_in'?'attention':(e.status==='error'?'attention':(stage>=5?'complete':((state==='queued'||state==='running'||e.status==='queued'||e.status==='running')?'working':'ready')));
    $('#activityState').textContent=finalState==='working'?'In progress':finalState==='complete'?'Complete':finalState==='attention'?'Needs attention':'Ready';
    $('#activityIndicator').dataset.state=finalState;
    let summary='Click Search my Chrome accounts to begin. Progress will appear here.';
    if(e.status==='queued'||e.status==='running')summary=e.message||'Searching public pages for contact emails...';
    else if(state==='queued'||state==='running')summary=message||'Chrome is working on the search.';
    else if(state==='needs_sign_in'||state==='error'||e.status==='error')summary=message||e.message||'Action needed before the search can continue.';
    else if(state==='done'&&e.status==='done')summary=`Search complete. ${e.message}`;
    else if(state==='done')summary=message||'Search finished. Vacancy details are saved locally.';
    else if(online)summary='Chrome is connected and ready. Your saved sign-in will be used when you start a search.';
    $('#activitySummary').textContent=summary;
    const steps=[...document.querySelectorAll('#activitySteps li')];
    for(const li of steps){const i=Number(li.dataset.step), label=li.querySelector('em');let s='waiting';
      if(i===0&&online)s='done';
      if(i>0&&stage>i)s='done';
      if(i===stage&&stage<5)s=finalState==='attention'?'attention':'active';
      if(state==='done'&&i<4)s='done';
      if((state==='error'||state==='needs_sign_in')&&i===stage)s='attention';
      if((e.status==='queued'||e.status==='running')&&i===4)s='active';
      if(e.status==='done'&&i===4)s='done';
      if(e.status==='error'&&i===4)s='attention';
      li.dataset.state=s;label.textContent=s==='done'?'Done':s==='active'?'Working':s==='attention'?'Action needed':'Waiting';
    }
    const signature=[task.id,state,message,e.status,e.message,online].join('|');
    if(signature!==activitySignature){activitySignature=signature;const noteworthy=(state!=='idle'&&message)||(e.status==='queued'||e.status==='running'||e.status==='done'||e.status==='error');if(noteworthy){activityEntries.unshift(`${new Intl.DateTimeFormat(undefined,{hour:'numeric',minute:'2-digit'}).format(new Date())}  ${summary}`);activityEntries=activityEntries.slice(0,5);$('#activityUpdated').textContent='Updated just now';$('#activityLog').innerHTML=activityEntries.map(x=>`<li>${esc(x)}</li>`).join('')}}
  }catch{}finally{activityBusy=false}
}
function drawJobs(){
  const filter=$('#filter').value.trim().toLowerCase();
  const filtered=jobs.filter(j=>`${j.title} ${j.company} ${j.location} ${j.source}`.toLowerCase().includes(filter));
  $('#totalCount').textContent=jobs.length; $('#weekCount').textContent=jobs.filter(j=>j.week===new Date().toISOString().slice(0,4)+'-W'+String(isoWeek(new Date())).padStart(2,'0')).length;
  $('#contactCount').textContent=jobs.filter(j=>j.email).length; $('#navCount').textContent=jobs.length; $('#visibleCount').textContent=`${filtered.length} ${filtered.length===1?'role':'roles'}`;
  if(!filtered.length){$('#jobList').innerHTML=jobs.length?'<div class="empty-state"><h3>No matches</h3><p>Try another title, company, or source.</p></div>':'<div class="empty-state"><div class="empty-icon">⌕</div><h3>Start with a search</h3><p>Open JobStreet and Foundit in Chrome, then use the Job Finder extension to save visible vacancies here.</p></div>';return;}
  const groups=new Map(); for(const j of filtered){const key=j.week||'Older saves';groups.set(key,[...(groups.get(key)||[]),j]);}
  $('#jobList').innerHTML=[...groups].map(([week,rows])=>`<section class="week-group"><div class="week-title">${esc(week)} <span>· ${rows.length} ${rows.length===1?'vacancy':'vacancies'}</span></div>${rows.map(j=>{const count=Number(j.application_count||0);return `<article class="job-row" tabindex="0" aria-label="Open ${esc(j.title)} at ${esc(j.company||'company not listed')}" data-id="${esc(j.id)}"><div><div class="job-title">${esc(j.title)}</div><div class="job-company">${esc(j.company||'Company not listed')}</div></div><div class="job-location">${esc(j.location||'Singapore')}</div><span class="source-chip">${esc(j.source||'Saved')}</span><div class="row-status"><span class="${count?'applied-chip':'contact-no'}">${count?`Applied · ${count}`:(j.email?'Email found':'Not applied')}</span><button type="button" class="apply-row" data-apply="${esc(j.id)}">${count?'Record another':'Mark applied'}</button></div></article>`}).join('')}</section>`).join('');
  document.querySelectorAll('.job-row').forEach(el=>{el.onclick=()=>openJob(el.dataset.id);el.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();openJob(el.dataset.id)}}});
  document.querySelectorAll('.apply-row').forEach(button=>button.onclick=e=>{e.stopPropagation();recordApplication(button.dataset.apply)});
}
function isoWeek(date){const d=new Date(Date.UTC(date.getFullYear(),date.getMonth(),date.getDate()));d.setUTCDate(d.getUTCDate()+4-(d.getUTCDay()||7));const y=new Date(Date.UTC(d.getUTCFullYear(),0,1));return Math.ceil((((d-y)/86400000)+1)/7)}
function populateProfile(){const f=$('#profileForm');for(const key of Object.keys(profile)){if(f.elements[key])f.elements[key].value=profile[key]||''}}
async function openJob(id){
  const j=jobs.find(x=>x.id===id);if(!j)return;
  activeJobId=id;
  const count=Number(j.application_count||0);
  $('#dialogBody').innerHTML=`<div class="detail-source">${esc(j.source)} <span>/</span> ${esc(j.location||'Singapore')}</div><h2 class="detail-title">${esc(j.title)}</h2><div class="detail-company">${esc(j.company||'Company not listed')}</div><div class="detail-actions">${j.url?`<a href="${esc(j.url)}" target="_blank" rel="noopener">Open original listing</a>`:''}${j.email?`<button id="copyEmail">Copy contact email</button>`:''}<button id="applyInDrawer" class="${count?'applied-action':''}">${count?`Applied ${count} time${count===1?'':'s'} · record again`:'Mark as applied'}</button></div>${j.email?`<div class="detail-block contact-block"><h3>Contact email</h3><div class="detail-copy">${esc(j.email)}</div></div>`:''}<div class="detail-block"><h3>Job description</h3><div class="detail-copy job-description">${esc(j.description||'No description was captured. Open the original listing to review details.')}</div></div><section class="tailor-panel"><div class="tailor-heading"><div><span class="drawer-kicker">APPLICATION MATERIALS</span><h3>Prepare for this role</h3></div><span class="codex-mark">C</span></div>${cvs.length?`<label class="cv-select-label" for="jobCvSelect">Use CV</label><select id="jobCvSelect" class="cv-select">${cvs.map(cv=>`<option value="${esc(cv.id)}">${esc(cv.name)}</option>`).join('')}</select>`:`<div class="cv-empty">Add a LaTeX CV to your library first. <button type="button" id="goCvLibrary" class="inline-link">Open CV library</button></div>`}<label class="cv-select-label" for="generationPrompt">Instructions for Codex</label><textarea id="generationPrompt" class="generation-prompt" placeholder="Optional: tell Codex what to emphasize or preserve.">Use a clear, specific tone. Focus on evidence in the CV that matches the job description. Do not add claims not in my CV.</textarea><div class="generate-actions"><button id="makeLetter" class="button dark" ${cvs.length?'':'disabled'}>Create cover letter</button><button id="tailorCv" class="button light" ${cvs.length?'':'disabled'}>Update CV for this job</button></div><div id="generationStatus" class="generation-status" aria-live="polite"></div><div id="generationOutputWrap" class="generation-output-wrap" hidden><div class="output-head"><strong id="outputTitle">Codex result</strong><button id="copyGeneration" class="text-button">Copy</button></div><textarea id="generationOutput" class="generation-output" spellcheck="false"></textarea></div></section>`;
  if(j.email_source){const block=[...document.querySelectorAll('#dialogBody .detail-block')].find(el=>el.querySelector('h3')?.textContent==='Contact email');if(block){const a=document.createElement('a');a.href=j.email_source;a.target='_blank';a.rel='noopener';a.className='email-source';a.textContent=`Source: ${j.email_type||'public contact page'}`;block.append(a)}}
  if(!$('#jobDialog').open)$('#jobDialog').showModal();
  if(j.email)$('#copyEmail').onclick=()=>copy(j.email);
  $('#applyInDrawer').onclick=()=>recordApplication(id,true);
  if($('#goCvLibrary'))$('#goCvLibrary').onclick=()=>{closeDrawer();showView('cvs')};
  if(cvs.length){const select=$('#jobCvSelect');const preferred=localStorage.getItem('selectedCvId');if(cvs.some(cv=>cv.id===preferred))select.value=preferred;select.onchange=()=>localStorage.setItem('selectedCvId',select.value)}
  $('#makeLetter')?.addEventListener('click',()=>runGeneration('letter'));
  $('#tailorCv')?.addEventListener('click',()=>runGeneration('cv'));
  $('#copyGeneration')?.addEventListener('click',()=>copy($('#generationOutput').value));
}
async function recordApplication(id, fromDrawer=false){try{const response=await fetch(`/api/jobs/${encodeURIComponent(id)}/applied`,{method:'POST'});const data=await response.json();if(!response.ok)throw Error(data.error||'Could not update application status.');await loadAll();if(fromDrawer)openJob(id)}catch(error){const status=$('#generationStatus');if(status)status.textContent=error.message}}
async function runGeneration(type){
  const status=$('#generationStatus');const cvId=$('#jobCvSelect')?.value;
  if(!cvId){status.textContent='Choose a CV from your library first.';return}
  const buttons=[$('#makeLetter'),$('#tailorCv')];buttons.forEach(button=>button.disabled=true);status.textContent=type==='letter'?'Codex is writing a cover letter from your CV and this job description…':'Codex is tailoring the complete LaTeX CV to this job…';$('#generationOutputWrap').hidden=true;
  try{
    const started=await fetch('/api/codex/generate',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({type,job_id:activeJobId,cv_id:cvId,prompt:$('#generationPrompt').value})}).then(r=>r.json());if(started.error)throw Error(started.error);
    const poll=setInterval(async()=>{try{const state=await fetch(`/api/codex/generation/${started.run_id}`).then(r=>r.json());status.textContent=state.message||'Codex is working…';if(state.status==='done'||state.status==='error'){clearInterval(poll);buttons.forEach(button=>button.disabled=false);if(state.status==='error')return;$('#generationOutput').value=state.content||'';$('#outputTitle').textContent=type==='letter'?'Cover letter draft':'Tailored LaTeX CV';$('#generationOutputWrap').hidden=false;status.textContent=type==='letter'?'Review and edit the letter, then copy it when ready.':'Review the full LaTeX source before copying it.'}}catch(error){clearInterval(poll);buttons.forEach(button=>button.disabled=false);status.textContent=error.message||'Could not read the Codex result.'}},1500);
  }catch(error){buttons.forEach(button=>button.disabled=false);status.textContent=error.message||'Could not start Codex.'}
}
function closeDrawer(){if($('#jobDialog').open)$('#jobDialog').close()}
function showView(view){document.querySelectorAll('.nav-item').forEach(button=>button.classList.toggle('active',button.dataset.view===view));$('#vacancyView').hidden=view!=='vacancies';$('#profileView').hidden=view!=='profile';$('#cvView').hidden=view!=='cvs';$('#crumbLabel').textContent=view==='profile'?'Your profile':view==='cvs'?'CV library':'Vacancies'}
function copy(text){navigator.clipboard.writeText(text).then(()=>{$('#codexStatus').textContent='Copied to clipboard.';setTimeout(()=>$('#codexStatus').textContent='',2200)}).catch(()=>{});}
document.querySelector('.close-dialog').onclick=closeDrawer;$('#jobDialog').onclick=e=>{if(e.target===$('#jobDialog'))closeDrawer()};
$('#filter').oninput=drawJobs;
$('#openSearch').onclick = async () => {
  const status = $('#searchStatus');
  status.textContent = 'Queueing searches for your signed-in Chrome profile...';
  try {
    const res = await fetch('/api/automation/start', {
      method: 'POST', headers: {'Content-Type':'application/json'},
      body: JSON.stringify({role: $('#role').value, location: $('#location').value})
    }).then(r => r.json());
    if (res.error) throw Error(res.error);
    const started = Date.now();
    const timer = setInterval(async () => {
      try {
        const s = await fetch('/api/automation/status').then(r => r.json());
        const t = s.task || {};
        if (!s.extension_online && t.status === 'queued' && Date.now() - started > 45000) {
          status.textContent = 'Chrome extension has not connected. Load the Job Finder extension in Chrome and keep Chrome open, then try again.';
          clearInterval(timer);
          return;
        }
        status.textContent = t.message || 'Waiting for Chrome extension...';
        if (t.id === res.task_id && ['done','error','needs_sign_in'].includes(t.status)) {
          clearInterval(timer);
          await loadAll();
          if (t.status === 'done') {
            status.textContent = t.message + ' Checking public career pages for missing emails...';
            pollEmails();
          } else {
            status.textContent = t.message || 'Sign in to the requested job site in Chrome, then run the search again.';
          }
        }
      } catch (error) {
        clearInterval(timer);
        status.textContent = error.message || 'Could not check the Chrome search.';
      }
    }, 2000);
  } catch (error) {
    status.textContent = error.message || 'Could not start the Chrome search.';
  }
};

async function pollEmails() {
  const timer = setInterval(async () => {
    try {
      const state = await fetch('/api/email/status').then(r => r.json());
      if (state.message) $('#searchStatus').textContent = state.message;
      if (state.status !== 'running' && state.status !== 'queued') {
        clearInterval(timer);
        await loadAll();
      }
    } catch { clearInterval(timer); }
  }, 2500);
}
$('#emailRetry').onclick = async () => {
  const status = $('#searchStatus');
  status.textContent = 'Starting public email lookup...';
  await fetch('/api/email/retry', {method:'POST'});
  pollEmails();
};
$('#codexToggle').onclick=()=>{$('#codexMenu').hidden=!$('#codexMenu').hidden};
$('#newCodex').onclick=async()=>{const status=$('#codexStatus');status.textContent='Starting a new Codex search…';try{const res=await fetch('/api/codex/new',{method:'POST'}).then(r=>r.json());if(res.error)throw Error(res.error);status.textContent='Codex is searching. Results will appear here when it finishes.';const timer=setInterval(async()=>{const state=await fetch(`/api/run/${res.run_id}`).then(r=>r.json());status.textContent=state.message||state.status;if(state.status!=='running'){clearInterval(timer);await loadAll()}},2500)}catch(e){status.textContent=e.message}};
$('#currentCodex').onclick=async()=>{const status=$('#codexStatus');status.textContent='Queuing the request…';try{const res=await fetch('/api/codex/current',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({thread_id:$('#threadId').value})}).then(r=>r.json());status.textContent=res.error||'Search queued. Codex will post structured results back to this local app.'}catch(e){status.textContent='Could not reach Codex CLI.'}};
$('#profileForm').onsubmit=async e=>{e.preventDefault();const data=Object.fromEntries(new FormData(e.currentTarget).entries());await fetch('/api/profile',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});profile=data;$('#profileStatus').textContent='Profile saved on this computer.';setTimeout(()=>$('#profileStatus').textContent='',2500)};
document.querySelectorAll('.nav-item').forEach(btn=>btn.onclick=()=>showView(btn.dataset.view));
function drawCvList(){
  $('#cvCount').textContent=cvs.length;
  if(!cvs.length){$('#cvList').innerHTML='<div class="cv-list-empty">No CVs saved yet.<br>Add one to start tailoring.</div>';return}
  $('#cvList').innerHTML=cvs.map(cv=>`<button type="button" class="cv-list-item ${cv.id===editingCvId?'selected':''}" data-cv="${esc(cv.id)}"><span class="cv-file-icon">T<sub>e</sub>X</span><span><strong>${esc(cv.name)}</strong><small>${String(cv.latex||'').length.toLocaleString()} characters</small></span></button>`).join('');
  document.querySelectorAll('.cv-list-item').forEach(button=>button.onclick=()=>editCv(button.dataset.cv));
}
function editCv(id){const cv=cvs.find(item=>item.id===id);if(!cv)return;editingCvId=id;$('#cvName').value=cv.name||'';$('#cvLatex').value=cv.latex||'';$('#deleteCv').disabled=false;$('#cvStatus').textContent=`Last saved ${cv.updated_at||cv.created_at||''}`;updateLatexCount();drawCvList()}
function resetCvEditor(){editingCvId='';$('#cvName').value='';$('#cvLatex').value='';$('#deleteCv').disabled=true;$('#cvStatus').textContent='New CV. Paste the complete LaTeX source and save.';updateLatexCount();drawCvList();$('#cvName').focus()}
function updateLatexCount(){$('#latexCount').textContent=`${$('#cvLatex').value.length.toLocaleString()} characters`}
$('#newCv').onclick=resetCvEditor;$('#cvLatex').oninput=updateLatexCount;
$('#saveCv').onclick=async()=>{const status=$('#cvStatus');status.textContent='Saving CV…';try{const response=await fetch('/api/cvs/save',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:editingCvId,name:$('#cvName').value,latex:$('#cvLatex').value})});const data=await response.json();if(!response.ok)throw Error(data.error||'Could not save CV.');cvs=data.cvs||[];editingCvId=data.cv.id;drawCvList();editCv(editingCvId);status.textContent='Saved on this computer.'}catch(error){status.textContent=error.message}};
$('#deleteCv').onclick=async()=>{if(!editingCvId)return;const data=await fetch('/api/cvs/delete',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:editingCvId})}).then(r=>r.json());cvs=data.cvs||[];resetCvEditor();$('#cvStatus').textContent='CV deleted from this computer.'};
loadAll().catch(()=>{$('#jobList').innerHTML='<div class="empty-state"><h3>Can’t load saved vacancies</h3><p>Refresh the page or restart the local app.</p></div>'});
let lastEmailState='';setInterval(async()=>{try{const state=await fetch('/api/email/status').then(r=>r.json());if(state.status==='queued'||state.status==='running'){$('#searchStatus').textContent=state.message||'Searching public career pages for missing emails...'}else if(state.status!==lastEmailState&&['done','error'].includes(state.status)){if(state.message)$('#searchStatus').textContent=state.message;await loadAll()}lastEmailState=state.status}catch{}} ,3000);setInterval(()=>renderActivity(),1800);
