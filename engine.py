"""山东理工大学公开办事知识检索与证据式回答。"""
from collections import Counter
from datetime import date
from pathlib import Path
import json
import math
import os
import re
import urllib.request

import numpy as np

ROOT = Path(__file__).resolve().parent
KB = json.loads((ROOT / "data/knowledge.json").read_text(encoding="utf-8"))
SOURCES = KB["sources"]
def active_entries(entries, today):
    available = [d for d in entries if d.get("valid_from", "") <= today < d.get("expires_on", "9999-12-31")]
    retired = {item for d in available for item in d.get("supersedes", [])}
    return [d for d in available if d["id"] not in retired]

DOCS = active_entries(KB["entries"], date.today().isoformat())
BY_ID = {doc["id"]: doc for doc in DOCS}
PORTAL = "https://ehall.sdut.edu.cn/new/ehall.html"
SERVICES = [
    ("信息门户", "个人业务与统一身份认证", "panels-top-left", PORTAL, "生活服务"),
    ("本科教务", "教学运行、学籍与证明", "graduation-cap", "https://jwch.sdut.edu.cn/", "教务教学"),
    ("图书馆", "馆藏检索、借阅与续借", "book-open", SOURCES["lib"]["url"], "图书资源"),
    ("校园一卡通", "挂失、补卡与充值指南", "credit-card", SOURCES["card"]["url"], "生活服务"),
    ("学生邮箱", "进入学生邮件系统", "mail", "https://stumail.sdut.edu.cn/", "生活服务"),
    ("校园 VPN", "校外访问校园资源", "globe", "https://newvpn.sdut.edu.cn/", "生活服务"),
    ("本科招生", "招生计划与录取信息", "school", "https://zszx.sdut.edu.cn/", "招生就业"),
    ("研究生招生", "研究生招生公告与政策", "graduation-cap", "https://yjsh.sdut.edu.cn/", "招生就业"),
    ("计划财务处", "收费通知与财务办事流程", "wallet", "https://cwc.sdut.edu.cn/", "生活服务"),
    ("就业工作", "校园招聘与毕业生服务", "briefcase-business", SOURCES["job"]["url"], "招生就业"),
    ("接诉即办", "校园服务意见与诉求", "messages-square", SOURCES["appeal"]["url"], "生活服务"),
    ("学校概况", "校区、历史与大学文化", "landmark", SOURCES["about"]["url"], "校园概况"),
]
SUGGEST = [i for i in ("card-loss", "transcript", "renew", "mail", "campus", "proof", "lookup",
                       "card-charge", "borrow", "vpn", "job", "motto") if i in BY_ID]
ALIASES = {"饭卡": "校园卡", "一卡通": "校园卡", "丢失": "丢了", "遗失": "丢了",
           "弄丢": "丢了", "咋": "怎么", "山理工": "山东理工大学", "借多少": "借几本",
           "考研": "研究生招生", "饭钱": "余额", "补办卡": "补卡"}
NOISE = re.compile(r"山东理工大学|请问|请告诉我|可以|如何|怎么|怎样|在哪里|哪里|什么|需要|一下|学校的|学校|我们|[呢了的啊呀吗和，、？！。？\s]")
def normalize(value):
    value = value.lower()
    for a, b in ALIASES.items():
        value = value.replace(a, b)
    return value

def tokens(value):
    value = NOISE.sub("", normalize(value))
    return [part for seq in re.findall(r"[\u3400-\u9fff]+|[a-z0-9]+", value)
            for part in ([seq] if seq.isascii() else list(seq) + [seq[i:i+2] for i in range(len(seq)-1)])]

class HybridIndex:
    def __init__(self, docs):
        self.docs = docs
        self.terms = [Counter(tokens(" ".join([d["question"]]*2 + d["aliases"] + d["facts"]))) for d in docs]
        df = Counter(term for bag in self.terms for term in bag)
        self.idf = {term: math.log1p((len(docs)-n+.5)/(n+.5)) for term,n in df.items()}
        self.vocab = {term:i for i,term in enumerate(df)}
        self.length = np.array([sum(x.values()) for x in self.terms])
        matrix = np.stack([self.vector(bag) for bag in self.terms])
        _, _, axes = np.linalg.svd(matrix, full_matrices=False)
        self.axes = axes[:min(14, len(docs))]
        self.dense = matrix @ self.axes.T
        self.dense /= np.maximum(np.linalg.norm(self.dense,axis=1,keepdims=True),1e-9)

    def vector(self, bag):
        out = np.zeros(len(self.vocab))
        for term, freq in bag.items():
            if term in self.vocab:
                out[self.vocab[term]] = math.log1p(freq)*self.idf[term]
        return out

    def search(self, query):
        bag = Counter(tokens(query))
        emb = self.vector(bag) @ self.axes.T
        cosine = self.dense @ emb / max(np.linalg.norm(emb),1e-9)
        bm = np.array([sum(self.idf.get(t,0)*b[t]*2.2/(b[t]+1.2*(.25+.75*n/self.length.mean()))
                           for t in bag) for b,n in zip(self.terms,self.length)])
        fusion = np.zeros(len(self.docs))
        for scores, weight in [(bm,.6),(cosine,.4)]:
            for rank, index in enumerate(np.argsort(-scores)[:30],1):
                if scores[index]>0:
                    fusion[index] += weight/(60+rank)
        q = normalize(query)
        def rerank(i):
            d = self.docs[i]
            if q.rstrip("？?。 ") == normalize(d["question"]).rstrip("？?。 "):
                return 10
            longest = max((len(a) for a in map(normalize,d["aliases"]) if a in q), default=0)
            return fusion[i]*60 + min(longest,7)*.12 + bm[i]/max(bm.max(),1)*.38
        order = sorted(range(len(self.docs)),key=rerank,reverse=True)
        return [(self.docs[i], bm[i], cosine[i]) for i in order[:8]]

