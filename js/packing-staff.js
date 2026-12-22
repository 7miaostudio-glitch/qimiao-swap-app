const collectionName = 'packingStaff';
const photoPattern = /^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/;

function node(tag, text, parent) {
    const element = document.createElement(tag);
    if (text) element.textContent = text;
    if (parent) parent.append(element);
    return element;
}

function button(text, parent, action) {
    const element = node('button', text, parent);
    element.type = 'button';
    element.className = 'btn alt';
    element.onclick = action;
    return element;
}

function jobSummary(trade, data) {
    const stock = new Map(data.stocks.map(item => [item.id, item.name]));
    const items = Array.isArray(trade.giveItems) ? trade.giveItems : trade.stockId ? [trade] : [];
    const totals = new Map();
    for (const item of items) {
        const qty = Number(item.qty);
        if (!stock.has(item.stockId) || !Number.isSafeInteger(qty) || qty < 1) throw Error('请先核对送出物料。');
        totals.set(item.stockId, (totals.get(item.stockId) || 0) + qty);
    }
    if (!totals.size) throw Error('这笔互换没有可分配的物料。');
    const lines = [...totals].map(([id, qty]) => ({ name: stock.get(id), qty }));
    const name = String(trade.person || '');
    return { name, lines, plan: JSON.stringify([trade.folderId, name, [...totals], lines]) };
}

export function applyPackingResult(data, id, job) {
    const trade = data.trades.find(record => record.id === id);
    if (!trade || job.status !== 'packed' || !job.packedAt?.toDate || !job.packedByName ||
        !job.packedByUid || !Number.isInteger(job.photoCount) || job.photoCount < 1 ||
        job.photoCount > 3 || typeof job.photo !== 'string' || job.photo.length > 32000 ||
        !photoPattern.test(job.photo)) throw Error('打包结果不完整。');
    if (trade.packingStaffJobId === job.assignmentId) return false;
    if (['已取消','已完成','已邮寄','已打包'].includes(trade.status) || trade.packingPhoto ||
        jobSummary(trade, data).plan !== job.plan) throw Error('交换记录已改动，请先核对打包结果。');
    Object.assign(trade, {
        status: '已打包', packingPhoto: job.photo, packingPhotoCount: job.photoCount,
        packedBy: job.packedByName, packedByUid: job.packedByUid,
        packedAt: job.packedAt.toDate().toISOString(), packingStaffJobId: job.assignmentId
    });
    return true;
}

