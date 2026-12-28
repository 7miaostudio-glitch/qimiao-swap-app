// State, local cache, folders, and shared data helpers.

const KEY = 'qimiao_swap_v1';
const FOLDER_KEY = 'qimiao_swap_active_folder_v1';
let largeCache;
let useLargeCache = false;
let pendingCacheWrite = null;
let cacheWriteFailed = false;

function openLargeStudioCache() {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open('qimiao-studio-cache', 1);
        request.onupgradeneeded = () => request.result.createObjectStore('snapshots');
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
        request.onblocked = () => reject(new Error('本机储存暂时无法开启。'));
    });
}

function queueStudioCache(raw) {
    if (!useLargeCache) {
        try {
            localStorage.setItem(KEY, raw);
            return null;
        } catch (error) {
            if (!largeCache || !['QuotaExceededError', 'NS_ERROR_DOM_QUOTA_REACHED'].includes(error.name)) throw error;
            useLargeCache = true;
        }
    }
    const task = (pendingCacheWrite || Promise.resolve()).catch(() => {}).then(() => new Promise((resolve, reject) => {
        const transaction = largeCache.transaction('snapshots', 'readwrite');
        transaction.oncomplete = resolve;
        transaction.onabort = () => reject(transaction.error || new Error('本机储存写入中断。'));
        transaction.objectStore('snapshots').put(raw, KEY);
    }));
    pendingCacheWrite = task;
    task.then(() => {
        if (pendingCacheWrite === task) {
            pendingCacheWrite = null;
            cacheWriteFailed = false;
        }
    }, () => {
        if (pendingCacheWrite === task) {
            pendingCacheWrite = null;
            cacheWriteFailed = true;
        }
    });
    return task;
}

window.saveStudioCache = raw => queueStudioCache(raw);

window.addEventListener('beforeunload', event => {
    if (pendingCacheWrite || cacheWriteFailed) {
        event.preventDefault();
        event.returnValue = '';
    }
});

const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
let db = normalizeDb();
let photoData = '';
let activeFolderId = localStorage.getItem(FOLDER_KEY) || '';

function saveFolderPreference(id) {
    try {
        localStorage.setItem(FOLDER_KEY, id);
    } catch (error) {
        if (error.name !== 'QuotaExceededError' && error.name !== 'NS_ERROR_DOM_QUOTA_REACHED') throw error;
    }
}

function normalizeDb(value = {}) {
    const folders = Array.isArray(value.folders)
        ? value.folders.filter(folder => folder && folder.id && folder.name)
        : [];
    if (!folders.length) folders.push({ id: 'big-bang', name: 'Big Bang' });
    const folderId = folders[0].id;
    const stocks = Array.isArray(value.stocks) ? value.stocks : [];
    const trades = Array.isArray(value.trades) ? value.trades : [];
    const orders = Array.isArray(value.orders) ? value.orders : [];
    for (const record of [...stocks, ...trades, ...orders]) {
        if (!folders.some(folder => folder.id === record.folderId)) record.folderId = folderId;
    }
    return { stocks, trades, orders, folders };
}

try {
    const saved = JSON.parse(localStorage.getItem(KEY));
    if (saved && Array.isArray(saved.stocks) && Array.isArray(saved.trades)) db = normalizeDb(saved);
} catch (error) { }
if (!db.folders.some(folder => folder.id === activeFolderId)) activeFolderId = db.folders[0].id;

window.getAppDb = () => db;
window.setAppDb = value => {
    db = normalizeDb(value);
    if (!db.folders.some(folder => folder.id === activeFolderId)) activeFolderId = db.folders[0].id;
    saveFolderPreference(activeFolderId);
};
window.initializeStudioCache = async () => {
    try {
        largeCache = await openLargeStudioCache();
        const raw = await new Promise((resolve, reject) => {
            const request = largeCache.transaction('snapshots').objectStore('snapshots').get(KEY);
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
        });
        if (raw) {
            const saved = JSON.parse(raw);
            if (Array.isArray(saved.stocks) && Array.isArray(saved.trades)) {
                useLargeCache = true;
                window.setAppDb(saved);
            }
        }
    } catch (error) {
        console.warn('Studio large cache unavailable:', error);
    }
};

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = x => Math.max(0, Math.floor(Number(x) || 0));

function folderStocks() { return db.stocks.filter(stock => stock.folderId === activeFolderId) }
function folderTrades() { return db.trades.filter(trade => trade.folderId === activeFolderId) }
function folderOrders() { return db.orders.filter(order => order.folderId === activeFolderId) }
function folderName(id) { return db.folders.find(folder => folder.id === id)?.name || '未分类' }

function renderFolderSelect() {
    const select = $('folderSelect');
    if (!select) return;
    select.innerHTML = db.folders.map(folder => `<option value="${esc(folder.id)}">${esc(folder.name)}</option>`).join('');
    select.value = activeFolderId;
}

function changeFolder(id) {
    if (!db.folders.some(folder => folder.id === id)) return;
    activeFolderId = id;
    saveFolderPreference(id);
    render();
}