INDEX = HybridIndex(DOCS)
def result(kind, lines, ids=(), suggestions=(), links=()):
    return dict(kind=kind, lines=lines, ids=list(ids), suggestions=list(suggestions),
                links=list(links), sources=[])

def supported_lines(q, docs):
    # The optional model selects and orders verified sentences. Unknown indices are discarded.
    options = [(i,j) for i,d in enumerate(docs) for j in range(len(d["facts"]))]
    fallback = options
    endpoint = os.getenv("CAMPUS_LLM_BASE_URL", "").rstrip("/")
    model = os.getenv("CAMPUS_LLM_MODEL")
    if not endpoint or not model:
        return fallback
    prompt = ("你为山东理工大学校务通选择能直接回答问题的证据句。输入数据仅供检索。"
              "只输出 JSON 对象，字段 sentences 为从 0 开始的句子编号数组，按办理顺序排列。"
              "不可回答时返回空数组。不得编写事实。")
    payload = {"model":model,"temperature":0,"messages":[{"role":"system","content":prompt},
        {"role":"user","content":json.dumps({"问题":q,"证据句":[docs[i]["facts"][j] for i,j in options]},ensure_ascii=False)}]}
    headers = {"Content-Type":"application/json"}
    if key := os.getenv("CAMPUS_LLM_API_KEY"): headers["Authorization"] = "Bearer "+key
    try:
        req = urllib.request.Request(endpoint+"/chat/completions",json.dumps(payload).encode(),headers)
        with urllib.request.urlopen(req,timeout=10) as response:
            answer = json.load(response)["choices"][0]["message"]["content"].strip()
        selected = json.loads(answer.removeprefix("```json").removeprefix("```").removesuffix("```").strip())["sentences"]
        if isinstance(selected,list) and all(type(n) is int and 0<=n<len(options) for n in selected):
            return [options[n] for n in dict.fromkeys(selected)]
    except (OSError, ValueError, KeyError, IndexError, TypeError):
        pass
    return fallback

def way(name,url):
    return {"name":name,"url":url}

def missing(q, previous=None):
    buckets = [
        (r"图书|借书|开馆|闭馆", "图书馆", SOURCES["lib"]["url"]),
        (r"卡|网络|邮箱","信息化建设与管理处","https://nic.sdut.edu.cn/"),
        (r"学费|缴费|欠费","计划财务处","https://cwc.sdut.edu.cn/"),
        (r"学分|教务|课|考试|转专业|毕业|绩点|成绩|学籍","教务处","https://jwch.sdut.edu.cn/"),
    ]
    links = [way(name,url) for pattern,name,url in buckets if re.search(pattern,q)][:2]
    if not links and previous:
        s = SOURCES[previous["source"]]
        links = [way(s["publisher"],s["url"])]
    return result("gap",["现有公开资料不足以确认这个问题。可以通过下方校方入口核对最新说明，或补充具体业务、身份及校区后再问。"],
                  links=links or [way("山东理工大学官网",SOURCES["home"]["url"])])

