const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;', '"':'&quot;', "'":'&#39;'}[c]));
const icon = (name, cls='') => `<i class="${cls}" data-lucide="${name}" aria-hidden="true"></i>`;
const icons = () => window.lucide?.createIcons({attrs:{'stroke-width':1.7}});
const nav = {home:['智能问答','messages-square'],services:['服务导航','compass'],knowledge:['校园知识库','library-big'],saved:['我的收藏','bookmark'],history:['历史对话','history'],chat:['智能问答','messages-square']};
const cats = {
  '教务教学':['graduation-cap','blue','成绩单、学籍证明'],
  '生活服务':['coffee','gold','校园卡、校园邮箱'],
  '图书资源':['book-open','green','馆藏查询、图书借阅'],
  '校园概况':['landmark','purple','学校简介、校区信息'],
  '招生就业':['briefcase-business','blue','招生与就业信息']
};
function read(key,fallback){try{return JSON.parse(localStorage.getItem('sdut.'+key))??fallback}catch{return fallback}}
let conversations=read('conversations',[]), saved=read('saved',[]), db, entries;
let offset=0, slide=0, filter='全部', query='', lastPage='', draft='', timer;
const pending=new Set();
function newId(){
 if(typeof crypto.randomUUID==='function')return crypto.randomUUID();
 return Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('');
}
function persist(){try{localStorage.setItem('sdut.conversations',JSON.stringify(conversations));localStorage.setItem('sdut.saved',JSON.stringify(saved))}catch{toast('浏览器存储空间不足，本次更改仅保留在当前页面。')}}
function toast(msg){$('#toast').textContent=msg;$('#toast').classList.add('visible');clearTimeout(timer);timer=setTimeout(()=>$('#toast').classList.remove('visible'),2200)}
function route(){let [page,id]=location.hash.slice(1).split('/');return {page:nav[page]?page:'home',id}}
function go(page,id=''){const hash='#'+page+(id?'/'+encodeURIComponent(id):'');if(location.hash===hash)render();else location.hash=hash;closeMenu()}
function closeMenu(){document.body.classList.remove('menu-open');$('#shade').hidden=true}
function link(name,url){return `<a class="action-link" href="${esc(url)}" rel="noopener noreferrer" target="_blank">${esc(name)} ${icon('arrow-up-right')}</a>`}
function chip(id){return `<button class="chip" data-ask="${id}">${esc(entries[id].question)} ${icon('arrow-up-right')}</button>`}
function sidebar(){
 const {page,id}=route();
 $('#nav').innerHTML=Object.entries(nav).slice(0,4).map(([key,[name,ic]])=>`<button data-nav="${key}" class="${page===key||(page==='chat'&&key==='home')?'active':''}">${icon(ic)}${name}</button>`).join('');
 $('#history').innerHTML=conversations.length?conversations.slice(0,6).map(c=>`<button data-thread="${esc(c.id)}" class="hist ${id===c.id?'selected':''}">${icon('message-circle')}<span>${esc(c.title)}</span></button>`).join(''):'<div class="hist-empty">开始提问后，对话会显示在这里</div>';
 $('#current').textContent=nav[page][0];
}
function composer(chat=false){
 return `<form id="ask" class="composer ${chat?'dialogue-composer':''}"><label for="question" class="sr">输入校园事务问题</label><textarea id="question" maxlength="600" rows="2" placeholder="${chat?'继续提问，或补充你的情况…':'想了解什么校园事务？在这里提问…'}">${esc(draft)}</textarea><div class="compose-foot"><span>${icon('layers-3')} 校园知识库 <i class="tiny-dot"></i> 已连接</span><button type="submit" class="send" title="发送问题">发送 ${icon('arrow-up')}</button></div></form>`;
}
function hero(){
 return `<section class="hero slide-${slide}"><div class="hero-photo"></div><div class="hero-text"><div class="hero-label"><i></i> 校园智能助手</div><h1>你好，山理工人<span>。</span></h1><p>从教务办理到校园生活，有问题就问校务通。</p></div><div class="photo-tools"><span>${icon('map-pin')} 山东理工大学</span><button data-action="photo" aria-label="切换校园照片">${icon('images')}</button></div></section>`;
}
function common(){
 const ids=Array.from({length:4},(_,i)=>db.suggested[(i+offset)%db.suggested.length]);
 return `<section><div class="section-head"><h2>常见问题</h2><button data-action="shuffle">${icon('refresh-cw')} 换一组</button></div><div class="common">${ids.map(id=>{const d=entries[id];return `<button data-ask="${id}"><span class="q-icon">${icon('message-circle')}</span><span>${esc(d.question)}</span>${icon('arrow-up-right','tail')}</button>`}).join('')}</div></section>`;
}
function home(){
 return `<div class="welcome">${hero()}${composer()}</div>
 <section><div class="section-head"><h2>校园服务</h2><button data-nav="services">全部服务 ${icon('arrow-right')}</button></div><div class="category-grid">${Object.entries(cats).slice(0,4).map(([k,[ic,t,sub]])=>`<button class="category ${t}" data-category="${k}"><span class="cat-top"><span class="iconbox">${icon(ic)}</span>${icon('arrow-up-right','arrow')}</span><strong>${k}</strong><small>${sub}</small></button>`).join('')}</div></section>
 ${common()}<div class="footnote">${icon('shield-check')} 回答依据学校公开资料，具体办理要求请以校方最新通知为准。</div>`;
}
function header(title,description){return `<div class="page-title"><h1>${esc(title)}</h1><p>${esc(description)}</p></div>`}
function searchBox(place){return `<label class="search">${icon('search')}<input id="search" placeholder="${place}" value="${esc(query)}" aria-label="${place}"></label>`}
function filters(){return `<div class="filters">${['全部',...Object.keys(cats)].map(c=>`<button data-filter="${c}" aria-pressed="${c===filter}" class="${c===filter?'on':''}">${c}</button>`).join('')}</div>`}
function match(category,content){return (filter==='全部'||category===filter)&&content.toLowerCase().includes(query.trim().toLowerCase())}
function empty(ic,title,detail){return `<div class="empty">${icon(ic)}<h3>${title}</h3><p>${detail}</p></div>`}
function directory(page){
 const knowledge=page==='knowledge';
 return header(nav[page][0],knowledge?'按主题查阅校园办事资料，查看每条答复的校方来源。':'选择业务入口，前往学校网站查询或办理。')+searchBox(knowledge?'搜索问题、关键词或发布部门':'搜索校园服务')+filters()+'<div id="results">'+directoryItems(page)+'</div>';
}
function directoryItems(page){
 if(page==='services'){
 const list=db.services.filter(([name,sub,,,cat])=>match(cat,name+sub+cat));
 return list.length?`<div class="service-grid">${list.map(([name,sub,ic,url,cat])=>`<a class="service-card ${cats[cat][1]}" href="${esc(url)}" target="_blank" rel="noopener noreferrer"><span class="iconbox">${icon(ic)}</span><div><strong>${esc(name)}</strong><small>${esc(sub)}</small></div>${icon('arrow-up-right','tail')}</a>`).join('')}</div>`:empty('search-x','未找到匹配服务','试试其他关键词或分类。');
 }
 const list=db.entries.filter(d=>match(d.category,[d.question,...d.aliases,...d.facts,db.sources[d.source].publisher].join(' ')));
 return list.length?`<div class="records">${list.map(d=>`<button class="record" data-detail="${d.id}"><span class="record-icon ${cats[d.category][1]}">${icon(cats[d.category][0])}</span><div><strong>${esc(d.question)}</strong><small>${esc(d.category)} · ${esc(db.sources[d.source].publisher)}</small></div>${icon('chevron-right','tail')}</button>`).join('')}</div>`:empty('search-x','未找到匹配资料','可以更换关键词，或在智能问答中描述你的问题。');
}
function detail(id){
 const d=entries[id],s=db.sources[d.source];
 $('#dialogbody').innerHTML=`<div class="modalbar"><span class="metadata">${icon('book-open')} ${d.category}</span><button data-action="close" aria-label="关闭">${icon('x')}</button></div><h2>${esc(d.question)}</h2>${d.facts.map(f=>'<p>'+esc(f)+'</p>').join('')}<div class="source-detail"><strong>${esc(s.title)}</strong><small>${esc(s.publisher)} · ${s.date?esc(s.date)+' 发布':'网页未标注发布日期'}</small>${link('查看校方原文',s.url)}</div><button class="primary" data-ask="${id}">${icon('message-circle')} 就此提问</button>`;
 icons();$('#dialog').showModal();
}
function sources(a){
 if(!a.sources.length)return '';
 return `<div class="sources"><span>${icon('library-big')} 信息来源</span>${a.sources.map((s,i)=>`<a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer"><b>[${i+1}]</b> ${esc(s.title)} · ${esc(s.publisher)}${s.date?' · '+esc(s.date):''} ${icon('arrow-up-right')}</a>`).join('')}</div>`;
}
function reply(m){
 const a=m.answer, kept=saved.some(s=>s.id===m.id);
 return `<article class="exchange"><div class="user-question">${esc(m.question)}</div><div class="answer-head"><span>${icon('book-open')}</span><strong>校务通</strong></div>${a.lines.map(l=>`<p>${esc(l).replace(/\[(\d+)\]/g,(t,n)=>a.sources[n-1]?`<a class="cite" href="${esc(a.sources[n-1].url)}" target="_blank" rel="noopener noreferrer">[${n}]</a>`:t)}</p>`).join('')}${sources(a)}${a.links.map(l=>link(l.name,l.url)).join('')}<div class="reply-actions"><button data-copy="${m.id}">${icon('copy')} 复制</button><button data-save="${m.id}" aria-pressed="${kept}">${icon('bookmark')} ${kept?'已收藏':'收藏'}</button></div></article>`;
}
function chat(id){
 const c=conversations.find(c=>c.id===id);
 if(!c)return empty('messages-square','对话不存在','可以从侧栏开始一段新对话。');
 const last=c.turns.at(-1);
 return `<div class="chat-title"><h1>${esc(c.title)}</h1><button data-action="new">${icon('square-pen')} 新对话</button></div>${c.turns.map(reply).join('')}${pending.has(id)?'<div class="loading" role="status">正在检索校园资料…</div>':''}${last?.answer.suggestions.length?`<div class="follow">${last.answer.suggestions.map(chip).join('')}</div>`:''}${composer(true)}`;
}
function historyPage(){
 return header('历史对话','当前浏览器保存的校园咨询记录。')+(conversations.length?`<div class="records">${conversations.map(c=>`<div class="history-row"><button class="record" data-thread="${c.id}">${icon('message-square')}<div><strong>${esc(c.title)}</strong><small>${new Date(c.time).toLocaleDateString('zh-CN')} · ${c.turns.length} 轮对话</small></div></button><button data-remove="${c.id}" aria-label="删除此对话">${icon('trash-2')}</button></div>`).join('')}</div>`:empty('history','还没有对话记录','在智能问答中提出第一个校园问题。'));
}
function render(){
 if(!db)return;const {page,id}=route(),key=page+'/'+(id||'');
 if(key!==lastPage){if(!(page==='knowledge'&&route().id)){filter='全部'}query='';window.scrollTo(0,0);lastPage=key}
 if(page==='knowledge'&&id&&cats[decodeURIComponent(id)])filter=decodeURIComponent(id);
 sidebar();
 $('#content').innerHTML= page==='home'?home():page==='chat'?chat(id):['services','knowledge'].includes(page)?directory(page):page==='history'?historyPage():header('我的收藏','保存的问答可随时查看，并可回到校方原文。')+(saved.length?saved.map(reply).join(''):empty('bookmark','暂无收藏','点击回答下方的「收藏」，即可在这里再次查看。'));
 const send=$('.send');if(send&&page==='chat'&&pending.has(id))send.disabled=true;
 icons();
}
function findTurn(id){return conversations.flatMap(c=>c.turns).find(m=>m.id===id)||saved.find(m=>m.id===id)}
function safeQuestion(q){return q.replace(/\d{11,19}[Xx]?/g,'〔号码已隐藏〕').replace(/(密码[是为：: ]*)[^，。\s]+/g,'$1〔已隐藏〕')}
async function ask(q){
 q=q.trim();if(!q){$('#question')?.focus();return}
 if(q.length>600){toast('问题最多 600 字');return}
 let {page,id}=route();let c=page==='chat'?conversations.find(t=>t.id===id):null;
 if(c&&pending.has(c.id))return;
 const fresh=!c;
 if(!c){c={id:newId(),title:safeQuestion(q).slice(0,32),time:Date.now(),turns:[]};conversations.unshift(c)}
 const ctx=c.turns.at(-1)?.answer.ids||[];
 const cid=c.id;pending.add(cid);draft='';if($('#dialog').open)$('#dialog').close();go('chat',cid);render();window.scrollTo(0,document.body.scrollHeight);
 try{
  const answer=globalThis.campusOffline ? globalThis.campusOffline.answer(q,ctx) :
    await loadJSON('/api/ask',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({question:q,context:ctx})});
  c.turns.push({id:newId(),question:safeQuestion(q),answer});
  c.time=Date.now();conversations=conversations.filter(t=>t.id!==cid);conversations.unshift(c);persist();
 }catch{if(fresh){conversations=conversations.filter(t=>t.id!==cid);if(route().id===cid)go('home')}draft=q;toast('未能连接问答服务，请重试。')}
 finally{pending.delete(cid);render();if(route().id===cid){document.querySelector('.exchange:last-of-type')?.scrollIntoView({block:'start',behavior:'smooth'})}}
}
document.addEventListener('submit',e=>{if(e.target.id==='ask'){e.preventDefault();ask($('#question').value)}});
document.addEventListener('keydown',e=>{if(e.target.id==='question'&&e.key==='Enter'&&!e.shiftKey&&!e.isComposing&&e.keyCode!==229){e.preventDefault();if(!$('.send').disabled)ask(e.target.value)}if(e.key==='Escape')closeMenu()});
document.addEventListener('input',e=>{if(e.target.id==='question')draft=e.target.value;if(e.target.id==='search'){query=e.target.value;$('#results').innerHTML=directoryItems(route().page);icons()}});
document.addEventListener('click',async e=>{
 const b=e.target.closest('button');if(!b)return;const d=b.dataset;
 if(d.nav){draft='';go(d.nav);return}
 if(d.thread){draft='';go('chat',d.thread);return}
 if(d.category){go('knowledge',d.category);return}
 if(d.filter){filter=d.filter;if(route().id){history.replaceState(null,'','#knowledge');lastPage='knowledge/'}render();return}
 if(d.detail){detail(d.detail);return}
 if(d.ask){ask(entries[d.ask].question);return}
 if(d.copy){const m=findTurn(d.copy);try{await navigator.clipboard.writeText([m.question,...m.answer.lines,...m.answer.sources.map(s=>s.title+' '+s.url)].join('\n'));toast('已复制回答')}catch{toast('复制失败，请选择文字后复制')}return}
 if(d.save){const m=findTurn(d.save);if(saved.some(s=>s.id===d.save)){saved=saved.filter(s=>s.id!==d.save);toast('已移出收藏')}else{saved.unshift(m);toast('已加入收藏')}persist();render();return}
 if(d.remove){if(pending.has(d.remove)){toast('请等待回答完成');return}if(confirm('删除这段对话？已收藏的回答会保留。')){conversations=conversations.filter(c=>c.id!==d.remove);persist();render()}return}
 if(d.action==='new'){draft='';go('home');requestAnimationFrame(()=>$('#question')?.focus())}
 if(d.action==='photo'){slide=1-slide;$('.hero').outerHTML=hero();icons()}
 if(d.action==='shuffle'){offset=(offset+4)%db.suggested.length;b.closest('section').outerHTML=common();icons()}
 if(d.action==='close')$('#dialog').close();
 if(b.id==='menubtn'){document.body.classList.add('menu-open');$('#shade').hidden=false}
 if(b.id==='shade')closeMenu();
});
$('#dialog').addEventListener('click',e=>{if(e.target===$('#dialog'))$('#dialog').close()});
window.addEventListener('hashchange',render);
$('#today').textContent=new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',month:'long',day:'numeric',weekday:'long'}).format(new Date());
async function loadJSON(url,options){const res=await fetch(url,options);if(!res.ok)throw Error();return res.json()}
try{db=globalThis.campusOffline?.catalog??await loadJSON('/api/catalog');entries=Object.fromEntries(db.entries.map(e=>[e.id,e]));render()}catch{$('#content').innerHTML='<h1>校园知识库暂时无法加载</h1><p>请确认应用已完整加载，再刷新页面。</p>'}

