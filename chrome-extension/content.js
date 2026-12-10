const emailPattern = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const rolePattern = /software engineer|software developer|software development|full.?stack engineer|backend engineer|front.?end engineer|developer/i;
const clean = value => String(value || '').replace(/\s+/g, ' ').trim();
function sourceName() { return location.hostname.includes('foundit') ? 'Foundit' : 'JobStreet'; }
function emailList(text) { return [...new Set(text.match(emailPattern) || [])].join(', '); }
function locationFrom(text) { return /singapore/i.test(text) ? 'Singapore' : ''; }
function companyFrom(text, title) {
  const lines = text.split(/\n+/).map(clean).filter(Boolean);
  const isNoise = line => line.length < 3 || line.length > 120 || /by continuing|privacy policy|cookies?|consent|skip to content|jobstreet|job search|people search|career advice|view all jobs|employer site|responsive hirer|information & communication technology|full.?time|part.?time|salary|posted\s|\$\s?[\d,]|\d+(?:\.\d+)?\s*(day|hour|week)|early applicant|^\d(?:\.\d+)?$/i.test(line);
  const titleIndex = lines.findIndex(line => line.toLowerCase() === clean(title).toLowerCase());
  if (titleIndex >= 0) {
    for (const line of lines.slice(titleIndex + 1, titleIndex + 8)) {
      if (isNoise(line)) continue;
      return line;
    }
  }
  return lines.find(line => line !== clean(title) && !isNoise(line) && !/singapore/i.test(line)) || '';
}
function searchCards() {
  const seen = new Set(), jobs = [];
  const anchors = [...document.querySelectorAll('a[href]')].filter(a => {
    const href = a.href;
    const title = clean(a.innerText);
    return rolePattern.test(title) && title.length < 150 && /\/job\/|job-detail|jobid|job-id/i.test(href);
  });
  for (const a of anchors) {
    const url = new URL(a.href); url.hash = '';
    const href = url.href;
    if (seen.has(href)) continue;
    seen.add(href);
    let box = a;
    for (let i = 0; i < 6 && box.parentElement; i++) {
      const parent = box.parentElement;
      const text = parent.innerText || '';
      if (text.length > 12000) break;
      box = parent;
      if (text.length > 220) break;
    }
    const description = (box.innerText || a.innerText || '').trim().slice(0, 12000);
    const title = clean(a.innerText);
    jobs.push({title, company:companyFrom(description,title), location:locationFrom(description)||'Singapore', source:sourceName(), url:href, email:emailList(description), description});
  }
  return jobs.slice(0, 30);
}
function detailJob() {
  const title = clean(document.querySelector('h1')?.innerText || document.title.replace(/\s*[|–-].*$/, ''));
  const description = (document.body?.innerText || '').trim().slice(0, 20000);
  return {title, company:companyFrom(description,title), location:locationFrom(description)||'Singapore', source:sourceName(), url:location.href, email:emailList(description), email_type:emailList(description)?'listing':'', description};
}
function needsSignIn() {
  const url = location.href.toLowerCase();
  return /\/login|\/signin|\/sign-in|\/auth\//.test(url) || /please sign in to continue|log in to continue/i.test(document.body?.innerText || '');
}
chrome.runtime.onMessage.addListener(message => {
  if (message.action === 'scan_search') {
    let tries = 0;
    const scan = () => {
      if (needsSignIn()) {
        chrome.runtime.sendMessage({kind:'search_results',task_id:message.task_id,source:message.source,needs_sign_in:true,jobs:[]});
        return;
      }
      const jobs = searchCards();
      if (jobs.length || tries++ >= 12) {
        chrome.runtime.sendMessage({kind:'search_results',task_id:message.task_id,source:message.source,jobs});
        return;
      }
      setTimeout(scan, 1000);
    };
    scan();
  } else if (message.action === 'scan_detail') {
    const job = detailJob();
    chrome.runtime.sendMessage({kind:'job_detail',task_id:message.task_id,source:message.source,job});
  }
});
