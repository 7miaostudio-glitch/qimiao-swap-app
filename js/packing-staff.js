import { canViewStockBalance, watchExchangeOverview } from './exchange-overview.js?v=stock-sc-1';
import { downloadPickingPdf } from './picking-pdf.js?v=a6-1';

import { packingPhotoMaxBytes, preparePackingPhotos } from './packing-photo.js?v=1';

const collectionName = 'packingStaff';
const photoPattern = /^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/;
const stockPhotoPattern = /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/;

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

function downloadKey(job) {
    const timestamp = job.pickingListDownloadedAt;
    return job.pickingListDownloaded && Number.isSafeInteger(timestamp?.seconds) && Number.isInteger(timestamp?.nanoseconds)
        ? [job.assignmentId, timestamp.seconds, timestamp.nanoseconds].join(':') : '';
}

async function exchangeDetails(trade, data, job) {
    const stock = new Map(data.stocks.map(item => [item.id, item]));
    const quantities = JSON.parse(job.plan)[2];
    const maxPhotoLength = Math.min(18000, Math.floor(600000 / quantities.length));
    const photos = [];
    for (const [id] of quantities) {
        const source = stock.get(id)?.photo || '';
        if (!stockPhotoPattern.test(source)) {
            photos.push('');
            continue;
        }
        if (source.length <= maxPhotoLength) {
            photos.push(source);
            continue;
        }
        let thumbnail = '';
        try {
            const image = new Image();
            image.src = source;
            await image.decode();
            const canvas = document.createElement('canvas');
            const context = canvas.getContext('2d');
            for (const size of [240, 160, 96, 48]) {
                const scale = Math.min(1, size / Math.max(image.naturalWidth, image.naturalHeight));
                canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
                canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
                context.fillStyle = '#fff';
                context.fillRect(0, 0, canvas.width, canvas.height);
                context.drawImage(image, 0, 0, canvas.width, canvas.height);
                const output = canvas.toDataURL('image/jpeg', 0.72);
                if (output.length <= maxPhotoLength && photoPattern.test(output)) {
                    thumbnail = output;
                    break;
                }
            }
        } catch (error) {
            console.warn('Could not prepare an assigned item picture:', error);
        }
        photos.push(thumbnail);
    }
    return { date: String(trade.date || '').slice(0, 80), method: String(trade.method || '邮寄').slice(0, 80), photos };
}

async function attachExchangeDetails({ dbSdk, firestore, getData }, doc, job) {
    const data = getData();
    const trade = data.trades.find(row => row.id === doc.id);
    if (!trade || trade.status === '已取消' || jobSummary(trade, data).plan !== job.plan) return;
    const exchange = await exchangeDetails(trade, data, job);
    await dbSdk.runTransaction(firestore, async transaction => {
        const current = (await transaction.get(doc.ref)).data();
        if (current?.assignmentId === job.assignmentId && !current.exchange) transaction.update(doc.ref, { exchange });
    });
}

export async function refreshAssignedPackingJobs({ dbSdk, firestore, sourceRef, revision, data }) {
    const roles = await dbSdk.getDocsFromServer(dbSdk.collection(firestore, collectionName));
    const records = new Map(data.trades.map(trade => [trade.id, trade]));
    for (const role of roles.docs) {
        if (role.data().active !== true) continue;
        const jobs = dbSdk.collection(role.ref, 'jobs');
        const pending = await dbSdk.getDocsFromServer(dbSdk.query(jobs, dbSdk.where('status', '==', 'assigned')));
        for (const doc of pending.docs) {
            const job = doc.data();
            const trade = records.get(doc.id);
            if (!trade || ['已打包','已完成','已邮寄','已取消'].includes(trade.status)) continue;
            let next;
            try { next = jobSummary(trade, data); }
            catch (error) { console.warn('Could not build updated picking list:', error); continue; }
            const planChanged = next.plan !== job.plan;
            if (!planChanged && job.exchange?.date === String(trade.date || '').slice(0, 80) &&
                job.exchange?.method === String(trade.method || '邮寄').slice(0, 80)) continue;
            const exchange = await exchangeDetails(trade, data, next);
            await dbSdk.runTransaction(firestore, async tx => {
                const [source, currentDoc] = await Promise.all([tx.get(sourceRef), tx.get(doc.ref)]);
                const current = currentDoc.data();
                if (source.data()?.revision !== revision || current?.status !== 'assigned' ||
                    current.assignmentId !== job.assignmentId || current.plan !== job.plan) return;
                if (!planChanged) {
                    tx.update(doc.ref, { exchange });
                    return;
                }
                tx.update(doc.ref, {
                    ...next, exchange, assignmentId: crypto.randomUUID(), planUpdatedAt: dbSdk.serverTimestamp(),
                    pickingListDownloaded: dbSdk.deleteField(), pickingListDownloadedAt: dbSdk.deleteField(),
                    downloadedAssignmentId: dbSdk.deleteField()
                });
            });
        }
    }
}