function addFolder() {
    const name = prompt('请输入新文件夹名称');
    if (!name || !name.trim()) return;
    const cleanName = name.trim();
    if (db.folders.some(folder => folder.name.toLowerCase() === cleanName.toLowerCase())) return alert('这个文件夹已经存在');
    const folder = { id: uid(), name: cleanName };
    db.folders.push(folder);
    activeFolderId = folder.id;
    saveFolderPreference(activeFolderId);
    persist();
}

function renameFolder() {
    const folder = db.folders.find(item => item.id === activeFolderId);
    if (!folder) return;
    const name = prompt('请输入新的文件夹名称', folder.name);
    if (!name || !name.trim()) return;
    const cleanName = name.trim();
    if (db.folders.some(item => item.id !== folder.id && item.name.toLowerCase() === cleanName.toLowerCase())) return alert('这个文件夹名称已经被使用');
    folder.name = cleanName;
    persist();
}

function deleteCurrentConcert() {
    const folder = db.folders.find(item => item.id === activeFolderId);
    if (!folder) return;
    if (folderStocks().length || folderTrades().length || folderOrders().length) {
        return alert('这个演唱会还有库存、交换记录或订单，无法删除。');
    }
    if (db.folders.length === 1) return alert('请至少保留一个演唱会。');
    if (!$('tradeForm').classList.contains('hidden') || !$('stockForm').classList.contains('hidden') ||
        !$('orderForm').classList.contains('hidden')) {
        return alert('请先保存或关闭正在编辑的记录。');
    }
    if (!confirm('确定删除「' + folder.name + '」吗？')) return;

    const previousFolders = db.folders;
    db.folders = previousFolders.filter(item => item.id !== folder.id);
    activeFolderId = db.folders[0].id;
    if (persist()) {
        saveFolderPreference(activeFolderId);
    } else {
        db.folders = previousFolders;
        activeFolderId = folder.id;
        renderFolderSelect();
    }
}

function waHref(phone) { let n = String(phone || '').replace(/\D/g, ''); if (n.startsWith('0')) n = '60' + n.slice(1); return 'https://wa.me/' + n }

function safeWebHref(value) { try { const url = new URL(/^https?:\/\//i.test(String(value || '')) ? String(value) : 'https://' + String(value || '')); return ['http:', 'https:'].includes(url.protocol) ? url.href : '' } catch (e) { return '' } }

function persist() {
    let raw;
    let localWrite;
    try {
        raw = JSON.stringify(db);
        localWrite = queueStudioCache(raw);
    } catch (error) {
        alert('本机无法保存资料，请先导出 JSON 备份。');
        return false;
    }
    const saveCloud = snapshot => window.firebaseStore?.save(snapshot).catch(error => {
        console.error(error);
        $('syncStatus').textContent = 'Firebase 同步失败；数据仍保存在本机缓存。';
    });
    render();
    if (localWrite) {
        $('syncStatus').textContent = '正在保存本机资料…';
        localWrite.then(() => {
            if (window.firebaseStore) saveCloud(JSON.parse(raw));
            else $('syncStatus').textContent = '已保存到本机。';
        }, error => {
            console.error(error);
            $('syncStatus').textContent = '本机保存失败。请保留页面并导出 JSON 备份。';
        });
    } else saveCloud(db);
    return true;
}

function giveItems(t) { return Array.isArray(t.giveItems) ? t.giveItems : (t.stockId ? [{ stockId: t.stockId, qty: num(t.qty) }] : []) }

function receiveItems(t) { return Array.isArray(t.receiveItems) ? t.receiveItems : (t.receive ? [{ name: t.receive, qty: num(t.receiveQty) }] : []) }

function sums(id, source = db) { let done = 0, pending = 0; for (const t of source.trades) { const q = giveItems(t).filter(x => x.stockId === id).reduce((a, x) => a + num(x.qty), 0); if (t.status === '已完成') done += q; if (['已约定', '已确认', '已打包', '已邮寄'].includes(t.status)) pending += q } return { done, pending } }

function saleItems(order) { return Array.isArray(order.items) ? order.items : (order.stockId ? [{ stockId: order.stockId, qty: num(order.qty), price: order.price }] : []) }

function stockTotal(id, source = db) { const stock = source.stocks.find(item => item.id === id); return num(stock?.qty) + source.orders.reduce((total, order) => total + (order.type === 'sale' ? (order.status === '已取消' ? 0 : -saleItems(order).filter(item => item.stockId === id).reduce((sum, item) => sum + num(item.qty), 0)) : (order.stockId === id ? num(order.qty) : 0)), 0) }

window.stockBalancesForStaff = source => {
    const folders = new Map(source.folders.map(folder => [folder.id, folder.name]));
    return source.stocks.map(stock => {
        const count = sums(stock.id, source);
        const onHand = stockTotal(stock.id, source) - count.done;
        return { id: stock.id, folderId: stock.folderId, folder: folders.get(stock.folderId) || '',
            name: stock.name, onHand, reserved: count.pending, available: onHand - count.pending };
    });
};
