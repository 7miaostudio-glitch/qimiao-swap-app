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
          return {data,revision:m.revision};
        }
        const legacy=await tx.get(r.legacy);
        const data=legacy.exists()?legacy.data():null;
        if(data&&(!Array.isArray(data.stocks)||!Array.isArray(data.trades)))throw Error('旧版云端数据格式不正确');
        return {data,revision:null};
      });
    }
    async function writeSnapshot(s,raw){
      const parts=split(raw);
      const digest=await hash(raw);
      const revision=crypto.randomUUID();
      const r=refs(s.uid);
      await dbSdk.runTransaction(firestore,async tx=>{
        const current=await tx.get(r.meta);
        const old=current.exists()?current.data():null;
        if((old?.revision||null)!==s.revision)throw Error('另一台设备已更新云端，请重新连接并核对资料');
        if(old&&(!Number.isInteger(old.count)||old.count<1||old.count>100))throw Error('云端索引异常');
        for(let i=0;i<parts.length;i++)tx.set(r.chunk(i),{text:parts[i],revision});
        for(let i=parts.length;i<(old?.count||0);i++)tx.delete(r.chunk(i));
        tx.set(r.meta,{revision,count:parts.length,hash:digest,updatedAt:dbSdk.serverTimestamp()});
      });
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
        const s={uid:user.uid,revision:remote.revision};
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
