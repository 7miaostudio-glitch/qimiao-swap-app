const firebaseConfig = {
  apiKey: "AIzaSyDBZNV_6Zrv85l9vWN9VaFinNsgxHMWYsc",
  authDomain: "qimiaoswap.firebaseapp.com",
  projectId: "qimiaoswap",
  appId: "1:921030901613:web:e6e103183af6f8311e2464",
};

const element = id => document.getElementById(id);
const login = element('studioLogin');
const status = element('studioLoginStatus');
const signIn = element('studioSignIn');
const signOut = element('studioSignOut');
const staffPanel = element('studioStaff');
const staffHeader = element('studioStaffHeader');
const staffNav = element('studioStaffNav');

async function resolveStudioAccess(dbSdk, db, user) {
    if (!user.emailVerified || !user.email || !user.providerData.some(item => item.providerId === 'google.com')) {
        return null;
    }
    const roles = dbSdk.collection(db, 'packingStaff');
    try {
        await dbSdk.getDocsFromServer(dbSdk.query(roles, dbSdk.limit(1)));
        return { owner: true };
    } catch (error) {
        if (error.code !== 'permission-denied') throw error;
    }
    const role = dbSdk.doc(roles, user.email.toLowerCase());
    const access = (await dbSdk.getDocFromServer(role)).data();
    return access?.active === true ? { role, access } : null;
}

function loadOwnerScript(name, version, module = false) {
    return new Promise((resolve, reject) => {
        const script = document.createElement('script');
        if (module) script.type = 'module';
        script.src = './js/' + name + '.js?v=' + version;
        script.onload = resolve;
        script.onerror = () => reject(Error('无法加载管理后台，请刷新页面。'));
        document.body.append(script);
    });
}

async function mountStudioLogin() {
    const [appSdk, authSdk, dbSdk] = await Promise.all([
        import('https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js'),
        import('https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js'),
        import('https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js')
    ]);
    const app = appSdk.initializeApp(firebaseConfig);
    const auth = authSdk.getAuth(app);
    const db = dbSdk.getFirestore(app);
    const provider = new authSdk.GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });

    signIn.onclick = async () => {
        signIn.disabled = true;
        status.textContent = '正在打开 Google 登录…';
        try {
            await authSdk.signInWithPopup(auth, provider);
        } catch (error) {
            status.textContent = error.code === 'auth/popup-blocked'
                ? '浏览器拦截了登录弹窗，请允许此网站打开弹窗。'
                : '登录未完成，请重试。';
            signIn.disabled = false;
        }
    };

    const logOut = async event => {
        const control = event.currentTarget;
        control.disabled = true;
        try {
            await authSdk.signOut(auth);
        } catch {
            control.disabled = false;
            const currentStatus = staffPanel.hidden ? (login.hidden ? element('syncStatus') : status) : element('staffStatus');
            currentStatus.textContent = '退出登录失败，请重试。';
        }
    };
    signOut.onclick = logOut;
    element('studioOwnerOut').onclick = logOut;
    element('studioStaffOut').onclick = logOut;

    let loadedOwnerUid = '';
    let stopJobs = () => {};
    let generation = 0;
    authSdk.onAuthStateChanged(auth, async user => {
        const request = ++generation;
        stopJobs();
        document.body.classList.remove('studio-owner');
        staffPanel.hidden = staffHeader.hidden = staffNav.hidden = true;
        element('staffJobs').replaceChildren();
        login.hidden = false;
        const signedIn = Boolean(user && !user.isAnonymous);
        signIn.hidden = signedIn;
        signIn.disabled = signedIn;
        signOut.hidden = !signedIn;
        signOut.disabled = false;
        if (loadedOwnerUid && loadedOwnerUid !== user?.uid) {
            document.body.removeAttribute('data-studio-owner-uid');
            location.reload();
            return;
        }
        if (!signedIn) {
            status.textContent = '请用已获授权的 Google 账号登录。';
            return;
        }

        status.textContent = '正在确认账号权限…';
        try {
            const access = await resolveStudioAccess(dbSdk, db, user);
            if (request !== generation) return;
            if (!access) {
                status.textContent = '此账号未获授权。请退出后换一个 Google 账号。';
                return;
            }

            if (access.owner) {
                loadedOwnerUid = user.uid;
                document.body.dataset.studioOwnerUid = user.uid;
                const version = 'cloud-read-2-' + Date.now();
                for (const name of ['data', 'app', 'backup']) {
                    if (request !== generation) return;
                    await loadOwnerScript(name, version);
                    if (name === 'data') await window.initializeStudioCache?.();
                }
                if (request !== generation) return;
                await loadOwnerScript('firebase-vip-lookup-v2', version, true);
                if (request !== generation) return;
                document.body.classList.add('studio-owner');
            } else {
                const { mountPackingWorker } = await import('./packing-staff.js?v=trade-date-1');
                if (request !== generation) return;
                stopJobs = mountPackingWorker({ auth, dbSdk, user, ...access });
                staffPanel.hidden = staffHeader.hidden = staffNav.hidden = false;
            }
            login.hidden = true;
        } catch (error) {
            if (request !== generation) return;
            status.textContent = error.code === 'permission-denied'
                ? '此账号未获授权。请退出后换一个 Google 账号。'
                : '暂时无法确认权限或加载页面，请刷新重试。';
            console.error('Studio login failed:', error);
        }
    });
}

mountStudioLogin().catch(error => {
    console.error('Could not start Studio login:', error);
    status.textContent = '暂时无法连接 Google 登录，请刷新重试。';
});
