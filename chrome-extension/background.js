const API = 'http://127.0.0.1:8765';
const waiters = new Map();
const keyFor = (kind, taskId, source) => `${kind}:${taskId}:${source}`;

chrome.runtime.onInstalled.addListener(() => {
  chrome.alarms.create('job-finder-poll', {periodInMinutes: 0.5});
  pollQueue();
});
chrome.runtime.onStartup.addListener(() => {
  chrome.alarms.create('job-finder-poll', {periodInMinutes: 0.5});
  pollQueue();
});
chrome.alarms.onAlarm.addListener(alarm => { if (alarm.name === 'job-finder-poll') pollQueue(); });

chrome.runtime.onMessage.addListener((message) => {
  if (!message?.task_id || !message?.source) return;
  const kind = message.kind;
  const resolve = waiters.get(keyFor(kind, message.task_id, message.source));
  if (resolve) { waiters.delete(keyFor(kind, message.task_id, message.source)); resolve(message); }
});

async function post(path, body) {
  const response = await fetch(`${API}${path}`, {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(body)});
  if (!response.ok) throw new Error(`Local app returned ${response.status}`);
  return response.json();
}
async function report(taskId, status, message, progress) {
  try { await post('/api/automation/progress', {task_id:taskId,status,message,progress}); } catch {}
}
function captureWait(kind, taskId, source, timeout = 35000) {
  const key = keyFor(kind, taskId, source);
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { waiters.delete(key); reject(new Error(`${source} did not return listing details in time.`)); }, timeout);
    waiters.set(key, message => { clearTimeout(timer); resolve(message); });
  });
}
async function loadAndAsk(url, tabOptions, command, kind, taskId, source) {
  const result = captureWait(kind, taskId, source);
  const tab = await chrome.tabs.create({...tabOptions, url});
  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Page load timed out.')), 25000);
      const listener = (id, info) => {
        if (id === tab.id && info.status === 'complete') {
          clearTimeout(timer); chrome.tabs.onUpdated.removeListener(listener); resolve();
        }
      };
      chrome.tabs.onUpdated.addListener(listener);
      if (tab.status === 'complete') { clearTimeout(timer); chrome.tabs.onUpdated.removeListener(listener); resolve(); }
    });
    await new Promise(resolve => setTimeout(resolve, 500));
    await chrome.tabs.sendMessage(tab.id, {...command, task_id:taskId, source});
    return {tab, result:await result};
  } catch (error) {
    waiters.delete(keyFor(kind, taskId, source));
    try { await chrome.tabs.remove(tab.id); } catch {}
    throw error;
  }
}
function searchUrl(source, role, location) {
  if (source === 'JobStreet') {
    const slug = role.trim().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '');
    const place = location.trim().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '');
    return `https://sg.jobstreet.com/${encodeURIComponent(slug)}-jobs/in-${encodeURIComponent(place)}`;
  }
  return `https://www.foundit.sg/srp/results?query=${encodeURIComponent(role)}&locations=${encodeURIComponent(location)}`;
}
async function importJobs(jobs) {
  if (jobs?.length) await post('/api/import', {jobs});
}
async function visitDetails(task, source, cards, startProgress, totalProgress) {
  const urls = [...new Set(cards.map(job => job.url).filter(Boolean))].slice(0, task.limit || 4);
  for (const url of urls) {
    startProgress++;
    await report(task.id, 'running', `Opening ${source} job details (${startProgress}/${totalProgress})...`, startProgress);
    try {
      const {tab, result} = await loadAndAsk(url, {active:false}, {action:'scan_detail'}, 'job_detail', task.id, source);
      if (result.job?.title) await importJobs([result.job]);
      await chrome.tabs.remove(tab.id);
    } catch {}
  }
  return startProgress;
}
async function runTask(task) {
  let signInRequired = [];
  const sources = ['JobStreet','Foundit'];
  const total = sources.length * (Number(task.limit) + 1);
  let progress = 0;
  try {
    for (let index = 0; index < sources.length; index++) {
      const source = sources[index];
      await report(task.id, 'running', `Searching ${source} in your current Chrome session...`, progress);
      let result;
      let tab;
      try {
        const loaded = await loadAndAsk(searchUrl(source, task.role, task.location), {active:index === 0}, {action:'scan_search', role:task.role, location:task.location}, 'search_results', task.id, source);
        tab = loaded.tab; result = loaded.result;
      } catch (error) {
        await report(task.id, 'running', `${source}: ${error.message}`, progress);
        continue;
      }
      if (result.needs_sign_in) {
        signInRequired.push(source);
        await report(task.id, 'running', `${source} needs a sign-in in Chrome. Sign in there, then run the search again.`, progress);
        continue;
      }
      const cards = (result.jobs || []).filter(job => job.title && job.url).slice(0, task.limit || 4);
      await importJobs(cards);
      progress++;
      if (!cards.length) {
        await report(task.id, 'running', `${source} opened, but no matching job cards were found.`, progress);
        continue;
      }
      progress = await visitDetails(task, source, cards, progress, total);
      // Keep each source's search result tab open so it can be reviewed in Chrome.
      if (tab) await chrome.tabs.update(tab.id, {active:false});
    }
    const status = signInRequired.length ? 'needs_sign_in' : 'done';
    const message = signInRequired.length
      ? `Search finished. Some results were saved. Sign in to ${signInRequired.join(' and ')} in Chrome and retry to search those account results.`
      : 'Search complete. Vacancy details are saved; public contact email lookup will follow.';
    await report(task.id, status, message, progress);
  } catch (error) {
    await report(task.id, 'error', error.message || 'Chrome search failed.', progress);
  }
}
let active = false;
async function pollQueue() {
  if (active) return;
  try {
    const response = await fetch(`${API}/api/automation/next`, {cache:'no-store'});
    if (!response.ok) return;
    const data = await response.json();
    if (data.task) { active = true; await runTask(data.task); active = false; }
  } catch {}
}