export function applyPackingResult(data, id, job) {
    const trade = data.trades.find(record => record.id === id);
    if (!trade) throw Error('找不到对应的交换记录。');
    const marker = downloadKey(job);
    const [previousAssignment, previousSeconds, previousNanoseconds] = (trade.pickingStaffDownloadKey || '').split(':');
    const stamp = job.pickingListDownloadedAt;
    const markDownloaded = marker && (previousAssignment !== job.assignmentId || stamp.seconds > Number(previousSeconds) ||
        (stamp.seconds === Number(previousSeconds) && stamp.nanoseconds > Number(previousNanoseconds)));
    const markPacked = job.status === 'packed' && trade.packingStaffJobId !== job.assignmentId;
    if (!markDownloaded && !markPacked) return false;
    if (jobSummary(trade, data).plan !== job.plan) throw Error('交换记录已改动，请先核对打包结果。');

    if (markPacked) {
        if (!job.packedAt?.toDate || !job.packedByName || !job.packedByUid || !Number.isInteger(job.photoCount) ||
            job.photoCount < 1 || job.photoCount > 3 || typeof job.photo !== 'string' || job.photo.length > 32000 ||
            !photoPattern.test(job.photo)) throw Error('打包结果不完整。');
        if (['已取消','已完成','已邮寄','已打包'].includes(trade.status) || trade.packingPhoto) {
            throw Error('交换记录已改动，请先核对打包结果。');
        }
        Object.assign(trade, {
            status: '已打包', packingPhoto: job.photo, packingPhotoCount: job.photoCount,
            packedBy: job.packedByName, packedByUid: job.packedByUid,
            packedAt: job.packedAt.toDate().toISOString(), packingStaffJobId: job.assignmentId
        });
    }
    if (markDownloaded) {
        trade.pickingListDownloaded = true;
        trade.pickingStaffDownloadKey = marker;
    }
    return true;
}

