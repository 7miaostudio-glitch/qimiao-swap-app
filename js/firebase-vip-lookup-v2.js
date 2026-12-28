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
    const ownerUid = document.body.dataset.studioOwnerUid;
    // Version 2: atomic, size-bounded snapshot chunks; leave legacy main intact.
    const cacheKey = 'qimiao_swap_v1';
    const markerKey = uid => cacheKey + ':synced:' + uid;
    const encode = data => JSON.stringify({stocks:data.stocks||[], trades:data.trades||[], orders:data.orders||[], folders:data.folders||[]});
    const empty = data => !data.stocks?.length && !data.trades?.length && !data.orders?.length && (data.folders||[]).every(f=>f.id==='big-bang'&&f.name==='Big Bang');
    const hash = async str => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(str))), b=>b.toString(16).padStart(2,'0')).join('');
    const collections = ['stocks','trades','orders','folders'];
    const baselineKey = uid => markerKey(uid) + ':records';
    async function snapshotRecords(data){
      const result={};
      for(const key of collections){
        const rows=data[key]||[];
        const ids=rows.map(row=>row?.id);
        if(ids.some(id=>typeof id!=='string'||!id)||new Set(ids).size!==ids.length)throw Error('有记录编号缺失或重复，无法自动合并。');
        result[key]=await Promise.all(rows.map(async row=>[row.id,await hash(JSON.stringify(row))]));
      }
      return result;
    }
    const cachedMarkers = new Map();
    let cacheIsFull = false;
    function isLocalQuota(error){
      return error?.name==='QuotaExceededError'||error?.name==='NS_ERROR_DOM_QUOTA_REACHED'||
        (!error?.code && /quota has been exceeded/i.test(error?.message||''));
    }
    async function saveCloudCache(raw){
      try {
        if(window.saveStudioCache)await window.saveStudioCache(raw);
        else localStorage.setItem(cacheKey,raw);
        cacheIsFull=false;
      } catch(error) {
        if(!isLocalQuota(error) && !window.saveStudioCache)throw error;
        cacheIsFull=true;
      }
    }
    function syncedMarker(uid){
      return cachedMarkers.get(uid) ?? localStorage.getItem(markerKey(uid));
    }
    async function rememberSnapshot(uid,raw,digest){
      cachedMarkers.set(uid,digest);
      if(cacheIsFull)return;
      try {
        localStorage.setItem(markerKey(uid),digest);
        const records=await snapshotRecords(JSON.parse(raw));
        localStorage.setItem(baselineKey(uid),JSON.stringify({digest,records}));
      } catch (error) {
        console.warn('Could not save the sync comparison data:',error);
      }
    }
    async function recoverSyncBaseline(uid,marker,local,remote){
      if(!marker)return null;
      try {
        const saved=JSON.parse(localStorage.getItem(baselineKey(uid))||'null');
        if(saved?.digest===marker&&collections.every(key=>Array.isArray(saved.records?.[key])))return saved.records;
      } catch {}
      // Older versions saved only the snapshot digest. Recover it when an unsynced new exchange was appended.
      const remoteIds=new Set(remote.trades.map(row=>row.id));
      const trades=[...local.trades];
      for(let i=0;i<30&&trades.length&&!remoteIds.has(trades.at(-1).id);i++){
        trades.pop();
        const candidate={...local,trades};
        if(await hash(encode(candidate))===marker)return snapshotRecords(candidate);
      }
      return null;
    }
    function reviewSyncConflict(key,id,local,remote){
      return new Promise(resolve=>{
        const dialog=document.createElement('dialog');
        dialog.className='panel';
        dialog.style.cssText='width:min(92vw,680px);max-height:84vh;overflow:auto';
        dialog.setAttribute('aria-label','核对同步冲突');
        const add=(tag,text,parent=dialog)=>{
          const node=document.createElement(tag);
          node.textContent=text;
          parent.append(node);
          return node;
        };
        add('h2','核对同步冲突');
        const types={trades:'互换',stocks:'物料',orders:'订单',folders:'演唱会'};
        add('p',types[key]+' · '+(local?.person||remote?.person||local?.name||remote?.name||id));
        const labels={person:'互换名字',name:'名称',status:'状态',date:'日期',giveItems:'送出物料',receiveItems:'收到物料',handedOut:'我已给出',handedIn:'我已收到',note:'备注',packingPhoto:'打包照片',ownerReceivedPhoto:'Owner 补传照片',qty:'数量'};
        const differences=[...new Set([...Object.keys(local||{}),...Object.keys(remote||{})])]
          .filter(field=>JSON.stringify(local?.[field])!==JSON.stringify(remote?.[field]));
        for(const [title,row] of [['本机版本',local],['云端版本',remote]]){
          const group=add('fieldset','');
          group.className='fieldGroup';
          add('legend',title,group);
          if(!row){add('p','这笔记录已删除',group);continue;}
          for(const field of differences){
            const value=row[field];
            const label=labels[field]||field;
            if(typeof value==='string'&&/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(value)){
              add('p',label,group);
              const image=add('img','',group);
              image.src=value;
              image.alt=label;
              image.style.maxWidth='160px';
            }else{
              const detail=add('p',label+'：'+(value===undefined?'未填写':value===true?'是':value===false?'否':typeof value==='string'?value:JSON.stringify(value)),group);
              detail.style.overflowWrap='anywhere';
            }
          }
        }
        add('p','选定所有冲突记录的版本后，系统才会同步。');
        let result='';
        for(const [label,value] of [['保留本机版本','local'],['保留云端版本','remote'],['暂不处理','']]){
          const button=add('button',label);
          button.className='btn alt';
          button.type='button';
          button.onclick=()=>{result=value;dialog.close();};
        }
        dialog.addEventListener('close',()=>{dialog.remove();resolve(result);},{once:true});
        document.body.append(dialog);
        dialog.showModal();
      });
    }
    async function mergeSyncSnapshots(base,local,remote){
      const localRecords=await snapshotRecords(local);
      const remoteRecords=await snapshotRecords(remote);
      const merged={};
      for(const key of collections){
        const before=new Map(base[key]);
        const here=new Map(localRecords[key]);
        const there=new Map(remoteRecords[key]);
        const localById=new Map((local[key]||[]).map(row=>[row.id,row]));
        const remoteById=new Map((remote[key]||[]).map(row=>[row.id,row]));
        const records=new Map();
        for(const id of new Set([...before.keys(),...here.keys(),...there.keys()])){
          const original=before.get(id),a=here.get(id),b=there.get(id);
          let useLocal=a!==original;
          if(useLocal&&b!==original&&a!==b){
            const result=await reviewSyncConflict(key,id,localById.get(id),remoteById.get(id));
            if(!result)throw Error('仍有冲突待核对，点击「重新同步」可继续。');
            useLocal=result==='local';
          }
          const row=useLocal?localById.get(id):remoteById.get(id);
          if(row)records.set(id,row);
        }
        const shared=new Set([...before.keys()].filter(id=>here.has(id)&&there.has(id)));
        const order=map=>JSON.stringify([...map.keys()].filter(id=>shared.has(id)));
        const localOrder=order(here),remoteOrder=order(there),baseOrder=order(before);
        if(localOrder!==baseOrder&&remoteOrder!==baseOrder&&localOrder!==remoteOrder)throw Error('本机和云端修改了同一组排序，请核对后再同步。');
        const primary=localOrder!==baseOrder?here:there;
        merged[key]=[...new Set([...primary.keys(),...records.keys()])].filter(id=>records.has(id)).map(id=>records.get(id));
      }
      const folders=new Set(merged.folders.map(row=>row.id));
      if([...merged.stocks,...merged.trades,...merged.orders].some(row=>!folders.has(row.folderId))){
        throw Error('演唱会资料与本机修改冲突，请核对后再同步。');
      }
      return merged;
    }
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
    let exchangeOverviewWork=Promise.resolve();
    function scheduleExchangeOverview(s,raw){
      if(!s.vip||auth.currentUser?.uid!==s.uid)return;
      const revision=s.revision;
      exchangeOverviewWork=exchangeOverviewWork.catch(()=>{}).then(async()=>{
        if(auth.currentUser?.uid!==s.uid||s.revision!==revision)return;
        const {refreshAssignedPackingJobs}=await import('./packing-staff.js?v=admin-progress-collapse-1');
        try {
          await refreshAssignedPackingJobs({dbSdk,firestore,sourceRef:refs(s.uid).meta,revision,data:JSON.parse(raw)});
        } catch(error) {
          console.warn('Assigned picking list sync pending:',error);
        }
        const {publishExchangeOverview}=await import('./exchange-overview.js?v=stock-sc-1');
        await publishExchangeOverview({dbSdk,db:firestore,sourceRef:refs(s.uid).meta,revision,hash,raw,stockRows:window.stockBalancesForStaff(JSON.parse(raw))});
      }).catch(error=>console.warn('Staff exchange list sync pending:',error));
    }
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

    const intakeInbox=document.createElement('details');
    intakeInbox.className='panel';
    intakeInbox.innerHTML=`<style>
      .intake-controls{display:flex;flex-wrap:wrap;align-items:end;gap:8px;margin-top:10px}
      .intake-controls label{flex:1 1 140px;margin:0}
      .intake-controls input,.intake-controls select{margin:3px 0 0}
      .intake-help{margin-top:8px}
      [data-intake-message]{margin:8px 0}
      .intake-order{border-bottom:1px solid var(--line,#93827a)}
      .intake-order>summary{cursor:pointer;padding:8px 2px;line-height:1.35}
      .intake-order>summary strong{font-size:1rem;overflow-wrap:anywhere}
      .intake-order>summary small{display:block;margin:2px 0 0 16px;overflow-wrap:anywhere}
      .intake-upload{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,160px),1fr));gap:8px;padding:10px 4px;border-top:1px solid var(--line,#93827a)}
      .intake-field{min-width:0;overflow-wrap:anywhere}
      .intake-field>small{display:block;font-weight:700}
      .intake-field img{display:block;max-width:100%;height:auto;margin-top:6px}
      .intake-order[hidden]{display:none}
    </style><summary style="font-weight:800">网站互换汇总</summary>
      <div class="intake-controls"><label>搜名字、IG 或物料<input type="search" data-intake-search></label>
      <label>申请类型<select data-intake-filter>
        <option value="">全部</option><option value="new">新互换申请</option><option value="existing">旧用户补交物料</option>
      </select></label>
      <button class="btn alt" type="button" data-intake-reload>刷新</button></div>
      <details class="intake-help"><summary>同步说明</summary><p class="note">旧用户补交的物料会自动合并到原互换记录的「我收到的物料」，保留旧物料，更新相同名称的数量。无法核对归属或格式的提交保留手动核对，不修改送出物料、库存或互换状态。照片留在 BIGBANG 网站，不复制到原互换记录，也不会阻碍物料同步。</p></details>
      <p data-intake-message role="status"></p>
      <div data-intake-rows></div>
      <button class="btn alt" type="button" data-intake-more hidden>查看更多</button>`;
    const syncAllPanel=document.createElement('div');
    syncAllPanel.className='panel';
    syncAllPanel.innerHTML=`<button class="btn" type="button" data-intake-sync-all style="display:block;width:100%;margin:14px 0 10px;padding:14px 18px;font-size:18px;font-weight:800;line-height:1.4;border:2px solid currentColor">⟳ 全部同步 / SYNC ALL</button>
      <p class="note">一键检查全部旧用户的网站提交（包括未显示在当前页面的记录），自动同步有效物料；异常记录保留核对。</p>
      <p role="status" data-auto-received style="font-weight:700">自动同步尚未连接。</p>`;
    document.querySelector('#vipCode h2').after(syncAllPanel,intakeInbox);
    const intakeCollection=dbSdk.collection(eventRef,'materialIntake');
    const intakeMessage=intakeInbox.querySelector('[data-intake-message]');
    const intakeList=intakeInbox.querySelector('[data-intake-rows]');
    const intakeMore=intakeInbox.querySelector('[data-intake-more]');
    const intakeFilter=intakeInbox.querySelector('[data-intake-filter]');
    const intakeSearch=intakeInbox.querySelector('[data-intake-search]');
    const intakeDateFormat=new Intl.DateTimeFormat('en-GB',{day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',timeZone:'Asia/Kuala_Lumpur'});
    let intakeCursor=null,intakeLoading=false,intakeDocuments=[];
    window.saveTradeOwnerPhoto = (tradeId, photo, previousPhoto) => enqueue(async()=>{
      const s=session;
      assertSession(s);
      if(auth.currentUser.isAnonymous||auth.currentUser.uid!==ownerUid)throw Error('请连接 Owner 的 Google 账号。');
      if(photo!==null&&!isPackingPhoto(photo))throw Error('照片格式不正确。');
      const raw=encode(window.getAppDb());
      if(await hash(raw)!==syncedMarker(s.uid))throw Error('请先同步 STUDIO，再重试补传。');
      const data=JSON.parse(raw);
      const trade=data.trades.find(row=>String(row.id)===tradeId);
      if(!trade||(trade.ownerReceivedPhoto||'')!==previousPhoto)throw Error('照片或交换记录已变更，请重新打开。');
      if(trade.ownerReceivedPhoto===photo)return;
      if(photo===null)delete trade.ownerReceivedPhoto;
      else trade.ownerReceivedPhoto=photo;
      const next=encode(data);
      assertSession(s);
      if(encode(window.getAppDb())!==raw)throw Error('本机资料已变更，请重试。');
      await writeSnapshot(s,next,null,false);
      assertSession(s);
      if(encode(window.getAppDb())!==raw){
        session=null;
        throw Error('照片已保存到云端，请重新同步以载入。');
      }
      window.setAppDb(data);
      try{await saveCloudCache(next);}catch{uiStatus('已保存到云端，本机缓存空间不足。');}
      await rememberSnapshot(s.uid,next,await hash(next));
      window.render();
    });
    window.deleteTradeIntakePhoto = (tradeId, photo) => enqueue(async()=>{
      const s=session;
      assertSession(s);
      if(auth.currentUser.isAnonymous||auth.currentUser.uid!==ownerUid)throw Error('请连接 Owner 的 Google 账号。');
      if(!bigBangTrades(window.getAppDb()).some(trade=>String(trade.id)===tradeId))throw Error('找不到这笔 BIGBANG 互换。');
      const snapshot=await dbSdk.getDocsFromServer(dbSdk.query(intakeCollection,dbSdk.where('tradeId','==',tradeId)));
      assertSession(s);
      const matching=snapshot.docs.filter(doc=>{
        const data=doc.data();
        return data.kind==='existing'&&data.tradeId===tradeId&&data.photo===photo;
      });
      if(!matching.length)throw Error('照片已变更，请重新载入。');
      await dbSdk.runTransaction(firestore,async tx=>{
        assertSession(s);
        const current=await Promise.all(matching.map(doc=>tx.get(doc.ref)));
        assertSession(s);
        if(current.some(doc=>!doc.exists()||doc.data().tradeId!==tradeId||doc.data().kind!=='existing'||doc.data().photo!==photo)){
          throw Error('照片已变更，请重新载入。');
        }
        for(const doc of current)tx.update(doc.ref,{photo:dbSdk.deleteField()});
      });
    });
    window.readTradeIntakePhotos = tradeId => enqueue(async()=>{
      const s=session;
      assertSession(s);
      if(auth.currentUser.isAnonymous)throw Error('请连接 Owner 的 Google 账号。');
      if(!bigBangTrades(window.getAppDb()).some(trade=>String(trade.id)===tradeId))return [];
      const snapshot=await dbSdk.getDocsFromServer(dbSdk.query(intakeCollection,dbSdk.where('tradeId','==',tradeId)));
      assertSession(s);
      const submissions=snapshot.docs.map(doc=>doc.data())
        .filter(data=>data.kind==='existing'&&/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(data.photo||''))
        .sort((a,b)=>submissionTime(b)-submissionTime(a));
      const photos=new Set();
      return submissions.flatMap(data=>{
        if(photos.has(data.photo))return [];
        photos.add(data.photo);
        const items=parseReceivedSubmission(data);
        return [{photo:data.photo,date:data.createdAt?.toDate?intakeDateFormat.format(data.createdAt.toDate()):'日期未提供',items:items?receivedSummary(items):''}];
      });
    });
    function filterIntakeRows(){
      let visible=0;
      const query=intakeSearch.value.trim().toLowerCase();
      for(const row of intakeList.children){
        const wrongType=intakeFilter.value&&row.dataset.kind!==intakeFilter.value;
        row.hidden=Boolean(wrongType)||!row.dataset.search.includes(query);
        if(!row.hidden)visible++;
      }
      intakeMessage.textContent=visible?'显示 '+visible+' 笔互换'+(intakeMore.hidden?'':'（可查看更多）')
        :intakeMore.hidden?'暂无符合的提交。':'已加载的提交中没有符合的记录，可查看更多。';
    }
    function parseReceivedSubmission(submission){
      if(typeof submission.item!=='string'||!Number.isSafeInteger(submission.qty)||submission.qty<1)return null;
      let pairs;
      try{pairs=submission.item.startsWith('items:')?JSON.parse(submission.item.slice(6)):[[submission.item,submission.qty]];}catch{return null;}
      if(!Array.isArray(pairs)||!pairs.length||pairs.length>100||!pairs.every(p=>Array.isArray(p)&&typeof p[0]==='string'&&p[0].trim()&&p[0].length<=500&&Number.isSafeInteger(p[1])&&p[1]>0))return null;
      if(pairs.reduce((sum,p)=>sum+p[1],0)!==submission.qty)return null;
      return pairs.map(([name,qty])=>({name:name.trim(),qty}));
    }
    function receivedSignature(items){return JSON.stringify(items.map(i=>[String(i.name||'').trim(),Number(i.qty)||0]));}
    function receivedSummary(items){return items.length?items.map(i=>i.name+' × '+i.qty).join('、'):'未填写';}
    function tradeReceived(t){return Array.isArray(t.receiveItems)?t.receiveItems:t.receive?[{name:t.receive,qty:t.receiveQty}]:[];}
    function receivedTotals(items){
      const totals=new Map();
      for(const item of items){
        const name=String(item.name||'').normalize('NFKC').trim().replace(/\s+/g,' ');
        const key=name.toLowerCase(), qty=Number(item.qty);
        if(!key||!Number.isSafeInteger(qty)||qty<1)continue;
        if(!totals.has(key))totals.set(key,{name:item.name.trim(),qty:0});
        totals.get(key).qty+=qty;
      }
      return totals;
    }
    function mergeReceivedItems(existing,submitted){
      const incoming=receivedTotals(submitted), result=[];
      const matched=new Set();
      for(const item of existing){
        const key=String(item.name||'').normalize('NFKC').trim().replace(/\s+/g,' ').toLowerCase();
        if(!incoming.has(key)){result.push(item);continue;}
        if(!matched.has(key))result.push({...item,qty:incoming.get(key).qty});
        matched.add(key);
      }
      for(const [key,item] of incoming)if(!matched.has(key))result.push(item);
      return result;
    }
    function receivedConflict(existing,submitted){
      const prior=receivedTotals(existing);
      for(const [key,item] of receivedTotals(submitted)){
        if(prior.has(key)&&prior.get(key).qty!==item.qty)return '同名物料数量不同，请核对：'+item.name;
      }
      return '';
    }
    function submissionIncluded(existing,submitted){
      return receivedSignature(existing)===receivedSignature(mergeReceivedItems(existing,submitted));
    }
    function canonicalReceivedSignature(items){
      return JSON.stringify(mergeReceivedItems([],items).sort((a,b)=>a.name<b.name?-1:a.name>b.name?1:0).map(i=>[i.name,i.qty]));
    }
    function groupReceivedSubmissions(entries,owner){
      const groups=new Map();
      for(const entry of entries){
        if(!groups.has(entry.timestamp))groups.set(entry.timestamp,[]);
        groups.get(entry.timestamp).push(entry);
      }
      return Array.from(groups,([timestamp,group])=>{
        const valid=group.map(entry=>({entry,items:parseReceivedSubmission(entry.submission)}));
        const reason=!timestamp?'缺少提交时间':!owner?'未关联 VIP 登录账号':valid.some(v=>!isSubmissionOwner(v.entry.submission,owner))?'无法核实提交者与原记录的账号关联':valid.some(v=>!v.items)?'物料名称或数量格式不符':new Set(valid.map(v=>canonicalReceivedSignature(v.items))).size>1?'同一提交时间的物料内容不同':'';
        return {timestamp,group,reason,entry:valid[0].entry,items:valid[0].items};
      }).sort((a,b)=>a.timestamp-b.timestamp);
    }
    let applyingIntake=false;
    async function applyReceivedSubmission(docId,tradeId,shownItems,button){
      if(applyingIntake)return;
      const s=session;
      const root=document.querySelector('main'),nav=document.querySelector('nav');
      applyingIntake=true;button.disabled=true;
      try{
        assertSession(s);
        if(!s.vip)throw Error('请先启用 VIP 同步');
        const current=bigBangTrades(window.getAppDb()).find(t=>String(t.id)===tradeId);
        if(!current||['已取消','已完成'].includes(current.status))throw Error('找不到可更新的原互换记录，或记录已结束');
        const prior=receivedSignature(tradeReceived(current));
        if(!confirm('请确认这是 '+current.person+' 的物料。\n\n原记录：'+receivedSummary(tradeReceived(current))+'\n网站提交：'+receivedSummary(shownItems)+'\n\n确认后合并「我收到的物料」：新增名称保留，已有名称更新数量，不会更改送出物料或库存。'))return;
        root.inert=true;nav.inert=true;connectButton.disabled=true;
        await enqueue(async()=>{
          assertSession(s);
          const latest=await dbSdk.getDoc(dbSdk.doc(intakeCollection,docId));
          const submission=latest.exists()?latest.data():null;
          const items=submission&&parseReceivedSubmission(submission);
          if(!items||submission.kind!=='existing'||String(submission.tradeId)!==tradeId||receivedSignature(items)!==receivedSignature(shownItems))throw Error('网站提交已变化，请刷新名单重新核对');
          const raw=encode(window.getAppDb());
          if(await hash(raw)!==syncedMarker(s.uid))throw Error('本机有未同步资料，请重新连接后重试');
          const data=JSON.parse(raw);
          const trade=bigBangTrades(data).find(t=>String(t.id)===tradeId);
          if(!trade||['已取消','已完成'].includes(trade.status)||receivedSignature(tradeReceived(trade))!==prior)throw Error('原互换记录已变化，请刷新后重新核对');
          const submittedAt=submissionTime(submission);
          if(trade.receivedWebsiteAt&&submittedAt<trade.receivedWebsiteAt)throw Error('已有更新的网站物料记录，不可用旧提交覆盖');
          trade.receiveItems=mergeReceivedItems(tradeReceived(trade),items);
          trade.receivedWebsiteSubmissionId=docId;
          trade.receivedWebsiteAt=submittedAt;
          trade.receivedWebsiteSignature=canonicalReceivedSignature(items);
          const nextRaw=encode(data);
          await writeSnapshot(s,nextRaw);
          window.setAppDb(data);
          try{await saveCloudCache(encode(window.getAppDb()));}catch{uiStatus('云端已保存，但本机缓存空间不足。请重新连接。');}
          window.render();
          try{await publishCatalogue(s,nextRaw);}catch(e){lookupStatus('已保存收到物料；VIP 网页回传失败：'+e.message);}
        });
        button.textContent='已同步 ✓';
        uiStatus('收到的物料已同步到原互换记录');
        await loadIntake();
      }catch(e){alert('同步失败：'+e.message);}
      finally{root.inert=false;nav.inert=false;connectButton.disabled=false;button.disabled=false;applyingIntake=false;}
    }
    const autoReceivedStatus=syncAllPanel.querySelector('[data-auto-received]');
    const syncAllButton=syncAllPanel.querySelector('[data-intake-sync-all]');
    let autoReceivedReviewReasons=new Map();
    let uploadedPhotoKeys=null;
    let autoReceivedUnsubscribe=null,autoReceivedTimer=null,autoReceivedSession=null,autoReceivedDocs=null,autoReceivedBusy=false;
    function stopAutoReceived(){
      if(autoReceivedUnsubscribe)autoReceivedUnsubscribe();
      clearTimeout(autoReceivedTimer);
      autoReceivedUnsubscribe=null;autoReceivedTimer=null;autoReceivedSession=null;autoReceivedDocs=null;
      uploadedPhotoKeys=null;updateGuestPhotoStatuses();
    }
    function scheduleAutoReceived(s,delay=350){
      if(autoReceivedSession!==s)return;
      clearTimeout(autoReceivedTimer);
      autoReceivedTimer=setTimeout(()=>{autoReceivedTimer=null;runAutoReceived(s);},delay);
    }
    function startAutoReceived(s){
      if(!s?.vip||auth.currentUser?.uid!==s.uid||auth.currentUser.isAnonymous)return;
      if(autoReceivedSession===s&&autoReceivedUnsubscribe)return;
      stopAutoReceived();
      autoReceivedSession=s;
      autoReceivedStatus.textContent='自动同步：正在连接网站提交…';
      autoReceivedUnsubscribe=dbSdk.onSnapshot(
        dbSdk.query(intakeCollection,dbSdk.where('kind','==','existing')),
        {includeMetadataChanges:true},
        snap=>{
          if(autoReceivedSession!==s||snap.metadata.fromCache||snap.metadata.hasPendingWrites)return;
          autoReceivedDocs=snap.docs;
          uploadedPhotoKeys=new Set(snap.docs.map(doc=>doc.data()).filter(entry=>entry.tradeId&&entry.vipUid&&typeof entry.photo==='string'&&entry.photo.startsWith('data:image/')).map(entry=>JSON.stringify([String(entry.tradeId),entry.vipUid])));
          updateGuestPhotoStatuses();
          scheduleAutoReceived(s);
        },
        error=>{
          if(autoReceivedSession!==s)return;
          autoReceivedStatus.textContent='自动同步暂不可用：'+(error.code||error.message)+'。请重新连接 Google 账号。';
          autoReceivedUnsubscribe=null;
        }
      );
    }
    async function syncAllReceivedNow(){
      const s=session;
      syncAllButton.disabled=true;
      syncAllButton.textContent='⟳ 正在读取全部提交…';
      try{
        assertSession(s);
        if(!s.vip||auth.currentUser.isAnonymous)throw Error('请先登录管理员 Google 账号并启用 VIP 同步');
        startAutoReceived(s);
        intakeInbox.open=true;
        autoReceivedStatus.textContent='全部同步：正在从 Firebase 获取最新物料…';
        const snap=await dbSdk.getDocsFromServer(dbSdk.query(intakeCollection,dbSdk.where('kind','==','existing')));
        assertSession(s);
        if(autoReceivedSession!==s)throw Error('同步连接已变化，请重试');
        autoReceivedDocs=snap.docs;
        if(autoReceivedTimer){clearTimeout(autoReceivedTimer);autoReceivedTimer=null;}
        autoReceivedStatus.textContent='全部同步：已读取 '+snap.size+' 笔提交，正在核对及同步…';
        await runAutoReceived(s);
      }catch(e){
        autoReceivedStatus.textContent='全部同步未完成：'+(e.code||e.message)+'。请检查连接后重试。';
      }finally{
        syncAllButton.disabled=false;
        syncAllButton.textContent='⟳ 全部同步 / SYNC ALL';
      }
    }
    syncAllButton.addEventListener('click',syncAllReceivedNow);
    function submissionTime(submission){
      return submission.updatedAt?.toMillis?.()||submission.createdAt?.toMillis?.()||0;
    }
    function isSubmissionOwner(submission,owner){
      if(!owner)return false;
      const ids=['vipUid','uid','ownerUid','userId','submittedBy','authUid','createdBy','submittedByUid','firebaseUid']
        .map(key=>submission[key]).filter(value=>typeof value==='string'&&value.trim());
      return ids.length>0&&ids.every(id=>id===owner);
    }
    function receivedFormOpen(){
      return ['tradeForm','stockForm','orderForm'].some(id=>{
        const form=document.getElementById(id);
        return form&&!form.classList.contains('hidden')&&!form.hidden;
      });
    }
    async function runAutoReceived(s){
      if(autoReceivedSession!==s||session!==s||!autoReceivedDocs)return;
      if(loading||autoReceivedBusy||applyingIntake||settingGuestLogin||receivedFormOpen()){
        scheduleAutoReceived(s,1800);return;
      }
      autoReceivedBusy=true;
      const docs=autoReceivedDocs;
      autoReceivedDocs=null;
      try{
        const result=await enqueue(async()=>{
          assertSession(s);
          if(!s.vip||auth.currentUser.isAnonymous)return {updated:0,review:0};
          const root=document.querySelector('main'),nav=document.querySelector('nav');
          if(root.inert||nav.inert||receivedFormOpen())return {retry:true};
          const raw=encode(window.getAppDb());
          if(await hash(raw)!==syncedMarker(s.uid))return {retry:true};
          const linksDoc=await dbSdk.getDocFromServer(linkRef(s.uid));
          const links=linksDoc.data()?.links||[];
          if(!Array.isArray(links))throw Error('VIP 关联资料格式异常');
          const owners=new Map(links.filter(link=>validUid(link.uid)&&typeof link.tradeId==='string').map(link=>[link.tradeId,link.uid]));
          const data=JSON.parse(raw);
          const trades=new Map(bigBangTrades(data).map(trade=>[String(trade.id),trade]));
          const pending=new Map();
          for(const doc of docs){
            const submission=doc.data();
            const tradeId=String(submission.tradeId||'');
            const trade=trades.get(tradeId);
            if(!trade||submission.kind!=='existing'||['已取消','已完成'].includes(trade.status))continue;
            const timestamp=submissionTime(submission);
            if(timestamp&&timestamp<=(trade.receivedWebsiteAt||0))continue;
            if(!pending.has(tradeId))pending.set(tradeId,[]);
            pending.get(tradeId).push({doc,submission,timestamp});
          }
          let updated=0,review=0;
          const reviewReasons=new Map();
          for(const [tradeId,entries] of pending){
            const trade=trades.get(tradeId),owner=owners.get(tradeId);
            const groups=groupReceivedSubmissions(entries,owner);
            let changed=false;
            for(let i=0;i<groups.length;i++){
              const group=groups[i];
              if(!group.reason)group.reason=receivedConflict(tradeReceived(trade),group.items);
              if(!group.reason && data.trades.some(other=>other!==trade&&window.exchangeRisk(trade,other)))group.reason='疑似重复互换，请核对原记录';
              if(group.reason){
                for(const remaining of groups.slice(i))for(const entry of remaining.group){
                  reviewReasons.set(entry.doc.id,group.reason);
                  review++;
                }
                break;
              }
              trade.receiveItems=mergeReceivedItems(tradeReceived(trade),group.items);
              trade.receivedWebsiteSubmissionId=group.entry.doc.id;
              trade.receivedWebsiteAt=group.timestamp;
              trade.receivedWebsiteSignature=canonicalReceivedSignature(group.items);
              changed=true;
            }
            if(changed)updated++;
          }
          if(!updated)return {updated,review,reviewReasons};
          // Do not replace local changes or an open editor while the snapshot is being prepared.
          if(session!==s||root.inert||nav.inert||receivedFormOpen()||encode(window.getAppDb())!==raw)return {retry:true};
          const nextRaw=encode(data);
          root.inert=true;nav.inert=true;
          const wasDisabled=connectButton.disabled;
          connectButton.disabled=true;
          try{
            await writeSnapshot(s,nextRaw);
            if(session!==s||auth.currentUser?.uid!==s.uid)throw Error('账号已变更，请重新连接');
            window.setAppDb(data);
            try{await saveCloudCache(encode(window.getAppDb()));}catch{status.textContent='云端已保存，本机缓存空间不足。请重新连接。';}
            window.render();
            try{await publishCatalogue(s,nextRaw);}catch(e){lookupStatus('收到物料已保存；VIP 网页回传失败：'+e.message);}
          }finally{root.inert=false;nav.inert=false;connectButton.disabled=wasDisabled;}
          return {updated,review,reviewReasons};
        });
        if(autoReceivedSession!==s)return;
        if(result.retry){
          if(!autoReceivedDocs)autoReceivedDocs=docs;
          autoReceivedStatus.textContent='自动同步：等待本机编辑或同步完成…';
          scheduleAutoReceived(s,2000);return;
        }
        autoReceivedReviewReasons=result.reviewReasons||new Map();
        autoReceivedStatus.textContent='自动同步已连接'+(result.updated?' · 本次更新 '+result.updated+' 笔':' · 已核对现有提交')+(result.review?' · '+result.review+' 笔需核对归属或资料':'');
        if(intakeInbox.open)await loadIntake();
      }catch(e){
        if(autoReceivedSession===s)autoReceivedStatus.textContent='自动同步失败：'+(e.code||e.message)+'。原记录保留，请重新连接 Google 账号。';
      }finally{
        autoReceivedBusy=false;
        if(autoReceivedSession===s&&autoReceivedDocs&&!autoReceivedTimer)scheduleAutoReceived(s,400);
      }
    }
    async function loadIntake(append=false){
      if(intakeLoading)return;
      const s=session;
      intakeMessage.textContent='正在读取网站提交…';
      intakeLoading=true;
      try{
        assertSession(s);
        const pageSize=40;
        const filters=[dbSdk.orderBy('createdAt','desc'),dbSdk.limit(pageSize)];
        if(append&&intakeCursor)filters.push(dbSdk.startAfter(intakeCursor));
        const snap=await dbSdk.getDocs(dbSdk.query(intakeCollection,...filters));
        if(session!==s||auth.currentUser?.uid!==s.uid)return;
        const docs=new Map((append?intakeDocuments:[]).map(doc=>[doc.id,doc]));
        for(const doc of snap.docs)docs.set(doc.id,doc);
        intakeDocuments=[...docs.values()];
        const openOrders=new Set([...intakeList.querySelectorAll('details[data-order][open]')].map(panel=>panel.dataset.order));
        intakeList.replaceChildren();
        const trades=new Map(bigBangTrades(window.getAppDb()).map(trade=>[String(trade.id),trade]));
        const orders=new Map();
        for(const doc of intakeDocuments){
          const submission=doc.data();
          const returning=submission.kind==='existing';
          const tradeId=String(submission.tradeId||'');
          const key=returning&&tradeId&&submission.vipUid?JSON.stringify([tradeId,submission.vipUid]):doc.id;
          if(!orders.has(key))orders.set(key,{submission,tradeId,uploads:new Map()});
          const time=submission.createdAt;
          const stamp=time&&Number.isInteger(time.seconds)&&Number.isInteger(time.nanoseconds)
            ?JSON.stringify([time.seconds,time.nanoseconds,submission.item,submission.qty]):doc.id;
          const uploads=orders.get(key).uploads;
          if(!uploads.has(stamp))uploads.set(stamp,[]);
          uploads.get(stamp).push(doc);
        }
        for(const [key,{submission:latest,tradeId,uploads}] of orders){
          const record=trades.get(tradeId);
          const returning=latest.kind==='existing';
          const orderPanel=document.createElement('details');
          orderPanel.className='intake-order';
          orderPanel.dataset.kind=latest.kind;
          orderPanel.dataset.order=key;
          orderPanel.open=openOrders.has(key);
          const heading=document.createElement('summary');
          heading.style.fontWeight='700';
          const name=returning?(record?.person||'原互换记录未找到'):(latest.name||'未填写姓名');
          const title=document.createElement('strong');
          title.textContent=name;
          const info=document.createElement('small');
          const when=latest.createdAt?.toDate?intakeDateFormat.format(latest.createdAt.toDate()):'';
          const quantities=parseReceivedSubmission(latest);
          const itemSummary=quantities?receivedSummary(quantities):[latest.item,latest.qty].filter(Boolean).join(' × ');
          info.textContent=[returning?'补交物料':'新申请',uploads.size+' 次上传',when,itemSummary].filter(Boolean).join(' · ');
          heading.append(title,info);
          orderPanel.dataset.search=[name,record?.account,latest.ig,
            ...Array.from(uploads.values(),records=>records[0].data().item)].filter(Boolean).join(' ').toLowerCase();
          const wrapper=document.createElement('div');
          const seenPhotos=new Set();
          for(const records of uploads.values()){
            const doc=records[0];
            const submission=doc.data();
            const row=document.createElement('div');
            row.className='intake-upload';
            const field=label=>{
              const cell=document.createElement('div');
              cell.className='intake-field';
              const heading=document.createElement('small');
              heading.textContent=label;
              const value=document.createElement('div');
              cell.append(heading,value);
              row.append(cell);
              return value;
            };
            field('联系方式／IG').textContent=[submission.contact||record?.phone,submission.ig||record?.account].filter(Boolean).join(' · ')||'—';
            field('方式／日期').textContent=[submission.method||record?.method,formatDate(submission.date||record?.date)].filter(Boolean).join(' · ')||'—';
            let items=[[submission.item,submission.qty]];
            if(typeof submission.item==='string'&&submission.item.startsWith('items:')){
              try{
                const decoded=JSON.parse(submission.item.slice(6));
                if(Array.isArray(decoded)&&decoded.length&&decoded.every(item=>Array.isArray(item)&&typeof item[0]==='string'&&Number.isInteger(item[1])&&item[1]>0))items=decoded;
              }catch{}
            }
            const materialCell=field('对方给我的物料');
            for(const [name,count] of items){
              const part=document.createElement('div');
              part.textContent=name&&count?name+' × '+count:'未提供物料';
              materialCell.append(part);
            }
            const total=document.createElement('small');
            total.textContent=submission.qty?'总数：'+submission.qty:'';
            materialCell.append(total);
            const photo=field('照片');
            const images=[...new Set(records.map(record=>record.data().photo).filter(src=>/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(src)))];
            const uniquePhotos=images.filter(src=>!seenPhotos.has(src));
            uniquePhotos.forEach(src=>seenPhotos.add(src));
            if(uniquePhotos.length){
              const details=document.createElement('details');
              const summary=document.createElement('summary');
              summary.textContent='查看照片（'+uniquePhotos.length+' 张）';
              details.append(summary);
              for(const src of uniquePhotos){
                const image=document.createElement('img');
                image.src=src;
                image.alt='互换物料照片';
                image.loading='lazy';
                image.style.maxWidth='220px';
                image.style.maxHeight='260px';
                image.style.objectFit='contain';
                details.append(image);
              }
              photo.append(details);
            }else photo.textContent=images.length?'相同照片已在上方显示':'—';
            field('提交时间').textContent=submission.createdAt?.toDate?intakeDateFormat.format(submission.createdAt.toDate()):'—';
            const syncCell=field('同步状态');
            const received=parseReceivedSubmission(submission);
            if(returning&&record&&received&&!['已取消','已完成'].includes(record.status)){
              const sameSubmission=record.receivedWebsiteSubmissionId===doc.id;
              const sameDuplicate=!!record.receivedWebsiteAt&&record.receivedWebsiteAt===submissionTime(submission)&&!!record.receivedWebsiteSignature&&record.receivedWebsiteSignature===canonicalReceivedSignature(received);
              const reason=autoReceivedReviewReasons.get(doc.id);
              if(!reason&&(sameSubmission||sameDuplicate)&&submissionIncluded(tradeReceived(record),received)){
                syncCell.textContent='已同步 ✓';
              }else{
                const sync=document.createElement('button');
                sync.type='button';sync.className='btn alt';
                sync.textContent='同步收到物料';
                sync.onclick=()=>applyReceivedSubmission(doc.id,String(record.id),received,sync);
                syncCell.append(sync);
                if(reason){const detail=document.createElement('small');detail.style.display='block';detail.textContent='自动同步待核对：'+reason;syncCell.append(detail);}
              }
            }else syncCell.textContent=returning?'待核对／记录已结束':received?'待建立互换记录':'无物料明细，未自动建单';
            wrapper.append(row);
          }
          orderPanel.append(heading,wrapper);
          intakeList.append(orderPanel);
        }
        intakeCursor=snap.docs.at(-1)||null;
        intakeMore.hidden=snap.size<pageSize;
        filterIntakeRows();
      }catch(e){intakeMessage.textContent='读取失败：'+e.message;}
      finally{intakeLoading=false;}
    }
    intakeInbox.addEventListener('toggle',()=>{if(intakeInbox.open)loadIntake();});
    intakeInbox.querySelector('[data-intake-reload]').onclick=()=>loadIntake();
    intakeFilter.onchange=filterIntakeRows;
    intakeSearch.oninput=filterIntakeRows;
    intakeMore.onclick=()=>loadIntake(true);
    const inviteRef=uid=>dbSdk.collection(firestore,'users',uid,'appData','vip_invites','entries');
    const invitePanel=document.createElement('details');
    invitePanel.className='panel';
    invitePanel.innerHTML=`<summary data-roster-summary style="font-weight:800;cursor:pointer;padding:8px 0">Big Bang 互换名单</summary>
      <p>找到对方，点「生成登录链接」，完整通知将自动弹出，点「复制完整通知」即可私发。之后也可在名单中重新复制链接和 4 位 PIN。更新前生成的旧 PIN 可从之前保存的通知找回。</p>
      <p role="status" data-invite-status></p>
      <label>找互换对象<input type="search" data-guest-search placeholder="输入名字、IG 或号码"></label>
      <details style="margin:4px 0">
        <summary style="cursor:pointer;padding:5px 0;font-weight:650">筛选</summary>
      <div class="row" style="flex-wrap:wrap;gap:10px">
        <label>交换日期<select data-guest-filter="date"><option value="">全部日期</option></select></label>
        <label>交换方式<select data-guest-filter="method"><option value="">全部方式</option></select></label>
        <label>互换状态<select data-guest-filter="tradeStatus"><option value="">全部状态</option></select></label>
        <label>登录进度<select data-guest-filter="loginStatus"><option value="">全部进度</option></select></label>
      </div>
      <label><input type="checkbox" style="width:auto" data-guest-no-photo disabled> 只看未上传照片</label>
      <button type="button" class="btn alt" data-guest-reset>重置筛选</button>
      </details>
      <p role="status" data-guest-count></p>
      <p data-no-guests hidden>找不到符合的互换记录。</p>
      <div data-existing-roster></div>`;
    intakeInbox.after(invitePanel);
    const inviteStatus=invitePanel.querySelector('[data-invite-status]');
    const guestSearch=invitePanel.querySelector('[data-guest-search]');
    const withoutPhoto=invitePanel.querySelector('[data-guest-no-photo]');
    const guestFilters=[...invitePanel.querySelectorAll('[data-guest-filter]')];
    const guestCount=invitePanel.querySelector('[data-guest-count]');
    function resetGuestFilters(){
      guestSearch.value='';
      withoutPhoto.checked=false;
      for(const select of guestFilters)select.value='';
      filterGuestRows();
    }
    invitePanel.querySelector('[data-guest-reset]').onclick=resetGuestFilters;
    for(const select of guestFilters)select.onchange=filterGuestRows;
    function updateGuestPhotoStatuses(){
      withoutPhoto.disabled=!uploadedPhotoKeys;
      for(const row of invitePanel.querySelectorAll('[data-existing-roster] li[data-trade-id]')){
        const hasPhoto=uploadedPhotoKeys?.has(row.dataset.photoKey);
        row.dataset.hasPhoto=hasPhoto?'yes':'no';
        row.querySelector('[data-guest-progress]').textContent=hasPhoto?'已上传照片 ✓':
          row.dataset.loginStatus+(row.dataset.loginStatus==='待发链接'?'':uploadedPhotoKeys?' · 待上传照片':' · 正在读取照片状态');
      }
      filterGuestRows();
    }
    withoutPhoto.onchange=filterGuestRows;
    const quickLinkPanel=document.createElement('div');
    quickLinkPanel.className='panel';
    quickLinkPanel.hidden=true;
    quickLinkPanel.innerHTML='<p role="status"></p><button type="button" class="btn">前往生成登录链接</button>';
    document.getElementById('tradeForm').after(quickLinkPanel);
    const quickLinkButton=quickLinkPanel.querySelector('button');
    const quickLinkStatus=quickLinkPanel.querySelector('p');
    window.addEventListener('qimiao:trade-created',event=>{
      const {id,folderId,person,followUpOf}=event.detail;
      const isBigBang=bigBangTrades(window.getAppDb()).some(trade=>trade.id===id&&trade.folderId===folderId);
      quickLinkPanel.hidden=!isBigBang;
      if(!isBigBang)return;
      quickLinkStatus.textContent='已保存 '+person+' 的互换记录。';
      quickLinkButton.textContent=followUpOf?'查看共用登录链接':'前往生成登录链接';
      const syncFollowUp = async()=>{
        if(!followUpOf)return false;
        return enqueue(async()=>{
          const s=session;
          assertSession(s);
          if(!s.vip)return false;
          const raw=encode(window.getAppDb());
          if(await hash(raw)!==syncedMarker(s.uid))throw Error('请先同步本机资料。');
          return syncLookup(s,raw,{tradeId:String(id),followUpOf:String(followUpOf)});
        });
      };
      const openRoster=async()=>{
        quickLinkButton.disabled=true;
        try{
          await queue;
          assertSession(session);
          if(!session.vip)throw Error('请先启用 VIP 同步');
          await syncFollowUp();
          await refreshRequests();
          window.go('vipCode');
          invitePanel.open=true;
          resetGuestFilters();
          const row=[...invitePanel.querySelectorAll('[data-existing-roster] li[data-trade-id]')].find(item=>item.dataset.tradeId===String(id));
          if(!row)throw Error('名单还没更新，请刷新后重试');
          row.closest('details[data-guest-group]').open=true;
          row.scrollIntoView({block:'center'});
          row.querySelector('button')?.focus({preventScroll:true});
        }catch(error){quickLinkStatus.textContent='互换已保存。'+error.message+'，同步后可再打开名单。';}
        finally{quickLinkButton.disabled=false;}
      };
      quickLinkButton.onclick=openRoster;
      if(followUpOf){
        syncFollowUp().then(linked=>{
          if(linked&&quickLinkButton.onclick===openRoster){
            quickLinkStatus.textContent='已保存 '+person+' 的追加互换，对方可用原登录资料查看。';
          }
        }).catch(error=>{
          if(quickLinkButton.onclick===openRoster)quickLinkStatus.textContent='追加互换已保存。'+error.message;
        });
      }
    });
    function filterGuestRows(){
      const query=guestSearch.value.trim().toLowerCase();
      const rows=invitePanel.querySelectorAll('[data-existing-roster] li[data-trade-id]');
      const activeFilters=guestFilters.filter(select=>select.value);
      const onlyWithoutPhoto=withoutPhoto.checked&&!withoutPhoto.disabled;
      let shown=0;
      for(const row of rows){
        row.hidden=!row.dataset.searchText.includes(query)||
          (onlyWithoutPhoto&&row.dataset.hasPhoto==='yes')||
          activeFilters.some(select=>row.dataset[select.dataset.guestFilter]!==select.value);
        if(!row.hidden)shown++;
      }
      const filtering=Boolean(query||onlyWithoutPhoto||activeFilters.length);
      for(const group of invitePanel.querySelectorAll('[data-guest-group]')){
        const total=group.querySelectorAll('li[data-trade-id]').length;
        const count=group.querySelectorAll('li[data-trade-id]:not([hidden])').length;
        group.hidden=count===0;
        group.querySelector('[data-group-count]').textContent=filtering?count+' / '+total+' 条':total+' 条';
        if(filtering&&count)group.open=true;
      }
      guestCount.textContent='显示 '+shown+' / '+rows.length+' 条';
      invitePanel.querySelector('[data-no-guests]').hidden=shown>0;
    }
    guestSearch.addEventListener('input',filterGuestRows);
    function openGuestNotice(recipient,code,pin){
      if(!pin)return;
      const owner=session;
      assertSession(owner);
      document.querySelector('#guestNoticeDialog')?.remove();
      const dialog=document.createElement('dialog');
      dialog.id='guestNoticeDialog';
      dialog.setAttribute('aria-label','互换专属通知');
      dialog.style.cssText='width:min(92vw,480px);max-height:85vh;overflow:auto;box-sizing:border-box;border:1px solid #e5c7c7;border-radius:16px;padding:20px;background:Canvas;color:CanvasText;';
      const title=document.createElement('h3');
      title.textContent='互换专属通知';
      const note=document.createElement('p');
      note.textContent=recipient+' 的专属链接及 PIN，可直接复制发送。';
      const area=document.createElement('textarea');
      area.setAttribute('aria-label','完整通知');
      area.readOnly=true;
      area.rows=14;
      area.style.cssText='width:100%;box-sizing:border-box;resize:vertical;font-size:16px;line-height:1.5;';
      area.value="姐妹你好～💛 请通过专属链接及 PIN 登录互换网页，并确认：\n\n✅ 互换物料及数量\n✅ 联系方式\n✅ 互换日期及方式\n📸 必须上传物料实拍图，不接受设计图。\n\n如资料有误，请私信我修改。请勿分享专属链接及 PIN 哦！👑\n\n姓名："+recipient+'\nPIN：'+pin+'\n专属链接：\n'+inviteUrl(recipient,code);
      const buttons=document.createElement('div');
      buttons.className='row';
      buttons.style.marginTop='12px';
      const copy=document.createElement('button');
      copy.type='button';
      copy.className='btn';
      copy.textContent='复制完整通知';
      const close=document.createElement('button');
      close.type='button';
      close.className='btn alt';
      close.textContent='关闭';
      const status=document.createElement('p');
      status.setAttribute('role','status');
      copy.onclick=async()=>{
        try{
          assertSession(owner);
          await navigator.clipboard.writeText(area.value);
          status.textContent='已复制，可以直接发送给对方。';
          copy.textContent='已复制 ✓';
        }catch{
          area.focus();
          area.select();
          status.textContent='自动复制失败，请手动复制已选中的文字。';
        }
      };
      close.onclick=()=>dialog.close();
      dialog.addEventListener('close',()=>{area.value='';dialog.remove();},{once:true});
      buttons.append(copy,close);
      dialog.append(title,note,area,buttons,status);
      document.body.append(dialog);
      dialog.showModal();
    }
    function showGuestAccess(actions,recipient,code,pin){
      const owner=session;
      actions.replaceChildren();
      const status=document.createElement('span');
      status.setAttribute('role','status');
      const copy=document.createElement('button');
      copy.type='button';
      copy.className='btn alt';
      copy.textContent=pin?'复制链接和 PIN':'复制登录链接';
      copy.onclick=async()=>{
        try{
          assertSession(owner);
          const url=inviteUrl(recipient,code);
          await navigator.clipboard.writeText(pin?recipient+' · PIN '+pin+'\n'+url:url);
          status.textContent=pin?' 已复制链接和 PIN':' 已复制登录链接';
        }catch{status.textContent=' 复制失败，请重试';}
      };
      actions.append(copy);
      if(pin){
        const copyNotice=document.createElement('button');
        copyNotice.type='button';
        copyNotice.className='btn';
        copyNotice.textContent='复制完整通知';
        copyNotice.onclick=()=>{
          try{assertSession(owner);openGuestNotice(recipient,code,pin);}
          catch(error){status.textContent=' '+error.message;}
        };
        actions.append(' ',copyNotice);
      }else{
        const hint=document.createElement('small');
        hint.textContent=' 旧 PIN 请从之前保存的通知找回。';
        actions.append(hint);
      }
      actions.append(status);
    }
    const formatInviteCode=code=>code.length===10?code.slice(0,5)+'-'+code.slice(5):code;
    const inviteUrl=(name,secret)=>'https://script.google.com/macros/s/AKfycbxnFBqRI-3_jK4xg42i1gryAvI5cQzu1yrRNd46-RTay2iqZS4Ktqwt67yAnvBFm2Vf7w/exec#guest='+encodeURIComponent(name)+'.'+secret;
    function rosterFlag(label){
      const badge=document.createElement('span');
      badge.style.cssText='display:inline-block;background:#b51229;color:white;border-radius:12px;padding:4px 9px;font-size:14px;font-weight:800;overflow-wrap:anywhere';
      badge.textContent='🚩 '+label;
      return badge;
    }
    function followUpRoot(trades, trade) {
      const fields=['person','account','phone','wechat','igLink'];
      const visited=new Set();
      while(trade?.followUpOf){
        if(visited.has(trade.id))return null;
        visited.add(trade.id);
        const parent=trades.find(row=>row.id===trade.followUpOf&&row.folderId===trade.folderId);
        if(!parent||!fields.every(key=>String(parent[key]||'').trim()===String(trade[key]||'').trim()))return null;
        trade=parent;
      }
      return trade;
    }
    async function syncPendingFollowUp(trade, button, actions){
      button.disabled=true;
      const message=document.createElement('span');
      message.setAttribute('role','status');
      actions.append(message);
      try{
        const linked=await enqueue(async()=>{
          const s=session;
          assertSession(s);
          const raw=encode(window.getAppDb());
          if(await hash(raw)!==syncedMarker(s.uid))throw Error('请先同步本机资料。');
          return syncLookup(s,raw,{tradeId:String(trade.id),followUpOf:String(trade.followUpOf)});
        });
        if(!linked)throw Error('原记录还没有可用的登录链接。请刷新名单后核对。');
        message.textContent=' 已同步到原登录链接。';
        await refreshRequests();
      }catch(error){message.textContent=' '+error.message;}
      finally{button.disabled=false;}
    }
    async function renderInvites(s,requests){
      const [snap,linksSnap]=await Promise.all([dbSdk.getDocs(inviteRef(s.uid)),dbSdk.getDoc(linkRef(s.uid))]);
      if(session!==s||auth.currentUser?.uid!==s.uid)return;
      const links=new Map((linksSnap.data()?.links||[]).map(link=>[link.tradeId,link.uid]));
      const requestOwners=new Map(requests.map(request=>['vip-'+request.id,request.vipUid]));
      const invites=new Map(snap.docs.map(doc=>[doc.id,doc.data()]));
      const roster=invitePanel.querySelector('[data-existing-roster]');
      const openGroups=new Set([...roster.querySelectorAll('details[open]')].map(group=>group.dataset.guestGroup));
      const groups=new Map();
      roster.replaceChildren();
      const trades=bigBangTrades(window.getAppDb());
      const flags=window.duplicateMarkers(trades);
      const priority='duplicate-review';
      for(const trade of trades){
        const tradeId=String(trade.id);
        const uid=links.get(tradeId)||requestOwners.get(tradeId);
        const invite=invites.get(uid);
        const root=trade.followUpOf?followUpRoot(trades,trade):null;
        const rootId=root?String(root.id):'';
        const rootUid=rootId&&(links.get(rootId)||requestOwners.get(rootId));
        const row=document.createElement('li');
        const recipient=String(trade.person||trade.account||'未填写');
        const account=trade.account&&trade.account!==recipient?' · '+trade.account:'';
        row.textContent=recipient+account+' · '+trade.status+' ';
        const flag=flags.get(trade);
        if(flag){
          row.style.cssText='border:2px solid #dc243d;border-left-width:6px;border-radius:12px;padding:10px;margin:8px 0;list-style:none';
          const label=document.createElement('div');
          label.style.marginBottom='6px';
          label.append(rosterFlag(flag.reason),' ',formatDate(trade.date)||'日期待定',' · ',trade.method||'方式待定');
          row.prepend(label);
        }
        row.dataset.searchText=(recipient+account).toLowerCase();
        row.dataset.tradeId=tradeId;
        updateAssignmentRosterBadge(row);
        row.dataset.date=trade.date||'日期待定';
        row.dataset.method=trade.method||'方式待定';
        row.dataset.tradeStatus=trade.status||'状态待定';
        row.dataset.photoKey=JSON.stringify([tradeId,uid]);
        row.dataset.loginStatus=invite&&(invite.kind==='name'||invite.number)?'已生成链接':uid?'已有登录方式':'待发链接';
        const progress=document.createElement('strong');
        progress.dataset.guestProgress='';
        row.append(progress,' ');
        const actions=document.createElement('span');
        if(invite&&(invite.kind==='name'||invite.number)){
          showGuestAccess(actions,invite.recipient,invite.code,typeof invite.pin==='string'&&/^\d{4}$/.test(invite.pin)?invite.pin:'');
          if(rootUid===uid)actions.append(' · 与原互换共用链接');
        }else if(uid){
          if(invite?.code){
            const previous=document.createElement('span');
            previous.textContent='旧邀请码：'+formatInviteCode(invite.code)+'（用原来的 PIN 登录）';
            actions.append(previous);
          }else{
            actions.textContent='请用原来的账号登录';
          }
        }else{
          const pinButton=document.createElement('button');
          pinButton.type='button';
          pinButton.className='btn alt';
          if(trade.followUpOf){
            if(!root){
              actions.textContent='追加互换的身份资料需要核对';
            }else{
              pinButton.textContent=rootUid?'同步到原链接':'生成共用登录链接';
              pinButton.onclick=rootUid
                ? ()=>syncPendingFollowUp(trade,pinButton,actions)
                : ()=>setupGuestLogin(rootId,String(root.person||recipient),pinButton,actions);
              actions.append(pinButton);
            }
          }else{
            pinButton.textContent='生成登录链接';
            pinButton.setAttribute('aria-label','为 '+recipient+' 生成登录链接');
            pinButton.onclick=()=>setupGuestLogin(tradeId,recipient,pinButton,actions);
            actions.append(pinButton);
          }
        }
        row.append(actions);
        const groupKey=flag?.pinned?priority:row.dataset.method==='邮寄'?'邮寄':row.dataset.date;
        if(!groups.has(groupKey))groups.set(groupKey,[]);
        groups.get(groupKey).push(row);
      }
      const groupOrder=key=>key===priority?-1:key==='邮寄'?1:key==='日期待定'?2:0;
      for(const [key,rows] of [...groups].sort(([a],[b])=>groupOrder(a)-groupOrder(b)||a.localeCompare(b))){
        const group=document.createElement('details');
        group.dataset.guestGroup=key;
        group.open=key===priority||openGroups.has(key);
        group.style.cssText='border-top:1px solid #d5dedd;padding:8px 0';
        const title=document.createElement('summary');
        title.style.cssText='cursor:pointer;font-weight:700;padding:4px 0';
        const count=document.createElement('small');
        count.dataset.groupCount='';
        title.append(key===priority?rosterFlag('重复待核对'):formatDate(key),' · ',count);
        const list=document.createElement('ul');
        list.append(...rows);
        group.append(title,list);
        roster.append(group);
      }
      invitePanel.querySelector('[data-roster-summary]').textContent=
        'Big Bang 互换名单 · '+trades.length+' 条';
      if(flags.size)invitePanel.querySelector('[data-roster-summary]').append(' ',rosterFlag('重复待核对 · '+flags.size+' 条'));
      for(const select of guestFilters){
        const field=select.dataset.guestFilter;
        const previous=select.value;
        const choices=[...new Set([...roster.querySelectorAll('li[data-trade-id]')].map(row=>row.dataset[field]))].sort((a,b)=>a.localeCompare(b,'zh'));
        select.replaceChildren(select.options[0],...choices.map(value=>new Option(field==='date'?formatDate(value):value,value)));
        if(choices.includes(previous))select.value=previous;
      }
      updateGuestPhotoStatuses();
    }
    let settingGuestLogin=false;
    async function setupGuestLogin(tradeId,recipient,button,actions){
      if(settingGuestLogin)return;
      const s=session;
      let helper;
      settingGuestLogin=true;
      button.disabled=true;
      const inlineStatus=document.createElement('span');
      inlineStatus.setAttribute('role','status');
      inlineStatus.textContent=' 正在生成链接和 PIN…';
      actions.append(inlineStatus);
      try{
        assertSession(s);
        if(!s.vip||recipient.length>120)throw Error('请确认 VIP 同步已启用，名字最多 120 个字');
        const raw=encode(window.getAppDb());
        const digest=await hash(raw);
        if(digest!==syncedMarker(s.uid))throw Error('本机有未同步资料，请重新连接');
        const code=Array.from(crypto.getRandomValues(new Uint8Array(12)),byte=>byte.toString(16).padStart(2,'0')).join('').toUpperCase();
        const random=new Uint16Array(1);
        do{crypto.getRandomValues(random);}while(random[0]>=60000);
        const pin=String(random[0]%10000).padStart(4,'0');
        helper=appSdk.initializeApp(firebaseConfig,'exchange-guest');
        const helperAuth=authSdk.initializeAuth(helper,{persistence:authSdk.inMemoryPersistence});
        const result=await authSdk.createUserWithEmailAndPassword(helperAuth,code.toLowerCase()+'@qimiao.invalid',code+':'+pin);
        await enqueue(async()=>{
          assertSession(s);
          if(digest!==syncedMarker(s.uid))throw Error('互换资料已变更，请刷新名单');
          const invite={recipient,code,pin,kind:'name',createdAt:dbSdk.serverTimestamp()};
          await syncLookup(s,raw,{tradeId,uid:result.user.uid,invite});
        });
        showGuestAccess(actions,recipient,code,pin);
        openGuestNotice(recipient,code,pin);
        await refreshRequests().catch(()=>{inviteStatus.textContent='登录已设置，名单刷新失败。';});
      }catch(error){
        inlineStatus.textContent=' 生成失败：'+error.message;
      }finally{
        try{if(helper)await appSdk.deleteApp(helper);}
        finally{settingGuestLogin=false;button.disabled=false;}
      }
    }
    function assertSession(s){if(!s||session!==s||loading||auth.currentUser?.uid!==s.uid)throw Error('请重新连接 Google 账号');}
    function enqueue(fn){const task=queue.catch(()=>{}).then(fn);queue=task;return task;}
    function updateAssignmentRosterBadge(row){
      const names=window.packingAssignees(row.dataset.tradeId);
      let badge=row.querySelector('[data-packing-assignment]');
      if(!names){badge?.remove();return;}
      if(!badge){
        badge=document.createElement('span');
        badge.className='chip';
        badge.dataset.packingAssignment='';
        row.append(badge);
      }
      badge.textContent='已分配给 '+names;
    }
    function lookupStatus(msg){document.getElementById('vipLookupStatus').textContent=msg;}
    const lookupRef=uid=>dbSdk.doc(eventRef,'lookup',uid);
    const linkRef=uid=>dbSdk.doc(firestore,'users',uid,'appData','vip_lookup_links');
    const validUid=u=>typeof u==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(u);
    const isPackingPhoto=value=>typeof value==='string'&&value.length<=32000&&/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(value);
    function lookupRows(data,ids,photoIds){
      const folder=data.folders.find(f=>f.id==='big-bang')||data.folders.find(f=>f.name.trim().toLowerCase()==='big bang');
      if(!folder)return [];
      return data.trades.filter(t=>t.folderId===folder.id&&ids.has(String(t.id))).map(t=>({
        id:String(t.id),status:String(t.status||''),date:String(t.date||''),
        name:String(t.person||'').trim(),
        ...(photoIds?.has(String(t.id))&&isPackingPhoto(t.packingPhoto)?{packingPhoto:t.packingPhoto}:{}),
        contact:[t.phone&&'电话：'+String(t.phone).trim(),t.wechat&&'微信：'+String(t.wechat).trim()].filter(Boolean).join(' · '),
        ig:String(t.account||'').trim(),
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
        if(change?.followUpOf){
          const trades=bigBangTrades(data);
          const source=trades.find(t=>String(t.id)===change.followUpOf);
          const added=trades.find(t=>String(t.id)===change.tradeId);
          const root=followUpRoot(trades,added);
          if(!source||!added||!root||source===added||added.followUpOf!==source.id){
            throw Error('追加互换和原记录的身份资料不一致。');
          }
          const owners=new Set(next.filter(link=>link.tradeId===String(root.id)).map(link=>link.uid));
          if(!owners.size&&String(root.id).startsWith('vip-')){
            const request=await tx.get(dbSdk.doc(requestsRef,String(root.id).slice(4)));
            const data=request.data();
            if(data&&['Confirmed','Collected'].includes(data.status)&&validUid(data.vipUid))owners.add(data.vipUid);
          }
          if(owners.size!==1)return false;
          const [uid]=owners;
          const previous=new Set(next.filter(link=>link.tradeId===change.tradeId).map(link=>link.uid));
          if(previous.size){
            if(previous.size===1&&previous.has(uid))return true;
            throw Error('这笔追加互换已有其他登录资料，请先核对。');
          }
          next.push({tradeId:change.tradeId,uid});
        }else if(change){
          const trades=bigBangTrades(data);
          const selected=trades.find(t=>String(t.id)===change.tradeId);
          if(!selected)throw Error('未找到交换记录');
          if(change.invite&&(selected.followUpOf||change.tradeId.startsWith('vip-')||next.some(link=>link.tradeId===change.tradeId)))throw Error('请使用原互换记录的登录方式，或刷新名单查看。');
          next=next.filter(x=>x.tradeId!==change.tradeId);
          if(change.uid)next.push({tradeId:change.tradeId,uid:change.uid});
          if(change.invite){
            const assigned=new Set(next.map(link=>link.tradeId));
            for(const trade of trades){
              if(trade.followUpOf&&!assigned.has(String(trade.id))&&followUpRoot(trades,trade)===selected){
                next.push({tradeId:String(trade.id),uid:change.uid});
              }
            }
          }
        }
        const uids=[...new Set([...prior.filter(validUid),...next.map(x=>x.uid)])];
        if(uids.length>300||next.length>2000)throw Error('VIP 关联数量超限');
        const owners=new Map();
        for(const {tradeId,uid} of next){
          if(!owners.has(tradeId))owners.set(tradeId,new Set());
          owners.get(tradeId).add(uid);
        }
        for(const uid of uids){
          const ids=new Set(next.filter(x=>x.uid===uid).map(x=>x.tradeId));
          const photoIds=new Set([...ids].filter(id=>owners.get(id).size===1));
          tx.set(lookupRef(uid),{records:lookupRows(data,ids,photoIds),updatedAt:dbSdk.serverTimestamp()});
        }
        if(change)tx.set(linkRef(s.uid),{links:next,uids});
        if(change?.invite)tx.set(dbSdk.doc(inviteRef(s.uid),change.uid),change.invite);
        return Boolean(change?.followUpOf);
      });
    }
    window.saveOwnerPackingPhoto = (tradeId, photo, count, originalPhoto, replacePhoto) => enqueue(async()=>{
      const s=session;
      assertSession(s);
      if(auth.currentUser.isAnonymous)throw Error('请先登录 STUDIO 管理员账号。');
      const raw=encode(window.getAppDb());
      if(await hash(raw)!==syncedMarker(s.uid))throw Error('请先重新同步 STUDIO，再重试保存打包记录。');
      const data=JSON.parse(raw);
      const trade=data.trades.find(record=>record.id===tradeId);
      if(!trade||trade.status==='已取消'||(trade.packingPhoto!==originalPhoto&&trade.packingPhoto!==photo)){
        throw Error('交换记录或照片已变更，请重新选择照片。');
      }
      if(replacePhoto){
        if(!isPackingPhoto(photo)||![1,2,3].includes(count))throw Error('打包照片格式不正确。');
        trade.packingPhoto=photo;
        trade.packingPhotoCount=count;
      }else if(!trade.packingPhoto||trade.packingPhoto!==photo){
        throw Error('请先保存打包照片。');
      }
      if(!['已打包','已邮寄','已完成'].includes(trade.status))trade.status='已打包';
      const next=encode(data);
      if(next!==raw){
        assertSession(s);
        if(encode(window.getAppDb())!==raw)throw Error('本机资料已变更，请重试。');
        await writeSnapshot(s,next,null,false);
        assertSession(s);
        if(encode(window.getAppDb())!==raw){
          session=null;
          throw Error('打包记录已写入云端，请重新同步后合并本机其他修改。');
        }
        window.setAppDb(data);
        await saveCloudCache(next);
        await rememberSnapshot(s.uid,next,await hash(next));
        window.render();
      }
      if(s.vip)try{await publishCatalogue(s,next);}catch(error){console.warn('Packing saved; customer portal sync pending:',error);}
      return trade.status;
    });
    async function readLinkedPackingRecord(tradeId, photo, status){
      const s=session;
      assertSession(s);
      if(!s.vip||auth.currentUser.isAnonymous)throw Error('请先连接 STUDIO 管理员账号并启用 VIP 同步。');
      if(!bigBangTrades(window.getAppDb()).some(trade=>String(trade.id)===tradeId))throw Error('请先保存这笔 BIGBANG 交换记录。');
      const links=(await dbSdk.getDocFromServer(linkRef(s.uid))).data()?.links;
      assertSession(s);
      if(!Array.isArray(links))throw Error('请先为这笔交换记录建立对方的登录资料。');
      const owners=[...new Set(links.filter(link=>link.tradeId===tradeId&&validUid(link.uid)).map(link=>link.uid))];
      if(owners.length!==1)throw Error('需要为这笔交换记录确认唯一的 VIP 登录资料。');
      if(!photo)return;
      const snapshot=await dbSdk.getDocFromServer(lookupRef(owners[0]));
      assertSession(s);
      const record=snapshot.data()?.records?.find(record=>record.id===tradeId&&record.packingPhoto===photo&&(!status||record.status===status));
      if(!record)throw Error('照片已留在 STUDIO，请检查同步状态后重试。');
      return record;
    }
    window.checkDuplicateMergeLink = tradeId => enqueue(async()=>{
      const s=session;
      assertSession(s);
      if(auth.currentUser.isAnonymous)throw Error('请连接 Owner 的 Google 账号。');
      if(!bigBangTrades(window.getAppDb()).some(trade=>String(trade.id)===tradeId))return;
      const snapshot=await dbSdk.getDocFromServer(linkRef(s.uid));
      assertSession(s);
      const links=snapshot.exists()?snapshot.data().links:[];
      if(!Array.isArray(links))throw Error('无法核对登录链接，请稍后重试。');
      if(links.some(link=>link.tradeId===tradeId))throw Error('未打包记录已有用户登录链接，请先核对链接归属。');
    });
    window.verifyPackingPhotoSync = (tradeId, photo, status) => enqueue(async()=>{
      await readLinkedPackingRecord(tradeId, photo, status);
    });
    window.readPackingCustomerView = (tradeId, photo, status) => enqueue(async()=>{
      if(!document.body.classList.contains('studio-owner'))throw Error('请使用 Owner 账号查看。');
      if(!isPackingPhoto(photo)||!['已打包','已邮寄','已完成'].includes(status))throw Error('请先完成打包并同步照片。');
      return readLinkedPackingRecord(tradeId, photo, status);
    });
    document.getElementById('vipLookupLoad').onclick=()=>{try{assertSession(session);populateLookup();uiStatus('请选择已核实身份的交换记录');}catch(e){uiStatus(e.message)}};
    for(const [id,revoke] of [['vipLookupLink',false],['vipLookupRevoke',true]])document.getElementById(id).onclick=async()=>{
      const s=session;try{assertSession(s);if(!s.vip)throw Error('请先启用 VIP 同步');
        const tradeId=document.getElementById('vipLookupTrade').value,uid=document.getElementById('vipLookupUid').value.trim();
        if(!tradeId||(!revoke&&!validUid(uid)))throw Error('请选择记录并填写已核实的 Firebase UID');
        if(!confirm(revoke?'确定解除选中记录的 VIP 关联？':'确定此账号属于这位互换对象，并允许对方查看选中记录？'))return;
        await enqueue(async()=>{assertSession(s);const raw=encode(window.getAppDb());if(await hash(raw)!==syncedMarker(s.uid))throw Error('本机有未同步资料');await syncLookup(s,raw,{tradeId,uid:revoke?'':uid});});
        lookupStatus(revoke?'已移除这笔互换的旧登录方式':'此账号现在可以查看选中的互换记录');
        await refreshRequests();
      }catch(e){lookupStatus('私人查询设置失败：'+e.message)}
    };
    async function syncPostalTracking(s,raw,digest){
      const rows=bigBangTrades(JSON.parse(raw)).filter(trade=>trade.trackingCleared===true||String(trade.trackingNumber||'').trim());
      if(!rows.length)return;
      const pending=[];
      for(const trade of rows){
        if(session!==s||auth.currentUser?.uid!==s.uid)throw Error('请重新连接 Google 账号。');
        const tradeId=String(trade.id);
        const awb=(trade.method||'邮寄')==='邮寄'&&trade.status!=='已取消'?String(trade.trackingNumber||'').trim():'';
        if(awb&&!/^[A-Za-z0-9-]{1,50}$/.test(awb)){pending.push(trade.person||tradeId);continue;}
        const synced=await dbSdk.runTransaction(firestore,async tx=>{
          if(session!==s||auth.currentUser?.uid!==s.uid)throw Error('请重新连接 Google 账号。');
          const postalRef=dbSdk.doc(eventRef,'postalTracking',tradeId);
          const [meta,links,postal]=await Promise.all([tx.get(refs(s.uid).meta),tx.get(linkRef(s.uid)),tx.get(postalRef)]);
          if(meta.data()?.revision!==s.revision||meta.data()?.hash!==digest)throw Error('云端记录已更新，请重新同步。');
          const previous=postal.data();
          if(!awb){
            if(postal.exists())tx.delete(postalRef);
            return true;
          }
          const assignments=links.data()?.links||[];
          const owners=[...new Set(assignments.filter(link=>link.tradeId===tradeId&&validUid(link.uid)).map(link=>link.uid))];
          if(!owners.length&&tradeId.startsWith('vip-')){
            const request=(await tx.get(dbSdk.doc(requestsRef,tradeId.slice(4)))).data();
            if(validUid(request?.vipUid))owners.push(request.vipUid);
          }
          if(owners.length!==1)return false;
          const vipUid=owners[0];
          const records=(await tx.get(lookupRef(vipUid))).data()?.records||[];
          const recordIndex=records.findIndex(record=>record.id===tradeId);
          if(recordIndex<0)return false;
          const link=previous?.awb===awb&&previous?.vipUid===vipUid?previous.link||'':'';
          if(previous?.awb!==awb||previous?.vipUid!==vipUid||previous?.recordIndex!==recordIndex){
            tx.set(postalRef,{vipUid,tradeId,recordIndex,awb,link,updatedAt:dbSdk.serverTimestamp()});
          }
          return true;
        });
        if(!synced)pending.push(trade.person||tradeId);
      }
      if(pending.length)throw Error('以下邮寄记录待核对 VIP 关联或运单号：'+pending.join('、'));
    }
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
      try{await syncLookup(s,raw);lookupStatus('私人查询已同步');}
      catch(e){lookupStatus('私人查询更新失败：'+e.message);return;}
      try{await syncPostalTracking(s,raw,digest);}
      catch(e){lookupStatus('运单同步未完成：'+e.message);}
    }
    async function decideRequest(id,action){
      const s=session;assertSession(s);if(!s.vip)throw Error('请先启用 VIP 同步');
      const root=document.querySelector('main');const nav=document.querySelector('nav');
      root.inert=true;nav.inert=true;connectButton.disabled=true;
      try{
        await enqueue(async()=>{
          assertSession(s);
          const raw=encode(window.getAppDb());
          if(await hash(raw)!==syncedMarker(s.uid))throw Error('本机有未同步资料，请重新连接');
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
          const candidate={id:'vip-'+id,folderId:stock.folderId,person:req.ig,account:'@'+req.ig,igLink:'',phone:'',wechat:'',method:'场地互换',giveItems:[{stockId:stock.id,qty:req.qty}],receiveItems:[{name:req.offer,qty:1}],status:'已确认',date:'',note:'VIP website request · '+req.photo};
          if(!window.checkExchangeSave(candidate,null,data.trades))throw Error('未建立重复互换');
          data.trades.push(candidate);
          await writeSnapshot(s,encode(data),{reqRef,data,uid:req.vipUid});
          window.setAppDb(data);await saveCloudCache(encode(window.getAppDb()));window.render();
        });
        await refreshRequests();uiStatus('申请已更新');
      }finally{root.inert=false;nav.inert=false;connectButton.disabled=false;}
    }
    document.getElementById('vipPublish').onclick=async()=>{
      const s=session;
      try{assertSession(s);
        await enqueue(async()=>{assertSession(s);const raw=encode(window.getAppDb());
          if(await hash(raw)!==syncedMarker(s.uid))throw Error('本机有未同步资料，请重新连接');
          await publishCatalogue(s,raw,true);
        });uiStatus('VIP 库存已发布');await refreshRequests();startAutoReceived(s);
      }catch(e){uiStatus(e.message);}
    };
    document.getElementById('vipRefresh').onclick=()=>{if(session?.vip)startAutoReceived(session);refreshRequests().catch(e=>uiStatus(e.message));};
    async function readRemote(uid){
      const r=refs(uid);
      for(let attempt=0;attempt<2;attempt++){
        const meta=await dbSdk.getDocFromServer(r.meta);
        if(!meta.exists()){
          const legacy=(await dbSdk.getDocFromServer(r.legacy)).data();
          if((await dbSdk.getDocFromServer(r.meta)).exists())continue;
          if(legacy&&(!Array.isArray(legacy.stocks)||!Array.isArray(legacy.trades)))throw Error('旧版云端数据格式不正确');
          return {data:legacy||null,revision:null};
        }
        const m=meta.data();
        if(!Number.isInteger(m.count)||m.count<1||m.count>100||typeof m.revision!=='string')throw Error('无效的云端分块索引');
        const docs=await Promise.all(Array.from({length:m.count},(_,i)=>dbSdk.getDocFromServer(r.chunk(i))));
        const latest=(await dbSdk.getDocFromServer(r.meta)).data();
        if(latest?.revision!==m.revision)continue;
        if(docs.some(d=>!d.exists()||d.data().revision!==m.revision||typeof d.data().text!=='string'))throw Error('云端分块不完整');
        const raw=docs.map(d=>d.data().text).join('');
        if(await hash(raw)!==m.hash)throw Error('云端数据校验失败');
        const data=JSON.parse(raw);
        if(!Array.isArray(data.stocks)||!Array.isArray(data.trades))throw Error('云端数据格式不正确');
        return {data,revision:m.revision,vip:m.vipSyncEnabled===true};
      }
      throw Error('其他设备正在同步，请稍后再试。');
    }
    async function writeSnapshot(s,raw,approval=null,remember=true){
      const parts=split(raw);
      if(parts.length>100)throw Error('云端分块数量超限');
      const digest=await hash(raw);
      const revision=crypto.randomUUID();
      const r=refs(s.uid);
      const enabled=await dbSdk.runTransaction(firestore,async tx=>{
        const current=await tx.get(r.meta);
        const old=current.exists()?current.data():null;
        if((old?.revision||null)!==s.revision)throw Object.assign(Error('云端有较新的资料。本机修改已保留，点重新连接可核对并合并。'),{code:'snapshot-conflict'});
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
      if(remember)await rememberSnapshot(s.uid,raw,digest);
      scheduleExchangeOverview(s,raw);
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
      stopAutoReceived();
      stopPackingResults();
      session=null;
      document.querySelector('#guestNoticeDialog')?.close();
      let phase='等待保存';
      try{
        await queue.catch(()=>{});
        phase='读取云端记录';
        const remote=await readRemote(user.uid);
        phase='核对同步版本';
        const local=window.getAppDb();
        const localRaw=encode(local);
        const remoteRaw=remote.data?encode(remote.data):null;
        const localHash=await hash(localRaw);
        const remoteHash=remoteRaw?await hash(remoteRaw):null;
        const marker=syncedMarker(user.uid);
        let next=local;
        if(remote.data&&localRaw!==remoteRaw){
          if(marker===localHash||(!marker&&empty(local)))next=remote.data;
          else if(marker!==remoteHash){
            const baseline=await recoverSyncBaseline(user.uid,marker,local,remote.data);
            if(!baseline)throw Error('本机与云端都有修改，缺少可核对的旧版本。两边资料都已保留。');
            next=await mergeSyncSnapshots(baseline,local,remote.data);
          }
        }
        if(user.uid === ownerUid && next.trades.some(trade => trade.status === '已确认')) {
          next = {
            ...next,
            trades: next.trades.map(trade => trade.status === '已确认' ? {...trade, status: '已约定'} : trade)
          };
        }
        const nextRaw=encode(next);
        if(encode(window.getAppDb())!==localRaw)throw Error('同步期间本机资料发生变化，请重新连接');
        const s={uid:user.uid,revision:remote.revision,vip:remote.vip===true};
        if(!remote.revision||nextRaw!==remoteRaw){
          phase='写入云端记录';
          await writeSnapshot(s,nextRaw,null,false);
        }
        phase='载入本机页面';
        if(encode(window.getAppDb())!==localRaw)throw Error('同步期间本机资料发生变化，请重新连接');
        if(next!==local){
          window.setAppDb(next);
          await saveCloudCache(nextRaw);
        }
        await rememberSnapshot(user.uid,nextRaw,await hash(nextRaw));
        session=s;
        scheduleExchangeOverview(s,nextRaw);
        window.render();
        if(s.vip){try{await publishCatalogue(s,nextRaw);await refreshRequests();}catch(e){uiStatus('VIP 同步失败：'+e.message);}}
      }catch(error){
        const code=error?.code;
        const detail=code==='resource-exhausted'||code==='firestore/resource-exhausted' ? 'Firebase 用量配额已达上限' :
          isLocalQuota(error) ? '浏览器储存空间不足' : (error?.message||code||'未知错误');
        throw Error(phase+'失败：'+detail,{cause:error});
      }finally{
        loading=false;
        void refreshPackingStaff();
        if(session?.vip){
          startAutoReceived(session);
          startPackingResults(session);
        }
      }
    }

    let stopPackingResults=()=>{};
    let startPackingResults=()=>{};
    let refreshPackingStaff=()=>{};
    try {
      const {mountPackingOwner,applyPackingResult,watchPackingResults}=await import('./packing-staff.js?v=admin-progress-collapse-1');
      const packingSyncStatus=document.getElementById('pickingStaffSync');
      const showPackingSync=message=>{
        packingSyncStatus.textContent=message;
        packingSyncStatus.hidden=!message;
      };
      let lastPackingReconnect=-Infinity;
      const importResult=(id,job,s=session)=>enqueue(async()=>{
        assertSession(s);
        if(!s.vip||auth.currentUser.isAnonymous)throw Error('请先连接 STUDIO 管理员账号。');
        if(receivedFormOpen())throw Object.assign(Error('请先保存或关闭正在编辑的记录。'),{code:'packing-busy'});
        const raw=encode(window.getAppDb());
        if(await hash(raw)!==syncedMarker(s.uid))throw Error('请先同步本机资料。');
        const data=JSON.parse(raw);
        const previous=data.trades.find(trade=>trade.id===id)?.packingStaffJobId;
        if(!applyPackingResult(data,id,job))return;
        const packed=data.trades.find(trade=>trade.id===id)?.packingStaffJobId!==previous;
        const next=encode(data);
        if(encode(window.getAppDb())!==raw)throw Error('本机资料已变更，请重试。');
        await writeSnapshot(s,next,null,false);
        assertSession(s);
        if(encode(window.getAppDb())!==raw)throw Error('打包记录已写入云端，请重新连接并合并本机修改。');
        window.setAppDb(data);
        await saveCloudCache(next);
        await rememberSnapshot(s.uid,next,await hash(next));
        window.render();
        if(!packed){
          showPackingSync('协作者的拣货单已下载标记已同步到 STUDIO。');
          return;
        }
        window.dispatchEvent(new Event('qimiao:packing-result-saved'));
        showPackingSync('协作者的打包状态和照片已同步到 STUDIO。');
        try {
          await publishCatalogue(s,next);
        } catch(error) {
          showPackingSync('打包结果已同步到 STUDIO，BIGBANG 照片待同步。');
          console.warn('Packing result catalogue sync pending:',error);
        }
      });
      const owner=()=>{
        assertSession(session);
        if(auth.currentUser.isAnonymous||!session.vip)throw Error('请先连接 STUDIO 管理员账号。');
      };
      refreshPackingStaff=mountPackingOwner({
        dbSdk,firestore,owner,getData:()=>window.getAppDb(),importResult,
        canReadStaff:async()=>{
          await auth.authStateReady();
          if(!ownerUid||auth.currentUser?.uid!==ownerUid)throw Error('请用 Owner 的 Google 账号登录。');
        }
      })||refreshPackingStaff;
      startPackingResults=s=>{
        stopPackingResults();
        stopPackingResults=watchPackingResults({
          dbSdk,firestore,getData:()=>window.getAppDb(),
          onAssignments:assignments=>{
            if(session!==s)return;
            window.setPackingAssignments(assignments);
            invitePanel.querySelectorAll('[data-trade-id]').forEach(updateAssignmentRosterBadge);
          },
          ready:()=>session!==s || (!loading&&!receivedFormOpen()),
          importResult:(id,job)=>session===s?importResult(id,job,s):Promise.resolve(),
          onError:error=>{
            if(session!==s)return;
            showPackingSync('协作者的打包结果待同步：'+(error.message||error.code));
            if(error.code!=='snapshot-conflict'||loading||receivedFormOpen()||Date.now()-lastPackingReconnect<10000)return;
            lastPackingReconnect=Date.now();
            showPackingSync('正在重新连接并同步协作者的打包结果…');
            void loadUserData(auth.currentUser).catch(reconnectError=>{
              showPackingSync('协作者的打包结果待同步：'+(reconnectError.message||reconnectError.code));
            });
          }
        });
      };
      authSdk.onAuthStateChanged(auth,user=>{
        if(user?.uid!==ownerUid)stopPackingResults();
      });
    }catch(error){console.warn('Packing collaborators unavailable:',error);}
    window.firebaseStore = { save: async data => { try { await saveData(data); } catch (error) { console.error('V2 同步错误:', error); status.textContent = 'V2 同步失败：' + (error.code === 'snapshot-conflict' ? error.message : (error.code || error.message || '未知错误') + '；本机资料已保留。'); } } };
    window.connectGoogle = async function () {
      connectButton.disabled = true;
      status.textContent = '正在连接 Google 账号…';
      try {
        const user = auth.currentUser;
        if (!ownerUid || user?.uid !== ownerUid) throw Error('请重新登录 STUDIO 管理员账号。');
        await loadUserData(user);
        status.textContent = cacheIsFull ? '已载入云端资料；此设备的本机缓存空间不足。' : '已同步到 Firebase（V2 分块）；Google 账号已连接。';
      } catch (error) {
        console.error('Google account connection failed:', error);
        status.textContent = `同步未完成（${error?.message || error?.code || '未知错误'}）。`;
      } finally {
        connectButton.disabled = false;
      }
    };
    connectButton.disabled = false;

    await auth.authStateReady();
    const user = auth.currentUser;
    if (ownerUid && user?.uid === ownerUid) {
      await loadUserData(user);
      status.textContent = cacheIsFull ? '已载入云端资料；此设备的本机缓存空间不足。' : '已同步到 Firebase（V2 分块）；Google 账号已连接。';
    }
  } catch (error) {
    console.error('Firebase initialization failed:', error);
    const detail = error?.code || error?.message || '未知错误';
    status.textContent = `Firebase 连接失败（${detail}）；数据仍保存在本机缓存。请检查 Firebase 配置和网络。`;
  }
}
