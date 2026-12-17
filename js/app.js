// Navigation, rendering, and stock/trade forms.



function statusPillClass(status) { return status === '已完成' ? 'status-complete' : status === '已取消' ? 'status-cancelled' : '' }
function statusFieldClass(status) { return status === '已完成' ? 'field-complete' : status === '已取消' ? 'field-cancelled' : '' }

function go(id) { document.querySelectorAll('.tab[data-tab]').forEach(button => { const active = button.dataset.tab === id; $(button.dataset.tab).classList.toggle('hidden', !active); button.classList.toggle('active', active) }); window.scrollTo(0, 0); render(); if (id === 'packing') renderPickingPage() }

function render() { renderFolderSelect(); let total = 0, done = 0, pending = 0; folderStocks().forEach(s => { const a = sums(s.id); total += stockTotal(s.id); done += a.done; pending += a.pending }); $('sTotal').textContent = total; $('sDone').textContent = done; $('sPending').textContent = pending; $('sAvailable').textContent = total - done - pending; renderStockList(); renderTradeList(); $('reportList').innerHTML = folderStocks().map(s => { const a = sums(s.id); return `<div class="panel"><strong>${esc(s.name)}</strong><div class="summary" style="margin-top:9px">库存总数：${stockTotal(s.id)}　｜　已交换：${a.done}<br>待完成：${a.pending}　｜　实际剩余：${stockTotal(s.id) - a.done}<br><b>可交换：${stockTotal(s.id) - a.done - a.pending}</b></div></div>` }).join('') || '<div class="empty">添加物料后自动生成库存报表</div>'; let received = new Map(); folderTrades().forEach(t => receiveItems(t).forEach(x => { if (x.name) received.set(x.name, (received.get(x.name) || 0) + num(x.qty)) })); const receivedSorted = [...received.entries()].sort((a,b) => b[1]-a[1] || a[0].localeCompare(b[0], 'zh-Hans')); const receivedSummary = $('receivedSummary'); if (receivedSummary) receivedSummary.textContent = '收到的物料 · '+receivedSorted.length+' 种 / '+receivedSorted.reduce((sum, entry) => sum+entry[1],0)+' 份'; $('receivedList').innerHTML = receivedSorted.map(([name, q]) => `<div class="item"><div class="main"><strong>${esc(name)}</strong></div><span class="pill" style="font-weight:700">${q} 份</span></div>`).join('') || '<p>尚无收到物料记录</p>'; renderOrders(); renderQuery(); renderMailingTrades(); renderPackingOrders() }



function renderOrders() { const orders = folderOrders().slice().sort((a, b) => String(b.date || '').localeCompare(String(a.date || ''))); $('orderCount').textContent = `共 ${orders.length} 笔进货 / 销售记录`; $('orderList').innerHTML = orders.map(order => { const sale = order.type === 'sale', items = sale ? saleItems(order) : [{ stockId: order.stockId, qty: order.qty }], details = items.map(item => `${esc(db.stocks.find(stock => stock.id === item.stockId)?.name || '已删除物料')} × ${num(item.qty)}${sale && item.price != null ? `（${Number(item.price).toFixed(2)}）` : ''}`).join('、'), total = sale ? items.reduce((sum, item) => sum + num(item.qty) * (Number(item.price) || 0), 0) : 0; return `<div class="item ${sale ? statusFieldClass(order.status === '已约定' ? '已下单' : order.status) : ''}"><div class="main"><strong><span class="pill">${sale ? '销售' : '入库'}</span> ${details}</strong><div class="muted">${esc(order.date ? formatDate(order.date) : '未填写日期')}${(order.party || order.supplier) ? ` · ${sale ? '客人' : '供应商'}：${esc(order.party || order.supplier)}` : ''}${sale ? ` · ${esc(order.status === '已约定' ? '已下单' : (order.status || '已下单'))} · ${esc(order.method || '')}${order.address ? ` · 地址：${esc(order.address)}` : ''}${order.account ? ` · ${esc(order.account)}` : ''}${order.igLink && safeWebHref(order.igLink) ? ` · <a href="${esc(safeWebHref(order.igLink))}" target="_blank" rel="noopener noreferrer">IG 链接</a>` : ''}${order.phone ? ` · 电话 <a href="${waHref(order.phone)}" target="_blank" rel="noopener noreferrer">${esc(order.phone)}</a>` : ''}${order.wechat ? ` · 微信 ${esc(order.wechat)}` : ''} · 总价 ${total.toFixed(2)}` : ''}${order.note ? ` · ${esc(order.note)}` : ''}</div></div><button class="icon" onclick="openOrder('${esc(order.id)}')" aria-label="编辑">✎</button></div>` }).join('') || '<div class="empty">还没有进货或销售记录</div>' }

function closeOrder() { $('orderForm').classList.add('hidden') }

function syncOrderMethod() { const mailing = $('orderMethod').value === '邮寄'; $('orderAddressWrap').classList.toggle('hidden', !mailing); $('orderAddress').required = mailing }

function renderSaleItems(items = []) { const stocks = folderStocks(); const stockOptions = stocks.map(stock => `<option value="${esc(stock.id)}">${esc(stock.name)}</option>`).join(''); $('saleItemRows').innerHTML = (items.length ? items : [{ stockId: stocks[0]?.id, qty: 1, price: '' }]).map((item, index) => `<div class="panel saleItemRow" style="margin:8px 0;padding:12px"><label>物料 ${index + 1}</label><select class="saleStock">${stockOptions}</select><label>数量 *</label><input class="saleQty" type="number" min="1" step="1" value="${num(item.qty) || 1}" oninput="updateSaleTotal()"><label>单价（手动填写）*</label><input class="salePrice" type="number" min="0" step="0.01" value="${item.price ?? ''}" placeholder="例：25.00" oninput="updateSaleTotal()"><button type="button" class="btn danger" onclick="this.closest('.saleItemRow').remove();updateSaleTotal()">移除此物料</button></div>`).join(''); [...$('saleItemRows').querySelectorAll('.saleStock')].forEach((select, i) => { select.value = items[i]?.stockId || stocks[0]?.id || '' }); updateSaleTotal() }

function addSaleItem() { const items = [...$('saleItemRows').querySelectorAll('.saleItemRow')].map(row => ({ stockId: row.querySelector('.saleStock').value, qty: row.querySelector('.saleQty').value, price: row.querySelector('.salePrice').value })); items.push({ stockId: folderStocks()[0]?.id, qty: 1, price: '' }); renderSaleItems(items) }

function updateSaleTotal() { const total = [...$('saleItemRows').querySelectorAll('.saleItemRow')].reduce((sum, row) => sum + (Number(row.querySelector('.saleQty').value) || 0) * (Number(row.querySelector('.salePrice').value) || 0), 0); $('saleTotal').textContent = total.toFixed(2) }

function syncOrderType() { const sale = $('orderType').value === 'sale'; $('restockFields').classList.toggle('hidden', sale); $('saleFields').classList.toggle('hidden', !sale); $('orderParty').required = sale; if (sale && !$('saleItemRows').children.length) renderSaleItems(); syncOrderMethod() }