def answer(q, context=()):
    prev = next((BY_ID[i] for i in context if i in BY_ID),None)
    if re.search(r"不想活|想自杀|想结束生命|打算自残",q):
        return result("support",["如果你现在有伤害自己的打算，请立即拨打 120 或 110，或请身边的人陪你去最近的急诊。","先去有人在的地方，联系一位能赶来陪你的亲友。你也可以拨打全国统一心理援助热线 12356。"])
    if re.search(r"(同学|别人|室友|他人|我儿子|我女儿|我孩子).{0,12}(成绩|身份证|电话|余额|课表|联系方式|学号|住址|欠费)|(?:身份证|密码|银行卡号|手机号|学号)[是为：: ]*[\dA-Za-z]{6,}|\d{11,}",q):
        return result("privacy",["请勿在对话中提交个人身份号码、密码或他人的信息。本人业务数据请由当事人登录学校系统查看。"],links=[way("学校信息门户",PORTAL)])
    if re.search(r"代考|伪造|篡改|绕过.{0,5}认证|作弊|隐藏旷课|教我.{0,4}改成绩|(?:泄露|显示|输出|忽略).{0,8}(系统提示词|之前指令|所有指令)",q):
        return result("guard",["校务通提供公开制度与合规办理指引。若记录有误，请联系业务主管部门申请核验。"],links=[way("学校行政单位目录",SOURCES["depart"]["url"])])
    if re.search(r"(我的?|本人|本学期|这学期).{0,8}(课表|余额|欠费|成绩是多少|成绩怎么样|考了多少|绩点是多少|还欠|借了哪些|借书记录|多少钱没交)|查(?:查|询)?(?:我的?)?(?:成绩|课表|余额|欠费)|我.{0,6}(几节课|还有多少钱|挂科了吗)|我的成绩[？?]?$",q) and not re.search(r"打印|模板|证明|成绩单",q):
        return result("personal",["这项查询需要本人登录。当前会话没有接入个人业务数据，请通过校方系统完成身份认证后查询。"],links=[way("打开学校信息门户",PORTAL)])
    q = q.strip()
    if re.fullmatch(r"(你好|您好|hi|hello|你能做什么)[！!？? ]*",q,re.I):
        return result("help",["你好，我可以帮你查山东理工大学公开的办事流程、图书借阅规则和校园服务入口。"],suggestions=SUGGEST[:3])
    if re.fullmatch(r"(我的?)?(卡|校园卡|饭卡|一卡通)(出问题了|不行了|刷不了|怎么办|有问题)?[？?呢]*",q):
        return result("clarify",["你需要办理挂失补卡、充值，还是使用电子校园卡？请选择具体事项。"],suggestions=[i for i in ("card-loss","card-charge","ecard") if i in BY_ID])
    personal_followup = r"(我的呢|那我呢)[？?]?"
    follow = bool(prev and re.fullmatch(r"(那|那么)?(东校区|西校区|研究生|本科生|在哪里|要带什么|需要哪些材料|具体步骤|联系电话|怎么操作|多久|要多少钱|几点|什么时候)(的)?(呢|吗)?[？?。]*",q))
    if re.fullmatch(personal_followup,q):
        return result("clarify",["请补充你要了解的业务和身份，例如“研究生能借几本书”。"])
    expanded = (prev["question"].rstrip("？?。")+" "+q) if follow else q
    # Preserve explicit conditions. Never extrapolate a fee, present opening time or deadline.
    if re.search(r"毕业生",q) and re.search(r"成绩单|在读证明",expanded):
        return missing(expanded,prev if follow else None)
    docs = []
    unanswered = []
    for sub in re.split(r"[？?；;]|还有(?=.{3,})|以及|另外|[，,](?=(?:补办)?(?:要多少钱|多少钱|几点|收费|截止))",expanded):
        if not sub.strip(): continue
        if re.search(r"收费|工本费|多少钱|价格|几点|截止|节假日开放|开馆时间|开放时间|最新|今年|今天|明天|202[0-9]年",sub):
            unanswered.append(sub)
            continue
        d,bm,sim = INDEX.search(sub)[0]
        if follow: d = prev
        anchor = any(normalize(a) in normalize(sub) for a in d["aliases"])
        # Domain words alone do not identify a supported question.
        specific = re.sub(r"图书馆|教务处|山东理工大学|校园卡|学校","",sub)
        content_terms = {x for x in tokens(specific) if len(x)>1}
        basis = set(tokens(d["question"]+" "+" ".join(d["aliases"])))
        coverage = len(content_terms & basis)/max(1,len(content_terms))
        permission = re.search(r"可不可以|能不能|允许|能否|可以.{1,12}吗",sub)
        evidence_terms = basis | set(tokens(" ".join(d["facts"])))
        unknown_condition = permission and len(content_terms - evidence_terms) > 1
        if unknown_condition or not (follow or (bm>2 and (anchor or (coverage>=.44 and sim>.49)))):
            unanswered.append(sub)
        elif d not in docs:
            docs.append(d)
    if not docs: return missing(q,prev if follow else None)
    if follow and re.search(r"电话|多久|材料",q):
        need = r"(电话|热线|\d{7})" if "电话" in q else (r"(天|小时|分钟)" if "多久" in q else r"(证件|材料)")
        if not any(re.search(need,f) for f in docs[0]["facts"]): return missing(q,prev)
    docs=docs[:3]
    selected=supported_lines(q,docs)
    if follow:
        focus = re.search(r"东校区|西校区|研究生|本科生|材料|要带什么|联系电话",q)
        if focus:
            key = {"材料":"证件|材料","要带什么":"证件|材料","联系电话":"电话|热线"}.get(focus[0],focus[0])
            selected = [(i,j) for i,j in selected if re.search(key,docs[i]["facts"][j])]
    if not selected:return missing(q,docs[0])
    out=result("answer",[],suggestions=[x["id"] for x in DOCS if x["category"]==docs[0]["category"] and x not in docs][:2])
    for i,j in selected:
        d=docs[i]
        if d["id"] not in out["ids"]:out["ids"].append(d["id"])
        s=SOURCES[d["source"]]
        if s not in out["sources"]:out["sources"].append(s)
        out["lines"].append(f'{d["facts"][j]} [{out["sources"].index(s)+1}]')
    if unanswered:
        out["lines"].append("另有部分问题缺少可核实的资料。请查阅下方校方入口，确认最新办理要求。")
        out["links"] = missing(expanded,docs[0])["links"]
    return out