export function mountPackingOwner({ dbSdk, firestore, owner, canReadStaff, getData, importResult }) {
    const section = document.getElementById('packing');
    if (!section) return;
    const panel = node('details', '', section);
    panel.className = 'panel';
    node('summary', 'ADMIN PACK', panel);
    const feedback = node('p', '', panel);
    feedback.setAttribute('role', 'status');
    const staff = node('select', '', panel);
    staff.setAttribute('aria-label', '选择 ADMIN PACK');
    staff.disabled = true;
    const actions = node('div', '', panel);
    actions.className = 'row';
    actions.style.flexWrap = 'wrap';
    const roles = dbSdk.collection(firestore, collectionName);
    const jobs = email => dbSdk.collection(dbSdk.doc(roles, email), 'jobs');
    let assignmentBusy = false;
    const run = async work => {
        if (assignmentBusy) return;
        assignmentBusy = true;
        updateBulkCount();
        for (const control of actions.querySelectorAll('button')) control.disabled = true;
        try { owner(); await work(); }
        catch (error) { feedback.textContent = error.message || '操作失败。'; }
        finally {
            assignmentBusy = false;
            for (const control of actions.querySelectorAll('button')) control.disabled = false;
            updateBulkCount();
        }
    };
    let refreshId = 0;
    const refresh = async () => {
        const id = ++refreshId;
        const previous = staff.value;
        staff.disabled = true;
        feedback.textContent = '正在载入 ADMIN PACK…';
        try {
            await canReadStaff();
            const snapshot = await dbSdk.getDocsFromServer(roles);
            if (id !== refreshId) return;
            staff.replaceChildren(...snapshot.docs.filter(doc => doc.data().active === true).map(doc =>
                new Option(doc.data().name, doc.id)));
            if ([...staff.options].some(option => option.value === previous)) staff.value = previous;
            if (!staff.options.length) feedback.textContent = '暂无启用的 ADMIN PACK。';
            else {
                try { owner(); feedback.textContent = '选中拣货单后可分配。'; }
                catch { feedback.textContent = '名单已载入。请先在首页点「重新同步」，再分配拣货单。'; }
            }
        } catch (error) {
            if (id === refreshId) feedback.textContent = error.message || '无法载入 ADMIN PACK。';
        } finally {
            if (id === refreshId) staff.disabled = !staff.options.length;
        }
    };
    panel.addEventListener('toggle', async () => {
        if (panel.open) { await refresh(); connectProgress(); }
        else disconnectProgress();
    });
    const blocked = ['已取消','已完成','已邮寄','已打包'];
    const pendingTrade = trade => Boolean(trade && !blocked.includes(trade.status));
    const picking = document.getElementById('pickingTrade');

    async function assignPickingJob(email, id) {
        const data = getData();
        const trade = data.trades.find(row => row.id === id);
        if (!pendingTrade(trade)) throw Error('此记录已取消或已完成打包。');
        const job = jobSummary(trade, data);
        const exchange = await exchangeDetails(trade, data, job);
        const current = getData();
        const sameTrade = current.trades.find(row => row.id === id);
        if (!pendingTrade(sameTrade) || jobSummary(sameTrade, current).plan !== job.plan ||
            sameTrade.date !== trade.date || sameTrade.method !== trade.method) {
            throw Error('交换记录已改动，请重新选择后再分配。');
        }
        owner();
        const ref = dbSdk.doc(jobs(email), id);
        return dbSdk.runTransaction(firestore, async tx => {
            const [assignment, role] = await Promise.all([tx.get(ref), tx.get(dbSdk.doc(roles, email))]);
            if (role.data()?.active !== true) throw Error('该协作者已停用。');
            if (assignment.exists()) return false;
            tx.set(ref, { ...job, exchange, assignmentId: crypto.randomUUID(), status: 'assigned', assignedAt: dbSdk.serverTimestamp() });
            return true;
        });
    }

    button('分配当前拣货单', actions, () => run(async () => {
        const email = staff.value;
        if (!email || !picking.value) throw Error('请选择一笔待打包的交换记录和协作者。');
        const name = staff.selectedOptions[0].textContent;
        const created = await assignPickingJob(email, picking.value);
        feedback.textContent = (created ? '已分配给 ' : '这笔订单已分配给 ') + name + '。';
    }));

    const bulk = node('details', '', panel);
    bulk.className = 'fieldGroup';
    node('summary', '多选记录批量分配', bulk);
    const bulkList = node('div', '', bulk);
    bulkList.style.cssText = 'max-height:320px;overflow:auto';
    const selected = new Set();
    const bulkActions = node('div', '', bulk);
    bulkActions.className = 'row';
    const bulkStatus = node('p', '', bulk);
    bulkStatus.setAttribute('role', 'status');

    function renderBulkList() {
        const data = getData();
        const byId = new Map(data.trades.map(trade => [trade.id, trade]));
        const options = [...picking.options].filter(option => option.value && pendingTrade(byId.get(option.value)));
        const visible = new Set(options.map(option => option.value));
        for (const id of selected) if (!visible.has(id)) selected.delete(id);
        bulkList.replaceChildren();
        if (!options.length) node('p', '目前筛选结果没有待打包记录。', bulkList);
        for (const option of options) {
            const label = node('label', '', bulkList);
            label.style.cssText = 'display:flex;align-items:center;gap:8px;margin:6px 0';
            const check = node('input', '', label);
            check.type = 'checkbox';
            check.style.cssText = 'width:auto;min-width:auto';
            check.checked = selected.has(option.value);
            label.append(option.textContent);
            check.onchange = () => {
                if (check.checked) selected.add(option.value);
                else selected.delete(option.value);
                updateBulkCount();
            };
        }
        updateBulkCount();
    }

    function updateBulkCount() {
        bulkButton.textContent = selected.size ? '批量分配（' + selected.size + ' 笔）' : '批量分配';
        bulkButton.disabled = assignmentBusy || !selected.size;
    }

    const bulkButton = button('批量分配', bulkActions, () => run(async () => {
        const email = staff.value;
        const ids = [...selected];
        if (!email || !ids.length) throw Error('请先选择协作者并勾选待打包记录。');
        const name = staff.selectedOptions[0].textContent;
        let assigned = 0;
        let skipped = 0;
        const failures = [];
        for (const [index, id] of ids.entries()) {
            bulkStatus.textContent = '正在分配 ' + (index + 1) + ' / ' + ids.length + ' 笔…';
            try {
                if (await assignPickingJob(email, id)) assigned++;
                else skipped++;
                selected.delete(id);
            } catch (error) {
                const trade = getData().trades.find(row => row.id === id);
                failures.push((trade?.person || '交换记录') + '：' + error.message);
            }
        }
        bulkStatus.textContent = '已分配给 ' + name + '：' + assigned + ' 笔；已分配过：' + skipped +
            ' 笔；失败：' + failures.length + ' 笔。' + (failures.length ? ' ' + failures.join('；') : '');
        renderBulkList();
    }));
    bulkButton.disabled = true;
    bulk.addEventListener('toggle', () => { if (bulk.open) renderBulkList(); });
    new MutationObserver(() => { if (bulk.open && !assignmentBusy) renderBulkList(); })
        .observe(picking, { childList: true });

    const progress = node('details', '', panel);
    progress.className = 'fieldGroup';
    const progressTitle = node('summary', '打包进度', progress);
    progressTitle.style.cursor = 'pointer';
    progressTitle.style.fontWeight = '700';
    const summary = node('p', '', progress);
    summary.className = 'summary';
    summary.setAttribute('role', 'status');
    const filters = node('div', '', progress);
    filters.className = 'packing-filters';
    const search = node('input', '', node('label', '搜索互换名字或编号', filters));
    search.type = 'search';
    search.placeholder = '输入名字或编号';
    const state = node('select', '', node('label', '打包状态', filters));
    for (const [value, label] of [['','全部状态'],['assigned','待打包'],['packed','已打包'],['unrecorded','已打包 · 待收录']]) {
        state.add(new Option(label, value));
    }
    const date = node('select', '', node('label', '交换日期', filters));
    date.add(new Option('全部日期', ''));
    const visibleCount = node('p', '', progress);
    visibleCount.className = 'muted';
    const output = node('div', '', progress);
    let currentJobs = [];
    let progressState = '请选择协作者。';
    let progressRole = '';
    let unsubscribeProgress;
    let progressRequest = 0;
    const normalize = value => String(value || '').normalize('NFKC').toLowerCase();
    const formatPackedAt = timestamp => {
        const packedAt = timestamp?.toDate?.();
        return packedAt ? packedAt.toLocaleString('zh-MY', {
            timeZone:'Asia/Kuala_Lumpur', day:'2-digit', month:'2-digit', year:'numeric', hour:'2-digit', minute:'2-digit'
        }) : '';
    };

    function renderProgress() {
        output.replaceChildren();
        visibleCount.textContent = '';
        if (progressState) { summary.textContent = progressState; return; }
        const trades = new Map(getData().trades.map(trade => [trade.id, trade]));
        const rows = currentJobs.map(({ id, job }) => ({
            id, job,
            date: job.exchange?.date || trades.get(id)?.date || '',
            recorded: Boolean(job.assignmentId && trades.get(id)?.packingStaffJobId === job.assignmentId)
        }));
        const packed = rows.filter(row => row.job.status === 'packed');
        const pendingCount = rows.length - packed.length;
        const unrecorded = packed.filter(row => !row.recorded).length;
        summary.textContent = '共 ' + rows.length + ' 笔 · 待打包 ' + pendingCount + ' · 已打包 ' + packed.length + ' · 待收录 ' + unrecorded;
        const previousDate = date.value;
        const dates = [...new Set(rows.map(row => row.date).filter(Boolean))].sort();
        date.replaceChildren(new Option('全部日期', ''), ...dates.map(value => new Option(displayExchangeDate(value), value)));
        if (dates.includes(previousDate)) date.value = previousDate;
        const query = normalize(search.value.trim());
        const visible = rows.filter(row =>
            (!query || normalize(row.job.name).includes(query) || normalize(row.id).includes(query)) &&
            (!date.value || row.date === date.value) &&
            (!state.value || (state.value === 'unrecorded'
                ? row.job.status === 'packed' && !row.recorded
                : row.job.status === state.value)));
        const orderTime = row => (row.job.packedAt || row.job.assignedAt)?.toMillis?.() || 0;
        visible.sort((a,b) => orderTime(b) - orderTime(a) || String(a.job.name).localeCompare(String(b.job.name),'zh',{numeric:true}));
        visibleCount.textContent = '显示 ' + visible.length + ' / ' + rows.length + ' 笔';
        if (!visible.length) node('p', rows.length ? '没有符合筛选条件的记录。' : '目前没有分配的打包单。', output);
        for (const { id, job, date: exchangeDate, recorded } of visible) {
            const row = node('div', '', output);
            row.className = 'item';
            const info = node('div', '', row);
            info.className = 'main';
            node('strong', job.name || '未填写交换名字', info);
            const complete = job.status === 'packed';
            node('span', complete ? '已打包' : '待打包', info).className = 'chip';
            if (complete) node('span', recorded ? '已收录' : '待收录', info).className = 'chip';
            if (job.pickingListDownloaded) node('span', '拣货单已下载', info).className = 'chip';
            const time = formatPackedAt(job.packedAt);
            const detail = [displayExchangeDate(exchangeDate), job.exchange?.method, complete && job.packedByName, time].filter(Boolean);
            if (detail.length) node('div', detail.join(' · '), info).className = 'muted';
            if (complete && typeof job.photo === 'string' && photoPattern.test(job.photo)) {
                const photos = node('details', '', info);
                node('summary', '查看打包照片', photos);
                const image = node('img', '', photos);
                image.className = 'staff-packing-preview';
                image.alt = '这笔记录的打包照片';
                image.loading = 'lazy';
                image.src = job.photo;
            }
            if (complete && !recorded) button('收录到交换记录', row, async event => {
                const target = event.currentTarget;
                target.disabled = true;
                try { await importResult(id, job); renderProgress(); }
                catch (error) { feedback.textContent = error.message; target.disabled = false; }
            });
        }
    }

    function disconnectProgress() {
        progressRequest++;
        unsubscribeProgress?.();
        unsubscribeProgress = undefined;
        progressRole = '';
    }

    async function connectProgress(force = false) {
        const email = staff.value;
        if (!panel.open || (!force && progressRole === email && unsubscribeProgress)) return;
        disconnectProgress();
        if (email !== progress.dataset.role) {
            search.value = state.value = date.value = '';
            progress.dataset.role = email;
        }
        currentJobs = [];
        progressState = email ? '正在载入打包进度…' : '请选择协作者。';
        renderProgress();
        if (!email) return;
        const request = progressRequest;
        try {
            await canReadStaff();
            if (request !== progressRequest || !panel.open) return;
            progressRole = email;
            unsubscribeProgress = dbSdk.onSnapshot(jobs(email), {includeMetadataChanges:true}, snapshot => {
                if (request !== progressRequest || snapshot.metadata.fromCache || snapshot.metadata.hasPendingWrites) return;
                currentJobs = snapshot.docs.map(doc => ({ id:doc.id, job:doc.data() }));
                progressState = '';
                renderProgress();
            }, error => {
                if(request !== progressRequest)return;
                unsubscribeProgress = undefined;
                progressState = '无法载入打包进度。' + (error.message || '');
                renderProgress();
            });
        } catch (error) {
            if (request === progressRequest) {
                progressState = error.message || '无法载入打包进度。';
                renderProgress();
            }
        }
    }

    search.oninput = state.onchange = date.onchange = renderProgress;
    staff.onchange = () => void connectProgress();
    button('清除筛选', filters, () => {
        search.value = state.value = date.value = '';
        renderProgress();
    });
    button('刷新打包进度', actions, () => void connectProgress(true));
    window.addEventListener('qimiao:packing-result-saved', () => { if (panel.open) renderProgress(); });
    renderProgress();

    const link = node('a', 'QIMIAO STUDIO', panel);
    link.href = './';
    link.target = '_blank';
    link.rel = 'noopener';
    return refresh;
}