function openOrder(id = '') { if (!folderStocks().length) return alert('请先在当前文件夹新增至少一种物料'); go('orders'); const order = db.orders.find(item => item.id === id); $('orderForm').classList.remove('hidden'); $('orderFormTitle').textContent = order ? '编辑订单' : '新增订单'; $('orderId').value = id; $('orderStock').innerHTML = folderStocks().map(stock => `<option value="${esc(stock.id)}" ${stock.id === order?.stockId ? 'selected' : ''}>${esc(stock.name)}</option>`).join(''); $('orderType').value = order ? (order.type === 'sale' ? 'sale' : 'restock') : 'sale'; if (order?.type === 'sale') renderSaleItems(saleItems(order)); else renderSaleItems(); $('orderQty').value = order?.qty ?? ''; $('orderDate').value = order?.date || new Date().toLocaleDateString('en-CA'); $('orderParty').value = order?.party || ''; $('orderSupplier').value = order?.supplier || (order?.type !== 'sale' ? order?.party || '' : ''); $('orderMethod').value = order?.method || '邮寄'; $('orderAddress').value = order?.address || ''; $('orderAccount').value = order?.account || ''; $('orderIgLink').value = order?.igLink || ''; $('orderPhone').value = order?.phone || ''; $('orderWechat').value = order?.wechat || ''; $('orderStatus').value = order?.status === '已约定' ? '已下单' : (order?.status || '已下单'); $('orderNote').value = order?.note || ''; syncOrderType(); $('deleteOrder').classList.toggle('hidden', !order); $('orderForm').scrollIntoView({ behavior: 'smooth', block: 'start' }) }

function saveOrder() { const id = $('orderId').value, type = $('orderType').value, previous = db.orders.find(order => order.id === id), index = db.orders.findIndex(order => order.id === id); let order; if (type === 'sale') { const items = [...$('saleItemRows').querySelectorAll('.saleItemRow')].map(row => ({ stockId: row.querySelector('.saleStock').value, qty: Number(row.querySelector('.saleQty').value), price: Number(row.querySelector('.salePrice').value) })); if (!$('orderParty').value.trim()) return alert('请填写客人姓名'); if (!items.length || items.some(item => !item.stockId || !Number.isInteger(item.qty) || item.qty < 1 || !Number.isFinite(item.price) || item.price < 0)) return alert('请为每种售卖物料填写有效数量和单价'); if ($('orderMethod').value === '邮寄' && !$('orderAddress').value.trim()) return alert('邮寄订单请填写收件地址'); order = { id: id || uid(), folderId: previous?.folderId || activeFolderId, type, items, party: $('orderParty').value.trim(), account: $('orderAccount').value.trim(), igLink: $('orderIgLink').value.trim(), phone: $('orderPhone').value.trim(), wechat: $('orderWechat').value.trim(), status: $('orderStatus').value, method: $('orderMethod').value, address: $('orderAddress').value.trim(), date: $('orderDate').value, note: $('orderNote').value.trim() } } else { const stockId = $('orderStock').value, qty = Number($('orderQty').value); if (!stockId || !Number.isInteger(qty) || qty < 1) return alert('请选择物料并填写有效入库数量'); order = { id: id || uid(), folderId: previous?.folderId || activeFolderId, type, stockId, qty, supplier: $('orderSupplier').value.trim(), date: $('orderDate').value, note: $('orderNote').value.trim() } } if (type === 'sale' && previous?.packingTradeId) order.packingTradeId = previous.packingTradeId; if (index < 0) db.orders.push(order); else db.orders[index] = order; const affectedStocks = new Set([...(previous ? (previous.type === 'sale' ? saleItems(previous).map(item => item.stockId) : [previous.stockId]) : []), ...(type === 'sale' ? saleItems(order).map(item => item.stockId) : [order.stockId])]); const invalid = [...affectedStocks].some(stockId => { const reserved = sums(stockId); return stockTotal(stockId) < reserved.done + reserved.pending }); if (invalid) { if (index < 0) db.orders.pop(); else db.orders[index] = previous; return alert('此订单会让库存低于零或低于已交换 / 待完成交换数量，未保存。') } if (persist()) closeOrder() }

function deleteOrder() { const id = $('orderId').value, index = db.orders.findIndex(order => order.id === id); if (index < 0) return; const order = db.orders[index], sale = order.type === 'sale'; if (!confirm(`确定删除这笔${sale ? '销售' : '进货'}记录吗？库存会相应${sale ? '增加' : '减少'}。`)) return; db.orders.splice(index, 1); const stockIds = sale ? saleItems(order).map(item => item.stockId) : [order.stockId]; if (stockIds.some(stockId => stockTotal(stockId) < sums(stockId).done + sums(stockId).pending)) { db.orders.splice(index, 0, order); return alert('删除后库存会低于已交换或待完成交换数量，订单未删除。') } persist(); closeOrder() }

function renderQuery() { const state = $('queryStatus').value, from = $('queryDateFrom').value, to = $('queryDateTo').value; const matches = folderTrades().filter(t => (!state || t.status === state) && (!from || String(t.date || '') >= from) && (!to || String(t.date || '') <= to)).slice().sort((a, b) => String(b.date || '').localeCompare(String(a.date || ''))); $('queryCount').textContent = `找到 ${matches.length} 笔交换记录`; $('queryTradeList').innerHTML = matches.map(t => `<div class="item ${statusFieldClass(t.status)}"><div class="main"><strong>${esc(t.person || '未填写对象')} <span class="pill ${statusPillClass(t.status)}">${esc(t.status || '')}</span></strong><div class="muted">日期：${esc(t.date ? formatDate(t.date) : '未填写')} · ${esc(t.account || '未填写 IG')}${t.igLink && safeWebHref(t.igLink) ? ` · <a href="${esc(safeWebHref(t.igLink))}" target="_blank" rel="noopener noreferrer">IG 链接</a>` : ''}</div><div class="qty">送出：${giveItems(t).map(x => `${esc(db.stocks.find(s => s.id === x.stockId)?.name || '已删除物料')} × ${num(x.qty)}`).join('、') || '无'}</div><div class="muted">收到：${receiveItems(t).map(x => `${esc(x.name)} × ${num(x.qty)}`).join('、') || '未填写'}</div></div><button class="icon" onclick="openTrade('${esc(t.id)}')" aria-label="编辑">✎</button></div>`).join('') || '<div class="empty">没有符合筛选条件的交换记录</div>' }

function clearQueryFilters() { $('queryStatus').value = ''; $('queryDateFrom').value = ''; $('queryDateTo').value = ''; renderQuery() }

function closeStock() { $('stockForm').classList.add('hidden') }

function openStock(id = '') { go('stock'); const s = db.stocks.find(s => s.id === id); $('stockForm').classList.remove('hidden'); $('stockFormTitle').textContent = s ? '编辑物料' : '新增物料'; $('stockId').value = id; $('stockName').value = s?.name || ''; $('stockQty').value = s?.qty ?? ''; $('stockNote').value = s?.note || ''; $('stockPhoto').value = ''; photoData = s?.photo || ''; $('preview').src = photoData; $('preview').style.display = photoData ? 'block' : 'none'; $('deleteStock').classList.toggle('hidden', !s); $('stockForm').scrollIntoView({ behavior: 'smooth', block: 'start' }) }

function loadPhoto(input) { const f = input.files[0]; if (!f) return; const reader = new FileReader(); reader.onload = () => { const img = new Image(); img.onload = () => { const c = document.createElement('canvas'); const scale = Math.min(1, 700 / Math.max(img.width, img.height)); c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); photoData = c.toDataURL('image/jpeg', .7); $('preview').src = photoData; $('preview').style.display = 'block' }; img.src = reader.result }; reader.readAsDataURL(f) }

function saveStock() { const id = $('stockId').value, name = $('stockName').value.trim(), qty = $('stockQty').value; if (!name || qty === '' || !Number.isInteger(Number(qty)) || Number(qty) < 0) return alert('请填写名称和有效的初始数量'); const obj = { id: id || uid(), name, qty: num(qty), photo: photoData, folderId: db.stocks.find(s => s.id === id)?.folderId || activeFolderId, note: $('stockNote').value }; const previous = db.stocks.find(s => s.id === id), idx = db.stocks.findIndex(s => s.id === id); if (idx < 0) db.stocks.push(obj); else db.stocks[idx] = obj; if (stockTotal(obj.id) < sums(obj.id).done + sums(obj.id).pending) { if (idx < 0) db.stocks.pop(); else db.stocks[idx] = previous; return alert('初始库存不能低于已销售或待完成交换数量。') } if (persist()) closeStock() }

