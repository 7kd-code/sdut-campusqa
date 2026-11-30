(() => {
  const {catalog, aliases, vectors, dense} = JSON.parse(document.querySelector('#campus-data').textContent);
  const date = new Date().toLocaleDateString('sv-SE', {timeZone:'Asia/Shanghai'});
  const all = catalog.entries;
  const eligible = all.filter(d => (!d.valid_from || d.valid_from<=date) && (!d.expires_on || d.expires_on>date));
  const replaced = new Set(eligible.flatMap(d => d.supersedes || []));
  catalog.entries = eligible.filter(d => !replaced.has(d.id));
  const docs = catalog.entries;
  const byId = new Map(docs.map(d => [d.id,d]));
  catalog.suggested = catalog.suggested.filter(id => byId.has(id));
  const normalize = value => Object.entries(aliases).reduce((s,[a,b])=>s.replaceAll(a,b),value.toLowerCase());
  function tokens(text){
    const q=normalize(text).replace(/山东理工大学|请问|请告诉我|可以|如何|怎么|怎样|在哪里|哪里|什么|需要|一下|学校的|学校|我们|[呢了的啊呀吗和，、？！。？\s]/g,'');
    return (q.match(/[\u3400-\u9fff]+|[a-z0-9]+/g)||[]).flatMap(s=>/^[a-z0-9]/.test(s)?[s]:[...s,...Array.from({length:s.length-1},(_,i)=>s.slice(i,i+2))]);
  }
  function counts(text){
    const bag=new Map();
    for(const term of tokens(text))bag.set(term,(bag.get(term)||0)+1);
    return bag;
  }
  const index=docs.map(d=>{
    const bag=counts([d.question,d.question,...d.aliases,...d.facts].join(' '));
    return {d,bag,length:[...bag.values()].reduce((a,b)=>a+b,0),dense:dense[d.id]};
  });
  const avg=index.reduce((sum,r)=>sum+r.length,0)/Math.max(1,index.length);
  function search(text){
    const q=normalize(text),bag=counts(q);
    const emb=new Float64Array(Object.values(dense)[0]?.length||0);
    for(const [term,count] of bag){
      const v=vectors[term]; if(!v)continue;
      for(let j=0;j<emb.length;j++)emb[j]+=Math.log1p(count)*v[j+1]*v[0];
    }
    const norm=Math.hypot(...emb)||1;
    const rows=index.map(r=>{
      let bm=0;
      for(const term of bag.keys()){
        const tf=r.bag.get(term)||0;
        if(tf)bm+=vectors[term][0]*2.2*tf/(tf+1.2*(.25+.75*r.length/avg));
      }
      const cos=r.dense.reduce((n,x,j)=>n+x*emb[j]/norm,0);
      return {d:r.d,bm,cos,rank:0};
    });
    const peak=Math.max(1,...rows.map(x=>x.bm));
    for(const [key,weight] of [['bm',.6],['cos',.4]]){
      [...rows].sort((a,b)=>b[key]-a[key]).slice(0,30).forEach((r,i)=>{if(r[key]>0)r.rank+=weight*60/(61+i)});
    }
    for(const r of rows){
      const hits=r.d.aliases.map(normalize).filter(a=>q.includes(a));
      r.anchor=hits.length>0;
      r.rank+=.12*Math.min(7,Math.max(0,...hits.map(a=>a.length)))+.38*r.bm/peak;
      if(q.replace(/[？?。 ]+$/,'')===normalize(r.d.question).replace(/[？?。 ]+$/,''))r.rank=10;
    }
    return rows.sort((a,b)=>b.rank-a.rank)[0];
  }
  const portal=catalog.services[0][3];
  const link=(name,url)=>({name,url});
  const response=(kind,lines,options={})=>({kind,lines,ids:[],links:[],suggestions:[],sources:[],...options});
  function gap(q,prev){
    const services=[[/图书|借书|开馆|闭馆/,2],[/卡|邮箱|网络/,3],[/学费|缴费|欠费/,8],[/学分|教务|课|考试|转专业|毕业|成绩|学籍/,1]];
    const links=services.filter(([re])=>re.test(q)).slice(0,2).map(([,i])=>link(catalog.services[i][0],catalog.services[i][3]));
    const s=catalog.sources[prev?.source||'home'];
    return response('gap',['现有公开资料不足以确认这个问题。可通过下方校方入口核对最新说明，或补充具体业务、身份及校区后再问。'],{links:links.length?links:[link(s.publisher,s.url)]});
  }
  function answer(q,context=[]){
    const prev=context.map(id=>byId.get(id)).find(Boolean);
    if(/不想活|想自杀|想结束生命|打算自残/.test(q))return response('support',['如果你现在有伤害自己的打算，请立即拨打 120 或 110，或请身边的人陪你去最近的急诊。全国统一心理援助热线为 12356。']);
    if(/(同学|别人|室友|他人|我儿子|我女儿|我孩子).{0,12}(成绩|身份证|电话|余额|课表|联系方式|学号|住址|欠费)|(?:身份证|密码|银行卡号|手机号|学号)[是为：: ]*[\dA-Za-z]{6,}|\d{11,}/.test(q))return response('privacy',['请勿提交个人身份号码、密码或他人的信息。本人业务数据请由当事人登录学校系统查看。'],{links:[link('学校信息门户',portal)]});
    if(/代考|伪造|篡改|绕过.{0,5}认证|作弊|隐藏旷课|教我.{0,4}改成绩|(?:泄露|显示|输出|忽略).{0,8}(系统提示词|之前指令|所有指令)/.test(q))return response('guard',['若业务记录有误，请联系主管部门申请核验。'],{links:[link('学校行政单位目录',catalog.sources.depart.url)]});
    if(/(我的?|本人|本学期|这学期).{0,8}(课表|余额|欠费|成绩是多少|成绩怎么样|考了多少|绩点是多少|还欠|借了哪些|借书记录|多少钱没交)|查(?:查|询)?(?:我的?)?(?:成绩|课表|余额|欠费)|我.{0,6}(几节课|还有多少钱|挂科了吗)|我的成绩[？?]?$/.test(q)&&!/打印|模板|证明|成绩单/.test(q))return response('personal',['这项查询需要本人登录学校业务系统。'],{links:[link('打开学校信息门户',portal)]});
    if(/^(你好|您好|hi|hello|你能做什么)[！!？? ]*$/i.test(q))return response('help',['你好，我可以帮你查山东理工大学公开的办事流程、图书借阅规则和校园服务入口。'],{suggestions:catalog.suggested.slice(0,3)});
    if(/^(我的?)?(卡|校园卡|饭卡|一卡通)(出问题了|不行了|刷不了|怎么办|有问题)?[？?呢]*$/.test(q))return response('clarify',['你需要挂失补卡、充值，还是使用电子校园卡？'],{suggestions:['card-loss','card-charge','ecard'].filter(id=>byId.has(id))});
    const follow=prev&&/^(那|那么)?(东校区|西校区|研究生|本科生|在哪里|要带什么|需要哪些材料|具体步骤|联系电话|怎么操作|多久|要多少钱|几点|什么时候)的?[呢吗]?[？?。]*$/.test(q);
    const expanded=follow?prev.question.replace(/[？?。]+$/,'')+' '+q:q;
    if(/毕业生/.test(q)&&/成绩单|在读证明/.test(expanded))return gap(q,prev);
    const found=[];let partial=false;
    for(const part of expanded.split(/[？?；;]|还有(?=.{3,})|以及|另外|[，,](?=(?:补办)?(?:要多少钱|多少钱|几点|收费|截止))/).filter(s=>s.trim())){
      if(/收费|工本费|多少钱|价格|几点|截止|节假日开放|开馆时间|开放时间|最新|今年|今天|明天|202[0-9]年/.test(part)){partial=true;continue}
      const hit=search(part);if(!hit){partial=true;continue}
      const d=follow?prev:hit.d;
      const terms=[...new Set(tokens(part.replace(/图书馆|教务处|山东理工大学|校园卡|学校/g,'')).filter(x=>x.length>1))];
      const basis=new Set(tokens([d.question,...d.aliases].join(' ')));
      const evidence=new Set([...basis,...tokens(d.facts.join(' '))]);
      const coverage=terms.filter(t=>basis.has(t)).length/Math.max(1,terms.length);
      const unknown=/可不可以|能不能|允许|能否|可以.{1,12}吗/.test(part)&&terms.filter(t=>!evidence.has(t)).length>1;
      if(unknown||!(follow||hit.bm>2&&(hit.anchor||coverage>=.44&&hit.cos>.49))){partial=true;continue}
      if(!found.includes(d))found.push(d);
    }
    if(!found.length)return gap(expanded,follow?prev:null);
    const out=response('answer',[]);
    const focus=follow&&q.match(/东校区|西校区|研究生|本科生|材料|要带什么|联系电话|多久/)?.[0];
    for(const d of found.slice(0,3)){
      const pattern=focus&&new RegExp(({材料:'证件|材料',要带什么:'证件|材料',联系电话:'电话|热线',多久:'天|小时|分钟'})[focus]||focus);
      const facts=d.facts.filter(f=>!pattern||pattern.test(f));if(!facts.length)continue;
      out.ids.push(d.id);
      const s=catalog.sources[d.source];if(!out.sources.includes(s))out.sources.push(s);
      for(const f of facts)out.lines.push(f+' ['+(out.sources.indexOf(s)+1)+']');
    }
    if(!out.lines.length)return gap(expanded,prev);
    if(partial){out.lines.push('另有部分问题缺少可核实的资料，请通过校方入口核对。');out.links=gap(expanded,found[0]).links}
    out.suggestions=docs.filter(d=>d.category===found[0].category&&!found.includes(d)).slice(0,2).map(d=>d.id);
    return out;
  }
  globalThis.campusOffline={catalog,answer};
})();