export function watchPackingResults({ dbSdk, firestore, getData, importResult, onError, ready, onAssignments }) {
    const roles = dbSdk.collection(firestore, collectionName);
    const stops = new Map();
    const labels = new Map();
    const jobsByRole = new Map();
    let currentAssignments = '';
    const publishAssignments = () => {
        const assigned = new Map();
        for (const [role, ids] of jobsByRole) {
            const label = labels.get(role);
            if (!label) continue;
            for (const id of ids) {
                if (!assigned.has(id)) assigned.set(id, new Set());
                assigned.get(id).add(label);
            }
        }
        const rows = [...assigned].map(([id, names]) => [id, [...names].sort().join('、')]).sort(([a], [b]) => a.localeCompare(b));
        const next = JSON.stringify(rows);
        if (next !== currentAssignments) {
            currentAssignments = next;
            onAssignments?.(new Map(rows));
        }
    };
    const submitted = new Map();
    const seen = new Set();
    const projections = new Set();
    let stopped = false;
    let timer;
    const process = () => {
        clearTimeout(timer);
        if (stopped || !submitted.size) return;
        if (!ready()) {
            timer = setTimeout(process, 1500);
            return;
        }
        for (const [key, result] of submitted) {
            submitted.delete(key);
            void importResult(result.id, result.job).catch(error => {
                if (stopped) return;
                if (error.code === 'packing-busy') {
                    submitted.set(key, result);
                    clearTimeout(timer);
                    timer = setTimeout(process, 1500);
                } else onError(error);
            });
        }
    };
    const stopRoles = dbSdk.onSnapshot(roles, { includeMetadataChanges: true }, snapshot => {
        if (snapshot.metadata.fromCache) return;
        const emails = new Set(snapshot.docs.map(role => role.id));
        for (const role of snapshot.docs) labels.set(role.id, role.data().name || 'ADMIN PACK');
        for (const [email, stop] of stops) {
            if (!emails.has(email)) {
                stop();
                stops.delete(email);
                labels.delete(email);
                jobsByRole.delete(email);
            }
        }
        publishAssignments();
        for (const role of snapshot.docs) {
            if (stops.has(role.id)) continue;
            const jobs = dbSdk.collection(role.ref, 'jobs');
            stops.set(role.id, dbSdk.onSnapshot(jobs, { includeMetadataChanges: true }, results => {
                if (stopped || results.metadata.fromCache || results.metadata.hasPendingWrites) return;
                jobsByRole.set(role.id, results.docs.map(doc => doc.id));
                publishAssignments();
                for (const doc of results.docs) {
                    const job = doc.data();
                    const assignment = role.id + '/' + doc.id + '/' + job.assignmentId;
                    if (!job.exchange && !projections.has(assignment) && !doc.metadata.hasPendingWrites) {
                        projections.add(assignment);
                        void attachExchangeDetails({ dbSdk, firestore, getData }, doc, job).catch(error => {
                            if (!stopped) onError(error);
                        });
                    }
                    const marker = downloadKey(job);
                    if (job.status !== 'packed' && !marker) continue;
                    const key = assignment + '/' + job.status + '/' + marker;
                    if (seen.has(key)) continue;
                    seen.add(key);
                    submitted.set(key, { id: doc.id, job });
                }
                process();
            }, onError));
        }
    }, onError);
    return () => {
        stopped = true;
        clearTimeout(timer);
        stopRoles();
        for (const stop of stops.values()) stop();
    };
}