function deleteStock() { const id = $('stockId').value; if (db.trades.some(t => giveItems(t).some(item => item.stockId === id)) || db.orders.some(order => order.type === 'sale' ? saleItems(order).some(item => item.stockId === id) : order.stockId === id)) return alert('这款物料已有交换或补货记录，请先删除关联记录'); if (confirm('确定删除这款物料吗？')) { db.stocks = db.stocks.filter(s => s.id !== id); persist(); closeStock() } }

function closeTrade() {
    $('tradeForm').classList.add('hidden');
    if ($('packingPhoto')) {
        $('packingPhoto').value = $('packingCameraPhoto').value = '';
        showPackingPhotoPreview();
    }
}

function openTrade(id = '', showPacking = false) { if (!folderStocks().length) return alert('请先在当前文件夹新增至少一种物料'); go('trades'); const t = db.trades.find(t => t.id === id); $('tradeForm').classList.remove('hidden'); $('tradeFormTitle').textContent = t ? '编辑交换' : '新增交换'; $('tradeId').value = id; resetTradeQuickFill(Boolean(t)); $('tradePerson').value = t?.person || ''; $('tradeAccount').value = t?.account || ''; $('tradeIgLink').value = t?.igLink || ''; $('tradePhone').value = t?.phone || ''; $('tradeWechat').value = t?.wechat || ''; $('tradeMethod').value = t ? (t.method || '邮寄') : '场地互换'; $('tradeStatus').value = t?.status || '已约定'; $('tradeChecked').checked = (t?.status === '已完成'); $('tradeDate').value = t?.date || new Date().toLocaleDateString('en-CA'); $('tradeNote').value = t?.note || ''; renderTradeRows('give', t ? giveItems(t) : [{ stockId: folderStocks()[0].id, qty: 1 }]); renderTradeRows('get', t ? receiveItems(t) : []); $('deleteTrade').classList.toggle('hidden', !t); renderPackingOrders(); openPackingCounts(t); const target = showPacking ? $('packingSop') : $('tradeForm'); if (showPacking) target.open = true; target.scrollIntoView({ behavior: 'smooth', block: 'start' }); if (showPacking) target.querySelector('summary').focus({ preventScroll: true }) }

