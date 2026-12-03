// Paste the Web app configuration from Firebase Console > Project settings > Your apps.
import { EVENT, publicCatalogue } from './vip-sync.js';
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
    let dataRef;
    const eventRef = dbSdk.doc(firestore, 'publicEvents', EVENT);
    const requestsRef = dbSdk.collection(eventRef,'requests');
    let writeQueue=Promise.resolve();
    const syncEnabled=()=>!!auth.currentUser && localStorage.getItem('qimiao-vip-sync-'+auth.currentUser.uid)==='yes';
    const privatePayload=data=>({stocks:data.stocks,trades:data.trades,orders:data.orders||[],folders:data.folders||[],updatedAt:dbSdk.serverTimestamp()});
    const cataloguePayload=data=>({items:publicCatalogue(data),updatedAt:dbSdk.serverTimestamp()});
    const requestStatus = t=>t.status==='已取消'?'Cancelled':t.status==='已完成'?'Collected':'Confirmed';
    function queueWrite(fn){const result=writeQueue.then(fn);writeQueue=result.catch(()=>{});return result;}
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
    async function refreshRequests(){if(!auth.currentUser||!syncEnabled())return;const snap=await dbSdk.getDocs(requestsRef);renderRequests(snap.docs.map(d=>({...d.data(),id:d.id}))); }
    async function decideRequest(id,action){
      if(!syncEnabled()||!dataRef)throw Error('请先启用 VIP 同步');
      const reqRef=dbSdk.doc(requestsRef,id);
      const updated=await queueWrite(()=>dbSdk.runTransaction(firestore,async tx=>{
        const [p,r]=await Promise.all([tx.get(dataRef),tx.get(reqRef)]);
        if(!p.exists()||!r.exists()||r.data().status!=='Pending')throw Error('申请已更改，请刷新');
        const data=p.data(), req=r.data();
        if(action==='Declined'){tx.update(reqRef,{status:'Declined',updatedAt:dbSdk.serverTimestamp()});return null;}
        const item=publicCatalogue(data).find(s=>s.id===req.stockId);
        if(!item||item.available<req.qty)throw Error('可交换数量不足');
        const stock=data.stocks.find(s=>s.id===req.stockId);
        if(data.trades.some(t=>t.id==='vip-'+id))throw Error('申请已登记');
        data.trades.push({id:'vip-'+id,folderId:stock.folderId,person:req.ig,account:'@'+req.ig,igLink:'',phone:'',wechat:'',method:'场地互换',giveItems:[{stockId:req.stockId,qty:req.qty}],receiveItems:[{name:req.offer,qty:1}],status:'已确认',date:'',note:'VIP website request · '+req.photo});
        tx.set(dataRef,privatePayload(data),{merge:true});tx.set(eventRef,cataloguePayload(data));tx.update(reqRef,{status:'Confirmed',updatedAt:dbSdk.serverTimestamp()});
        return {stocks:data.stocks,trades:data.trades,orders:data.orders||[],folders:data.folders||[]};
      }));
      if(updated){window.setAppDb(updated);localStorage.setItem('qimiao_swap_v1',JSON.stringify(window.getAppDb()));window.render();}
      await refreshRequests();uiStatus('申请已更新');
    }
    const publishButton=document.getElementById('vipPublish');
    publishButton.onclick=async()=>{publishButton.disabled=true;try{
      if(!auth.currentUser||auth.currentUser.isAnonymous||!dataRef)throw Error('请先登录管理员 Google 账号');
      await queueWrite(()=>dbSdk.runTransaction(firestore,async tx=>{const snap=await tx.get(dataRef);if(!snap.exists())throw Error('未找到云端数据');tx.set(eventRef,cataloguePayload(snap.data()));tx.update(dataRef,{vipSyncEnabled:true});}));
      localStorage.setItem('qimiao-vip-sync-'+auth.currentUser.uid,'yes');uiStatus('VIP 同步已启用，只发布 Big Bang 物料名称和可交换数');await refreshRequests();
    }catch(e){uiStatus(e.message)}finally{publishButton.disabled=false}};
    document.getElementById('vipRefresh').onclick=()=>refreshRequests().catch(e=>uiStatus(e.message));


    async function saveData(data) {
      if (!dataRef) { status.textContent = '本机缓存已保存；登录 Google 账号后即可同步到其他设备。'; return; }
      const snapshot=JSON.parse(JSON.stringify(data));
      status.textContent='正在同步到 Firebase…';
      await queueWrite(async()=>{
        // Preserve existing private writes, even before VIP rules are installed.
        await dbSdk.setDoc(dataRef,privatePayload(snapshot),{merge:true});
        if(syncEnabled()){
          try {
            const batch=dbSdk.writeBatch(firestore);
            batch.set(eventRef,cataloguePayload(snapshot));
            for(const t of snapshot.trades.filter(t=>String(t.id).startsWith('vip-'))){
              batch.update(dbSdk.doc(requestsRef,t.id.slice(4)),{status:requestStatus(t),updatedAt:dbSdk.serverTimestamp()});
            }
            await batch.commit();uiStatus('VIP 库存已同步');
          } catch(e){uiStatus('私有资料已保存；VIP 同步失败：'+e.message);}
        }
      });
      status.textContent='已同步到 Firebase';
    }

    async function loadUserData(user) {
      dataRef = dbSdk.doc(firestore, 'users', user.uid, 'appData', 'main');
      const snapshot = await dbSdk.getDoc(dataRef);
      if (snapshot.exists()) {
        const remote = snapshot.data();
        if(remote.vipSyncEnabled===true)localStorage.setItem('qimiao-vip-sync-'+user.uid,'yes');
        else localStorage.removeItem('qimiao-vip-sync-'+user.uid);
        if (Array.isArray(remote.stocks) && Array.isArray(remote.trades)) {
          window.setAppDb({ stocks: remote.stocks, trades: remote.trades, orders: Array.isArray(remote.orders) ? remote.orders : [], folders: Array.isArray(remote.folders) ? remote.folders : [] });
          localStorage.setItem('qimiao_swap_v1', JSON.stringify(window.getAppDb()));
        }
      } else {
        // First login for this account: upload this browser's current local data.
        await saveData(window.getAppDb());
      }
      window.render();
    }

    window.firebaseStore = { save: saveData };
    window.connectGoogle = async function () {
      connectButton.disabled = true;
      status.textContent = '正在连接 Google 账号…';
      try {
        let user;
        if (auth.currentUser?.isAnonymous) {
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
        status.textContent = 'Google 账号已连接；其他设备请使用同一账号登录。';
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
        : '已连接 Firebase 与 Google 账号';
    } else {
      status.textContent = '尚未登录 Google 账号；数据暂存在本机。登录后会同步到 Firebase。';
    }
  } catch (error) {
    console.error('Firebase initialization failed:', error);
    const detail = error?.code || error?.message || '未知错误';
    status.textContent = `Firebase 连接失败（${detail}）；数据仍保存在本机缓存。请检查 Firebase 配置和网络。`;
  }
}
