import { EVENT, publicCatalogue } from './vip-sync.js';
// Paste the Web app configuration from Firebase Console > Project settings > Your apps.
const firebaseConfig = {
  apiKey: "AIzaSyDBZNV_6Zrv85l9vWN9VaFinNsgxHMWYsc",
  authDomain: "qimiaoswap.firebaseapp.com",
  projectId: "qimiaoswap",
  appId: "1:921030901613:web:e6e103183af6f8311e2464",
};

const status = document.getElementById('syncStatus');
const connectButton = document.getElementById('connectGoogle');
const dataApiReady = typeof window.getAppDb === 'function' && typeof window.setAppDb === 'function';
const configured = firebaseConfig.apiKey !== 'YOUR_API_KEY' &&
  firebaseConfig.projectId !== 'YOUR_PROJECT_ID' && firebaseConfig.appId !== 'YOUR_APP_ID';

if (!dataApiReady) {
  status.textContent = '数据模块未加载；请刷新页面后重试。';
} else if (!configured) {
  status.textContent = '尚未配置 Firebase：请编辑 app.js 填入 Firebase 配置。当前数据保存在本机。';
} else {
  try {
    const [appSdk, authSdk, dbSdk] = await Promise.all([
      import('https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js'),
      import('https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js'),
      import('https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js'),
    ]);
    const app = appSdk.initializeApp(firebaseConfig);
    const auth = authSdk.getAuth(app);
    const firestore = dbSdk.getFirestore(app);
    const googleProvider = new authSdk.GoogleAuthProvider();
    // Version 2: atomic, size-bounded snapshot chunks; leave legacy main intact.
    const cacheKey = 'qimiao_swap_v1';
    const markerKey = uid => cacheKey + ':synced:' + uid;
    const encode = data => JSON.stringify({stocks:data.stocks||[], trades:data.trades||[], orders:data.orders||[], folders:data.folders||[]});
    const empty = data => !data.stocks?.length && !data.trades?.length && !data.orders?.length && (data.folders||[]).every(f=>f.id==='big-bang'&&f.name==='Big Bang');
    const hash = async str => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(str))), b=>b.toString(16).padStart(2,'0')).join('');
    const split = str => {
      const parts=[];
      // 180,000 UTF-16 units <= 540,000 UTF-8 bytes, safely below Firestore's limit.
      for(let i=0;i<str.length;){
        let end=Math.min(i+180000,str.length);
        if(end<str.length && /[\uD800-\uDBFF]/.test(str[end-1])) end--;
        parts.push(str.slice(i,end)); i=end;
      }
      return parts;
    };
    let session=null, queue=Promise.resolve(), loading=false;
    const refs = uid => ({
      meta:dbSdk.doc(firestore,'users',uid,'appData','snapshot_v2'),
      legacy:dbSdk.doc(firestore,'users',uid,'appData','main'),
      chunk:i=>dbSdk.doc(firestore,'users',uid,'appData','snapshot_v2_part_'+i)
    });
    const eventRef=dbSdk.doc(firestore,'publicEvents',EVENT);
    const requestsRef=dbSdk.collection(eventRef,'requests');
    const cataloguePayload=data=>({
      items:publicCatalogue(data).map(({id,name,available})=>({id,name,inStock:available>0})),
      updatedAt:dbSdk.serverTimestamp()
    });
    function uiStatus(msg){document.getElementById('vipSyncStatus').textContent=msg;}
    function renderRequests(requests){
      const box=document.getElementById('vipRequests');box.replaceChildren();
      for(const r of requests){
        const row=document.createElement('div');row.className='panel';
        const label=document.createElement('p');label.textContent=r.ig+' · '+r.stockName+' × '+r.qty+' · '+r.status+' · '+r.offer;row.append(label);
        const photo=document.createElement('a');if(/^https:\/\//i.test(r.photo)){photo.href=r.photo;photo.textContent='查看实拍图 / 定稿图';photo.target='_blank';photo.rel='noopener noreferrer';row.append(photo);}
        if(r.status==='Pending') for(const action of ['Confirmed','Declined']){
          const b=document.createElement('button');b.type='button';b.className='btn alt';b.textContent=action==='Confirmed'?'确认并预留':'拒绝';b.onclick=()=>{if(confirm('确定 '+b.textContent+' ?'))decideRequest(r.id,action).catch(e=>uiStatus(e.message));};row.append(b);
        }box.append(row);
      }
      if(!requests.length)box.textContent='暂无 VIP 申请';
    }
    async function refreshRequests(){
      const s=session;
      if(!auth.currentUser||!s?.vip)return;
      const snap=await dbSdk.getDocs(requestsRef);
      if(session!==s)return;
      const requests=snap.docs.map(d=>({...d.data(),id:d.id}));
      renderRequests(requests);
      await renderInvites(s,requests);
    }

    const inviteRef=uid=>dbSdk.collection(firestore,'users',uid,'appData','vip_invites','entries');
    const invitePanel=document.createElement('section');
    invitePanel.className='panel';
    invitePanel.innerHTML=`<h3>互换邀请码名单</h3>
      <p>每人一个 VIP 编号、专属链接和随机 4 位 PIN。名单会保存在此处。PIN 只在创建后显示，请把链接和 PIN 私下发给对应的人。</p>
      <form><label>名字 / IG <input name="recipient" required maxlength="80"></label>
      <button class="btn" type="submit">生成邀请码</button></form>
      <button class="btn alt" type="button" data-refresh>刷新邀请码名单</button>
      <p role="status" data-invite-status></p>
      <output aria-live="polite"></output>
      <ul data-invite-list></ul><details><summary data-roster-summary>Big Bang 互换同步名单</summary><ul data-existing-roster></ul></details>`;
    document.getElementById('vipLookupLoad').before(invitePanel);
    const inviteForm=invitePanel.querySelector('form');
    const inviteStatus=invitePanel.querySelector('[data-invite-status]');
    const inviteOutput=invitePanel.querySelector('output');
    const formatInviteCode=code=>code.length===10?code.slice(0,5)+'-'+code.slice(5):code;
    const inviteUrl=(number,secret)=>'https://script.google.com/macros/s/AKfycbxnFBqRI-3_jK4xg42i1gryAvI5cQzu1yrRNd46-RTay2iqZS4Ktqwt67yAnvBFm2Vf7w/exec#invite='+number+'.'+secret;
    const inviteCounter=s=>dbSdk.doc(firestore,'users',s.uid,'appData','vip_invite_counter');
    async function readInviteNumber(tx,s){
      const snap=await tx.get(inviteCounter(s));
      const previous=snap.exists()?snap.data().last:0;
      if(!Number.isInteger(previous)||previous<0||previous>=99999)throw Error('VIP 编号不可用');
      return previous+1;
    }
    function saveInvite(tx,s,uid,invite,sequence){
      const number='VIP-'+String(sequence).padStart(5,'0');
      tx.set(inviteCounter(s),{last:sequence});
      tx.set(dbSdk.doc(inviteRef(s.uid),uid),{...invite,number});
      return number;
    }
    async function renderInvites(s,requests){
      const [snap,linksSnap]=await Promise.all([dbSdk.getDocs(inviteRef(s.uid)),dbSdk.getDoc(linkRef(s.uid))]);
      if(session!==s||auth.currentUser?.uid!==s.uid)return;
      const list=invitePanel.querySelector('[data-invite-list]');
      list.replaceChildren();
      const statusNames={Pending:'待确认',Confirmed:'已确认',Declined:'已拒绝',Collected:'已领取',Cancelled:'已取消'};
      for(const d of snap.docs.sort((a,b)=>a.data().recipient.localeCompare(b.data().recipient))){
        const {recipient,code,number}=d.data();
        const matching=requests.filter(r=>r.vipUid===d.id);
        const row=document.createElement('li');
        row.textContent=recipient+' · '+(number||formatInviteCode(code))+' · '+(matching.map(r=>r.stockName+' '+(statusNames[r.status]||r.status)).join('、')||'尚未申请')+' ';
        const link=document.createElement('button');
        link.type='button';
        link.className='btn alt';
        link.textContent='用于关联旧记录';
        link.onclick=()=>{
          populateLookup();
          document.getElementById('vipLookupUid').value=d.id;
          lookupStatus('请选择 '+recipient+' 的互换记录，再确认关联。');
        };
        row.append(link);
        if(number){
          const copy=document.createElement('button');
          copy.type='button';
          copy.className='btn alt';
          copy.textContent='复制专属链接';
          copy.onclick=async()=>{
            try{await navigator.clipboard.writeText(inviteUrl(number,code));inviteStatus.textContent=number+' 链接已复制';}
            catch{inviteStatus.textContent='复制失败，请再试一次';}
          };
          row.append(copy);
        }
        list.append(row);
      }
      if(snap.empty)list.textContent='暂无邀请码';
      const links=new Set((linksSnap.data()?.links||[]).map(link=>link.tradeId));
      const requestIds=new Set(requests.map(request=>'vip-'+request.id));
      const roster=invitePanel.querySelector('[data-existing-roster]');
      roster.replaceChildren();
      let linkedCount=0;
      const trades=bigBangTrades(window.getAppDb());
      for(const trade of trades){
        const tradeId=String(trade.id);
        const linked=links.has(tradeId)||requestIds.has(tradeId);
        if(linked)linkedCount++;
        const row=document.createElement('li');
        const recipient=String(trade.person||trade.account||'未填写');
        const account=trade.account&&trade.account!==recipient?' · '+trade.account:'';
        row.textContent=recipient+account+' · '+trade.status+' · '+(linked?'已关联':'待关联')+' ';
        if(!linked){
          const issue=document.createElement('button');
          issue.type='button';
          issue.className='btn alt';
          issue.textContent='生成并关联邀请码';
          issue.onclick=()=>{
            if(inviteForm.querySelector('button').disabled)return;
            inviteForm.elements.recipient.value=recipient.slice(0,80);
            inviteForm.dataset.tradeId=tradeId;
            inviteForm.requestSubmit();
          };
          row.append(issue);
        }
        roster.append(row);
      }
      invitePanel.querySelector('[data-roster-summary]').textContent=
        'Big Bang 互换同步名单 · '+trades.length+' 条 · '+linkedCount+' 条已关联';
    }
    invitePanel.querySelector('[data-refresh]').onclick=()=>refreshRequests().catch(e=>inviteStatus.textContent=e.message);
    inviteForm.onsubmit=async e=>{
      e.preventDefault();
      const s=session;
      const recipient=inviteForm.elements.recipient.value.trim();
      const tradeId=inviteForm.dataset.tradeId;
      delete inviteForm.dataset.tradeId;
      if(!recipient)return;
      if(tradeId&&!confirm('为 '+recipient+' 生成邀请码并关联这条互换记录？'))return;
      const submit=inviteForm.querySelector('button');
      submit.disabled=true;
      inviteOutput.textContent='';
      let helperApp;
      try{
        assertSession(s);
        if(!s.vip)throw Error('请先启用 VIP 同步');
        const code=Array.from(crypto.getRandomValues(new Uint8Array(12)),byte=>byte.toString(16).padStart(2,'0')).join('').toUpperCase();
        const randomPin=new Uint16Array(1);
        do{crypto.getRandomValues(randomPin);}while(randomPin[0]>=60000);
        const pin=String(randomPin[0]%10000).padStart(4,'0');
        helperApp=appSdk.initializeApp(firebaseConfig,'exchange-invite');
        const helperAuth=authSdk.initializeAuth(helperApp,{persistence:authSdk.inMemoryPersistence});
        const result=await authSdk.createUserWithEmailAndPassword(helperAuth,code.toLowerCase()+'@qimiao.invalid',code+':'+pin);
        assertSession(s);
        const invite={recipient,code,createdAt:dbSdk.serverTimestamp()};
        let number;
        if(tradeId){
          number=await enqueue(async()=>{
            assertSession(s);
            const raw=encode(window.getAppDb());
            if(await hash(raw)!==localStorage.getItem(markerKey(s.uid)))throw Error('本机有未同步资料，请重新连接');
            return syncLookup(s,raw,{tradeId,uid:result.user.uid,invite});
          });
        }else{
          number=await dbSdk.runTransaction(firestore,async tx=>{
            const sequence=await readInviteNumber(tx,s);
            return saveInvite(tx,s,result.user.uid,invite,sequence);
          });
        }
        inviteOutput.textContent=recipient+' · '+number+' · PIN '+pin;
        const copy=document.createElement('button');
        copy.type='button';
        copy.className='btn alt';
        copy.textContent='复制链接及 PIN';
        copy.onclick=async()=>{
          try{await navigator.clipboard.writeText(number+' · PIN '+pin+'\n'+inviteUrl(number,code));inviteStatus.textContent='已复制邀请资料';}
          catch{inviteStatus.textContent='复制失败，请再试一次';}
        };
        inviteOutput.append(' ',copy);
        inviteStatus.textContent='邀请码已生成';
        inviteForm.reset();
        await refreshRequests();
      }catch(error){inviteStatus.textContent='邀请码操作失败：'+error.message;}
      finally{
        try{if(helperApp)await appSdk.deleteApp(helperApp);}
        finally{submit.disabled=false;}
      }
    };

    function assertSession(s){if(!s||session!==s||loading||auth.currentUser?.uid!==s.uid)throw Error('请重新连接 Google 账号');}
    function enqueue(fn){const task=queue.catch(()=>{}).then(fn);queue=task;return task;}
    function lookupStatus(msg){document.getElementById('vipLookupStatus').textContent=msg;}
    const lookupRef=uid=>dbSdk.doc(eventRef,'lookup',uid);
    const linkRef=uid=>dbSdk.doc(firestore,'users',uid,'appData','vip_lookup_links');
    const validUid=u=>typeof u==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(u);
    function lookupRows(data,ids){
      const folder=data.folders.find(f=>f.id==='big-bang')||data.folders.find(f=>f.name.trim().toLowerCase()==='big bang');
      if(!folder)return [];
      return data.trades.filter(t=>t.folderId===folder.id&&ids.has(String(t.id))).map(t=>({
        id:String(t.id),status:String(t.status||''),date:String(t.date||''),
        give:(Array.isArray(t.giveItems)?t.giveItems:t.stockId?[{stockId:t.stockId,qty:t.qty}]:[]).map(i=>({name:String(data.stocks.find(s=>s.id===i.stockId)?.name||'已删除物料'),qty:Math.max(0,Math.floor(Number(i.qty)||0))})),
        receive:(Array.isArray(t.receiveItems)?t.receiveItems:t.receive?[{name:t.receive,qty:t.receiveQty}]:[]).map(i=>({name:String(i.name||''),qty:Math.max(0,Math.floor(Number(i.qty)||0))}))
      }));
    }
    function bigBangTrades(data){
      const folder=data.folders.find(f=>f.id==='big-bang')||data.folders.find(f=>f.name.trim().toLowerCase()==='big bang');
      return folder?data.trades.filter(t=>t.folderId===folder.id):[];
    }
    function populateLookup(){
      const select=document.getElementById('vipLookupTrade');const previous=select.value;select.replaceChildren();
      const data=window.getAppDb();const folder=data.folders.find(f=>f.id==='big-bang')||data.folders.find(f=>f.name.trim().toLowerCase()==='big bang');
      for(const t of data.trades.filter(t=>t.folderId===folder?.id)){
        const o=document.createElement('option');o.value=String(t.id);o.textContent=String(t.account||t.person||'未填写')+' · '+lookupRows(data,new Set([String(t.id)]))[0].give.map(i=>i.name+' × '+i.qty).join('、')+' · '+t.status;select.append(o);
      }
      if([...select.options].some(o=>o.value===previous))select.value=previous;
    }
    async function syncLookup(s,raw,change=null){
      const data=JSON.parse(raw),digest=await hash(raw);
      return dbSdk.runTransaction(firestore,async tx=>{
        const [meta,linksSnap]=await Promise.all([tx.get(refs(s.uid).meta),tx.get(linkRef(s.uid))]);
        if(!meta.exists()||meta.data().revision!==s.revision||meta.data().hash!==digest||!meta.data().vipSyncEnabled)throw Error('云端资料已更新或未启用 VIP 同步');
        if(!linksSnap.exists()&&!change)return;
        const links=linksSnap.exists()?linksSnap.data().links:[], prior=linksSnap.exists()?linksSnap.data().uids:[];
        if(!Array.isArray(links)||!Array.isArray(prior))throw Error('VIP 关联资料格式异常');
        let next=links.filter(x=>validUid(x.uid)&&typeof x.tradeId==='string');
        if(change){
          if(!bigBangTrades(data).some(t=>String(t.id)===change.tradeId))throw Error('未找到交换记录');
          if(change.invite&&(change.tradeId.startsWith('vip-')||next.some(x=>x.tradeId===change.tradeId)))throw Error('这条记录已经关联账号，请刷新名单');
          next=next.filter(x=>x.tradeId!==change.tradeId);
          if(change.uid)next.push({tradeId:change.tradeId,uid:change.uid});
        }
        const uids=[...new Set([...prior.filter(validUid),...next.map(x=>x.uid)])];
        if(uids.length>300||next.length>2000)throw Error('VIP 关联数量超限');
        const sequence=change?.invite?await readInviteNumber(tx,s):null;
        for(const uid of uids){
          const ids=new Set(next.filter(x=>x.uid===uid).map(x=>x.tradeId));
          tx.set(lookupRef(uid),{records:lookupRows(data,ids),updatedAt:dbSdk.serverTimestamp()});
        }
        if(change)tx.set(linkRef(s.uid),{links:next,uids});
        if(change?.invite)return saveInvite(tx,s,change.uid,change.invite,sequence);
      });
    }
    document.getElementById('vipLookupLoad').onclick=()=>{try{assertSession(session);populateLookup();uiStatus('请选择已核实身份的交换记录');}catch(e){uiStatus(e.message)}};
    for(const [id,revoke] of [['vipLookupLink',false],['vipLookupRevoke',true]])document.getElementById(id).onclick=async()=>{
      const s=session;try{assertSession(s);if(!s.vip)throw Error('请先启用 VIP 同步');
        const tradeId=document.getElementById('vipLookupTrade').value,uid=document.getElementById('vipLookupUid').value.trim();
        if(!tradeId||(!revoke&&!validUid(uid)))throw Error('请选择记录并填写已核实的 Firebase UID');
        if(!confirm(revoke?'确定解除选中记录的 VIP 关联？':'确定此账号属于这位互换对象，并允许对方查看选中记录？'))return;
        await enqueue(async()=>{assertSession(s);const raw=encode(window.getAppDb());if(await hash(raw)!==localStorage.getItem(markerKey(s.uid)))throw Error('本机有未同步资料');await syncLookup(s,raw,{tradeId,uid:revoke?'':uid});});
        lookupStatus(revoke?'已解除 VIP 关联':'VIP 私人记录已关联');
        await refreshRequests();
      }catch(e){lookupStatus('私人查询设置失败：'+e.message)}
    };
    async function publishCatalogue(s,raw,enable=false){
      const digest=await hash(raw);
      await dbSdk.runTransaction(firestore,async tx=>{
        const meta=await tx.get(refs(s.uid).meta);
        if(!meta.exists()||meta.data().revision!==s.revision||meta.data().hash!==digest)throw Error('云端资料已更新，请重新连接');
        if(!enable&&!meta.data().vipSyncEnabled)return;
        const data=JSON.parse(raw);
        const linked=data.trades.filter(t=>String(t.id).startsWith('vip-'));
        const requestDocs=await Promise.all(linked.map(t=>tx.get(dbSdk.doc(requestsRef,t.id.slice(4)))));
        tx.set(eventRef,cataloguePayload(data));
        for(let i=0;i<linked.length;i++){
          const d=requestDocs[i],t=linked[i];
          const next=t.status==='已取消'?'Cancelled':t.status==='已完成'?'Collected':'Confirmed';
          if(d.exists()&&['Confirmed','Cancelled','Collected'].includes(d.data().status)&&d.data().status!==next)
            tx.update(d.ref,{status:next,updatedAt:dbSdk.serverTimestamp()});
        }
        if(enable)tx.update(refs(s.uid).meta,{vipSyncEnabled:true});
      });
      if(enable)s.vip=true;
      try{await syncLookup(s,raw);lookupStatus('私人查询已同步');}catch(e){lookupStatus('私人查询更新失败：'+e.message);}
    }
    async function decideRequest(id,action){
      const s=session;assertSession(s);if(!s.vip)throw Error('请先启用 VIP 同步');
      const root=document.querySelector('main');const nav=document.querySelector('nav');
      root.inert=true;nav.inert=true;connectButton.disabled=true;
      try{
        await enqueue(async()=>{
          assertSession(s);
          const raw=encode(window.getAppDb());
          if(await hash(raw)!==localStorage.getItem(markerKey(s.uid)))throw Error('本机有未同步资料，请重新连接');
          const reqRef=dbSdk.doc(requestsRef,id);
          const reqSnap=await dbSdk.getDoc(reqRef);
          if(!reqSnap.exists()||reqSnap.data().status!=='Pending')throw Error('申请已更改');
          const req=reqSnap.data();
          if(action==='Declined'){
            await dbSdk.runTransaction(firestore,async tx=>{
              const current=await tx.get(reqRef);
              if(!current.exists()||current.data().status!=='Pending')throw Error('申请已更改');
              tx.update(reqRef,{status:'Declined',updatedAt:dbSdk.serverTimestamp()});
            });return;
          }
          const data=JSON.parse(raw);
          const item=publicCatalogue(data).find(x=>x.id===req.stockId);
          if(!item||!Number.isInteger(req.qty)||req.qty<1||item.available<req.qty)throw Error('可交换数量不足');
          if(data.trades.some(t=>t.id==='vip-'+id))throw Error('申请已登记');
          const stock=data.stocks.find(x=>String(x.id)===req.stockId);
          data.trades.push({id:'vip-'+id,folderId:stock.folderId,person:req.ig,account:'@'+req.ig,igLink:'',phone:'',wechat:'',method:'场地互换',giveItems:[{stockId:stock.id,qty:req.qty}],receiveItems:[{name:req.offer,qty:1}],status:'已确认',date:'',note:'VIP website request · '+req.photo});
          await writeSnapshot(s,encode(data),{reqRef,data,uid:req.vipUid});
          window.setAppDb(data);localStorage.setItem(cacheKey,encode(window.getAppDb()));window.render();
        });
        await refreshRequests();uiStatus('申请已更新');
      }finally{root.inert=false;nav.inert=false;connectButton.disabled=false;}
    }
    document.getElementById('vipPublish').onclick=async()=>{
      const s=session;
      try{assertSession(s);
        await enqueue(async()=>{assertSession(s);const raw=encode(window.getAppDb());
          if(await hash(raw)!==localStorage.getItem(markerKey(s.uid)))throw Error('本机有未同步资料，请重新连接');
          await publishCatalogue(s,raw,true);
        });uiStatus('VIP 库存已发布');await refreshRequests();
      }catch(e){uiStatus(e.message);}
    };
    document.getElementById('vipRefresh').onclick=()=>refreshRequests().catch(e=>uiStatus(e.message));
    async function readRemote(uid){
      const r=refs(uid);
      return dbSdk.runTransaction(firestore,async tx=>{
        const meta=await tx.get(r.meta);
        if(meta.exists()){
          const m=meta.data();
          if(!Number.isInteger(m.count)||m.count<1||m.count>100||typeof m.revision!=='string')throw Error('无效的云端分块索引');
          const docs=await Promise.all(Array.from({length:m.count},(_,i)=>tx.get(r.chunk(i))));
          if(docs.some(d=>!d.exists()||d.data().revision!==m.revision||typeof d.data().text!=='string'))throw Error('云端分块不完整');
          const raw=docs.map(d=>d.data().text).join('');
          if(await hash(raw)!==m.hash)throw Error('云端数据校验失败');
          const data=JSON.parse(raw);
          if(!Array.isArray(data.stocks)||!Array.isArray(data.trades))throw Error('云端数据格式不正确');
          return {data,revision:m.revision,vip:m.vipSyncEnabled===true};
        }
        const legacy=await tx.get(r.legacy);
        const data=legacy.exists()?legacy.data():null;
        if(data&&(!Array.isArray(data.stocks)||!Array.isArray(data.trades)))throw Error('旧版云端数据格式不正确');
        return {data,revision:null};
      });
    }
    async function writeSnapshot(s,raw,approval=null){
      const parts=split(raw);
      if(parts.length>100)throw Error('云端分块数量超限');
      const digest=await hash(raw);
      const revision=crypto.randomUUID();
      const r=refs(s.uid);
      const enabled=await dbSdk.runTransaction(firestore,async tx=>{
        const current=await tx.get(r.meta);
        const old=current.exists()?current.data():null;
        if((old?.revision||null)!==s.revision)throw Error('另一台设备已更新云端，请重新连接并核对资料');
        if(old&&(!Number.isInteger(old.count)||old.count<1||old.count>100))throw Error('云端索引异常');
        if(approval){
          const req=await tx.get(approval.reqRef);
          if(!old?.vipSyncEnabled||!req.exists()||req.data().status!=='Pending'||req.data().vipUid!==approval.uid)throw Error('申请已更改');
          tx.set(eventRef,cataloguePayload(approval.data));
          tx.update(approval.reqRef,{status:'Confirmed',updatedAt:dbSdk.serverTimestamp()});
        }
        for(let i=0;i<parts.length;i++)tx.set(r.chunk(i),{text:parts[i],revision});
        for(let i=parts.length;i<(old?.count||0);i++)tx.delete(r.chunk(i));
        tx.set(r.meta,{revision,count:parts.length,hash:digest,updatedAt:dbSdk.serverTimestamp(),vipSyncEnabled:old?.vipSyncEnabled===true});
        return old?.vipSyncEnabled===true;
      });
      s.vip=enabled;
      s.revision=revision;
      localStorage.setItem(markerKey(s.uid),digest);
    }
    async function saveData(data) {
      if(!session||loading){
        status.textContent='本机缓存已保存；请连接 Google 账号完成同步。';
        return;
      }
      const s=session,raw=encode(data);
      const task=queue.catch(()=>{}).then(async ()=>{
        if(session!==s||auth.currentUser?.uid!==s.uid)throw Error('账号或同步状态已变更');
        status.textContent='正在同步到 Firebase…';
        try{
          await writeSnapshot(s,raw);
          if(s.vip){try{
            await publishCatalogue(s,raw);
            await refreshRequests();
            uiStatus('VIP 库存及互换名单已同步');
          }catch(e){uiStatus('私人资料已保存；VIP 同步失败：'+e.message);}}
          status.textContent='已同步到 Firebase（V2 分块）';
        }catch(error){
          if(session===s)session=null;
          throw error;
        }
      });
      queue=task;
      return task;
    }
    async function loadUserData(user) {
      if(loading)return;
      loading=true;
      session=null;
      try{
        await queue.catch(()=>{});
        const remote=await readRemote(user.uid);
        const local=window.getAppDb();
        const localRaw=encode(local);
        const remoteRaw=remote.data?encode(remote.data):null;
        const localHash=await hash(localRaw);
        const remoteHash=remoteRaw?await hash(remoteRaw):null;
        const marker=localStorage.getItem(markerKey(user.uid));
        let useLocal=!remote.data||localRaw===remoteRaw;
        if(remote.data&&localRaw!==remoteRaw){
          if(marker===localHash||(!marker&&empty(local)))useLocal=false;
          else if(marker===remoteHash)useLocal=true;
          else {
            const localChoice=confirm('本机与云端资料不同。请确认已导出 JSON 备份。按「确定」将本机资料上传为新版云端数据；按「取消」将询问是否使用云端资料。');
            if(localChoice)useLocal=true;
            else if(confirm('确定使用云端资料替换本机？请确保已备份本机资料。'))useLocal=false;
            else throw Error('已取消同步，保留本机资料');
          }
        }
        if(encode(window.getAppDb())!==localRaw)throw Error('同步期间本机资料发生变化，请重新连接');
        const s={uid:user.uid,revision:remote.revision,vip:remote.vip===true};
        if(useLocal){
          if(!remote.revision||localRaw!==remoteRaw)await writeSnapshot(s,localRaw);
          else localStorage.setItem(markerKey(user.uid),localHash);
        }else{
          if(!remote.revision)await writeSnapshot(s,remoteRaw);
          if(encode(window.getAppDb())!==localRaw)throw Error('同步期间本机资料发生变化，请重新连接');
          window.setAppDb(remote.data);
          localStorage.setItem(cacheKey,encode(window.getAppDb()));
          localStorage.setItem(markerKey(user.uid),await hash(encode(window.getAppDb())));
        }
        if(useLocal&&encode(window.getAppDb())!==localRaw)throw Error('同步期间本机资料发生变化，请重新连接');
        session=s;
        window.render();
        if(s.vip){try{await publishCatalogue(s,useLocal?localRaw:remoteRaw);await refreshRequests();}catch(e){uiStatus('VIP 同步失败：'+e.message);}}
      }finally{loading=false;}
    }

    window.firebaseStore = { save: async data => { try { await saveData(data); } catch (error) { console.error('V2 同步错误:', error); status.textContent = 'V2 同步失败：' + (error.code || error.message || '未知错误') + '；本机资料已保留。'; } } };
    window.connectGoogle = async function () {
      connectButton.disabled = true;
      status.textContent = '正在连接 Google 账号…';
      try {
        let user;
        if(auth.currentUser && !auth.currentUser.isAnonymous){
          user=auth.currentUser;
        } else if (auth.currentUser?.isAnonymous) {
          try {
            const linked = await authSdk.linkWithPopup(auth.currentUser, googleProvider);
            user = linked.user;
          } catch (error) {
            // If this Google account is already linked on another device, sign into it there.
            if (!['auth/credential-already-in-use', 'auth/email-already-in-use', 'auth/provider-already-linked'].includes(error?.code)) throw error;
            user = (await authSdk.signInWithPopup(auth, googleProvider)).user;
          }
        } else {
          user = (await authSdk.signInWithPopup(auth, googleProvider)).user;
        }
        await loadUserData(user);
        status.textContent = '已同步到 Firebase（V2 分块）；Google 账号已连接。';
      } catch (error) {
        console.error('Google account connection failed:', error);
        status.textContent = error?.code === 'auth/popup-blocked'
          ? '浏览器拦截了 Google 登录弹窗；请允许此网站的弹窗后重试。'
          : `账号连接失败（${error?.code || error?.message || '未知错误'}）。请检查 Firebase Google 登录设置。`;
      } finally {
        connectButton.disabled = false;
      }
    };
    connectButton.disabled = false;

    // Restore a saved session, but do not create anonymous accounts.
    await auth.authStateReady();
    const user = auth.currentUser;
    if (user) {
      await loadUserData(user);
      status.textContent = user.isAnonymous
        ? '已连接 Firebase。登录 Google 账号即可在其他设备使用同一数据。'
        : '已同步到 Firebase（V2 分块）；Google 账号已连接。';
    } else {
      status.textContent = '尚未登录 Google 账号；数据暂存在本机。登录后会同步到 Firebase。';
    }
  } catch (error) {
    console.error('Firebase initialization failed:', error);
    const detail = error?.code || error?.message || '未知错误';
    status.textContent = `Firebase 连接失败（${detail}）；数据仍保存在本机缓存。请检查 Firebase 配置和网络。`;
  }
}