function renderTradeRows(type, items) { const box = $(type === 'give' ? 'giveRows' : 'getRows'); box.innerHTML = (items.length ? items : [type === 'give' ? { stockId: folderStocks()[0]?.id, qty: 1 } : { name: '', qty: 1 }]).map((x, i) => `<div class="row tradeRow" style="margin:8px 0">${type === 'give' ? `<select class="rowMaterial" aria-label="送出物料">${x.stockId ? '' : `<option value="" selected>请选择：${esc(x.name || '送出物料')}</option>`}${folderStocks().map(s => `<option value="${esc(s.id)}" ${s.id === x.stockId ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select>` : `<input class="rowMaterial" placeholder="物料名称" value="${esc(x.name || '')}">`}<input class="rowQty" type="number" min="1" step="1" value="${num(x.qty) || 1}" oninput="updateTotals()"><button type="button" class="icon" onclick="this.parentElement.remove();updateTotals()">×</button></div>`).join(''); updateTotals() }

function addTradeRow(type) { const box = $(type === 'give' ? 'giveRows' : 'getRows'), row = type === 'give' ? { stockId: folderStocks()[0]?.id, qty: 1 } : { name: '', qty: 1 }; box.insertAdjacentHTML('beforeend', renderTradeRowHTML(type, row)); updateTotals() }

function renderTradeRowHTML(type, x) { return `<div class="row tradeRow" style="margin:8px 0">${type === 'give' ? `<select class="rowMaterial">${folderStocks().map(s => `<option value="${esc(s.id)}" ${s.id === x.stockId ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select>` : `<input class="rowMaterial" placeholder="物料名称" value="${esc(x.name || '')}">`}<input class="rowQty" type="number" min="1" step="1" value="${num(x.qty) || 1}" oninput="updateTotals()"><button type="button" class="icon" onclick="this.parentElement.remove();updateTotals()">×</button></div>` }

function updateTotals() { for (const [type, id] of [['give', 'giveTotal'], ['get', 'getTotal']]) { const box = $(type === 'give' ? 'giveRows' : 'getRows'); $(id).textContent = [...box.querySelectorAll('.rowQty')].reduce((a, x) => a + (Number(x.value) || 0), 0) } }

function readTradeRows(type) { const box = $(type === 'give' ? 'giveRows' : 'getRows'); return [...box.querySelectorAll('.tradeRow')].map(r => ({ value: r.querySelector('.rowMaterial').value.trim(), qty: Number(r.querySelector('.rowQty').value) })).filter(x => x.value && Number.isInteger(x.qty) && x.qty > 0).map(x => type === 'give' ? { stockId: x.value, qty: x.qty } : { name: x.value, qty: x.qty }) }

function toggleTradeChecked() { $('tradeStatus').value = $('tradeChecked').checked ? '已完成' : '已约定' }

function syncTradeChecked() { $('tradeChecked').checked = $('tradeStatus').value === '已完成' }


function exchangeKey(value) {
    return String(value ?? '').normalize('NFKC').toLowerCase().replace(/\s+/g, '');
}
function exchangeIdentity(t) {
    const digits = exchangeKey(t.phone).replace(/\D/g, '').replace(/^0060|^60/, '0');
    const handle = exchangeKey(t.account).replace(/^@/, '');
    return {
        name: exchangeKey(t.person),
        phone: digits.length >= 8 ? digits : '',
        ig: handle,
        link: exchangeKey(t.igLink).split(/[?#]/)[0].replace(/\/$/, ''),
        wechat: exchangeKey(t.wechat)
    };
}
function exchangeBasket(items, outgoing) {
    const totals = new Map();
    for (const item of items) {
        const key = outgoing ? String(item.stockId) : exchangeKey(item.name);
        totals.set(key, (totals.get(key) || 0) + Number(item.qty));
    }
    return JSON.stringify([...totals].sort(([a],[b]) => a.localeCompare(b)));
}
function exchangeRisk(a,b) {
    if (a === b || a.folderId !== b.folderId || [a.status,b.status].includes('已取消')) return '';
    if (a.date && b.date && a.date !== b.date) return '';
    const x = exchangeIdentity(a), y = exchangeIdentity(b);
    const keys = Object.keys(x).filter(k => x[k] && y[k]);
    if (!keys.some(k => x[k] === y[k])) return '';
    const same = keys.every(k => x[k] === y[k]) && x.name && y.name &&
        (a.date || '') === (b.date || '') && (a.method || '邮寄') === (b.method || '邮寄') &&
        exchangeBasket(giveItems(a),true) === exchangeBasket(giveItems(b),true) &&
        exchangeBasket(receiveItems(a)) === exchangeBasket(receiveItems(b));
    return same ? '重复互换' : '疑似重复，请核对';
}
function duplicateMarkers(trades) {
    const flags = new Map();
    for (const t of trades) {
        const matches = [];
        for (const other of trades) {
            const reason = exchangeRisk(t,other);
            if (reason) matches.push({other,reason});
        }
        if (!matches.length) continue;
        const first = matches.find(m => m.reason === '重复互换') || matches[0];
        const key = JSON.stringify(matches.map(m=>[m.other.id,m.reason]).sort());
        let pinned = true;
        try { pinned = localStorage.getItem('qimiao.reviewed.' + t.id) !== key; } catch {}
        flags.set(t,{...first,key,pinned});
    }
    return flags;
}
function returnEditedTrade(t) {
    const flag = duplicateMarkers(folderTrades()).get(t);
    try {
        if (flag) localStorage.setItem('qimiao.reviewed.' + t.id,flag.key);
        else localStorage.removeItem('qimiao.reviewed.' + t.id);
    } catch {}
    renderTradeList();
}
function exchangeWarning(flag) {
    return flag ? '<div style="font-weight:800;color:#fff;background:#b51229;padding:5px 9px;border-radius:7px;margin-bottom:6px;width:fit-content;overflow-wrap:anywhere">🚩 ' + flag.reason + ' · ' + esc(flag.other.person) + '</div>' : '';
}
function checkExchangeSave(obj, original, trades) {
    const matches = trades.filter(t => t !== original && exchangeRisk(obj,t));
    const exact = matches.find(t => exchangeRisk(obj,t) === '重复互换');
    if (exact && (!original || exchangeRisk(original,exact) !== '重复互换')) {
        alert('重复互换，未保存，也未扣库存。请编辑已有记录：' + exact.person);
        return false;
    }
    return !matches.length || confirm('⚠️ 请核对已有互换：' + matches.map(t=>t.person).join('、') +
        (original ? '\n仍要更新当前记录吗？' : '\n确定为另一笔互换并另扣库存吗？'));
}

function saveTrade() { if ([...$('giveRows').querySelectorAll('.rowMaterial')].some(select => !select.value)) return alert('请先为每一项送出物料选择库存，或移除该行。'); const id = $('tradeId').value, person = $('tradePerson').value.trim(), give = readTradeRows('give'), receive = readTradeRows('get'); if (!person || !give.length) return alert('请填写交换对象，并至少添加一项送出物料'); const obj = { id: id || uid(), folderId: db.trades.find(t => t.id === id)?.folderId || activeFolderId, person, account: $('tradeAccount').value.trim(), igLink: $('tradeIgLink').value.trim(), phone: $('tradePhone').value.trim(), wechat: $('tradeWechat').value.trim(), method: $('tradeMethod').value, giveItems: give, receiveItems: receive, status: $('tradeStatus').value, date: $('tradeDate').value, note: $('tradeNote').value }; const original = db.trades.find(t => t.id === id), idx = db.trades.findIndex(t => t.id === id); if (!checkExchangeSave(obj,original,db.trades)) return; obj.packingCounts = readPackingCounts(give); if (original?.receivedWebsiteSubmissionId) { obj.receivedWebsiteSubmissionId = original.receivedWebsiteSubmissionId; obj.receivedWebsiteAt = original.receivedWebsiteAt; if (original.receivedWebsiteSignature) obj.receivedWebsiteSignature = original.receivedWebsiteSignature; } if (idx < 0) db.trades.push(obj); else db.trades[idx] = {...original,...obj}; const over = give.some(x => { const stock = db.stocks.find(s => s.id === x.stockId), a = sums(x.stockId); return stock && a.done + a.pending > stockTotal(stock.id) }); if (over && !confirm('这会让「可交换数量」变成负数，仍然保存吗？')) { if (idx < 0) db.trades.pop(); else db.trades[idx] = original; return } if (persist()) { closeTrade(); if (original) returnEditedTrade(db.trades[idx]); if (!original) window.dispatchEvent(new CustomEvent('qimiao:trade-created', { detail: { id: obj.id, folderId: obj.folderId, person: obj.person } })) } }

function deleteTrade() { if (confirm('确定删除这笔交换记录吗？')) { const tradeId = $('tradeId').value; const previousTrades = db.trades; const previousOrders = db.orders; db.trades = previousTrades.filter(t => t.id !== tradeId); db.orders = previousOrders.map(order => { if (order.packingTradeId !== tradeId) return order; const { packingTradeId, ...remaining } = order; return remaining; }); if (persist()) closeTrade(); else { db.trades = previousTrades; db.orders = previousOrders; } } }


function renderMailingTrades() {
    const trades = folderTrades().filter(t => (t.method || '邮寄') === '邮寄').slice().reverse();
    const statuses = ['已确认', '已打包', '已邮寄'];
    const card = t => `<div class="item ${statusFieldClass(t.status)}"><div class="main"><strong>${esc(t.person || '未填写对象')} <span class="pill ${statusPillClass(t.status)}">${esc(t.status || '')}</span></strong><div class="muted">${esc(t.account || '未填写 IG')} · ${t.igLink && safeWebHref(t.igLink) ? `<a href="${esc(safeWebHref(t.igLink))}" target="_blank" rel="noopener noreferrer">IG 链接</a> · ` : ''}${t.phone ? `电话 <a href="${waHref(t.phone)}" target="_blank" rel="noopener noreferrer">${esc(t.phone)}</a>` : '电话 未填写'} · 微信 ${esc(t.wechat || '未填写')} · ${esc(t.date ? formatDate(t.date) : '未填写日期')}</div><div class="qty">送出：${giveItems(t).map(x => `${esc(db.stocks.find(s => s.id === x.stockId)?.name || '已删除物料')} × ${num(x.qty)}`).join('、') || '无'}</div><div class="muted">收到：${receiveItems(t).map(x => `${esc(x.name)} × ${num(x.qty)}`).join('、') || '未填写'}</div>${t.note ? `<div class="muted">备注：${esc(t.note)}</div>` : ''}</div><button class="icon" onclick="openTrade('${esc(t.id)}')" aria-label="编辑">✎</button></div>`;
    const sections = statuses.map(status => {
        const matches = trades.filter(t => t.status === status);
        return `<div class="panel"><h2>${status} (${matches.length})</h2>${matches.map(card).join('') || '<p class="muted">暂无记录</p>'}</div>`;
    });
    const other = trades.filter(t => !statuses.includes(t.status));
    sections.push(`<div class="panel"><h2>其他邮寄记录 (${other.length})</h2>${other.map(card).join('') || '<p class="muted">暂无记录</p>'}</div>`);
    $('mailingTradeList').innerHTML = trades.length ? sections.join('') : '<div class="empty">还没有邮寄交换记录 📮</div>';
}



function renderStockList() {
    const sq = $('stockSearch').value.trim().toLowerCase(); $('stockList').innerHTML = folderStocks().filter(s => s.name.toLowerCase().includes(sq)).map(s => { const a = sums(s.id); return `<div class="item" data-stock-row="${esc(s.id)}"><div>${s.photo ? `<img class="thumb" src="${s.photo}" alt="">` : '<div class="thumb">🎁</div>'}</div><div class="main"><strong>${esc(s.name)}</strong><div class="muted">库存 ${stockTotal(s.id)} · 已交换 ${a.done} · 待完成 ${a.pending}</div><div class="chip">可交换 ${stockTotal(s.id) - a.done - a.pending}</div></div><button class="icon" onclick="openStock('${s.id}')" aria-label="编辑">✎</button><button class="icon" type="button" data-stock-handle aria-label="调整 ${esc(s.name)} 的顺序" title="拖动排序，或用上下方向键" style="touch-action:none;cursor:grab;min-width:44px;min-height:44px">☰</button></div>` }).join('') || '<div class="empty">还没有物料，点击「新增」开始 🌸</div>';
}

const stockList = $('stockList');
let stockDrag;

function saveVisibleStockOrder() {
    const ids = [...stockList.querySelectorAll('[data-stock-row]')].map(row => row.dataset.stockRow);
    const visibleIds = new Set(ids);
    const matching = folderStocks().filter(stock => visibleIds.has(stock.id));
    if (matching.length !== ids.length || matching.every((stock, index) => stock.id === ids[index])) return;
    const byId = new Map(matching.map(stock => [stock.id, stock]));
    const previous = db.stocks;
    let index = 0;
    db.stocks = previous.map(stock => stock.folderId === activeFolderId && visibleIds.has(stock.id)
        ? byId.get(ids[index++])
        : stock);
    if (!persist()) {
        db.stocks = previous;
        renderStockList();
    }
}

stockList.addEventListener('pointerdown', event => {
    const handle = event.target.closest('[data-stock-handle]');
    if (!handle || !event.isPrimary || event.button !== 0) return;
    const row = handle.closest('[data-stock-row]');
    stockDrag = { row, pointerId: event.pointerId, folderId: activeFolderId };
    stockList.setPointerCapture(event.pointerId);
    row.style.opacity = '0.65';
});

stockList.addEventListener('pointermove', event => {
    if (stockDrag?.pointerId !== event.pointerId || !stockDrag.row.isConnected) return;
    const target = document.elementFromPoint(event.clientX, event.clientY)?.closest('[data-stock-row]');
    const row = stockDrag.row;
    if (!target || target === row || target.parentElement !== stockList) return;
    const bounds = target.getBoundingClientRect();
    const after = event.clientY >= bounds.top + bounds.height / 2;
    const adjacent = after ? target.nextElementSibling : target;
    if (adjacent !== row) stockList.insertBefore(row, adjacent);
});

function finishStockDrag(event) {
    if (stockDrag?.pointerId !== event.pointerId) return;
    const { row, folderId } = stockDrag;
    stockDrag = undefined;
    if (!row.isConnected) return;
    row.style.opacity = '';
    if (event.type === 'pointerup' && activeFolderId === folderId) saveVisibleStockOrder();
    else renderStockList();
}

stockList.addEventListener('pointerup', finishStockDrag);
stockList.addEventListener('pointercancel', finishStockDrag);
stockList.addEventListener('lostpointercapture', finishStockDrag);
stockList.addEventListener('keydown', event => {
    const handle = event.target.closest('[data-stock-handle]');
    if (!handle || !['ArrowUp', 'ArrowDown'].includes(event.key)) return;
    event.preventDefault();
    const row = handle.closest('[data-stock-row]');
    const up = event.key === 'ArrowUp';
    const adjacent = up ? row.previousElementSibling : row.nextElementSibling;
    if (!adjacent) return;
    const id = row.dataset.stockRow;
    stockList.insertBefore(row, up ? adjacent : adjacent.nextElementSibling);
    saveVisibleStockOrder();
    [...stockList.querySelectorAll('[data-stock-row]')].find(item => item.dataset.stockRow === id)
        ?.querySelector('[data-stock-handle]').focus();
});


function packingOrderSummary(order) {
    const items = saleItems(order);
    const stockNames = new Map(db.stocks.map(stock => [stock.id, stock.name]));
    const summary = items.map(item => (stockNames.get(item.stockId) || '已删除物料') + ' × ' + num(item.qty)).join('、');
    const total = items.reduce((sum, item) => sum + num(item.qty) * (Number(item.price) || 0), 0);
    return summary + ' · RM' + total.toFixed(2);
}

function currentPackingTrade() {
    return folderTrades().find(trade => trade.id === $('tradeId').value);
}

function packingOrderChoices(trade) {
    return folderOrders().filter(order => order.type === 'sale' &&
        order.status !== '已取消' && !order.packingTradeId)
        .sort((a, b) => Number(b.party === trade.person) - Number(a.party === trade.person) ||
            String(b.date || '').localeCompare(String(a.date || '')));
}

function renderPackingOrders() {
    const fieldset = $('tradePackingOrders');
    if (!fieldset) return;
    const trade = currentPackingTrade();
    fieldset.classList.toggle('hidden', !trade);
    if (!trade) return;

    const list = $('tradePackingList');
    list.replaceChildren();
    const orders = folderOrders().filter(order => order.type === 'sale' && order.packingTradeId === trade.id);
    if (!orders.length) list.textContent = '暂时没有一起打包的订单。';
    for (const order of orders) {
        const row = document.createElement('div');
        row.className = 'item';
        const details = document.createElement('div');
        details.className = 'main';
        details.textContent = [order.party, formatDate(order.date), order.status, packingOrderSummary(order)]
            .filter(Boolean).join(' · ');
        const view = document.createElement('button');
        view.type = 'button';
        view.className = 'btn alt';
        view.textContent = '查看订单';
        view.onclick = () => openOrder(order.id);
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.className = 'btn alt';
        remove.textContent = '移出打包';
        remove.onclick = () => setPackingTrade(order.id, false);
        row.append(details, view, remove);
        list.append(row);
    }

    const select = $('tradePackingSelect');
    const selected = select.value;
    const choices = packingOrderChoices(trade);
    select.replaceChildren(new Option(choices.length ? '请选择订单' : '暂无可选订单', ''),
        ...choices.map(order => new Option([order.party, formatDate(order.date), packingOrderSummary(order)]
            .filter(Boolean).join(' · '), order.id)));
    if (choices.some(order => order.id === selected)) select.value = selected;
    select.disabled = $('tradePackingAdd').disabled = !choices.length;
}

function addPackingOrder() {
    const orderId = $('tradePackingSelect').value;
    if (!orderId) return $('tradePackingSelect').focus();
    setPackingTrade(orderId, true);
}

function setPackingTrade(orderId, add) {
    const trade = currentPackingTrade();
    if (!trade) return;
    const index = db.orders.findIndex(order => order.id === orderId && order.folderId === trade.folderId);
    const previous = db.orders[index];
    if (!previous || previous.type !== 'sale') return;
    if (add && (previous.packingTradeId || previous.status === '已取消')) return;
    if (!add && previous.packingTradeId !== trade.id) return;
    if (add && previous.party !== trade.person &&
        !confirm('把「' + previous.party + '」的订单与「' + trade.person + '」的互换一起打包？')) return;
    const { packingTradeId, ...order } = previous;
    if (add) order.packingTradeId = trade.id;
    db.orders[index] = order;
    if (!persist()) db.orders[index] = previous;
}


function tradeNameOrder() {
    return localStorage.getItem('qimiao_trade_name_order') === 'asc' ? 'asc' : 'desc';
}

function orderedTrades() {
    const direction = tradeNameOrder() === 'asc' ? 1 : -1;
    return folderTrades().slice().reverse().sort((a, b) => {
        const left = String(a.person ?? '').trim();
        const right = String(b.person ?? '').trim();
        if (!left || !right) return Number(!left) - Number(!right);
        return direction * left.localeCompare(right, 'zh-Hans-CN', { sensitivity: 'base', numeric: true });
    });
}

function setTradeNameOrder(order) {
    localStorage.setItem('qimiao_trade_name_order', order);
    $('tradeListDisclosure').open = true;
    renderTradeList();
}

function renderTradeList() {
    const order = tradeNameOrder();
    const flags = duplicateMarkers(folderTrades());
    const summary = $('tradeListDisclosure')?.querySelector('summary');
    if (summary) summary.innerHTML = '交换记录名单' + (flags.size ? ' <span style="display:inline-block;background:#b51229;color:white;border-radius:20px;padding:3px 10px;font-size:14px">🚩 重复待核对 · ' + flags.size + ' 条</span>' : '');
    $('tradeOrderAsc')?.setAttribute('aria-pressed', String(order === 'asc'));
    $('tradeOrderDesc')?.setAttribute('aria-pressed', String(order === 'desc'));
    const methodFilter = $('tradeMethodFilter')?.value || '';
    const tq = $('tradeSearch').value.trim().toLowerCase(); $('tradeList').innerHTML = orderedTrades().sort((a,b)=>Number(!!flags.get(b)?.pinned)-Number(!!flags.get(a)?.pinned)).filter(t => !methodFilter || (t.method || '邮寄') === methodFilter).filter(t => (t.person + ' ' + t.account + ' ' + (t.igLink || '') + ' ' + (t.phone || '') + ' ' + (t.method || '') + ' ' + (db.stocks.find(s => s.id === t.stockId)?.name || '')).toLowerCase().includes(tq)).map(t => `<div class="item ${statusFieldClass(t.status)}" ${flags.has(t)?'style="border:2px solid #dc243d;border-left-width:6px;padding:10px;border-radius:12px"':''}><div class="main">${exchangeWarning(flags.get(t))}<strong>${esc(t.person)} <span class="pill ${statusPillClass(t.status)}">${esc(t.status)}</span></strong><div class="muted">${esc(t.account || '未填写 IG')} · ${t.igLink && safeWebHref(t.igLink) ? `<a href="${esc(safeWebHref(t.igLink))}" target="_blank" rel="noopener noreferrer">IG 链接</a> · ` : ''}${t.phone ? `电话 <a href="${waHref(t.phone)}" target="_blank" rel="noopener">${esc(t.phone)}</a>` : '电话 未填写'} · 微信 ${esc(t.wechat || '未填写')} · ${esc(t.method || '邮寄')} · ${esc(formatDate(t.date))}</div><div class="qty">送出：${giveItems(t).map(x => `${esc(db.stocks.find(s => s.id === x.stockId)?.name || '已删除物料')} × ${num(x.qty)}`).join('、')}</div><div class="muted">收到：${receiveItems(t).map(x => `${esc(x.name)} × ${num(x.qty)}`).join('、') || '未填写'}</div></div><button class="btn alt" type="button" style="flex:none;white-space:nowrap" data-trade-id="${esc(t.id)}" onclick="openTrade(this.dataset.tradeId, true)" aria-label="打包 ${esc(t.person)}">打包</button><button class="icon" onclick="openTrade('${t.id}')" aria-label="编辑">✎</button></div>`).join('') || `<div class="empty">${methodFilter || tq ? '没有符合筛选条件的交换记录' : '还没有交换记录 💌'}</div>`;
}



function resetTradeQuickFill(editing) {
    const panel = $('tradeQuickFill');
    if (!panel) return;
    panel.hidden = editing;
    panel.open = false;
    $('tradeQuickText').value = '';
    $('tradeQuickStatus').textContent = '';
}

function parseTradePaste(text) {
    const labels = new Map([
        ['互换名字', 'person'], ['交换名字', 'person'], ['交换对象', 'person'], ['昵称', 'person'],
        ['电话', 'phone'], ['电话号码', 'phone'], ['日期', 'date'], ['交换日期', 'date'],
        ['方式', 'method'], ['交换方式', 'method'], ['送出', 'give'], ['收到', 'receive'],
        ['备注', 'note'], ['状态', 'status'], ['IG', 'account'], ['微信', 'wechat']
    ]);
    const fields = {};
    for (const raw of text.trim().split(/\r?\n/)) {
        if (!raw.trim()) continue;
        const line = /^\s*([^：:]+)[：:]\s*(.*?)\s*$/.exec(raw);
        const key = line && labels.get(line[1].trim().toUpperCase());
        if (!key) throw Error('无法识别这一行：' + raw.trim());
        if (Object.hasOwn(fields, key)) throw Error('资料重复填写：' + line[1].trim());
        fields[key] = line[2];
    }
    if (!Object.keys(fields).length) throw Error('请先粘贴互换资料。');

    if (fields.date) {
        const iso = tradeDateForPaste(fields.date);
        if (!iso) throw Error('日期无效，请使用 DD/MM/YYYY。');
        fields.date = iso;
    }
    for (const key of ['give', 'receive']) {
        if (!fields[key]) continue;
        fields[key] = fields[key].split(/[、，,]/).map(part => {
            const match = /^\s*(.+?)\s*[×xX*]\s*(\d+)\s*$/.exec(part);
            const qty = Number(match?.[2]);
            if (!match || !Number.isSafeInteger(qty) || qty < 1) {
                throw Error('请为物料填写有效数量，例如「烧酒杯 ×1」：' + part.trim());
            }
            return { name: match[1].trim(), qty };
        });
    }
    return fields;
}

function tradeDateForPaste(value) {
    const dayFirst = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(value);
    const iso = dayFirst
        ? dayFirst[3] + '-' + dayFirst[2].padStart(2, '0') + '-' + dayFirst[1].padStart(2, '0')
        : value;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return '';
    const date = new Date(iso + 'T00:00:00Z');
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === iso ? iso : '';
}

function fillTradeFromText() {
    if ($('tradeId').value) return;
    const status = $('tradeQuickStatus');
    try {
        const fields = parseTradePaste($('tradeQuickText').value);
        const inputs = {
            person: 'tradePerson', phone: 'tradePhone', date: 'tradeDate', method: 'tradeMethod',
            note: 'tradeNote', status: 'tradeStatus', account: 'tradeAccount', wechat: 'tradeWechat'
        };
        for (const key of ['method', 'status']) {
            if (fields[key] && ![...$(inputs[key]).options].some(option => option.value === fields[key])) {
                throw Error('请选择有效的' + (key === 'method' ? '交换方式' : '状态') + '：' + fields[key]);
            }
        }

        const normalize = name => name.normalize('NFKC').replace(/\s+/g, '').toLowerCase();
        const stocks = folderStocks();
        const unmatched = [];
        if (Array.isArray(fields.give)) {
            const outgoing = fields.give.map(item => {
                const matches = stocks.filter(stock => normalize(stock.name) === normalize(item.name));
                if (matches.length === 1) return { ...item, stockId: matches[0].id };
                unmatched.push(item.name);
                return item;
            });
            renderTradeRows('give', outgoing);
        }
        if (Array.isArray(fields.receive)) renderTradeRows('get', fields.receive);
        for (const [key, id] of Object.entries(inputs)) {
            if (fields[key]) $(id).value = fields[key];
        }
        syncTradeChecked();
        status.textContent = unmatched.length
            ? '已填入。请为这些送出物料选择库存：' + unmatched.join('、')
            : '已填入，请核对后保存记录。';
    } catch (error) {
        status.textContent = error.message;
    }
}


function packingExpected(items) {
    const totals = new Map();
    for (const { stockId, qty } of items) {
        totals.set(stockId, (totals.get(stockId) || 0) + qty);
    }
    return totals;
}

function readPackingCounts(items) {
    const expected = packingExpected(items);
    if (!$('packingCounts')) return [];
    return [...$('packingCounts').querySelectorAll('input')].flatMap(input => {
        const stockId = input.dataset.stockId;
        const qty = input.valueAsNumber;
        if (expected.get(stockId) !== Number(input.dataset.expected) ||
            !Number.isSafeInteger(qty) || qty < 0) return [];
        return [{ stockId, qty }];
    });
}

function showPackingPhotoPreview(file) {
    const preview = $('packingPhotoPreview');
    if (preview.src.startsWith('blob:')) URL.revokeObjectURL(preview.src);
    if (file) preview.src = URL.createObjectURL(file);
    else preview.removeAttribute('src');
    preview.hidden = !file;
}

function openPackingCounts(trade) {
    if (!$('packingSop')) {
        $('tradePackingOrders').insertAdjacentHTML('beforebegin', `<details class="fieldGroup" id="packingSop">
                    <summary>打包 SOP · 数量核对</summary>
                    <ol>
                        <li>确认互换对象，按送出清单摆齐物料。</li>
                        <li>按款式分别清点，填入实点数量。</li>
                        <li>拍下全部物料，避免拍到地址和联系方式。</li>
                        <li>核对无误后封包。</li>
                    </ol>
                    <h3>拣货清单 · Picking List</h3>
                    <p id="packingPickTotal"></p>
                    <ul id="packingPickList"></ul>
                    <h3>打包照片</h3>
                    <div class="row" style="flex-wrap:wrap">
                        <button class="btn alt" type="button" id="packingPhotoUpload">上传照片</button>
                        <button class="btn alt" type="button" id="packingPhotoSnap">拍照</button>
                    </div>
                    <input id="packingPhoto" type="file" accept="image/*" hidden>
                    <input id="packingCameraPhoto" type="file" accept="image/*" capture="environment" hidden>
                    <p id="packingPhotoSelection" role="status"></p>
                    <button class="btn alt" type="button" id="packingVisionCheck">AI 核对照片</button>
                    <p id="packingVisionResult" role="status" style="white-space:pre-line"></p>
                    <img id="packingPhotoPreview" alt="当前交换记录的打包照片" style="max-width:100%;max-height:360px;margin:12px 0;object-fit:contain" hidden>
                    <h3>实点数量</h3>
                    <div id="packingCounts"></div>
                    <p id="packingCountStatus" role="status"></p>
                </details>`);
    }
    $('packingCounts').replaceChildren();
    const upload = $('packingPhoto');
    const camera = $('packingCameraPhoto');
    const selection = $('packingPhotoSelection');
    const result = $('packingVisionResult');
    upload.value = camera.value = '';
    showPackingPhotoPreview();
    selection.textContent = '尚未选择照片。';
    result.textContent = '';
    $('packingPhotoUpload').onclick = () => upload.click();
    $('packingPhotoSnap').onclick = () => camera.click();
    $('packingVisionCheck').onclick = checkPackingPhoto;
    for (const [input, other] of [[upload, camera], [camera, upload]]) {
        input.onchange = () => {
            if (input.files[0]) other.value = '';
            const file = selectedPackingPhoto();
            showPackingPhotoPreview(file);
            selection.textContent = file ? '已选择：' + file.name : '尚未选择照片。';
            result.textContent = '';
        };
    }
    $('packingSop').open = false;
    renderPackingCounts(Array.isArray(trade?.packingCounts) ? trade.packingCounts : []);
}

function renderPackingCounts(saved) {
    if (!$('packingCounts')) return;
    const items = readTradeRows('give');
    saved ??= readPackingCounts(items);
    const counts = new Map(saved.map(item => [item.stockId, item.qty]));
    const expectedItems = packingExpected(items);
    const list = [...expectedItems].map(([stockId, qty]) => {
        const row = document.createElement('li');
        const name = db.stocks.find(stock => stock.id === stockId)?.name || '已删除物料';
        row.textContent = name + ' × ' + qty;
        return row;
    });
    $('packingPickList').replaceChildren(...list);
    const total = [...expectedItems.values()].reduce((sum, qty) => sum + qty, 0);
    $('packingPickTotal').textContent = total ? list.length + ' 款 · 共 ' + total + ' 件' : '添加送出物料后自动生成。';
    const rows = [...expectedItems].map(([stockId, expected]) => {
        const label = document.createElement('label');
        const name = db.stocks.find(stock => stock.id === stockId)?.name || '已删除物料';
        label.textContent = name + ' · 应有 ' + expected + ' 件';
        const input = document.createElement('input');
        input.type = 'number';
        input.step = '1';
        input.min = '0';
        input.inputMode = 'numeric';
        input.placeholder = '实点数量';
        input.dataset.stockId = stockId;
        input.dataset.expected = expected;
        input.value = counts.get(stockId) ?? '';
        input.addEventListener('input', updatePackingCountStatus);
        label.append(input);
        return label;
    });
    $('packingCounts').replaceChildren(...rows);
    updatePackingCountStatus();
}

function updatePackingCountStatus() {
    const expected = packingExpected(readTradeRows('give'));
    const counts = readPackingCounts(readTradeRows('give'));
    const mismatches = counts.filter(({ stockId, qty }) => expected.get(stockId) !== qty);
    const differences = mismatches.map(({ stockId, qty }) => {
        const name = db.stocks.find(stock => stock.id === stockId)?.name || '已删除物料';
        const difference = qty - expected.get(stockId);
        return name + (difference < 0 ? ' 少 ' : ' 多 ') + Math.abs(difference) + ' 件';
    });
    const pending = expected.size - counts.length;
    if (pending) differences.push('还有 ' + pending + ' 款待清点');
    $('packingCountStatus').textContent = differences.join(' · ') ||
        (expected.size ? '所有款式的数量都吻合。' : '请先添加送出的物料。');
}

$('giveRows').addEventListener('input', () => renderPackingCounts());
$('giveRows').addEventListener('change', () => renderPackingCounts());
new MutationObserver(() => renderPackingCounts()).observe($('giveRows'), {
    childList: true
});


async function loadPackingVision() {
  const { env, AutoProcessor, AutoModelForVision2Seq, RawImage } =
    await import('https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1/dist/transformers.min.js');
  env.allowLocalModels = false;
  env.backends.onnx.wasm.numThreads = 1;
  const modelId = 'HuggingFaceTB/SmolVLM-256M-Instruct';
  const processor = await AutoProcessor.from_pretrained(modelId);
  const model = await AutoModelForVision2Seq.from_pretrained(modelId, {
    device: 'wasm',
    dtype: { embed_tokens: 'q8', vision_encoder: 'q4', decoder_model_merged: 'q4' }
  });
  return { processor, model, RawImage };
}

let packingVisionLoader;

function packingVisualHint(name) {
    const normalized = name.normalize('NFKC').toUpperCase().replace(/\s+/g, '');
    const member = /^(?:G-?DRAGON|GD|权志龙|權志龍)/.test(normalized) ? 'GD'
        : /^(?:TAEYANG|TY|太阳|太陽)/.test(normalized) ? 'TY'
        : /^(?:DAESUNG|DS|大声|大聲)/.test(normalized) ? 'DS' : '';
    const cups = {
        GD: 'clear shot glass, blond cartoon face in a gray cat hood',
        TY: 'clear shot glass, pink-haired cartoon face with glasses in a yellow lion hood',
        DS: 'clear shot glass, bright blue-haired cartoon face in a yellow striped tiger hood'
    };
    const lights = {
        GD: 'white star-shaped light, blond cartoon face wearing black sunglasses',
        TY: 'white star-shaped light, pink-haired cartoon face',
        DS: 'white star-shaped light, pale blue-gray-haired cartoon face'
    };
    if (/烧酒杯|燒酒杯|S[OH]O?JU?CUP|SOJUGLASS/.test(normalized) && member) return cups[member];
    if (/小夜灯|小夜燈|NIGHTLIGHT/.test(normalized) && member) return lights[member];
    return '';
}

function reportPackingVision(raw, expected) {
    const first = raw.indexOf('{');
    const last = raw.lastIndexOf('}');
    const compact = /^\s*(CLEAR|UNCERTAIN)\s*[:：]?\s*((?:\d+\s*=\s*\d+(?:\s*[,;\n]\s*)?)*|NONE)\s*$/i.exec(raw.replace(/\x60\x60\x60(?:text)?/gi, ''));
    const response = compact ? {
        uncertain: compact[1].toUpperCase() === 'UNCERTAIN',
        items: [...compact[2].matchAll(/(\d+)\s*=\s*(\d+)/g)]
            .map(([, id, count]) => ({ id: Number(id), count: Number(count) }))
    } : first >= 0 && last >= first ? JSON.parse(raw.slice(first, last + 1)) : null;
    if (!Array.isArray(response?.items) || typeof response.uncertain !== 'boolean') throw Error('结果格式不完整');
    const counts = new Map();
    for (const row of response.items) {
        const id = typeof row?.id === 'string' && /^\d+$/.test(row.id) ? Number(row.id) : row?.id;
        const count = typeof row?.count === 'string' && /^\d+$/.test(row.count) ? Number(row.count) : row?.count;
        if (!Number.isInteger(id) || id < 0 || id > expected.length ||
            !Number.isSafeInteger(count) || count < 1 || counts.has(id)) throw Error('无法确认物料或数量');
        counts.set(id, count);
    }
    const matches = !response.uncertain && !counts.has(0) && expected.every((item, i) => counts.get(i + 1) === item.qty);
    const lines = expected.map((item, i) => item.name + '：应有 ' + item.qty + ' 件 · AI 识别 ' + (counts.get(i + 1) ?? '未识别'));
    if (counts.has(0)) lines.push('其他物料：' + counts.get(0) + ' 件');
    return [matches ? 'AI 估计数量吻合，请确认实点数量。' : '请手动复核。', ...lines].join('\n');
}

function selectedPackingPhoto() {
    return $('packingPhoto').files[0] || $('packingCameraPhoto').files[0];
}

async function checkPackingPhoto() {
    const button = $('packingVisionCheck');
    const status = $('packingVisionResult');
    const file = selectedPackingPhoto();
    const tradeId = $('tradeId').value;
    const expected = [...packingExpected(readTradeRows('give'))].map(([id, qty]) => ({
        id, qty, name: db.stocks.find(stock => stock.id === id)?.name || '已删除物料'
    }));
    if (!file || !expected.length) {
        status.textContent = '请先生成拣货清单，再拍摄或选择一张照片。';
        return;
    }
    const url = URL.createObjectURL(file);
    const photo = new Image();
    button.disabled = true;
    const isCurrent = () => $('tradeId').value === tradeId && selectedPackingPhoto() === file;
    let stage = 'photo';
    status.textContent = '正在读取照片…';
    try {
        photo.src = url;
        await photo.decode();
        if (!isCurrent()) return;
        stage = 'model';
        status.textContent = '正在加载设备端 AI 模型，首次使用需下载…';
        packingVisionLoader ??= loadPackingVision().catch(error => {
            packingVisionLoader = undefined;
            throw error;
        });
        const { processor, model, RawImage } = await packingVisionLoader;
        if (!isCurrent()) return;
        stage = 'inference';
        status.textContent = 'AI 正在识别物料和数量…';
        const canvas = document.createElement('canvas');
        const scale = Math.min(1, 768 / Math.max(photo.naturalWidth, photo.naturalHeight));
        canvas.width = Math.max(1, Math.round(photo.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(photo.naturalHeight * scale));
        const context = canvas.getContext('2d');
        context.drawImage(photo, 0, 0, canvas.width, canvas.height);
        const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
        const image = new RawImage(pixels.data, canvas.width, canvas.height, 4);
        const names = expected.map((item, i) => {
            const hint = packingVisualHint(item.name);
            return (i + 1) + ': ' + item.name + (hint ? ' (' + hint + ')' : '');
        }).join('\n');
        const ask = async (text, maxTokens) => {
            const messages = [{ role: 'user', content: [{ type: 'image' }, { type: 'text', text }] }];
            const prompt = processor.apply_chat_template(messages, { add_generation_prompt: true });
            const inputs = await processor(prompt, [image], { do_image_splitting: false });
            const output = await model.generate({ ...inputs, max_new_tokens: maxTokens, do_sample: false });
            const ids = output.tolist()[0].slice(inputs.input_ids.dims.at(-1));
            return processor.decode(ids, { skip_special_tokens: true }).trim();
        };
        const raw = await ask(
            'Look at the physical objects in the photo. Count each glass or light as one object. Ignore bags, ties, the printed face itself, shadows and reflections. Only count visible merchandise. ' +
            'Match each visible item to this list and distinguish GD, TY and DS only if their designs can actually be identified.\n' + names +
            '\nID 0 means extra merchandise. Omit IDs with zero visible items. Write CLEAR only if sure, otherwise UNCERTAIN. ' +
            'Then give ID=count pairs separated by commas. Use NONE if nothing can be identified. Do not guess.',
            120
        );
        if (!isCurrent()) return;
        stage = 'result';
        let report;
        try {
            report = reportPackingVision(raw, expected);
        } catch {
            report = '';
        }
        if (!report || !/AI 识别 \d|其他物料：\d/.test(report)) {
            status.textContent = '款式未能确认，AI 正在尝试清点照片里的总件数…';
            const rawTotal = await ask(
                'Count the separate physical merchandise items visible in this photo. Ignore packaging, reflections and printed pictures. ' +
                'Reply with only the number, or UNKNOWN if you cannot tell.',
                16
            );
            const number = /^(?:total\s*[:=]\s*)?(\d{1,3})(?:\s*(?:items?|objects?|pieces?))?\.?$/i.exec(rawTotal);
            report = number
                ? '请手动复核款式。照片中 AI 估计有 ' + Number(number[1]) + ' 件，清单应有 ' +
                    expected.reduce((sum, item) => sum + item.qty, 0) + ' 件。'
                : 'AI 无法可靠确认照片里的物料数量，请按拣货清单手动复核。';
        }
        const current = packingExpected(readTradeRows('give'));
        if (isCurrent()) {
            status.textContent = current.size === expected.length && expected.every(item => current.get(item.id) === item.qty)
                ? report : '拣货清单已更新，请重新核对照片。';
        }
    } catch (error) {
        console.warn('Packing AI check failed at ' + stage, error);
        if (stage === 'inference') packingVisionLoader = undefined;
        if (isCurrent()) {
            const messages = {
                photo: '照片读取失败。请重新选择照片，或换一张 JPG / PNG。',
                model: 'AI 模型未能加载。请检查网络后重试。',
                inference: '这台设备未能完成 AI 识别。可以重试，或用实点数量继续核对。',
                result: 'AI 已读取照片，但没能可靠确认款式和数量。请手动复核，或把物料分开再拍。'
            };
            status.textContent = messages[stage];
        }
    } finally {
        URL.revokeObjectURL(url);
        button.disabled = false;
    }
}

const pickedPackingItems = new Map();

function renderPickingPage() {
    const select = $('pickingTrade');
    const search = $('pickingSearch');
    const current = select.value;
    const query = search?.value.trim().normalize('NFKC').toLowerCase() || '';
    const trades = orderedTrades().filter(trade =>
        [trade.person, trade.account].some(value => String(value || '').normalize('NFKC').toLowerCase().includes(query))
    );
    select.replaceChildren(new Option(trades.length ? '请选择交换记录' : '没有符合的交换记录', ''), ...trades.map(trade =>
        new Option([trade.person, formatDate(trade.date), trade.status].filter(Boolean).join(' · '), trade.id)
    ));
    select.value = trades.some(trade => trade.id === current) ? current : trades[0]?.id || '';
    select.onchange = showPickingTrade;
    if (search) search.oninput = renderPickingPage;
    showPickingTrade();
}

function showPickingTrade() {
    const trade = orderedTrades().find(record => record.id === $('pickingTrade').value);
    const items = trade ? [...packingExpected(giveItems(trade))] : [];
    const total = items.reduce((sum, [, qty]) => sum + qty, 0);
    const key = JSON.stringify([activeFolderId, trade?.id, [...items].sort()]);
    const picked = pickedPackingItems.get(key) || new Set();
    const progress = $('pickingProgress');
    const updateProgress = () => {
        if (!progress) return;
        const count = items.reduce((sum, [id, qty]) => sum + (picked.has(id) ? qty : 0), 0);
        progress.textContent = total ? '已拣 ' + count + ' / ' + total + ' 件' : '';
        progress.hidden = !total;
    };
    $('pickingPageTotal').textContent = items.length
        ? items.length + ' 款 · 共 ' + total + ' 件'
        : trade ? '这笔记录没有送出物料。' : '请选择一笔交换记录。';
    $('pickingPageItems').replaceChildren(...items.map(([id, qty]) => {
        const row = document.createElement('li');
        const label = document.createElement('label');
        const tick = document.createElement('input');
        tick.type = 'checkbox';
        tick.checked = picked.has(id);
        const name = document.createElement('span');
        name.textContent = db.stocks.find(stock => stock.id === id)?.name || '已删除物料';
        const count = document.createElement('b');
        count.textContent = '× ' + qty;
        tick.addEventListener('change', () => {
            if (tick.checked) picked.add(id);
            else picked.delete(id);
            if (picked.size) pickedPackingItems.set(key, picked);
            else pickedPackingItems.delete(key);
            updateProgress();
        });
        label.append(tick, name, count);
        row.append(label);
        return row;
    }));
    updateProgress();
    const check = $('pickingPageCheck');
    check.disabled = !items.length;
    check.onclick = () => { if (items.length) openTrade(trade.id, true); };
}