function renderPackingJob({ doc, auth, dbSdk, user, access }) {
    let job = doc.data();
    const assignmentId = job.assignmentId;
    const completed = job.status === 'packed';
    const card = node('article');
    card.className = 'panel packing-checklist';
    const summary = node('div', '', card);
    summary.className = 'packing-summary';
    const total = job.lines.reduce((count, item) => count + item.qty, 0);
    node('strong', job.lines.length + ' 款 · 共 ' + total + ' 件', summary);
    node('span', '已分配给 ' + access.name, summary).className = 'chip';
    const progress = node('span', '', summary);
    progress.className = 'chip';
    const printBadge = node('span', '', summary);
    printBadge.className = 'chip';
    printBadge.setAttribute('role', 'status');
    const info = node('p', '', card);
    info.className = 'muted';
    const thumbs = [];
    progress.setAttribute('role', 'status');
    const items = node('ul', '', card);
    items.className = 'staff-picking-items';
    const ticks = job.lines.map(item => {
        const label = node('label', '', node('li', '', items));
        label.className = 'checkrow';
        const tick = node('input', '', label);
        tick.type = 'checkbox';
        tick.checked = tick.disabled = completed;
        const description = node('span', '', label);
        description.style.cssText = 'display:flex;align-items:center;gap:8px';
        const thumbnail = node('img', '', description);
        thumbnail.width = thumbnail.height = 48;
        thumbnail.style.objectFit = 'contain';
        thumbnail.alt = '';
        thumbnail.loading = 'lazy';
        thumbs.push(thumbnail);
        node('span', item.name, description);
        node('b', '× ' + item.qty, label);
        return tick;
    });
    const showProgress = () => {
        const picked = ticks.reduce((count, tick, index) => count + (tick.checked ? job.lines[index].qty : 0), 0);
        progress.textContent = '已拣 ' + picked + ' / ' + total + ' 件';
    };
    ticks.forEach(tick => { tick.onchange = showProgress; });
    showProgress();
    const printStatus = node('p', '', card);
    printStatus.setAttribute('role', 'status');
    let downloadStarted = false;
    const update = next => {
        job = next;
        info.textContent = [displayExchangeDate(job.exchange?.date), job.exchange?.method].filter(Boolean).join(' · ');
        info.hidden = !info.textContent;
        printBadge.hidden = !job.pickingListDownloaded;
        printBadge.textContent = job.pickingListDownloaded ? '✓ 拣货单已下载' : '';
        thumbs.forEach((thumbnail, index) => {
            const photo = job.exchange?.photos?.[index];
            thumbnail.hidden = !stockPhotoPattern.test(photo || '');
            if (thumbnail.hidden) thumbnail.removeAttribute('src');
            else if (thumbnail.getAttribute('src') !== photo) thumbnail.src = photo;
        });
    };
    update(job);
    const download = button('下载 A6 PDF', card, async () => {
        download.disabled = true;
        printStatus.textContent = '';
        try {
            if (!downloadStarted) {
                const lines = job.lines.map((line, index) => {
                    const photo = job.exchange?.photos?.[index] || '';
                    return { ...line, photo: stockPhotoPattern.test(photo) ? photo : '' };
                });
                await downloadPickingPdf(job.name, lines);
                downloadStarted = true;
            }
            if (auth.currentUser?.uid !== user.uid) throw Error('登录账号已变更。');
            await dbSdk.updateDoc(doc.ref, {
                pickingListDownloaded: true,
                pickingListDownloadedAt: dbSdk.serverTimestamp(),
                downloadedAssignmentId: assignmentId
            });
            downloadStarted = false;
            download.textContent = '下载 A6 PDF';
        } catch (error) {
            printStatus.textContent = downloadStarted ? '已发起 PDF 下载，下载标记待同步。' : '无法生成拣货单 PDF，请重试。';
            if (downloadStarted) download.textContent = '重试同步下载标记';
            console.error('Could not finish assigned picking-list download:', error);
        } finally {
            download.disabled = false;
        }
    });

    download.style.cssText = 'width:100%;min-height:44px;margin-bottom:8px';
    const sop = node('details', '', card);
    sop.className = 'fieldGroup';
    const sopSummary = node('summary', completed ? '查看打包照片' : '📷 打包好，上传照片', sop);
    sopSummary.className = 'btn';
    sopSummary.style.cssText = 'cursor:pointer;width:100%;min-height:44px;text-align:center';
    if (completed) {
        node('p', '已打包 · ' + job.packedByName + ' · 已提交 ' + job.photoCount + ' 张照片', sop);
        if (typeof job.photo === 'string' && photoPattern.test(job.photo)) {
            const saved = node('img', '', sop);
            saved.className = 'staff-packing-preview';
            saved.alt = '已保存的打包照片';
            saved.src = job.photo;
        }
        return { card, update, dispose() {} };
    }

    const steps = node('ol', '', sop);
    node('li', '确认互换名字，按清单拣齐并勾选物料。', steps);
    node('li', '打包好后拍照或上传，请避开地址和联系方式。', steps);
    node('li', '提交后标记为已打包。已关联的交换照片会在主账号连接同步后更新到 QIMIAO BIGBANG。', steps);
    node('p', '每笔可放 1–3 张，每张最多 300 MB。多张照片会拼成一张同步。', sop).className = 'note';
    const actions = node('div', '', sop);
    actions.className = 'staff-packing-actions';
    const upload = node('input', '', actions);
    upload.type = 'file';
    upload.accept = 'image/*';
    upload.multiple = upload.hidden = true;
    const camera = node('input', '', actions);
    camera.type = 'file';
    camera.accept = 'image/*';
    camera.setAttribute('capture', 'environment');
    camera.hidden = true;
    const uploadButton = button('上传照片', actions, () => upload.click());
    const cameraButton = button('拍照', actions, () => camera.click());
    const previews = node('div', '', sop);
    previews.className = 'staff-packing-actions';
    const message = node('p', '', sop);
    message.setAttribute('role', 'status');
    message.textContent = '尚未选择照片。';
    const files = [];
    const urls = [];
    const dispose = () => {
        for (const url of urls) URL.revokeObjectURL(url);
        urls.length = 0;
    };
    let active = true;
    let prepared;

    const showSelection = () => {
        dispose();
        previews.replaceChildren();
        files.forEach((file, index) => {
            const tile = node('div', '', previews);
            const image = node('img', '', tile);
            image.className = 'staff-packing-preview';
            image.alt = '打包照片 ' + (index + 1);
            image.src = URL.createObjectURL(file);
            urls.push(image.src);
            button('移除照片 ' + (index + 1), tile, () => {
                files.splice(index, 1);
                prepared = undefined;
                showSelection();
            });
        });
        message.textContent = '已选 ' + files.length + ' / 3 张照片。';
        submit.textContent = '提交照片并完成打包';
    };

    const select = input => {
        const selected = [...input.files];
        input.value = '';
        if (!selected.length) return;
        if (files.length + selected.length > 3 || selected.some(file => file.size > packingPhotoMaxBytes)) {
            message.textContent = '每笔最多 3 张照片，每张最多 300 MB。';
            return;
        }
        files.push(...selected);
        prepared = undefined;
        showSelection();
    };
    upload.onchange = () => select(upload);
    camera.onchange = () => select(camera);
    const submit = button('提交照片并完成打包', sop, async () => {
        if (ticks.some(tick => !tick.checked)) { message.textContent = '请先勾选全部物料。'; return; }
        if (!files.length) { message.textContent = '请先上传照片或拍照。'; return; }
        const controls = [submit, uploadButton, cameraButton, ...ticks, ...previews.querySelectorAll('button')];
        controls.forEach(control => { control.disabled = true; });
        message.textContent = prepared ? '正在提交照片…' : '正在处理照片…';
        try {
            prepared ??= await preparePackingPhotos({ files, previousCount: 0 });
            if (!active || auth.currentUser?.uid !== user.uid) return;
            await dbSdk.updateDoc(doc.ref, {
                status: 'packed', photo: prepared.photo, photoCount: prepared.count,
                packedByName: access.name, packedByUid: user.uid, packedAt: dbSdk.serverTimestamp(),
                packedAssignmentId: assignmentId
            });
            message.textContent = '已打包 · 照片已提交。';
        } catch (error) {
            if (active) {
                message.textContent = error.message || '照片提交失败，请重试。';
                submit.textContent = '重试提交照片';
            }
        } finally {
            controls.forEach(control => { control.disabled = false; });
        }
    });
    return { card, update, dispose() { active = false; dispose(); } };
}