export function mountPackingOwner({ dbSdk, firestore, owner, getData, importResult }) {
    const section = document.getElementById('packing');
    if (!section) return;
    const panel = node('details', '', section);
    panel.className = 'panel';
    node('summary', '打包协作者', panel);
    const feedback = node('p', '', panel);
    feedback.setAttribute('role', 'status');
    const staff = node('select', '', panel);
    staff.setAttribute('aria-label', '选择打包协作者');
    const actions = node('div', '', panel);
    actions.className = 'row';
    actions.style.flexWrap = 'wrap';
    const output = node('div', '', panel);
    const roles = dbSdk.collection(firestore, collectionName);
    const jobs = email => dbSdk.collection(dbSdk.doc(roles, email), 'jobs');
    const run = async work => {
        for (const control of actions.querySelectorAll('button')) control.disabled = true;
        try { owner(); await work(); }
        catch (error) { feedback.textContent = error.message || '操作失败。'; }
        finally { for (const control of actions.querySelectorAll('button')) control.disabled = false; }
    };
    const refresh = async () => {
        const previous = staff.value;
        const snapshot = await dbSdk.getDocsFromServer(roles);
        staff.replaceChildren(...snapshot.docs.filter(doc => doc.data().active === true).map(doc =>
            new Option(doc.data().name, doc.id)));
        if ([...staff.options].some(option => option.value === previous)) staff.value = previous;
        feedback.textContent = staff.options.length ? '选中拣货单后可分配。' : '暂无启用的打包协作者。';
    };
    panel.addEventListener('toggle', () => { if (panel.open) void run(refresh); });
    button('分配当前拣货单', actions, () => run(async () => {
        const email = staff.value;
        const id = document.getElementById('pickingTrade').value;
        const data = getData();
        const trade = data.trades.find(row => row.id === id);
        if (!email || !trade || ['已取消','已完成','已邮寄','已打包'].includes(trade.status)) {
            throw Error('请选择一笔待打包的交换记录和协作者。');
        }
        const job = jobSummary(trade, data);
        const ref = dbSdk.doc(jobs(email), id);
        await dbSdk.runTransaction(firestore, async tx => {
            const [assignment, role] = await Promise.all([tx.get(ref), tx.get(dbSdk.doc(roles, email))]);
            if (role.data()?.active !== true) throw Error('该协作者已停用。');
            if (assignment.exists()) throw Error('这笔订单已分配给该协作者。');
            tx.set(ref, { ...job, assignmentId: crypto.randomUUID(), status: 'assigned', assignedAt: dbSdk.serverTimestamp() });
        });
        feedback.textContent = '已分配给 ' + staff.selectedOptions[0].textContent + '。';
    }));
    button('查看打包结果', actions, () => run(async () => {
        if (!staff.value) throw Error('请先选择协作者。');
        const snapshot = await dbSdk.getDocsFromServer(jobs(staff.value));
        output.replaceChildren();
        for (const doc of snapshot.docs) {
            const job = doc.data();
            const row = node('div', '', output);
            row.className = 'item';
            const info = node('div', job.name + ' · ' + (job.status === 'packed' ? job.packedByName + ' 已打包' : '待打包'), row);
            info.className = 'main';
            const recorded = getData().trades.some(trade => trade.id === doc.id && trade.packingStaffJobId === job.assignmentId);
            if (recorded) node('small', '已收录', info);
            else if (job.status === 'packed') button('收录到交换记录', row, async event => {
                const target = event.currentTarget;
                target.disabled = true;
                try {
                    await importResult(doc.id, job);
                    target.replaceWith(node('small', '已收录'));
                } catch (error) {
                    feedback.textContent = error.message;
                    target.disabled = false;
                }
            });
        }
        feedback.textContent = snapshot.empty ? '目前没有分配的打包单。' : '';
    }));
    const link = node('a', '协作者登录入口', panel);
    link.href = './packing-staff.html';
    link.target = '_blank';
    link.rel = 'noopener';
}

async function packingPhoto(files) {
    if (files.length < 1 || files.length > 3 || files.some(file => file.size > 300000000)) throw Error('请选择 1–3 张照片，每张最多 300 MB。');
    const canvas = document.createElement('canvas');
    const cell = 420;
    canvas.width = files.length === 1 ? cell : cell * 2;
    canvas.height = files.length === 3 ? cell * 2 : cell;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = 'white';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    for (const [i, file] of files.entries()) {
        const url = URL.createObjectURL(file);
        try {
            const image = new Image();
            image.src = url;
            await image.decode();
            const ratio = (cell - 8) / Math.max(image.naturalWidth, image.naturalHeight);
            const w = image.naturalWidth * ratio;
            const h = image.naturalHeight * ratio;
            ctx.drawImage(image, i % 2 * cell + (cell - w) / 2, Math.floor(i / 2) * cell + (cell - h) / 2, w, h);
        } finally { URL.revokeObjectURL(url); }
    }
    const smaller = document.createElement('canvas');
    for (const side of [840, 640, 480, 320, 200, 120]) {
        const ratio = Math.min(1, side / Math.max(canvas.width, canvas.height));
        smaller.width = Math.round(canvas.width * ratio);
        smaller.height = Math.round(canvas.height * ratio);
        smaller.getContext('2d').drawImage(canvas, 0, 0, smaller.width, smaller.height);
        for (const quality of [0.78, 0.58, 0.38]) {
            const photo = smaller.toDataURL('image/jpeg', quality);
            if (photo.length <= 32000 && photoPattern.test(photo)) return photo;
        }
    }
    throw Error('照片压缩失败，请换一张照片。');
}

