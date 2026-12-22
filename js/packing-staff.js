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
        const exchange = await exchangeDetails(trade, data, job);
        const current = getData();
        const sameTrade = current.trades.find(row => row.id === id);
        if (!sameTrade || ['已取消','已完成','已邮寄','已打包'].includes(sameTrade.status) || jobSummary(sameTrade, current).plan !== job.plan) {
            throw Error('交换记录已改动，请重新选择后再分配。');
        }
        const ref = dbSdk.doc(jobs(email), id);
        await dbSdk.runTransaction(firestore, async tx => {
            const [assignment, role] = await Promise.all([tx.get(ref), tx.get(dbSdk.doc(roles, email))]);
            if (role.data()?.active !== true) throw Error('该协作者已停用。');
            if (assignment.exists()) throw Error('这笔订单已分配给该协作者。');
            tx.set(ref, { ...job, exchange, assignmentId: crypto.randomUUID(), status: 'assigned', assignedAt: dbSdk.serverTimestamp() });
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
    const link = node('a', '奇喵 STUDIO 登录入口', panel);
    link.href = './';
    link.target = '_blank';
    link.rel = 'noopener';
}

export function watchPackingResults({ dbSdk, firestore, getData, importResult, onError, ready }) {
    const roles = dbSdk.collection(firestore, collectionName);
    const stops = new Map();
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
        for (const [email, stop] of stops) {
            if (!emails.has(email)) {
                stop();
                stops.delete(email);
            }
        }
        for (const role of snapshot.docs) {
            if (stops.has(role.id)) continue;
            const jobs = dbSdk.collection(role.ref, 'jobs');
            stops.set(role.id, dbSdk.onSnapshot(jobs, { includeMetadataChanges: true }, results => {
                if (stopped || results.metadata.fromCache || results.metadata.hasPendingWrites) return;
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
    const completed = job.status === 'packed';
    const card = node('article');
    card.className = 'panel';
    node('h2', job.name, card);
    const info = node('p', '', card);
    const printBadge = node('p', '', card);
    printBadge.className = 'chip';
    printBadge.setAttribute('role', 'status');
    const thumbs = [];
    const progress = node('p', '', card);
    progress.setAttribute('role', 'status');
    const items = node('ul', '', card);
    const ticks = job.lines.map(item => {
        const label = node('label', '', node('li', '', items));
        label.className = 'checkrow';
        const tick = node('input', '', label);
        tick.type = 'checkbox';
        tick.checked = tick.disabled = completed;
        const thumbnail = node('img', '', label);
        thumbnail.width = thumbnail.height = 48;
        thumbnail.style.objectFit = 'contain';
        thumbnail.alt = '';
        thumbnail.loading = 'lazy';
        thumbs.push(thumbnail);
        label.append(item.name + ' × ' + item.qty);
        return tick;
    });
    const showProgress = () => {
        const picked = ticks.reduce((count, tick, index) => count + (tick.checked ? job.lines[index].qty : 0), 0);
        const total = job.lines.reduce((count, item) => count + item.qty, 0);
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
                pickingListDownloadedAt: dbSdk.serverTimestamp()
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

    const sop = node('fieldset', '', card);
    sop.className = 'fieldGroup';
    node('legend', '打包 SOP', sop);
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
                packedByName: access.name, packedByUid: user.uid, packedAt: dbSdk.serverTimestamp()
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
    return String(value || '').replace(/^(\d{4})-(\d{2})-(\d{2})$/, '$3/$2/$1');
}

export function mountPackingWorker({ auth, dbSdk, role, user, access }) {
    const status = document.getElementById('staffStatus');
    const list = document.getElementById('staffJobs');
    const exchanges = document.getElementById('staffExchanges');
    const packingTab = document.getElementById('staffPackingTab');
    const exchangeTab = document.getElementById('staffExchangeTab');
    const selectPage = exchange => {
        list.hidden = exchange;
        exchanges.hidden = !exchange;
        packingTab.setAttribute('aria-pressed', String(!exchange));
        exchangeTab.setAttribute('aria-pressed', String(exchange));
    };
    packingTab.onclick = () => selectPage(false);
    exchangeTab.onclick = () => selectPage(true);
    selectPage(false);
    status.textContent = access.name;
    const empty = node('p', '暂无分配给你的打包单。', list);
    empty.hidden = true;
    const rendered = new Map();
    const clear = () => {
        for (const entry of rendered.values()) entry.dispose();
        rendered.clear();
        list.replaceChildren();
        exchanges.replaceChildren();
    };
    const stop = dbSdk.onSnapshot(dbSdk.collection(role, 'jobs'), { includeMetadataChanges: true }, snapshot => {
        if (snapshot.metadata.fromCache || snapshot.metadata.hasPendingWrites) return;
        empty.hidden = !snapshot.empty;
        exchanges.replaceChildren();
        if (snapshot.empty) node('p', '暂无分配给你的交换记录。', exchanges);
        const ids = new Set(snapshot.docs.map(doc => doc.id));
        for (const [id, entry] of rendered) {
            if (ids.has(id)) continue;
            entry.dispose();
            entry.card.remove();
            rendered.delete(id);
        }
        for (const doc of snapshot.docs) {
            if (doc.metadata.hasPendingWrites) continue;
            const previous = rendered.get(doc.id);
            const job = doc.data();
            const { assignmentId, status } = job;
            const summary = node('article', '', exchanges);
            summary.className = 'panel';
            node('h2', job.name, summary);
            node('p', [displayExchangeDate(job.exchange?.date), job.exchange?.method, status === 'packed' ? '已打包' : '待打包',
                job.pickingListDownloaded && '✓ 拣货单已下载'].filter(Boolean).join(' · '), summary);
            const itemList = node('ul', '', summary);
            job.lines.forEach(item => node('li', item.name + ' × ' + item.qty, itemList));
            button('打开打包 SOP', summary, () => {
                selectPage(false);
                rendered.get(doc.id)?.card.scrollIntoView({ block: 'start' });
            });
            if (previous?.assignmentId === assignmentId && previous?.status === status) {
                previous.update(job);
                continue;
            }
            previous?.dispose();
            const next = renderPackingJob({ doc, auth, dbSdk, user, access });
            if (previous) previous.card.replaceWith(next.card);
            else list.append(next.card);
            rendered.set(doc.id, { ...next, assignmentId, status });
        }
    }, () => { clear(); status.textContent = '无法读取分配的订单，请确认打包权限。'; });
    return () => { stop(); clear(); };
}
