export const canViewStockBalance = access => access?.active === true && access.viewAllExchanges === true && access.name === 'ADMIN SC';

const pageLimit = 160000;

export function exchangeOverviewRows(data) {
    const stocks = new Map(data.stocks.map(item => [item.id, item.name]));
    const folders = new Map(data.folders.map(folder => [folder.id, folder.name]));
    const name = value => String(value ?? '').slice(0, 400);
    const qty = value => Math.max(0, Math.floor(Number(value) || 0));
    return data.trades.map(trade => {
        const give = Array.isArray(trade.giveItems) ? trade.giveItems : trade.stockId ? [trade] : [];
        const receive = Array.isArray(trade.receiveItems) ? trade.receiveItems : trade.receive ? [{ name: trade.receive, qty: trade.receiveQty }] : [];
        return {
            id: String(trade.id), folderId: String(trade.folderId || ''), folder: name(folders.get(trade.folderId)),
            name: name(trade.person), date: name(trade.date), method: name(trade.method || '邮寄'), status: name(trade.status),
            give: give.filter(item => item?.stockId).map(item => ({ name: name(stocks.get(item.stockId) || '已删除物料'), qty: qty(item.qty) })),
            receive: receive.filter(item => item?.name).map(item => ({ name: name(item.name), qty: qty(item.qty) })),
            downloaded: Boolean(trade.pickingListDownloaded)
        };
    });
}

function makePages(rows) {
    const pages = [];
    let page = '[';
    for (const row of rows) {
        const entry = JSON.stringify(row);
        if (entry.length >= pageLimit) throw Error('一笔交换的物料资料超过名单同步上限。');
        if (page.length + entry.length + 2 > pageLimit) {
            pages.push(page + ']');
            page = '[';
        }
        page += (page === '[' ? '' : ',') + entry;
    }
    if (page !== '[') pages.push(page + ']');
    if (pages.length > 80) throw Error('交换名单超过同步上限。');
    return pages;
}

export async function publishExchangeOverview({ dbSdk, db, sourceRef, revision, hash, raw, stockRows }) {
    const roles = dbSdk.collection(db, 'packingStaff');
    const enabled = await dbSdk.getDocsFromServer(dbSdk.query(roles, dbSdk.where('viewAllExchanges', '==', true)));
    const active = enabled.docs.filter(role => role.data().active === true);
    if (!active.length) return;
    const rows = exchangeOverviewRows(JSON.parse(raw));
    const digest = await hash(JSON.stringify(rows));
    const pages = makePages(rows);
    const stockRoles = active.filter(role => canViewStockBalance(role.data()));
    const stockDigest = stockRoles.length === 1 ? await hash(JSON.stringify(stockRows)) : null;
    const stockPages = stockDigest ? makePages(stockRows) : [];
    for (const role of active) {
        const section = dbSdk.collection(role.ref, 'exchangeOverview');
        const index = dbSdk.doc(section, 'current');
        const stockIndex = dbSdk.doc(section, 'stock-current');
        await dbSdk.runTransaction(db, async transaction => {
            const [source, permission, before, priorStock] = await Promise.all([
                transaction.get(sourceRef), transaction.get(role.ref), transaction.get(index), transaction.get(stockIndex)
            ]);
            const access = permission.data();
            if (source.data()?.revision !== revision || access?.active !== true || access.viewAllExchanges !== true) return;
            const writePages = (reference, prefix, last, nextDigest, contents) => {
                if (last?.digest === nextDigest) return;
                const prior = Number.isInteger(last?.pages) && last.pages >= 0 && last.pages <= 80 ? last.pages : 0;
                contents.forEach((records, i) => transaction.set(dbSdk.doc(section, prefix + i), { records, digest: nextDigest }));
                for (let i = contents.length; i < prior; i++) transaction.delete(dbSdk.doc(section, prefix + i));
                transaction.set(reference, { pages: contents.length, digest: nextDigest });
            };
            writePages(index, 'page-', before.data(), digest, pages);
            if (stockDigest && stockRoles[0].id === role.id && canViewStockBalance(access)) {
                writePages(stockIndex, 'stock-page-', priorStock.data(), stockDigest, stockPages);
            } else if (priorStock.exists()) {
                const count = priorStock.data()?.pages;
                if (Number.isInteger(count) && count >= 0 && count <= 80) {
                    for (let i = 0; i < count; i++) transaction.delete(dbSdk.doc(section, 'stock-page-' + i));
                }
                transaction.delete(stockIndex);
            }
        });
    }
}

export function watchExchangeOverview({ dbSdk, role, onRows, onError, onStock = null }) {
    return dbSdk.onSnapshot(dbSdk.collection(role, 'exchangeOverview'), { includeMetadataChanges: true }, snapshot => {
        if (snapshot.metadata.fromCache || snapshot.metadata.hasPendingWrites) return;
        const docs = new Map(snapshot.docs.map(doc => [doc.id, doc.data()]));
        const read = (key, prefix) => {
            const index = docs.get(key);
            if (!index) return null;
            if (!Number.isInteger(index.pages) || index.pages < 0 || index.pages > 80) throw Error('云端名单索引无法读取。');
            return Array.from({ length: index.pages }, (_, i) => {
                const page = docs.get(prefix + i);
                if (page?.digest !== index.digest) throw Error('云端名单尚未同步完整。');
                const rows = JSON.parse(page.records);
                if (!Array.isArray(rows)) throw Error('云端名单格式有误。');
                return rows;
            }).flat();
        };
        try { onRows(read('current', 'page-')); }
        catch (error) { onError(error.message); }
        if (onStock) {
            try { onStock(read('stock-current', 'stock-page-')); }
            catch (error) { onStock(null, error.message); }
        }
    }, () => {
        onError('无法读取交换名单，请重新登录。');
        onStock?.(null, '无法读取库存余额，请重新登录。');
    });
}