export async function mountPackingWorker(firebaseConfig) {
    const [appSdk, authSdk, dbSdk] = await Promise.all([
        import('https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js'),
        import('https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js'),
        import('https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js')
    ]);
    const app = appSdk.initializeApp(firebaseConfig, 'packing-staff');
    const auth = authSdk.getAuth(app);
    const db = dbSdk.getFirestore(app);
    const status = document.getElementById('staffStatus');
    const list = document.getElementById('staffJobs');
    const signIn = document.getElementById('staffSignIn');
    const logOut = document.getElementById('staffSignOut');
    signIn.onclick = async () => {
        try { await authSdk.signInWithPopup(auth, new authSdk.GoogleAuthProvider()); }
        catch (error) { status.textContent = '登录失败。' + (error.code || error.message); }
    };
    logOut.onclick = () => authSdk.signOut(auth);
    let stop = () => {};
    authSdk.onAuthStateChanged(auth, async user => {
        stop();
        list.replaceChildren();
        logOut.hidden = !user;
        signIn.hidden = Boolean(user);
        if (!user) { status.textContent = '请用已获授权的 Google 账号登录。'; return; }
        try {
            const role = dbSdk.doc(db, collectionName, String(user.email || '').toLowerCase());
            const access = (await dbSdk.getDocFromServer(role)).data();
            if (auth.currentUser?.uid !== user.uid) return;
            if (access?.active !== true) throw Error('此账号未开通打包权限。');
            status.textContent = access.name;
            stop = dbSdk.onSnapshot(dbSdk.collection(role, 'jobs'), snapshot => {
                list.replaceChildren();
                if (snapshot.empty) node('p', '暂无分配给你的打包单。', list);
                for (const doc of snapshot.docs) {
                    const job = doc.data();
                    const card = node('article', '', list);
                    card.className = 'panel';
                    node('h2', job.name, card);
                    const items = node('ul', '', card);
                    const ticks = job.lines.map(item => {
                        const label = node('label', '', node('li', '', items));
                        label.className = 'checkrow';
                        const tick = node('input', '', label);
                        tick.type = 'checkbox';
                        label.append(item.name + ' × ' + item.qty);
                        return tick;
                    });
                    if (job.status === 'packed') {
                        node('p', '已打包 · ' + job.packedByName, card);
                        ticks.forEach(tick => { tick.checked = tick.disabled = true; });
                        continue;
                    }
                    const label = node('label', '选取 1–3 张打包照片', card);
                    const photos = node('input', '', label);
                    photos.type = 'file';
                    photos.accept = 'image/*';
                    photos.multiple = true;
                    const message = node('p', '', card);
                    message.setAttribute('role', 'status');
                    button('上传照片并完成打包', card, async event => {
                        const submit = event.currentTarget;
                        if (ticks.some(tick => !tick.checked)) { message.textContent = '请先勾选全部物料。'; return; }
                        submit.disabled = true;
                        try {
                            const files = [...photos.files];
                            const photo = await packingPhoto(files);
                            if (auth.currentUser?.uid !== user.uid) throw Error('登录账号已变更。');
                            await dbSdk.updateDoc(doc.ref, {
                                status: 'packed', photo, photoCount: files.length,
                                packedByName: access.name, packedByUid: user.uid, packedAt: dbSdk.serverTimestamp()
                            });
                            message.textContent = '已提交打包照片。';
                        } catch (error) { message.textContent = error.message; }
                        finally { submit.disabled = false; }
                    });
                }
            }, () => { list.replaceChildren(); status.textContent = '无法读取分配的订单，请确认打包权限。'; });
        } catch (error) { status.textContent = error.code === 'permission-denied' ? '此账号未开通打包权限。' : error.message; }
    });
}