function displayExchangeDate(value) {
    return window.formatDate(value);
}

export function mountPackingWorker({ auth, dbSdk, role, user, access }) {
    const element = id => document.getElementById(id);
    const status = element('staffStatus');
    const packing = element('staffPacking');
    const list = element('staffJobs');
    const exchanges = element('staffExchanges');
    const tradeList = element('staffTradeList');
    const packingTab = element('staffPackingTab');
    const exchangeTab = element('staffExchangeTab');
    const stockTab = element('staffStockTab');
    const stockPanel = element('staffStockBalance');
    const stockSearch = element('staffStockSearch');
    const stockList = element('staffStockList');
    const allowedStock = canViewStockBalance(access);
    const folder = element('staffFolderFilter');
    const tradeSearch = element('staffTradeSearch');
    const tradeMethod = element('staffTradeMethodFilter');
    const tradeDate = element('staffTradeDateFilter');
    const sort = element('staffTradeOrder');
    const packingSort = element('staffPackingOrder');
    const packingName = element('staffPickingSearch');
    const packingDate = element('staffPickingFilterDate');
    const packingMethod = element('staffPickingFilterMethod');
    const packingStatus = element('staffPickingFilterStatus');
    const packingSelect = element('staffPickingTrade');
    const packingResult = element('staffPickingFilterResult');

    let rows = null;
    let rowsById = new Map();
    let overviewError = '';
    let stockRows = null;
    let stockError = '';
    const compareNames = (a, b, order) => (order === 'desc' ? -1 : 1) * String(a || '').localeCompare(String(b || ''), 'zh', { numeric: true });
    const assigned = new Map();
    const cards = new Map();
    const normalize = value => String(value || '').normalize('NFKC').toLowerCase();
    const selectPage = page => {
        for (const [name, section, tab] of [['packing', packing, packingTab], ['exchange', exchanges, exchangeTab], ['stock', stockPanel, stockTab]]) {
            section.hidden = page !== name;
            tab.classList.toggle('active', page === name);
            tab.setAttribute('aria-pressed', String(page === name));
        }
    };
    packingTab.onclick = () => selectPage('packing');
    exchangeTab.onclick = () => selectPage('exchange');
    stockTab.hidden = !allowedStock;
    stockTab.onclick = allowedStock ? () => selectPage('stock') : null;
    selectPage('packing');
    status.textContent = access.name;
    element('staffFolderBar').hidden = !access.viewAllExchanges;
    const empty = node('p', '暂无分配给你的打包单。', list);

    const showPacking = () => {
        const id = packingSelect.value;
        for (const [jobId, entry] of cards) entry.card.hidden = jobId !== id;
        empty.hidden = Boolean(id);
        empty.textContent = assigned.size ? '没有符合条件的打包单。' : '暂无分配给你的打包单。';
    };

    const renderPacking = () => {
        const original = packingSelect.value;
        const source = [...assigned].filter(([, job]) => !folder.value || job.folderId === folder.value);
        const date = packingDate.value;
        const dates = [...new Set(source.map(([, job]) => job.date).filter(Boolean))].sort();
        packingDate.replaceChildren(new Option('全部日期', ''), ...dates.map(value => new Option(displayExchangeDate(value), value)));
        packingDate.value = dates.includes(date) ? date : '';
        const query = normalize(packingName.value.trim());
        const options = source.filter(([, job]) => (!query || normalize(job.name).includes(query)) &&
            (!packingDate.value || job.date === packingDate.value) &&
            (!packingMethod.value || job.method === packingMethod.value) &&
            (!packingStatus.value || job.status === packingStatus.value));
        options.sort(([, a], [, b]) => compareNames(a.name, b.name, packingSort.value));
        packingSelect.replaceChildren(new Option(options.length ? '请选择交换记录' : '没有符合的交换记录', ''), ...options.map(([id, job]) =>
            new Option([job.name, displayExchangeDate(job.date), job.status, job.downloaded && '✓ 拣货单已下载'].filter(Boolean).join(' · '), id)));
        packingSelect.value = options.some(([id]) => id === original) ? original : options[0]?.[0] || '';
        packingResult.textContent = '符合条件：' + options.length + ' 笔';
        showPacking();
    };
    const itemText = items => items.map(item => item.name + ' × ' + item.qty).join('、') || '无';
    const renderExchanges = () => {
        tradeList.replaceChildren();
        const values = access.viewAllExchanges ? rows : [...assigned.values()];
        if (values === null || overviewError) {
            node('p', overviewError || '等待 Owner 同步交换记录。', tradeList).className = 'muted';
            return;
        }
        const query = normalize(tradeSearch.value.trim());
        const folderRows = values.filter(row => !folder.value || row.folderId === folder.value);
        const previousDate = tradeDate.value;
        const dates = [...new Set(folderRows.map(row => row.date).filter(Boolean))].sort();
        tradeDate.replaceChildren(new Option('全部日期', ''), ...dates.map(value => new Option(displayExchangeDate(value), value)));
        if (folderRows.some(row => !row.date)) tradeDate.add(new Option('未定日期', 'undated'));
        tradeDate.value = [...tradeDate.options].some(option => option.value === previousDate) ? previousDate : '';
        const visible = folderRows.filter(row => (!tradeDate.value || (row.date || 'undated') === tradeDate.value) &&
            (!tradeMethod.value || row.method === tradeMethod.value) &&
            (!query || normalize([row.name, ...row.give.map(item => item.name), ...row.receive.map(item => item.name)].join(' ')).includes(query)));
        visible.sort((a, b) => compareNames(a.name, b.name, sort.value));
        for (const row of visible) {
            const packedJob = assigned.get(row.id);
            const card = node('article', '', tradeList);
            card.className = 'item' + (row.status === '已完成' ? ' field-complete' : row.status === '已取消' ? ' field-cancelled' : '');
            const main = node('div', '', card);
            main.className = 'main';
            const heading = node('strong', row.name || '未填写对象', main);
            const state = packedJob?.status === '已打包' && ['已约定','已确认'].includes(row.status) ? packedJob.status : row.status;
            heading.append(' ');
            const badge = node('span', state, heading);
            badge.className = 'pill' + (state === '已完成' ? ' status-complete' : state === '已取消' ? ' status-cancelled' : '');
            if (packedJob) node('span', '已分配给 ' + access.name, main).className = 'chip';
            node('div', [row.folder, row.method, displayExchangeDate(row.date)].filter(Boolean).join(' · '), main).className = 'muted';
            node('div', '送出：' + itemText(row.give), main).className = 'qty';
            node('div', '收到：' + itemText(row.receive), main).className = 'qty';
            if (row.downloaded || packedJob?.downloaded) node('span', '✓ 拣货单已下载', main).className = 'chip';
            if (packedJob) button('打包', card, () => {
                if (folder.value && folder.value !== packedJob.folderId) folder.value = '';
                packingName.value = packingDate.value = packingMethod.value = packingStatus.value = '';
                selectPage('packing');
                renderPacking();
                packingSelect.value = row.id;
                showPacking();
                cards.get(row.id)?.card.scrollIntoView({ block: 'start' });
            });
        }
        if (!visible.length) node('p', '没有符合条件的交换记录。', tradeList).className = 'muted';
    };
    const renderStock = () => {
        stockList.replaceChildren();
        if (!allowedStock) return;
        if (stockError || stockRows === null) {
            node('p', stockError || '等待 Owner 同步库存余额。', stockList).className = 'muted';
            return;
        }
        const query = normalize(stockSearch.value.trim());
        const rows = stockRows.filter(item => (!folder.value || item.folderId === folder.value) && (!query || normalize(item.name).includes(query)));
        rows.sort((a,b)=>compareNames(a.name,b.name,'asc'));
        if (!rows.length) node('p', '没有符合条件的物料。', stockList).className = 'muted';
        for (const item of rows) {
            const card = node('div', '', stockList);
            card.className = 'item';
            const detail = node('div', '', card);
            detail.className = 'main';
            node('strong', item.name, detail);
            node('div', [item.folder, '实际剩余 ' + item.onHand, '待完成 ' + item.reserved].filter(Boolean).join(' · '), detail).className = 'muted';
            node('strong', '可交换 ' + item.available, card).className = 'chip';
        }
    };
    stockSearch.oninput = renderStock;
    const refreshFilters = () => {
        const previous = folder.value;
        const options = new Map([...(rows || []), ...(stockRows || [])].map(row => [row.folderId, row.folder]).filter(([id, label]) => id && label));
        folder.replaceChildren(new Option('全部演唱会', ''), ...[...options].map(([id, label]) => new Option(label, id)));
        folder.value = options.has(previous) ? previous : '';
        renderExchanges();
        renderPacking();
        renderStock();
    };

    tradeSearch.oninput = tradeMethod.onchange = tradeDate.onchange = () => {
        element('staffTradeDisclosure').open = true;
        renderExchanges();
    };
    sort.onchange = renderExchanges;
    packingSort.onchange = renderPacking;
    folder.onchange = () => { renderExchanges(); renderPacking(); renderStock(); };
    packingName.oninput = packingDate.onchange = packingMethod.onchange = packingStatus.onchange = renderPacking;
    packingSelect.onchange = showPacking;
    element('staffPickingFilterClear').onclick = () => {
        packingName.value = packingDate.value = packingMethod.value = packingStatus.value = '';
        renderPacking();
    };
    const clearJobs = () => {
        for (const entry of cards.values()) { entry.dispose(); entry.card.remove(); }
        assigned.clear();
        cards.clear();
        renderPacking();
        renderExchanges();
    };
    const stopJobs = dbSdk.onSnapshot(dbSdk.collection(role, 'jobs'), { includeMetadataChanges: true }, snapshot => {
        if (snapshot.metadata.fromCache || snapshot.metadata.hasPendingWrites) return;
        const ids = new Set(snapshot.docs.map(doc => doc.id));
        for (const [id, entry] of cards) {
            if (ids.has(id)) continue;
            entry.dispose();
            entry.card.remove();
            cards.delete(id);
            assigned.delete(id);
        }
        for (const doc of snapshot.docs) {
            const previous = cards.get(doc.id);
            const job = doc.data();
            const { assignmentId, status } = job;
            const record = rowsById.get(doc.id);
            assigned.set(doc.id, {
                id: doc.id, folderId: record?.folderId || JSON.parse(job.plan)[0], folder: record?.folder,
                name: job.name, date: job.exchange?.date || record?.date, method: job.exchange?.method || record?.method,
                status: status === 'packed' ? '已打包' : record?.status || '已约定',
                give: job.lines, receive: record?.receive || [], downloaded: Boolean(job.pickingListDownloaded || (!job.planUpdatedAt && record?.downloaded))
            });
            if (previous?.assignmentId === assignmentId && previous?.status === status) {
                previous.update(job);
                continue;
            }
            previous?.dispose();
            const next = renderPackingJob({ doc, auth, dbSdk, user, access });
            if (previous) previous.card.replaceWith(next.card);
            else list.append(next.card);
            cards.set(doc.id, { ...next, assignmentId, status });
        }
        renderPacking();
        renderExchanges();
    }, () => { clearJobs(); status.textContent = '无法读取分配的订单，请确认打包权限。'; });
    const stopOverview = !access.viewAllExchanges ? () => {} : watchExchangeOverview({
        dbSdk, role,
        onRows: current => {
            rows = current;
            rowsById = new Map((current || []).map(row => [row.id, row]));
            overviewError = '';
            for (const [id, job] of assigned) {
                const record = rowsById.get(id);
                if (record) Object.assign(job, { folderId: record.folderId, folder: record.folder,
                    date: record.date, method: record.method, receive: record.receive,
                    status: job.status === '已打包' ? job.status : record.status });
            }
            refreshFilters();
        },
        onError: error => { rows = null; rowsById.clear(); overviewError = error; renderExchanges(); },
        onStock: allowedStock ? (current, error) => { stockRows = current; stockError = error || ''; refreshFilters(); } : null
    });
    renderExchanges();
    renderPacking();
    renderStock();
    return () => { stopJobs(); stopOverview(); rows = null; stockRows = null; clearJobs(); list.replaceChildren(); tradeList.replaceChildren(); stockList.replaceChildren(); };
}
