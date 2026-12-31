// Navigation, rendering, and stock/trade forms.
if (!document.getElementById('stockCatalogListHeader') || !document.getElementById('tradeStatusFilter')) {
    // An older cached page may load scripts from a newer deployment.
    const page = new URL(window.location.href);
    if (page.searchParams.get('layout') !== 'studio-layout-2') {
        page.searchParams.set('layout', 'studio-layout-2');
        window.location.replace(page.href);
    }
    throw new Error('页面版本未更新，请关闭此标签页后重新打开奇喵 Studio。');
}



function statusPillClass(status) { return status === '已完成' ? 'status-complete' : status === '已取消' ? 'status-cancelled' : '' }
function statusFieldClass(status) { return status === '已完成' ? 'field-complete' : status === '已取消' ? 'field-cancelled' : '' }

function go(id) {
    if (id === 'packing' && $('packing').classList.contains('hidden')) $('pickingTrade').value = '';
    document.querySelectorAll('.tab[data-tab]').forEach(button => { const active = button.dataset.tab === id; $(button.dataset.tab).classList.toggle('hidden', !active); button.classList.toggle('active', active) }); window.scrollTo(0, 0); render() }

let packingAssignments = new Map();
window.packingAssignees = id => packingAssignments.get(String(id)) || '';
window.setPackingAssignments = assignments => {
    packingAssignments = assignments;
    window.render();
};

function updateTradePackingAssignment() {
    const notice = $('tradePackingAssignmentNote');
    const name = window.packingAssignees($('tradeId').value);
    notice.textContent = name ? '已分配给 ' + name : '';
    notice.hidden = !name;
}

function packingAssignmentLabel(trade) {
    const staff = trade && window.packingAssignees(trade.id);
    return staff ? '已分配给 ' + staff : '';
}

function packingAssignmentBadge(trade) {
    const label = packingAssignmentLabel(trade);
    return label ? '<span class="chip">' + esc(label) + '</span>' : '';
}

function render() { updateTradePackingAssignment(); renderFolderSelect(); let total = 0, done = 0, pending = 0; folderStocks().forEach(s => { const a = sums(s.id); total += stockTotal(s.id); done += a.done; pending += a.pending }); $('sTotal').textContent = total; $('sDone').textContent = done; $('sPending').textContent = pending; $('sAvailable').textContent = total - done - pending; renderStockList(); renderTradeList(); if ($('packing') && !$('packing').classList.contains('hidden')) renderPickingPage(); renderStockReport(); let received = new Map(); folderTrades().forEach(t => receiveItems(t).forEach(x => { if (x.name) received.set(x.name, (received.get(x.name) || 0) + num(x.qty)) })); const receivedSorted = [...received.entries()].sort((a,b) => b[1]-a[1] || a[0].localeCompare(b[0], 'zh-Hans')); const receivedSummary = $('receivedSummary'); if (receivedSummary) receivedSummary.textContent = '收到的物料 · '+receivedSorted.length+' 种 / '+receivedSorted.reduce((sum, entry) => sum+entry[1],0)+' 份'; $('receivedList').innerHTML = receivedSorted.map(([name, q]) => `<div class="item"><div class="main"><strong>${esc(name)}</strong></div><span class="pill" style="font-weight:700">${q} 份</span></div>`).join('') || '<p>尚无收到物料记录</p>'; renderOrders(); renderQuery(); renderMailingTrades() }



function renderOrders() { const orders = folderOrders().slice().sort((a, b) => String(b.date || '').localeCompare(String(a.date || ''))); $('orderCount').textContent = `共 ${orders.length} 笔进货 / 销售记录`; $('orderList').innerHTML = orders.map(order => { const sale = order.type === 'sale', items = sale ? saleItems(order) : [{ stockId: order.stockId, qty: order.qty }], details = items.map(item => `${esc(db.stocks.find(stock => stock.id === item.stockId)?.name || '已删除物料')} × ${num(item.qty)}${sale && item.price != null ? `（${Number(item.price).toFixed(2)}）` : ''}`).join('、'), total = sale ? items.reduce((sum, item) => sum + num(item.qty) * (Number(item.price) || 0), 0) : 0; return `<div class="item ${sale ? statusFieldClass(order.status === '已约定' ? '已下单' : order.status) : ''}"><div class="main"><strong><span class="pill">${sale ? '销售' : '入库'}</span> ${details}</strong><div class="muted">${esc(order.date ? formatDate(order.date) : '未填写日期')}${(order.party || order.supplier) ? ` · ${sale ? '客人' : '供应商'}：${esc(order.party || order.supplier)}` : ''}${sale ? ` · ${esc(order.status === '已约定' ? '已下单' : (order.status || '已下单'))} · ${esc(order.method || '')}${order.address ? ` · 地址：${esc(order.address)}` : ''}${order.account ? ` · ${esc(order.account)}` : ''}${order.igLink && safeWebHref(order.igLink) ? ` · <a href="${esc(safeWebHref(order.igLink))}" target="_blank" rel="noopener noreferrer">IG 链接</a>` : ''}${order.phone ? ` · 电话 <a href="${waHref(order.phone)}" target="_blank" rel="noopener noreferrer">${esc(order.phone)}</a>` : ''}${order.wechat ? ` · 微信 ${esc(order.wechat)}` : ''} · 总价 ${total.toFixed(2)}` : ''}${order.note ? ` · ${esc(order.note)}` : ''}</div></div>${sale && order.status !== '已取消' ? `<button class="btn alt" type="button" data-order-id="${esc(order.id)}" onclick="openOrderPacking(this.dataset.orderId)">${order.orderPackingPhoto ? '已打包 · 查看' : '拣货 / 打包'}</button>` : ''}<button class="icon" onclick="openOrder('${esc(order.id)}')" aria-label="编辑">✎</button></div>` }).join('') || '<div class="empty">还没有进货或销售记录</div>'; renderOrderPacking() }

function closeOrder() { $('orderForm').classList.add('hidden') }

function syncOrderMethod() { const mailing = $('orderMethod').value === '邮寄'; $('orderAddressWrap').classList.toggle('hidden', !mailing); $('orderAddress').required = mailing }

function renderSaleItems(items = []) { const stocks = folderStocks(); const stockOptions = stocks.map(stock => `<option value="${esc(stock.id)}">${esc(stock.name)}</option>`).join(''); $('saleItemRows').innerHTML = (items.length ? items : [{ stockId: stocks[0]?.id, qty: 1, price: '' }]).map((item, index) => `<div class="panel saleItemRow" style="margin:8px 0;padding:12px"><label>物料 ${index + 1}</label><select class="saleStock">${stockOptions}</select><label>数量 *</label><input class="saleQty" type="number" min="1" step="1" value="${num(item.qty) || 1}" oninput="updateSaleTotal()"><label>单价（手动填写）*</label><input class="salePrice" type="number" min="0" step="0.01" value="${item.price ?? ''}" placeholder="例：25.00" oninput="updateSaleTotal()"><button type="button" class="btn danger" onclick="this.closest('.saleItemRow').remove();updateSaleTotal()">移除此物料</button></div>`).join(''); [...$('saleItemRows').querySelectorAll('.saleStock')].forEach((select, i) => { select.value = items[i]?.stockId || stocks[0]?.id || '' }); updateSaleTotal() }

function addSaleItem() { const items = [...$('saleItemRows').querySelectorAll('.saleItemRow')].map(row => ({ stockId: row.querySelector('.saleStock').value, qty: row.querySelector('.saleQty').value, price: row.querySelector('.salePrice').value })); items.push({ stockId: folderStocks()[0]?.id, qty: 1, price: '' }); renderSaleItems(items) }

function updateSaleTotal() { const total = [...$('saleItemRows').querySelectorAll('.saleItemRow')].reduce((sum, row) => sum + (Number(row.querySelector('.saleQty').value) || 0) * (Number(row.querySelector('.salePrice').value) || 0), 0); $('saleTotal').textContent = total.toFixed(2) }

function syncOrderType() { const sale = $('orderType').value === 'sale'; $('restockFields').classList.toggle('hidden', sale); $('saleFields').classList.toggle('hidden', !sale); $('orderParty').required = sale; if (sale && !$('saleItemRows').children.length) renderSaleItems(); syncOrderMethod() }

function openOrder(id = '') { if (!folderStocks().length) return alert('请先在当前文件夹新增至少一种物料'); go('orders'); const order = db.orders.find(item => item.id === id); $('orderForm').classList.remove('hidden'); $('orderFormTitle').textContent = order ? '编辑订单' : '新增订单'; $('orderId').value = id; $('orderStock').innerHTML = folderStocks().map(stock => `<option value="${esc(stock.id)}" ${stock.id === order?.stockId ? 'selected' : ''}>${esc(stock.name)}</option>`).join(''); $('orderType').value = order ? (order.type === 'sale' ? 'sale' : 'restock') : 'sale'; if (order?.type === 'sale') renderSaleItems(saleItems(order)); else renderSaleItems(); $('orderQty').value = order?.qty ?? ''; $('orderDate').value = order?.date || new Date().toLocaleDateString('en-CA'); $('orderParty').value = order?.party || ''; $('orderSupplier').value = order?.supplier || (order?.type !== 'sale' ? order?.party || '' : ''); $('orderMethod').value = order?.method || '邮寄'; $('orderAddress').value = order?.address || ''; $('orderAccount').value = order?.account || ''; $('orderIgLink').value = order?.igLink || ''; $('orderPhone').value = order?.phone || ''; $('orderWechat').value = order?.wechat || ''; $('orderStatus').value = order?.status === '已约定' ? '已下单' : (order?.status || '已下单'); $('orderNote').value = order?.note || ''; syncOrderType(); $('deleteOrder').classList.toggle('hidden', !order); $('orderForm').scrollIntoView({ behavior: 'smooth', block: 'start' }) }

function saveOrder() { const id = $('orderId').value, type = $('orderType').value, previous = db.orders.find(order => order.id === id), index = db.orders.findIndex(order => order.id === id); let order; if (type === 'sale') { const items = [...$('saleItemRows').querySelectorAll('.saleItemRow')].map(row => ({ stockId: row.querySelector('.saleStock').value, qty: Number(row.querySelector('.saleQty').value), price: Number(row.querySelector('.salePrice').value) })); if (!$('orderParty').value.trim()) return alert('请填写客人姓名'); if (!items.length || items.some(item => !item.stockId || !Number.isInteger(item.qty) || item.qty < 1 || !Number.isFinite(item.price) || item.price < 0)) return alert('请为每种售卖物料填写有效数量和单价'); if ($('orderMethod').value === '邮寄' && !$('orderAddress').value.trim()) return alert('邮寄订单请填写收件地址'); order = { id: id || uid(), folderId: previous?.folderId || activeFolderId, type, items, party: $('orderParty').value.trim(), account: $('orderAccount').value.trim(), igLink: $('orderIgLink').value.trim(), phone: $('orderPhone').value.trim(), wechat: $('orderWechat').value.trim(), status: $('orderStatus').value, method: $('orderMethod').value, address: $('orderAddress').value.trim(), date: $('orderDate').value, note: $('orderNote').value.trim() } } else { const stockId = $('orderStock').value, qty = Number($('orderQty').value); if (!stockId || !Number.isInteger(qty) || qty < 1) return alert('请选择物料并填写有效入库数量'); order = { id: id || uid(), folderId: previous?.folderId || activeFolderId, type, stockId, qty, supplier: $('orderSupplier').value.trim(), date: $('orderDate').value, note: $('orderNote').value.trim() } } if (type === 'sale' && previous?.packingTradeId) order.packingTradeId = previous.packingTradeId; if (type === 'sale' && previous?.type === 'sale' && orderPackingKey(order) === orderPackingKey(previous)) { if (previous.orderPackingPhoto) { order.orderPackingPhoto = previous.orderPackingPhoto; order.orderPackingPhotoCount = previous.orderPackingPhotoCount; } if (previous.orderPickingDownloaded) order.orderPickingDownloaded = true; } if (index < 0) db.orders.push(order); else db.orders[index] = order; const affectedStocks = new Set([...(previous ? (previous.type === 'sale' ? saleItems(previous).map(item => item.stockId) : [previous.stockId]) : []), ...(type === 'sale' ? saleItems(order).map(item => item.stockId) : [order.stockId])]); const invalid = [...affectedStocks].some(stockId => { const reserved = sums(stockId); return stockTotal(stockId) < reserved.done + reserved.pending }); if (invalid) { if (index < 0) db.orders.pop(); else db.orders[index] = previous; return alert('此订单会让库存低于零或低于已交换 / 待完成交换数量，未保存。') } if (persist()) closeOrder() }

function deleteOrder() { const id = $('orderId').value, index = db.orders.findIndex(order => order.id === id); if (index < 0) return; const order = db.orders[index], sale = order.type === 'sale'; if (!confirm(`确定删除这笔${sale ? '销售' : '进货'}记录吗？库存会相应${sale ? '增加' : '减少'}。`)) return; db.orders.splice(index, 1); const stockIds = sale ? saleItems(order).map(item => item.stockId) : [order.stockId]; if (stockIds.some(stockId => stockTotal(stockId) < sums(stockId).done + sums(stockId).pending)) { db.orders.splice(index, 0, order); return alert('删除后库存会低于已交换或待完成交换数量，订单未删除。') } persist(); closeOrder() }

function renderQuery() { const state = $('queryStatus').value, from = $('queryDateFrom').value, to = $('queryDateTo').value; const matches = folderTrades().filter(t => (!state || t.status === state) && (!from || String(t.date || '') >= from) && (!to || String(t.date || '') <= to)).slice().sort((a, b) => String(b.date || '').localeCompare(String(a.date || ''))); $('queryCount').textContent = `找到 ${matches.length} 笔交换记录`; $('queryTradeList').innerHTML = matches.map(t => `<div class="item ${statusFieldClass(t.status)}"><div class="main"><strong>${esc(t.person || '未填写对象')} <span class="pill ${statusPillClass(t.status)}">${esc(t.status || '')}</span></strong>${packingAssignmentBadge(t)}<div class="muted">日期：${esc(t.date ? formatDate(t.date) : '未填写')} · ${esc(t.account || '未填写 IG')}${t.igLink && safeWebHref(t.igLink) ? ` · <a href="${esc(safeWebHref(t.igLink))}" target="_blank" rel="noopener noreferrer">IG 链接</a>` : ''}</div><div class="qty">送出：${giveItems(t).map(x => `${esc(db.stocks.find(s => s.id === x.stockId)?.name || '已删除物料')} × ${num(x.qty)}`).join('、') || '无'}</div><div class="muted">收到：${receiveItems(t).map(x => `${esc(x.name)} × ${num(x.qty)}`).join('、') || '未填写'}</div></div><button class="icon" onclick="openTrade('${esc(t.id)}')" aria-label="编辑">✎</button></div>`).join('') || '<div class="empty">没有符合筛选条件的交换记录</div>' }

function clearQueryFilters() { $('queryStatus').value = ''; $('queryDateFrom').value = ''; $('queryDateTo').value = ''; renderQuery() }

function closeStock() { $('stockForm').classList.add('hidden') }

function openStock(id = '') { go('stock'); const s = db.stocks.find(s => s.id === id); $('stockForm').classList.remove('hidden'); $('stockFormTitle').textContent = s ? '编辑物料' : '新增物料'; $('stockId').value = id; $('stockName').value = s?.name || ''; $('stockQty').value = s?.qty ?? ''; $('stockNote').value = s?.note || ''; $('stockPhoto').value = ''; photoData = s?.photo || ''; $('preview').src = photoData; $('preview').style.display = photoData ? 'block' : 'none'; $('deleteStock').classList.toggle('hidden', !s); $('stockForm').scrollIntoView({ behavior: 'smooth', block: 'start' }) }

function loadPhoto(input) { const f = input.files[0]; if (!f) return; const reader = new FileReader(); reader.onload = () => { const img = new Image(); img.onload = () => { const c = document.createElement('canvas'); const scale = Math.min(1, 700 / Math.max(img.width, img.height)); c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); photoData = c.toDataURL('image/jpeg', .7); $('preview').src = photoData; $('preview').style.display = 'block' }; img.src = reader.result }; reader.readAsDataURL(f) }

function saveStock() { const id = $('stockId').value, name = $('stockName').value.trim(), qty = $('stockQty').value; if (!name || qty === '' || !Number.isInteger(Number(qty)) || Number(qty) < 0) return alert('请填写名称和有效的初始数量'); const obj = { id: id || uid(), name, qty: num(qty), photo: photoData, folderId: db.stocks.find(s => s.id === id)?.folderId || activeFolderId, note: $('stockNote').value }; const previous = db.stocks.find(s => s.id === id), idx = db.stocks.findIndex(s => s.id === id); if (idx < 0) db.stocks.push(obj); else db.stocks[idx] = obj; if (stockTotal(obj.id) < sums(obj.id).done + sums(obj.id).pending) { if (idx < 0) db.stocks.pop(); else db.stocks[idx] = previous; return alert('初始库存不能低于已销售或待完成交换数量。') } if (persist()) closeStock() }

function deleteStock() { const id = $('stockId').value; if (db.trades.some(t => giveItems(t).some(item => item.stockId === id)) || db.orders.some(order => order.type === 'sale' ? saleItems(order).some(item => item.stockId === id) : order.stockId === id)) return alert('这款物料已有交换或补货记录，请先删除关联记录'); if (confirm('确定删除这款物料吗？')) { db.stocks = db.stocks.filter(s => s.id !== id); persist(); closeStock() } }

function closeTrade() { $('tradeForm').classList.add('hidden'); }

function openTrade(id = '') { if (!folderStocks().length) return alert('请先在当前文件夹新增至少一种物料'); go('trades'); const t = db.trades.find(t => t.id === id); $('tradeForm').classList.remove('hidden'); delete $('tradeForm').dataset.followUpOf; for (const field of ['tradePerson', 'tradeAccount', 'tradeIgLink', 'tradePhone', 'tradeWechat']) $(field).readOnly = false; $('tradeFormTitle').textContent = t ? '编辑交换' : '新增交换'; $('tradeId').value = id; resetTradePhotoCompare(t); updateTradePackingAssignment(); resetTradeQuickFill(Boolean(t)); $('tradePerson').value = t?.person || ''; $('tradeAccount').value = t?.account || ''; $('tradeIgLink').value = t?.igLink || ''; $('tradePhone').value = t?.phone || ''; $('tradeWechat').value = t?.wechat || ''; $('tradeMethod').value = t ? (t.method || '邮寄') : '场地互换'; $('tradeStatus').value = t?.status || '已约定'; $('tradeChecked').checked = (t?.status === '已完成'); $('tradeHandedOut').checked = t?.handedOut === true; $('tradeHandedIn').checked = t?.handedIn === true; $('tradeDate').value = t?.date || new Date().toLocaleDateString('en-CA'); $('tradeNote').value = t?.note || ''; $('tradeTrackingNumber').value = t?.trackingNumber || ''; renderTradeRows('give', t ? giveItems(t) : [{ stockId: folderStocks()[0].id, qty: 1 }]); renderTradeRows('get', t ? receiveItems(t) : []); $('deleteTrade').classList.toggle('hidden', !t); $('tradeForm').scrollIntoView({ behavior: 'smooth', block: 'start' }); }

function canAddTradeFollowUp(trade) {
    return ['已打包', '已完成'].includes(trade?.status);
}

function openTradeFollowUp(sourceId) {
    const source = folderTrades().find(trade => trade.id === sourceId && canAddTradeFollowUp(trade));
    if (!source || !folderStocks().length) return;
    openTrade();
    const form = $('tradeForm');
    if (form.classList.contains('hidden') || $('tradeId').value) return;
    form.dataset.followUpOf = source.id;
    $('tradeFormTitle').textContent = (source.status === '已打包' ? '加码 Pick List · ' : '追加互换 · ') + source.person;
    resetTradeQuickFill(true);
    for (const [field, key] of Object.entries({
        tradePerson: 'person', tradeAccount: 'account', tradeIgLink: 'igLink', tradePhone: 'phone', tradeWechat: 'wechat'
    })) {
        $(field).value = source[key] || '';
        $(field).readOnly = true;
    }
    $('tradeDate').value = source.status === '已打包' ? (source.date || '') : '';
    $('tradeMethod').value = source.method || '邮寄';
    renderTradeRows('give', [{ stockId: '', qty: 1 }]);
}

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
    const followUp = a.followUpOf === b.id || b.followUpOf === a.id;
    if (followUp && Object.keys(x).every(key => x[key] === y[key])) return '';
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
function packedDuplicatePair(first, second) {
    if (!first || !second || exchangeRisk(first, second) !== '重复互换') return null;
    if (exchangeIdentity(first).name !== exchangeIdentity(second).name) return null;
    const packed = [first, second].find(trade => trade.status === '已打包' && trade.packingPhoto);
    const duplicate = packed === first ? second : first;
    if (!packed || !['已约定', '已确认'].includes(duplicate.status) || duplicate.packingPhoto ||
        duplicate.packedBy || duplicate.packingStaffJobId || window.packingAssignees(duplicate.id) ||
        duplicate.handedOut || duplicate.handedIn || duplicate.ownerReceivedPhoto || duplicate.receivedWebsiteSubmissionId ||
        duplicate.followUpOf || String(duplicate.id).startsWith('vip-') ||
        db.trades.some(trade => trade.followUpOf === duplicate.id) ||
        db.orders.some(order => order.packingTradeId === duplicate.id)) return null;
    return { packed, duplicate };
}

window.mergePackedDuplicate = async function (button) {
    const getPair = () => packedDuplicatePair(
        folderTrades().find(trade => String(trade.id) === button.dataset.tradeId),
        folderTrades().find(trade => String(trade.id) === button.dataset.otherId)
    );
    const pair = getPair();
    if (!pair) return alert('记录已变更，请重新核对。');
    const { packed, duplicate } = pair;
    if (!confirm('将「' + packed.person + '」的未打包重复记录归档，并保留已打包记录和照片？物料只计算一次。')) return;
    button.disabled = true;
    try {
        if (!window.checkDuplicateMergeLink) throw Error('请先连接 Google 账号。');
        await window.checkDuplicateMergeLink(String(duplicate.id));
        const current = getPair();
        if (current?.packed !== packed || current?.duplicate !== duplicate) throw Error('记录已变更，请重新核对。');
        const previous = db.trades;
        const merged = { ...packed };
        for (const field of ['account', 'igLink', 'phone', 'wechat']) {
            if (!merged[field] && duplicate[field]) merged[field] = duplicate[field];
        }
        merged.note = [...new Set([packed.note, duplicate.note].filter(Boolean))].join('\n');
        db.trades = previous.map(trade => trade === packed ? merged : trade === duplicate
            ? { ...duplicate, status: '已取消', mergedInto: packed.id }
            : trade);
        if (!persist()) {
            db.trades = previous;
            throw Error('合并未保存，请重试。');
        }
    } catch (error) {
        alert(error.message || '合并失败，请重试。');
    } finally {
        button.disabled = false;
    }
};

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

function saveTrade() { if ([...$('giveRows').querySelectorAll('.rowMaterial')].some(select => !select.value)) return alert('请先为每一项送出物料选择库存，或移除该行。'); const id = $('tradeId').value, person = $('tradePerson').value.trim(), give = readTradeRows('give'), receive = readTradeRows('get'); const original = db.trades.find(t => t.id === id), method = $('tradeMethod').value; if (!person || !give.length) return alert('请填写交换对象，并至少添加一项送出物料'); const obj = { id: id || uid(), folderId: db.trades.find(t => t.id === id)?.folderId || activeFolderId, person, account: $('tradeAccount').value.trim(), igLink: $('tradeIgLink').value.trim(), phone: $('tradePhone').value.trim(), wechat: $('tradeWechat').value.trim(), method, giveItems: give, receiveItems: receive, status: $('tradeStatus').value, handedOut: $('tradeHandedOut').checked, handedIn: $('tradeHandedIn').checked, date: method === '邮寄' ? ((original?.method || '邮寄') === '邮寄' ? original?.date || '' : '') : $('tradeDate').value, note: $('tradeNote').value, trackingNumber: $('tradeTrackingNumber').value.trim() }; const idx = db.trades.findIndex(t => t.id === id); const sourceId = $('tradeForm').dataset.followUpOf; if (!original && sourceId) { const source = folderTrades().find(t => t.id === sourceId && canAddTradeFollowUp(t)); if (!source || JSON.stringify(exchangeIdentity(source)) !== JSON.stringify(exchangeIdentity(obj))) return alert('原互换已变更，请重新打开「追加互换」。'); obj.followUpOf = source.id; } else if (original?.followUpOf) { obj.followUpOf = original.followUpOf; } if (obj.trackingNumber && !/^[A-Za-z0-9-]{1,50}$/.test(obj.trackingNumber)) return alert('请填写 EasyParcel 运单号，只能使用字母、数字和连字符。'); if (!obj.trackingNumber && (original?.trackingNumber || original?.trackingCleared)) obj.trackingCleared = true; else if (obj.trackingNumber) obj.trackingCleared = false; if (!checkExchangeSave(obj,original,db.trades)) return; if (original?.receivedWebsiteSubmissionId) { obj.receivedWebsiteSubmissionId = original.receivedWebsiteSubmissionId; obj.receivedWebsiteAt = original.receivedWebsiteAt; if (original.receivedWebsiteSignature) obj.receivedWebsiteSignature = original.receivedWebsiteSignature; } if (idx < 0) db.trades.push(obj); else { db.trades[idx] = {...original,...obj}; const plan = trade => JSON.stringify([trade.person, [...packingExpected(giveItems(trade))]]); if (plan(original) !== plan(obj) && !original.packingPhoto && !['已打包','已完成','已邮寄'].includes(original.status)) delete db.trades[idx].pickingListDownloaded; } const over = give.some(x => { const stock = db.stocks.find(s => s.id === x.stockId), a = sums(x.stockId); return stock && a.done + a.pending > stockTotal(stock.id) }); if (over && !confirm('这会让「可交换数量」变成负数，仍然保存吗？')) { if (idx < 0) db.trades.pop(); else db.trades[idx] = original; return } if (persist()) { closeTrade(); if (original) returnEditedTrade(db.trades[idx]); if (!original) window.dispatchEvent(new CustomEvent('qimiao:trade-created', { detail: { id: obj.id, folderId: obj.folderId, person: obj.person, followUpOf: obj.followUpOf } })) } else { if (idx < 0) db.trades.pop(); else db.trades[idx] = original; } }

function deleteTrade() { if (confirm('确定删除这笔交换记录吗？')) { const tradeId = $('tradeId').value; const previousTrades = db.trades; const previousOrders = db.orders; db.trades = previousTrades.filter(t => t.id !== tradeId); db.orders = previousOrders.map(order => { if (order.packingTradeId !== tradeId) return order; const { packingTradeId, ...remaining } = order; return remaining; }); if (persist()) closeTrade(); else { db.trades = previousTrades; db.orders = previousOrders; } } }


async function copyMailingTracking(button) {
    try {
        await navigator.clipboard.writeText(button.dataset.trackingNumber);
        button.textContent = '已复制运单号';
    } catch {
        alert('复制失败，请直接选取页面上的运单号。');
    }
}

function renderMailingTrades() {
    const trades = folderTrades().filter(t => (t.method || '邮寄') === '邮寄').slice().reverse();
    const statuses = ['已约定', '已打包', '已邮寄'];
    const card = t => `<div class="item ${statusFieldClass(t.status)}"><div class="main"><strong>${esc(t.person || '未填写对象')} <span class="pill ${statusPillClass(t.status)}">${esc(t.status || '')}</span></strong>${packingAssignmentBadge(t)}<div class="muted">${esc(t.account || '未填写 IG')} · ${t.igLink && safeWebHref(t.igLink) ? `<a href="${esc(safeWebHref(t.igLink))}" target="_blank" rel="noopener noreferrer">IG 链接</a> · ` : ''}${t.phone ? `电话 <a href="${waHref(t.phone)}" target="_blank" rel="noopener noreferrer">${esc(t.phone)}</a>` : '电话 未填写'} · 微信 ${esc(t.wechat || '未填写')} · ${esc(t.date ? formatDate(t.date) : '未填写日期')}</div><div class="qty">送出：${giveItems(t).map(x => `${esc(db.stocks.find(s => s.id === x.stockId)?.name || '已删除物料')} × ${num(x.qty)}`).join('、') || '无'}</div><div class="muted">收到：${receiveItems(t).map(x => `${esc(x.name)} × ${num(x.qty)}`).join('、') || '未填写'}</div>${t.note ? `<div class="muted">备注：${esc(t.note)}</div>` : ''}${t.trackingNumber ? `<div class="qty">运单号：<strong>${esc(t.trackingNumber)}</strong></div><button class="btn alt" type="button" data-tracking-number="${esc(t.trackingNumber)}" onclick="copyMailingTracking(this)">复制运单号</button> <a class="btn alt" href="https://easyparcel.com/my/easytrack/" target="_blank" rel="noopener noreferrer">EasyParcel 追踪</a>` : '<div class="muted">未填写运单号 · 点编辑添加</div>'}</div><button class="icon" onclick="openTrade('${esc(t.id)}')" aria-label="编辑">✎</button></div>`;
    const sections = statuses.map(status => {
        const matches = trades.filter(t => t.status === status);
        return `<div class="panel"><h2>${status} (${matches.length})</h2>${matches.map(card).join('') || '<p class="muted">暂无记录</p>'}</div>`;
    });
    const other = trades.filter(t => !statuses.includes(t.status));
    sections.push(`<div class="panel"><h2>其他邮寄记录 (${other.length})</h2>${other.map(card).join('') || '<p class="muted">暂无记录</p>'}</div>`);
    $('mailingTradeList').innerHTML = trades.length ? sections.join('') : '<div class="empty">还没有邮寄交换记录 📮</div>';
}



// Shared stock balance presentation; keep existing stockTotal() and sums() unchanged.
// Compact inventory report: gross stock = available + active exchanges + active sales.
function stockReportCategory(name) {
    const base = String(name || '').replace(/^(GD|TY|DS)(?=\s|[^\x00-\x7f])\s*/i,'').trim();
    const group = /^杜邦带\s*\([A-D]\)$/i.test(base) ? '杜邦带' : base;
    return group || String(name || '');
}
function inventoryReportData(stocks, source) {
    const rows = stocks.map(s=>{
        const e = {agreed:0,confirmed:0,packed:0,shipped:0,completed:0};
        const statuses = {'已约定':'agreed','已确认':'confirmed','已打包':'packed','已邮寄':'shipped','已完成':'completed'};
        for (const trade of source.trades) {
            const k=statuses[trade.status];
            if (k) e[k]+=giveItems(trade).filter(x=>x.stockId===s.id).reduce((n,x)=>n+num(x.qty),0);
        }
        const o={waiting:0,packed:0,completed:0};
        for(const order of source.orders){
            if(order.type!=='sale'||order.status==='已取消')continue;
            const k=order.status==='已完成'?'completed':order.orderPackingPhoto?'packed':'waiting';
            o[k]+=saleItems(order).filter(x=>x.stockId===s.id).reduce((n,x)=>n+num(x.qty),0);
        }
        const exchanges=Object.values(e).reduce((n,v)=>n+v,0),sales=Object.values(o).reduce((n,v)=>n+v,0);
        const gross=stockTotal(s.id,source)+sales, out=exchanges+sales;
        return {id:s.id,name:s.name,category:stockReportCategory(s.name),gross,out,free:gross-out,exchanges,sales,waiting:e.agreed+e.confirmed+o.waiting,packed:e.packed+o.packed,shipped:e.shipped,completed:e.completed+o.completed,e,o};
    });
    const sum = items => items.reduce((a,r)=>{for(const k of ['gross','out','free','exchanges','sales','waiting','packed','shipped','completed'])a[k]+=r[k];return a},{gross:0,out:0,free:0,exchanges:0,sales:0,waiting:0,packed:0,shipped:0,completed:0});
    const map = new Map();
    rows.forEach(r=>{if(!map.has(r.category))map.set(r.category,[]);map.get(r.category).push(r)});
    const groups = [...map].map(([name,items])=>({name,items,...sum(items),shortages:items.filter(r=>r.free<0).length}));
    return {rows,groups,total:sum(rows)};
}
function stockReportFree(value) {
    return '<span class="report-free '+(value<0?'report-negative':value===0?'report-zero':'')+'">'+value+'</span>';
}
let stockReportView = 'balance';
const stockReportViews = {
    balance: [['gross','总库存'],['out','已安排'],['free','剩余可用']],
    outgoing: [['exchanges','互换'],['sales','销售'],['out','合计']],
    progress: [['waiting','待打包'],['packed','已打包'],['shipped','已邮寄'],['completed','已完成']]
};
function setStockReportView(view) {
    if(!Object.prototype.hasOwnProperty.call(stockReportViews,view))return;
    stockReportView=view;
    renderStockReport();
}
function renderStockReport() {
    const report=inventoryReportData(folderStocks(),db);
    const columns=stockReportViews[stockReportView], term=$('reportStockSearch').value.trim().toLowerCase();
    const rows=report.groups.flatMap(g=>g.items).filter(r=>!term||r.name.toLowerCase().includes(term)||r.category.toLowerCase().includes(term));
    document.querySelectorAll('#reportViews [data-stock-view]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.stockView===stockReportView)));
    $('stockReportTable').dataset.view=stockReportView;
    $('reportHead').innerHTML='<tr><th scope="col">物料</th>'+columns.map(([,label])=>'<th scope="col">'+label+'</th>').join('')+'</tr>';
    const cells=r=>columns.map(([key])=>'<td'+(key==='free'?' class="report-remaining"':'')+'>'+(key==='free'?stockReportFree(r[key]):r[key])+'</td>').join('');
    const total=term?Object.fromEntries(columns.map(([k])=>[k,rows.reduce((n,r)=>n+r[k],0)])):report.total;
    $('reportTotals').innerHTML='<tr><th scope="row">'+(term?'筛选合计':'全部合计')+'</th>'+cells(total)+'</tr>';
    const stocksById=new Map(folderStocks().map(stock=>[stock.id,stock]));
    $('reportList').innerHTML=rows.map(r=>'<tr><th scope="row">'+stockReportItemMarkup(r,stocksById.get(r.id))+'</th>'+cells(r)+'</tr>').join('')||'<tr><td colspan="'+(columns.length+1)+'" class="empty">没有符合条件的物料</td></tr>';
}

function stockReportItemMarkup(row, stock) {
    const photo=packingStockPhoto(stock);
    const name=esc(row.name);
    const thumb=photo
        ? '<button type="button" class="report-photo-button" data-report-stock-id="'+esc(String(row.id))+'" onclick="openReportStockPhoto(this)" aria-label="放大查看 '+name+' 的物料图片"><img class="report-photo" src="'+photo+'" alt="" loading="lazy" decoding="async" width="32" height="32"></button>'
        : '<span class="report-photo-placeholder" aria-label="暂无图片">无图</span>';
    return '<div class="report-item-name">'+thumb+'<span>'+name+'</span></div>';
}
function openReportStockPhoto(button) {
    const stock=folderStocks().find(item=>String(item.id)===button.dataset.reportStockId);
    const photo=packingStockPhoto(stock);
    if(!photo)return;
    const dialog=$('reportPhotoDialog'), image=$('reportPhotoFull');
    $('reportPhotoTitle').textContent=stock.name;
    image.alt=stock.name;
    image.src=photo;
    if(!dialog.open)dialog.showModal();
}

function stockBalanceMarkup(stockId) {
    const total = stockTotal(stockId), { done, pending } = sums(stockId);
    const onHand = total - done, available = onHand - pending;
    return '<div class="stock-compact-metrics"><div><span>手上库存</span><b>'+onHand+'</b></div><div><span>已预留</span><b>'+pending+'</b></div><div><span>剩余可用</span>'+stockReportFree(available)+'</div></div>';
}
function openStockListDetail(button) {
    const stock=folderStocks().find(s=>String(s.id)===button.dataset.stockDetailId);
    if(!stock)return;
    const total=stockTotal(stock.id), {done,pending}=sums(stock.id);
    const onHand=total-done, available=onHand-pending;
    $('stockDetailTitle').textContent=stock.name;
    $('stockDetailEdit').dataset.stockEditId=String(stock.id);
    const image=$('stockDetailImage'),photo=packingStockPhoto(stock);
    image.hidden=!photo;
    if(photo){image.src=photo;image.alt=stock.name;}else image.removeAttribute('src');
    $('stockDetailValues').innerHTML='<div><span>库存基数（已扣销售）</span><b>'+total+'</b></div><div><span>已完成互换</span><b>'+done+'</b></div><div><span>手上库存</span><b>'+onHand+'</b></div><div><span>已预留</span><b>'+pending+'</b></div><div><span>剩余可用</span>'+stockReportFree(available)+'</div>';
    const dialog=$('stockDetailDialog');
    if(!dialog.open)dialog.showModal();
}

// Bulk stocktake: TOTAL means gross stock before active sales and exchange deductions.
let bulkStockPreviewKey = '';
function clearBulkStockPreview() {
    bulkStockPreviewKey = '';
    $('bulkStockApply').disabled = true;
    $('bulkStockPreview').textContent = '';
}
function bulkStockPlan(text, source = db, folderId = activeFolderId) {
    const rows = [], errors = [], seen = new Set();
    const stocks = source.stocks.filter(s => s.folderId === folderId);
    const lines = String(text).split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
        if (!lines[i].trim()) continue;
        const fields = lines[i].split('\t').map(x => x.trim());
        if (i === 0 && /^(物料名称(?:\s*\(Item\))?|Item)$/i.test(fields[0]) && /^TOTAL(?:\s+AMOUNT)?$/i.test(fields[1] || '')) continue;
        if (fields.length !== 2 || !fields[0] || !/^\d+$/.test(fields[1])) { errors.push('第 ' + (i+1) + ' 行：需要物料名称和有效的整数 TOTAL'); continue; }
        const [name, raw] = fields, target = Number(raw);
        if (!Number.isSafeInteger(target)) { errors.push(name + '：数量无效'); continue; }
        if (seen.has(name)) { errors.push(name + '：重复物料'); continue; } seen.add(name);
        const matches = stocks.filter(s => s.name === name);
        if (matches.length !== 1) { errors.push(name + '：当前演唱会中找不到唯一匹配'); continue; }
        const s = matches[0], sale = source.orders.filter(o => o.type === 'sale' && o.status !== '已取消').reduce((sum,o) => sum + saleItems(o).filter(x=>x.stockId===s.id).reduce((n,x)=>n+num(x.qty),0),0);
        const net = stockTotal(s.id,source), gross = net + sale, counts = sums(s.id,source);
        const nextQty = num(s.qty) + (target - gross), nextNet = target - sale, available = nextNet - counts.done - counts.pending;
        if (!Number.isSafeInteger(nextQty) || nextQty < 0 || available < 0) { errors.push(name + '：TOTAL 低于已销售／已安排互换或不能通过初始数量调整'); continue; }
        rows.push({id:s.id,name,oldQty:num(s.qty),gross,target,nextQty,sale,done:counts.done,pending:counts.pending,available});
    }
    if (!rows.length && !errors.length) errors.push('请粘贴至少一行物料资料。');
    return {rows,errors};
}
function previewBulkStock() {
    clearBulkStockPreview();
    const plan = bulkStockPlan($('bulkStockText').value);
    if (plan.errors.length) { $('bulkStockPreview').textContent = plan.errors.join('；'); return; }
    const changed = plan.rows.filter(r=>r.oldQty!==r.nextQty);
    bulkStockPreviewKey = JSON.stringify(plan.rows);
    $('bulkStockPreview').innerHTML = '<b>已核对 '+plan.rows.length+' 种；需修改 '+changed.length+' 种</b><div style="overflow:auto;max-height:260px;margin-top:8px"><table style="width:100%;text-align:left;border-collapse:collapse"><thead><tr><th>物料</th><th>原 TOTAL</th><th>新 TOTAL</th><th>可继续互换</th></tr></thead><tbody>'+plan.rows.map(r=>'<tr><td>'+esc(r.name)+'</td><td>'+r.gross+'</td><td>'+r.target+'</td><td>'+r.available+'</td></tr>').join('')+'</tbody></table></div>';
    $('bulkStockApply').disabled = changed.length === 0;
}
function applyBulkStock() {
    const plan = bulkStockPlan($('bulkStockText').value);
    if (plan.errors.length || JSON.stringify(plan.rows) !== bulkStockPreviewKey) { clearBulkStockPreview(); $('bulkStockPreview').textContent = '库存或互换资料已变化，请重新核对后保存。'; return; }
    const changed = plan.rows.filter(r=>r.oldQty!==r.nextQty);
    if (!changed.length) return;
    for (const r of changed) db.stocks.find(s=>s.id===r.id).qty = r.nextQty;
    if (!persist()) {
        for (const r of changed) db.stocks.find(s=>s.id===r.id).qty = r.oldQty;
        render(); clearBulkStockPreview(); $('bulkStockPreview').textContent = '保存失败，已恢复原库存。'; return;
    }
    clearBulkStockPreview();
    $('bulkStockText').value = '';
    $('bulkStockPreview').textContent = '已保存 '+changed.length+' 种物料库存；请查看页面顶部 Firebase 同步状态。';
}

let stockCatalogSorting=false;
function toggleStockCatalogSorting() {
    stockCatalogSorting=!stockCatalogSorting;
    renderStockList();
}
function stockCatalogMarkup(stocks,sq) {
    const groups=new Map();
    stocks.forEach(s=>{
        const category=stockReportCategory(s.name);
        if(!groups.has(category))groups.set(category,[]);
        groups.get(category).push(s);
    });
    return [...groups].map(([category,items])=>{
        return '<section class="stock-catalog-group" aria-label="'+esc(category)+'"><div class="stock-catalog-heading"><h3>'+esc(category)+'</h3><span>'+items.length+' 款</span></div><div class="stock-catalog-grid">'+items.map(s=>{
            const name=esc(s.name), id=esc(String(s.id)), photo=packingStockPhoto(s);
            const total=stockTotal(s.id), {done,pending}=sums(s.id), available=total-done-pending;
            const member=String(s.name).match(/^(GD|TY|DS)(?=\s|[^\x00-\x7f])/i);
            const variant=category==='杜邦带'?String(s.name).match(/\(([A-D])\)$/i):null;
            const shortName=member?member[1].toUpperCase():variant?variant[1].toUpperCase():(s.name===category?'':s.name);
            const image=photo?'<img class="stock-catalog-image" src="'+photo+'" alt="" loading="lazy" decoding="async">':'<span class="stock-catalog-noimage">无图</span>';
            return '<article class="stock-catalog-card"><button class="stock-catalog-detail" type="button" data-stock-detail-id="'+id+'" onclick="openStockListDetail(this)" aria-label="查看 '+name+' 的库存详情，剩余可用 '+available+'"><span class="stock-catalog-frame">'+image+'</span><span class="stock-catalog-meta">'+(shortName?'<span class="stock-catalog-name">'+esc(shortName)+'</span>':'')+stockReportFree(available)+'</span></button></article>';
        }).join('')+'</div></section>';
    }).join('')||'<div class="empty">'+(sq?'没有符合搜索条件的物料':'还没有物料，点击「新增」开始')+'</div>';
}
function renderStockList() {
    renderStockTradeLookup();
    const sq=$('stockSearch').value.trim().toLowerCase(), stocks=folderStocks().filter(s=>s.name.toLowerCase().includes(sq));
    const list=$('stockList'),sortButton=$('stockCatalogSort');
    list.classList.toggle('stock-catalog-view',!stockCatalogSorting);
    $('stockCatalogListHeader').hidden=!stockCatalogSorting;
    $('stockCatalogQtyLabel').hidden=stockCatalogSorting;
    sortButton.setAttribute('aria-pressed',String(stockCatalogSorting));
    sortButton.textContent=stockCatalogSorting?'完成排序':'调整排序';
    if(!stockCatalogSorting){list.innerHTML=stockCatalogMarkup(stocks,sq);return;}
    $('stockList').innerHTML=stocks.map(s=>{
        const photo=packingStockPhoto(s), name=esc(s.name), id=esc(String(s.id));
        const thumb=photo?'<img class="stock-compact-thumb" src="'+photo+'" alt="" loading="lazy" decoding="async" width="36" height="36">':'<span class="stock-compact-placeholder" aria-label="暂无图片">无图</span>';
        return '<div class="stock-balance-row stock-compact-row" data-stock-row="'+id+'"><button class="stock-compact-name" type="button" data-stock-detail-id="'+id+'" onclick="openStockListDetail(this)" aria-label="查看 '+name+' 的库存详情">'+thumb+'<span>'+name+'</span></button>'+stockBalanceMarkup(s.id)+'<button class="stock-compact-action" type="button" data-stock-edit-id="'+id+'" onclick="openStock(this.dataset.stockEditId)" aria-label="编辑 '+name+'" title="编辑">✎</button><button class="stock-compact-action stock-compact-drag" type="button" data-stock-handle aria-label="调整 '+name+' 的顺序" title="拖动排序，或用上下方向键">☰</button></div>';
    }).join('')||'<div class="empty">'+(sq?'没有符合搜索条件的物料':'还没有物料，点击「新增」开始')+'</div>';
}

const stockList = $('stockList');

stockList.insertAdjacentHTML('beforebegin', `
    <details class="panel" id="stockTradeLookup">
        <summary>按物料查互换</summary>
        <label for="stockTradeItem">我送出的物料</label>
        <select id="stockTradeItem"></select>
        <div id="stockTradeResults" aria-live="polite"></div>
    </details>
`);

const stockTradeLookup = $('stockTradeLookup');
stockTradeLookup.addEventListener('toggle', renderStockTradeLookup);
stockTradeLookup.addEventListener('change', renderStockTradeLookup);

function stockTradeItemKey(name) {
    const type = String(name || '').trim().toLowerCase()
        .replace(/^(?:gd|ty|ds)(?=\s|[^\x00-\x7f])\s*/, '')
        .trim();
    return /^(?:行李(?:箱)?[绑綁飘飄]?[带帶]|luggage strap)$/.test(type) ? '行李带' : type;
}

function renderStockTradeLookup() {
    if (!stockTradeLookup.open || $('stock').classList.contains('hidden')) return;

    const stocks = folderStocks();
    const namesById = new Map(stocks.map(stock => [stock.id, stock.name]));
    const exchanges = folderTrades().map(trade => ({
        trade,
        give: giveItems(trade).map(item => ({ ...item, name: namesById.get(item.stockId) })),
        receive: receiveItems(trade)
    }));

    const types = new Set();
    const names = exchanges.flatMap(({ give }) => give.map(item => item.name));
    for (const name of names) {
        const key = stockTradeItemKey(name);
        if (key) types.add(key);
    }

    const select = $('stockTradeItem');
    const selected = select.value;
    const options = '<option value="">请选择物料</option>' +
        [...types].sort((a, b) => a.localeCompare(b, 'zh-Hans'))
            .map(type => `<option value="${esc(type)}">${esc(type)}</option>`).join('');
    if (select.innerHTML !== options) select.innerHTML = options;
    select.value = types.has(selected) ? selected : '';

    const results = $('stockTradeResults');
    if (!select.value) {
        results.innerHTML = '';
        return;
    }

    const matches = exchanges.filter(({ give }) =>
        give.some(item => stockTradeItemKey(item.name) === select.value)
    ).sort((a, b) => String(a.trade.date || '').localeCompare(String(b.trade.date || '')));

    const describe = (items, highlight = false) => items.map(item => {
        const text = `${esc(item.name || '已删除物料')} × ${num(item.qty)}`;
        return highlight && stockTradeItemKey(item.name) === select.value ? `<strong>${text}</strong>` : text;
    }).join('、') || '—';

    results.innerHTML = `<p class="note">${matches.length} 笔互换</p>` + matches.map(({ trade, give, receive }) => `
        <div class="item ${statusFieldClass(trade.status)}">
            <div class="main">
                <strong>${esc(trade.person || '未填写对象')}</strong>
                <div class="muted">${esc(trade.date ? formatDate(trade.date) : '未填写日期')} · ${esc(trade.method || '未填写方式')} · ${esc(trade.status || '未填写状态')}</div>${packingAssignmentBadge(trade)}
                <div>我送出：${describe(give, true)}</div>
                <div>我收到：${describe(receive)}</div>
            </div>
        </div>
    `).join('');
}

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
    return folderTrades().find(trade => trade.id === $('pickingTrade').value);
}

function packingOrderChoices(trade) {
    return folderOrders().filter(order => order.type === 'sale' &&
        order.status !== '已取消' && !order.packingTradeId)
        .sort((a, b) => Number(b.party === trade.person) - Number(a.party === trade.person) ||
            String(b.date || '').localeCompare(String(a.date || '')));
}

function packingLinkedOrders(trade) {
    return folderOrders().filter(order => order.type === 'sale' && order.packingTradeId === trade.id);
}

function renderPackingOrders(trade) {
    const fieldset = $('tradePackingOrders');
    fieldset.hidden = !trade;
    const sameTrade = fieldset.dataset.tradeId === (trade?.id || '');
    fieldset.dataset.tradeId = trade?.id || '';
    const feedback = $('tradePackingSaveStatus');
    if (!sameTrade && feedback) {
        feedback.textContent = '';
        feedback.hidden = true;
    }
    if (!trade) return;

    const list = $('tradePackingList');
    list.replaceChildren();
    const orders = packingLinkedOrders(trade);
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
    const selected = sameTrade ? select.value : '';
    const choices = packingOrderChoices(trade);
    select.replaceChildren(new Option(choices.length ? '请选择订单' : '暂无可选订单', ''),
        ...choices.map(order => new Option([order.party, formatDate(order.date), packingOrderSummary(order)]
            .filter(Boolean).join(' · '), order.id)));
    if (choices.some(order => order.id === selected)) select.value = selected;
    select.disabled = !choices.length;
    const save = $('tradePackingAdd');
    save.disabled = !select.value;
    select.onchange = () => {
        save.disabled = !select.value;
        if (feedback) feedback.hidden = true;
    };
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
    if (!persist()) {
        db.orders[index] = previous;
        return;
    }
    const feedback = $('tradePackingSaveStatus');
    if (feedback) {
        feedback.textContent = add ? '已保存。订单已加入一起打包。' : '已保存。订单已移出一起打包。';
        feedback.hidden = false;
    }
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

function isWaitingForExchangeItem(trade) {
    return trade.status !== '已取消' && trade.handedOut === true && trade.handedIn !== true;
}

const tradeFilterIds = ['tradeStatusFilter', 'tradeDateFilter', 'tradeMethodFilter', 'tradeMaterialFilter', 'tradeHandoffFilter', 'tradeSearch'];

function applyTradeFilters() {
    $('tradeListDisclosure').open = true;
    renderTradeList();
}

function clearTradeFilters() {
    tradeFilterIds.forEach(id => { $(id).value = ''; });
    applyTradeFilters();
    $('tradeSearch').focus();
}

function updateTradeFilterOptions(select, options) {
    const previous = select.value;
    select.options.length = 1;
    select.append(...options);
    select.value = options.some(option => option.value === previous) ? previous : '';
}

function renderTradeList() {
    const order = tradeNameOrder();
    const flags = duplicateMarkers(folderTrades());
    const summary = $('tradeListDisclosure')?.querySelector('summary');
    if (summary) summary.innerHTML = '交换记录名单' + (flags.size ? ' <span style="display:inline-block;background:#b51229;color:white;border-radius:20px;padding:3px 10px;font-size:14px">🚩 重复待核对 · ' + flags.size + ' 条</span>' : '');
    $('tradeOrderAsc')?.setAttribute('aria-pressed', String(order === 'asc'));
    $('tradeOrderDesc')?.setAttribute('aria-pressed', String(order === 'desc'));
    const allTrades = orderedTrades();
    const dates = [...new Set(allTrades.map(trade => trade.date).filter(Boolean))].sort();
    const dateOptions = dates.map(date => new Option(formatDate(date), date));
    if (allTrades.some(trade => !trade.date)) dateOptions.push(new Option('未定日期', 'undated'));
    updateTradeFilterOptions($('tradeDateFilter'), dateOptions);

    const stockNames = new Map(db.stocks.map(stock => [stock.id, stock.name]));
    const outgoingByTrade = new Map(allTrades.map(trade => [trade, giveItems(trade)]));
    const diffractionCardTradeIds = new Set();
    for (const trade of allTrades) {
        if (trade.status === '已取消' || trade.mergedInto) continue;
        const hasCard = outgoingByTrade.get(trade).some(item =>
            stockNames.get(item.stockId)?.trim() === '衍射卡' && num(item.qty) > 0
        );
        if (hasCard) {
            diffractionCardTradeIds.add(trade.id);
            if (trade.followUpOf) diffractionCardTradeIds.add(trade.followUpOf);
        }
    }
    const materialIds = [...new Set([...outgoingByTrade.values()].flat().map(item => item.stockId).filter(Boolean))];
    const materialOptions = materialIds.map(id => new Option(stockNames.get(id) || '已删除物料', id));
    materialOptions.sort((a, b) => a.text.localeCompare(b.text, 'zh'));
    updateTradeFilterOptions($('tradeMaterialFilter'), materialOptions);

    const [status, date, method, material, handoff, search] = tradeFilterIds.map(id => $(id).value.trim());
    const query = search.toLowerCase();
    const hasFilters = Boolean(status || date || method || material || handoff || query);
    const matches = allTrades.filter(trade => {
        const outgoing = outgoingByTrade.get(trade);
        return (!status || trade.status === status)
            && (!date || (trade.date || 'undated') === date)
            && (!method || (trade.method || '邮寄') === method)
            && (!material || outgoing.some(item => item.stockId === material))
            && (!handoff || isWaitingForExchangeItem(trade))
            && (!query || [trade.person, trade.account, trade.igLink, trade.phone, trade.method,
                ...outgoing.map(item => stockNames.get(item.stockId) || item.name)]
                .join(' ').toLowerCase().includes(query));
    }).sort((a, b) => Number(!!flags.get(b)?.pinned) - Number(!!flags.get(a)?.pinned));
    $('tradeClearFilters').disabled = !hasFilters;
    $('tradeFilterCount').textContent = hasFilters ? `显示 ${matches.length} / ${allTrades.length} 条互换记录` : `共 ${allTrades.length} 条互换记录`;
    $('tradeList').innerHTML = matches.map(t => `<div class="item ${statusFieldClass(t.status)}" ${flags.has(t)?'style="border:2px solid #dc243d;border-left-width:6px;padding:10px;border-radius:12px"':''}><div class="main">${exchangeWarning(flags.get(t))}${t.mergedInto ? '<span class="chip">已合并 · 不计库存</span>' : ''}<strong>${diffractionCardTradeIds.has(t.id) ? '<span title="已登记衍射卡">** </span>' : ''}${esc(t.person)} <span class="pill ${statusPillClass(t.status)}">${esc(t.status)}</span></strong>${packingAssignmentBadge(t)}${isWaitingForExchangeItem(t) ? '<span class="chip">等对方给我</span>' : t.handedIn === true && t.status !== '已取消' ? '<span class="chip">我已收到</span>' : ''}${t.pickingListDownloaded ? '<span class="chip">✓ 拣货单已下载</span>' : ''}<div class="muted">${esc(t.account || '未填写 IG')} · ${t.igLink && safeWebHref(t.igLink) ? `<a href="${esc(safeWebHref(t.igLink))}" target="_blank" rel="noopener noreferrer">IG 链接</a> · ` : ''}${t.phone ? `电话 <a href="${waHref(t.phone)}" target="_blank" rel="noopener">${esc(t.phone)}</a>` : '电话 未填写'} · 微信 ${esc(t.wechat || '未填写')} · ${esc(t.method || '邮寄')} · ${esc(formatDate(t.date))}</div><div class="qty">送出：${giveItems(t).map(x => `${esc(db.stocks.find(s => s.id === x.stockId)?.name || '已删除物料')} × ${num(x.qty)}`).join('、')}</div><div class="muted">收到：${receiveItems(t).map(x => `${esc(x.name)} × ${num(x.qty)}`).join('、') || '未填写'}</div></div>${packedDuplicatePair(t, flags.get(t)?.other) ? `<button class="btn alt" type="button" data-trade-id="${esc(t.id)}" data-other-id="${esc(flags.get(t).other.id)}" onclick="mergePackedDuplicate(this)">合并重复</button>` : ''}${canAddTradeFollowUp(t) ? `<button class="btn alt" type="button" style="flex:none;white-space:nowrap" data-source-id="${esc(t.id)}" onclick="openTradeFollowUp(this.dataset.sourceId)">${t.status === '已打包' ? '＋ 加码 Pick List' : '＋ 追加互换'}</button>` : ''}<button class="icon" onclick="openTrade('${t.id}')" aria-label="编辑">✎</button></div>`).join('') || `<div class="empty">${hasFilters ? '没有符合筛选条件的交换记录' : '还没有交换记录 💌'}</div>`;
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

const packingPhotoMaxBytes = 300_000_000;
const packingPhotoWork = new Map();

function savedPackingPhotoCount(trade) {
    return trade?.packingPhoto ? ([2, 3].includes(trade.packingPhotoCount) ? trade.packingPhotoCount : 1) : 0;
}

function renderPackingReminder(trade, ready) {
    const reminder = $('packingReminder');
    const field = $('packingReminderText');
    const status = $('packingReminderStatus');
    const copy = $('packingReminderCopy');
    const id = ready ? trade.id : '';
    if (reminder.dataset.tradeId !== id) {
        reminder.dataset.tradeId = id;
        field.hidden = true;
        status.textContent = '';
    }
    reminder.hidden = !ready;
    const sent = $('packingReminderSent');
    const sentAt = ready && trade.packingReminderSentAt;
    if (sent) {
        sent.textContent = sentAt ? '撤销已发标记' : '标记提醒已发';
        sent.onclick = ready ? () => {
            const record = db.trades.find(row => row.id === id);
            if (!record) return;
            const previous = record.packingReminderSentAt;
            if (previous) delete record.packingReminderSentAt;
            else record.packingReminderSentAt = new Date().toISOString();
            if (!persist()) {
                if (previous) record.packingReminderSentAt = previous;
                else delete record.packingReminderSentAt;
            }
        } : null;
    }
    const copiedAt = ready && trade.packingReminderCopiedAt && new Date(trade.packingReminderCopiedAt);
    status.textContent = sentAt ? '✓ 提醒已标记发送' : copiedAt && !Number.isNaN(copiedAt.getTime())
        ? '✓ 提醒已复制 · ' + copiedAt.toLocaleString('zh-MY', {
            timeZone: 'Asia/Kuala_Lumpur', day: '2-digit', month: '2-digit', year: 'numeric',
            hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false
        }) : '';
    field.value = ready ? '你的互换物料已经打包好啦，请登录 QIMIAO BIGBANG 核对物料、数量和打包照片，有问题请告诉我～\nhttps://script.google.com/macros/s/AKfycbxnFBqRI-3_jK4xg42i1gryAvI5cQzu1yrRNd46-RTay2iqZS4Ktqwt67yAnvBFm2Vf7w/exec' : '';
    const recordCopy = () => {
        const record = db.trades.find(row => row.id === id);
        if (!record) { alert('提醒已复制，但找不到原记录，无法保存时间。'); return; }
        const previous = record.packingReminderCopiedAt;
        record.packingReminderCopiedAt = new Date().toISOString();
        if (!persist()) {
            if (previous === undefined) delete record.packingReminderCopiedAt;
            else record.packingReminderCopiedAt = previous;
            alert('提醒已复制，但复制时间未保存。');
            return;
        }
        if (reminder.dataset.tradeId === id) field.hidden = true;
        alert('提醒已复制，并已记录复制时间。');
    };
    field.oncopy = ready ? () => {
        if (field.selectionStart === 0 && field.selectionEnd === field.value.length) {
            setTimeout(recordCopy, 0);
        }
    } : null;
    copy.onclick = ready ? async () => {
        try {
            await navigator.clipboard.writeText(field.value);
        } catch {
            if (reminder.dataset.tradeId === id) {
                field.hidden = false;
                field.select();
                status.textContent = '请长按选中的文字并复制。';
            }
            return;
        }
        recordCopy();
    } : null;
}

function renderPackingPhotoPanel(trade) {
    const panel = $('packingPhotoPanel');
    const preview = $('packingPhotoPreview');
    panel.hidden = !trade;
    const photo = /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(trade?.packingPhoto || '') ? trade.packingPhoto : '';
    if (photo) {
        if (preview.getAttribute('src') !== photo) preview.src = photo;
    } else preview.removeAttribute('src');
    preview.hidden = !photo;
    const work = trade && packingPhotoWork.get(trade.id);
    const ready = Boolean(photo && ['已打包','已邮寄','已完成'].includes(trade.status) && !work?.busy && !work?.retry);
    renderPackingReminder(trade, ready);
    $('packingCustomerPreview').hidden = !ready;
    if (!trade) return;

    const count = savedPackingPhotoCount(trade);
    const cancelled = trade.status === '已取消';
    const busy = Boolean(work?.busy);
    const staffPhoto = Boolean(trade.packingStaffJobId && photo);
    $('packingPhotoActions').hidden = false;
    $('packingPhotoUpload').textContent = count ? '补传照片' : '上传照片';
    $('packingPhotoRecipient').textContent = [trade.person || '未填写交换名字', trade.status, packingAssignmentLabel(trade), trade.packedBy].filter(Boolean).join(' · ');
    $('packingPhotoSelection').textContent = work?.message ||
        (cancelled ? '该交换已取消。' : count ? '已保存 ' + count + ' / 3 张打包照片。' : '尚未选择照片。');
    for (const control of ['packingPhotoUpload', 'packingPhotoSnap', 'packingPhotoReplace', 'packingPhotoSend']) {
        $(control).disabled = cancelled || busy || !giveItems(trade).length;
    }
    $('packingMarkPacked').hidden = !photo || staffPhoto || cancelled || ['已打包','已邮寄','已完成'].includes(trade.status);
    $('packingMarkPacked').disabled = busy;
    $('packingPhotoReplace').hidden = !count || (staffPhoto && !document.body.classList.contains('studio-owner'));
    $('packingPhotoUpload').disabled ||= staffPhoto && count >= 3;
    $('packingPhotoSnap').disabled ||= staffPhoto && count >= 3;
    $('packingPhotoSend').hidden = !work?.retry || busy;
}

async function uploadPackingPhoto(tradeId, work) {
    if (work.busy || (!work.files && !work.prepared)) return;
    const verify = window.verifyPackingPhotoSync;
    const refresh = () => {
        const selection = currentPackingTrade();
        if (selection?.id === tradeId) renderPackingPhotoPanel(selection);
    };
    const report = message => {
        work.message = message;
        refresh();
    };
    work.busy = true;
    work.retry = false;
    let savedToStudio = false;
    try {
        if (!work.prepared) {
            report('正在压缩照片…');
            const { preparePackingPhotos } = await import('./packing-photo.js?v=1');
            work.prepared = await preparePackingPhotos(work);
        }
        const { photo, count } = work.prepared;
        const save = window.saveOwnerPackingPhoto;
        if (typeof save !== 'function') throw Error('请连接 STUDIO 的 Firebase 同步后重试。');
        report('正在保存打包照片和状态…');
        const packedStatus = await save(tradeId, photo, count, work.originalPhoto, !work.statusOnly);
        savedToStudio = true;
        report('已保存到 STUDIO，正在核对 QIMIAO BIGBANG…');
        if (typeof verify !== 'function') throw Error('请连接 STUDIO 的 Firebase 同步后重试。');
        await verify(tradeId, photo, packedStatus);
        const saved = db.trades.find(record => record.id === tradeId);
        if (!saved || saved.packingPhoto !== photo || saved.status === '已取消') throw Error('交换记录已变更，请重新选择照片。');
        work.files = null;
        work.prepared = null;
        report(count + ' 张照片已同步到 QIMIAO BIGBANG · ' + saved.status + '。');
    } catch (error) {
        work.retry = true;
        const message = error.message || '照片同步失败，请重试。';
        report(savedToStudio ? '已在 STUDIO 保存，BIGBANG 核对尚未完成。' + message : message);
    } finally {
        work.busy = false;
        refresh();
    }
}

function bindPackingPhotoPanel() {
    const upload = $('packingPhoto');
    const camera = $('packingCameraPhoto');
    let target;
    const choose = (input, replace) => {
        const trade = currentPackingTrade();
        if (!trade || trade.status === '已取消' || packingPhotoWork.get(trade.id)?.busy) return;
        target = { input, tradeId: trade.id, replace };
        input.click();
    };
    const handleSelection = input => {
        const selection = target;
        const files = [...input.files];
        input.value = '';
        if (!files.length || selection?.input !== input) return;
        const trade = db.trades.find(record => record.id === selection.tradeId);
        if (!trade || trade.status === '已取消' || packingPhotoWork.get(trade.id)?.busy) return;
        if (selection.replace && trade.packingStaffJobId && trade.packingPhoto && !document.body.classList.contains('studio-owner')) return;
        const previousCount = selection.replace ? 0 : savedPackingPhotoCount(trade);
        const error = previousCount + files.length > 3 ? '每笔最多 3 张照片。请选择较少照片。' :
            files.some(file => file.size > packingPhotoMaxBytes) ? '单张照片最多 300 MB，请选择较小的照片。' : '';
        if (error) {
            packingPhotoWork.set(trade.id, { message: error });
            renderPackingPhotoPanel(currentPackingTrade());
            return;
        }
        const work = { files, previousCount, originalPhoto: trade.packingPhoto };
        packingPhotoWork.set(trade.id, work);
        void uploadPackingPhoto(trade.id, work);
    };
    $('packingPhotoUpload').onclick = () => choose(upload, false);
    $('packingPhotoReplace').onclick = () => choose(upload, true);
    $('packingPhotoSnap').onclick = () => choose(camera, false);
    upload.onchange = () => handleSelection(upload);
    camera.onchange = () => handleSelection(camera);
    $('packingMarkPacked').onclick = () => {
        const trade = currentPackingTrade();
        if (!trade?.packingPhoto || packingPhotoWork.get(trade.id)?.busy) return;
        const work = {
            statusOnly: true, originalPhoto: trade.packingPhoto,
            prepared: { photo: trade.packingPhoto, count: savedPackingPhotoCount(trade) }
        };
        packingPhotoWork.set(trade.id, work);
        void uploadPackingPhoto(trade.id, work);
    };
    $('packingPhotoSend').onclick = () => {
        const trade = currentPackingTrade();
        const work = trade && packingPhotoWork.get(trade.id);
        if (work?.retry) void uploadPackingPhoto(trade.id, work);
    };
}

bindPackingPhotoPanel();

function packingStockPhoto(stock) {
    return /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(stock?.photo || '') ? stock.photo : '';
}

function packingThumbnail(src) {
    const image = document.createElement('img');
    image.src = src;
    image.alt = '';
    image.loading = 'lazy';
    image.width = image.height = 48;
    image.style.cssText = 'flex:none;object-fit:contain;border-radius:6px';
    image.onerror = () => image.remove();
    return image;
}

const pickedPackingItems = new Map();

function filterPickingTrades(trades, { query, date, method, status }) {
    return trades.filter(trade =>
        (!date || (date === 'undated' ? !trade.date : trade.date === date)) &&
        (!method || (trade.method || '邮寄') === method) &&
        (!status || trade.status === status) &&
        (!query || [trade.person, trade.account].some(value => String(value || '').normalize('NFKC').toLowerCase().includes(query)))
    );
}

function renderPickingPage() {
    const select = $('pickingTrade');
    const search = $('pickingSearch');
    const date = $('pickingFilterDate');
    const method = $('pickingFilterMethod');
    const status = $('pickingFilterStatus');
    const clear = $('pickingFilterClear');
    const unsent = $('pickingFilterUnsent');
    const unsentOnly = unsent?.getAttribute('aria-pressed') === 'true';
    const result = $('pickingFilterResult');
    const current = select.value;
    const all = orderedTrades();
    if (date) {
        const previousDate = date.value;
        const dates = [...new Set(all.map(trade => trade.date).filter(Boolean))].sort();
        date.replaceChildren(new Option('全部日期', ''), ...dates.map(value => new Option(formatDate(value), value)));
        if (all.some(trade => !trade.date)) date.add(new Option('未定日期', 'undated'));
        date.value = [...date.options].some(option => option.value === previousDate) ? previousDate : '';
    }
    const trades = filterPickingTrades(all, {
        query: search?.value.trim().normalize('NFKC').toLowerCase() || '',
        date: date?.value, method: method?.value, status: status?.value
    }).filter(trade => !unsentOnly || (trade.status === '已打包' && !trade.packingReminderSentAt));
    select.replaceChildren(new Option(trades.length ? '请选择打包交换记录' : '没有符合的交换记录', ''), ...trades.map(trade =>
        new Option([trade.person, trade.followUpOf && '加码', formatDate(trade.date), trade.status, unsentOnly && trade.packingReminderCopiedAt && '提醒已复制 · 待核对', packingAssignmentLabel(trade), trade.pickingListDownloaded && '✓ 拣货单已下载'].filter(Boolean).join(' · '), trade.id)
    ));
    select.value = trades.some(trade => trade.id === current) ? current : '';
    select.onchange = showPickingTrade;
    if (search) search.oninput = renderPickingPage;
    for (const filter of [date, method, status]) {
        if (filter) filter.onchange = renderPickingPage;
    }
    if (result) result.textContent = '符合条件：' + trades.length + ' 笔';
    if (unsent) unsent.onclick = () => {
        unsent.setAttribute('aria-pressed', String(!unsentOnly));
        if (!unsentOnly) status.value = '已打包';
        else if (status.value === '已打包') status.value = '';
        renderPickingPage();
    };
    if (status && unsent) status.onchange = () => {
        if (status.value !== '已打包') unsent.setAttribute('aria-pressed', 'false');
        renderPickingPage();
    };
    if (clear) clear.onclick = () => {
        unsent?.setAttribute('aria-pressed', 'false');
        for (const input of [search, date, method, status]) input.value = '';
        renderPickingPage();
    };
    showPickingTrade();
}

function markPickingDownload(id, folderId, marked = true) {
    const trade = db.trades.find(record => record.id === id && record.folderId === folderId);
    if (!trade || Boolean(trade.pickingListDownloaded) === marked) return;
    const previous = trade.pickingListDownloaded;
    if (marked) trade.pickingListDownloaded = true;
    else delete trade.pickingListDownloaded;
    if (!persist()) {
        if (previous === undefined) delete trade.pickingListDownloaded;
        else trade.pickingListDownloaded = previous;
    }
}

function showPickingTrade() {
    const trade = orderedTrades().find(record => record.id === $('pickingTrade').value);
    const exchangeItems = trade ? [...packingExpected(giveItems(trade))] : [];
    const orders = trade ? packingLinkedOrders(trade).filter(order => order.status !== '已取消') : [];
    const orderItems = [...packingExpected(orders.flatMap(saleItems))];
    const items = [
        ...exchangeItems.map(([stockId, qty]) => ['trade:' + stockId, qty, stockId, false]),
        ...orderItems.map(([stockId, qty]) => ['order:' + stockId, qty, stockId, true])
    ];
    const total = items.reduce((sum, [, qty]) => sum + qty, 0);
    const key = JSON.stringify([activeFolderId, trade?.id, [...items].sort()]);
    const finishedByStaff = Boolean(trade?.packingStaffJobId);
    const picked = pickedPackingItems.get(key) || new Set();
    if (finishedByStaff) exchangeItems.forEach(([id]) => picked.add('trade:' + id));
    const progress = $('pickingProgress');
    const updateProgress = () => {
        if (!progress) return;
        const count = items.reduce((sum, [id, qty]) => sum + (picked.has(id) ? qty : 0), 0);
        progress.textContent = total ? '已拣 ' + count + ' / ' + total + ' 件' : '';
        progress.hidden = !total;
    };
    $('pickingPageTotal').textContent = items.length
        ? new Set(items.map(([, , stockId]) => stockId)).size + ' 款 · 共 ' + total + ' 件'
        : trade ? '这笔记录没有送出物料。' : '请选择一笔交换记录。';
    $('pickingPageItems').replaceChildren(...items.map(([id, qty, stockId, fromOrder]) => {
        const row = document.createElement('li');
        const label = document.createElement('label');
        const tick = document.createElement('input');
        tick.type = 'checkbox';
        tick.checked = picked.has(id);
        tick.disabled = finishedByStaff && !fromOrder;
        const name = document.createElement('span');
        const stock = db.stocks.find(item => item.id === stockId);
        const photo = packingStockPhoto(stock);
        if (photo) {
            name.style.cssText = 'display:flex;align-items:center;gap:8px;padding-block:4px';
            name.append(packingThumbnail(photo));
        }
        const nameText = document.createElement('span');
        nameText.textContent = (stock?.name || '已删除物料') + (fromOrder ? ' · 订单' : '');
        name.append(nameText);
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
    const mark = $('pickingDownloadMark');
    let packedBy = $('pickingPackedBy');
    if (!packedBy) {
        packedBy = document.createElement('span');
        packedBy.id = 'pickingPackedBy';
        packedBy.className = 'chip';
        $('pickingPageTotal').after(packedBy);
    }
    packedBy.hidden = !trade?.packedBy;
    const packedTime = trade?.packedAt ? new Date(trade.packedAt) : null;
    packedBy.textContent = trade?.packedBy ? '打包人：' + trade.packedBy +
        (packedTime && Number.isFinite(packedTime.getTime()) ? ' · ' + packedTime.toLocaleString('zh-MY', {timeZone:'Asia/Kuala_Lumpur'}) : '') : '';
    const assignmentNote = $('pickingAssignmentNote');
    assignmentNote.textContent = packingAssignmentLabel(trade);
    assignmentNote.hidden = !assignmentNote.textContent;
    const downloadNote = $('pickingDownloadNote');
    if (downloadNote) {
        downloadNote.hidden = !trade?.pickingListDownloaded;
        downloadNote.textContent = trade?.pickingListDownloaded ? '✓ 拣货单已下载' : '';
    }
    if (mark) {
        mark.disabled = !trade;
        mark.textContent = trade?.pickingListDownloaded ? '取消已下载标记' : '标记为已下载';
        mark.onclick = trade ? () => markPickingDownload(trade.id, trade.folderId, !trade.pickingListDownloaded) : null;
    }
    const addOn = $('pickingAddOn');
    if (addOn) {
        addOn.hidden = trade?.status !== '已打包';
        addOn.onclick = addOn.hidden ? null : () => openTradeFollowUp(trade.id);
    }
    const download = $('pickingPagePdf');
    if (download) {
        download.disabled = !items.length;
        const exportPdf = async () => {
            download.disabled = true;
            try {
                const { downloadPickingPdf } = await import('./picking-pdf.js?v=a6-1');
                await downloadPickingPdf(trade.person + (trade.followUpOf ? ' · 加码' : ''), items.map(([id, qty, stockId, fromOrder]) => {
                    const stock = db.stocks.find(item => item.id === stockId);
                    return { name: (stock?.name || '已删除物料') + (fromOrder ? ' · 订单' : ''), qty, photo: packingStockPhoto(stock) };
                }));
                markPickingDownload(trade.id, trade.folderId);
            } catch (error) {
                console.error(error);
                alert('无法生成拣货单 PDF，请重试。');
            } finally {
                if (download.onclick === exportPdf) download.disabled = false;
            }
        };
        download.onclick = items.length ? exportPdf : null;
    }
    renderPackingPhotoPanel(trade);
    renderPackingOrders(trade);
}

{
    const button = $('packingCustomerPreview');
    const dialog = $('packingCustomerDialog');
    const status = $('packingCustomerStatus');
    const content = $('packingCustomerContent');
    let activeRequest;

    dialog.addEventListener('close', () => {
        if (!dialog.open) {
            activeRequest = null;
            content.replaceChildren();
        }
    });
    button.onclick = async () => {
        const trade = currentPackingTrade();
        if (!trade || button.hidden || !document.body.classList.contains('studio-owner')) return;
        const request = Symbol();
        activeRequest = request;
        content.replaceChildren();
        status.textContent = '正在读取已同步的用户资料…';
        dialog.showModal();
        const isCurrent = () => dialog.open && activeRequest === request;
        try {
            const read = window.readPackingCustomerView;
            if (!read) throw Error('请先重新连接 Google 账号。');
            const record = await read(String(trade.id), trade.packingPhoto, trade.status);
            if (!isCurrent()) return;
            const append = (tag, value, parent = content) => {
                const element = document.createElement(tag);
                element.textContent = value;
                parent.append(element);
                return element;
            };
            append('h3', 'My Exchange · 我的互换');
            append('p', [record.name, record.status, record.date].filter(Boolean).join(' · '));
            if (record.contact) append('p', record.contact);
            if (record.ig) append('p', 'IG：' + record.ig);
            for (const [label, items] of [['给你的物料', record.give], ['你给我的物料', record.receive]]) {
                append('h4', label);
                const list = append('ul', '');
                for (const item of items || []) append('li', item.name + ' × ' + item.qty, list);
            }
            append('h4', '打包照片');
            const image = append('img', '');
            image.className = 'staff-packing-preview';
            image.alt = '已同步给此用户的打包照片';
            image.src = record.packingPhoto;
            status.textContent = '';
        } catch (error) {
            if (isCurrent()) status.textContent = error.message || '暂时无法读取用户资料，请重试。';
        }
    };
}

let tradePhotoCompareRequest = 0;
function resetTradePhotoCompare(trade) {
    tradePhotoCompareRequest++;
    $('tradePhotoCompare').hidden = !trade;
    $('tradePhotoCompareLoad').disabled = false;
    $('tradePhotoCompareContent').replaceChildren();
    $('tradePhotoCompareStatus').textContent = '';
    $('tradeOwnerPhotoInput').value = '';
    $('tradeOwnerPhotoStatus').textContent = '';
    renderTradeOwnerPhoto(trade);
}
function renderTradeOwnerPhoto(trade) {
    const image = $('tradeOwnerPhotoPreview');
    const photo = /^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(trade?.ownerReceivedPhoto || '') ? trade.ownerReceivedPhoto : '';
    if (photo) image.src = photo;
    else image.removeAttribute('src');
    image.hidden = !photo;
    $('tradeOwnerPhotoDelete').hidden = !photo;
    $('tradeOwnerPhotoSave').textContent = photo ? '替换补传照片' : '保存补传照片';
}
$('tradePhotoCompareLoad').onclick = async () => {
    const trade = db.trades.find(row => String(row.id) === $('tradeId').value);
    if (!trade) return;
    const request = ++tradePhotoCompareRequest;
    const status = $('tradePhotoCompareStatus');
    const content = $('tradePhotoCompareContent');
    const button = $('tradePhotoCompareLoad');
    content.replaceChildren();
    status.textContent = '正在读取网站上传照片…';
    button.disabled = true;
    try {
        if (!window.readTradeIntakePhotos) throw Error('请先连接 Owner 的 Google 账号。');
        const submissions = await window.readTradeIntakePhotos(String(trade.id));
        if (request !== tradePhotoCompareRequest) return;
        const add = (tag, value) => {
            const node = document.createElement(tag);
            node.textContent = value;
            content.append(node);
            return node;
        };
        add('strong', 'STUDIO 记录 · 收到');
        add('p', receiveItems(trade).map(item => item.name + ' × ' + item.qty).join('、') || '未填写');
        status.textContent = submissions.length ? '' : '没有找到和这笔互换关联的上传照片。';
        submissions.forEach(submission => {
            add('strong', '对方上传 · ' + submission.date);
            if (submission.items) add('p', submission.items);
            const image = add('img', '');
            image.src = submission.photo;
            image.alt = '对方上传的物料照片';
            image.className = 'staff-packing-preview';
            image.loading = 'lazy';
            const remove = add('button', '删除这张上传照片');
            remove.type = 'button';
            remove.className = 'btn danger';
            remove.onclick = async () => {
                remove.disabled = true;
                try {
                    await window.deleteTradeIntakePhoto(String(trade.id), submission.photo);
                    if (request === tradePhotoCompareRequest) await button.onclick();
                } catch (error) {
                    if (request === tradePhotoCompareRequest) status.textContent = error.code === 'permission-denied'
                        ? '云端权限不允许删除该上传照片。'
                        : error.message || '无法删除照片，请重试。';
                } finally {
                    remove.disabled = false;
                }
            };
        });
    } catch (error) {
        if (request === tradePhotoCompareRequest) status.textContent = error.message || '照片读取失败，请重试。';
    } finally {
        if (request === tradePhotoCompareRequest) button.disabled = false;
    }
};

$('tradeOwnerPhotoSave').onclick = async () => {
    const tradeId = $('tradeId').value;
    const trade = db.trades.find(row => String(row.id) === tradeId);
    const input = $('tradeOwnerPhotoInput');
    const file = input.files?.[0];
    const status = $('tradeOwnerPhotoStatus');
    if (!trade || !file) {
        status.textContent = '请先选择一张实收照片。';
        return;
    }
    const button = $('tradeOwnerPhotoSave');
    const sameRecord = () => $('tradeId').value === tradeId;
    const remove = $('tradeOwnerPhotoDelete');
    button.disabled = remove.disabled = true;
    status.textContent = '正在处理并保存照片…';
    try {
        if (!window.saveTradeOwnerPhoto) throw Error('请先连接 Owner 的 Google 账号。');
        const { packingPhotoMaxBytes, preparePackingPhotos } = await import('./packing-photo.js?v=1');
        if (file.size > packingPhotoMaxBytes) throw Error('每张照片最多 300 MB。');
        const { photo } = await preparePackingPhotos({ files: [file], previousCount: 0 });
        await window.saveTradeOwnerPhoto(tradeId, photo, trade.ownerReceivedPhoto || '');
        if (sameRecord()) {
            input.value = '';
            renderTradeOwnerPhoto(db.trades.find(row => String(row.id) === tradeId));
            status.textContent = '已保存到 STUDIO · Owner 补传。';
        }
    } catch (error) {
        if (sameRecord()) status.textContent = error.message || '照片保存失败，请重试。';
    } finally {
        button.disabled = remove.disabled = false;
    }
};

$('tradeOwnerPhotoDelete').onclick = async () => {
    const tradeId = $('tradeId').value;
    const trade = db.trades.find(row => String(row.id) === tradeId);
    if (!trade?.ownerReceivedPhoto) return;
    const status = $('tradeOwnerPhotoStatus');
    const remove = $('tradeOwnerPhotoDelete');
    const save = $('tradeOwnerPhotoSave');
    remove.disabled = save.disabled = true;
    status.textContent = '正在删除补传照片…';
    try {
        if (!window.saveTradeOwnerPhoto) throw Error('请先连接 Owner 的 Google 账号。');
        await window.saveTradeOwnerPhoto(tradeId, null, trade.ownerReceivedPhoto);
        if ($('tradeId').value === tradeId) {
            renderTradeOwnerPhoto(db.trades.find(row => String(row.id) === tradeId));
            status.textContent = '已删除补传照片。';
        }
    } catch (error) {
        if ($('tradeId').value === tradeId) status.textContent = error.message || '无法删除照片，请重试。';
    } finally {
        remove.disabled = save.disabled = false;
    }
};

var selectedOrderPackingId;
const orderPackingChecks = new Map();
const busyPackingOrders = new Set();

function orderPackingKey(order) {
    const items = [...packingExpected(saleItems(order))].sort(([left], [right]) => String(left).localeCompare(String(right)));
    return JSON.stringify([order.id, order.party, order.method, order.address, items]);
}

function currentPackingOrder() {
    return packableSalesOrders().find(order => String(order.id) === selectedOrderPackingId);
}

function packableSalesOrders() {
    return folderOrders().filter(order => order.type === 'sale' && order.status !== '已取消')
        .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
}

function openOrderPacking(id) {
    selectedOrderPackingId = String(id);
    $('orderPackingStatus').textContent = '';
    renderOrderPacking();
    $('orderPackingPanel').scrollIntoView({ block: 'start' });
}

function renderOrderPacking() {
    const select = $('orderPackingSelect');
    const orders = packableSalesOrders();
    const order = currentPackingOrder();
    select.replaceChildren(new Option(orders.length ? '请选择订单' : '暂无可打包的销售订单', ''), ...orders.map(row =>
        new Option([row.party || '未填写客人', row.date ? formatDate(row.date) : '', row.method, row.orderPackingPhoto ? '已打包' : '待打包'].filter(Boolean).join(' · '), String(row.id))));
    select.disabled = !orders.length;
    select.value = order ? String(order.id) : '';
    $('orderPackingPanel').hidden = !order;
    if (!order) return;
    const items = [...packingExpected(saleItems(order))];
    const key = orderPackingKey(order);
    const picked = orderPackingChecks.get(key) || new Set(order.orderPackingPhoto ? items.map(([id]) => id) : []);
    const busy = busyPackingOrders.has(order.id);
    $('orderPackingRecipient').textContent = [order.party, order.method].filter(Boolean).join(' · ');
    const updateProgress = () => {
        const total = items.reduce((count, [, qty]) => count + qty, 0);
        const checked = items.reduce((count, [id, qty]) => count + (picked.has(id) ? qty : 0), 0);
        $('orderPickingProgress').textContent = '已拣 ' + checked + ' / ' + total + ' 件' +
            (order.orderPackingPhoto ? ' · 已打包' : '');
        const blocked = busy || !items.length || checked !== total;
        $('orderPackingUpload').disabled = blocked;
        $('orderPackingCamera').disabled = blocked || (order.orderPackingPhotoCount || 0) >= 3;
    };
    $('orderPickingItems').replaceChildren(...items.map(([id, qty]) => {
        const row = document.createElement('li');
        const label = document.createElement('label');
        const checkbox = document.createElement('input');
        checkbox.type = 'checkbox';
        checkbox.checked = picked.has(id);
        checkbox.disabled = busy;
        checkbox.onchange = () => {
            if (checkbox.checked) picked.add(id);
            else picked.delete(id);
            orderPackingChecks.set(key, picked);
            updateProgress();
        };
        const name = document.createElement('span');
        const stock = db.stocks.find(item => item.id === id);
        const photo = packingStockPhoto(stock);
        if (photo) name.append(packingThumbnail(photo));
        name.append(stock?.name || '已删除物料');
        const quantity = document.createElement('b');
        quantity.textContent = '× ' + qty;
        label.append(checkbox, name, quantity);
        row.append(label);
        return row;
    }));
    updateProgress();
    const preview = $('orderPackingPreview');
    const photo = packingStockPhoto({photo: order.orderPackingPhoto});
    if (photo) preview.src = photo;
    else preview.removeAttribute('src');
    preview.hidden = !photo;
    $('orderPackingUpload').textContent = photo ? '替换照片（1–3 张）' : '上传照片（1–3 张）';
    $('orderPickingPdf').disabled = busy || !items.length;
    $('orderPickingMark').disabled = busy || !items.length;
    $('orderPickingDownloadNote').hidden = !order.orderPickingDownloaded;
    $('orderPickingMark').textContent = order.orderPickingDownloaded ? '取消已下载标记' : '标记为已下载';
}

$('orderPackingSelect').onchange = () => openOrderPacking($('orderPackingSelect').value);

function markOrderPickingDownloaded(order, downloaded) {
    const index = db.orders.indexOf(order);
    if (index < 0) return;
    db.orders[index] = {...order, orderPickingDownloaded:downloaded};
    if (!persist()) {
        db.orders[index] = order;
        renderOrderPacking();
    }
}

$('orderPickingMark').onclick = () => {
    const order = currentPackingOrder();
    if (order) markOrderPickingDownloaded(order, !order.orderPickingDownloaded);
};

$('closeOrderPacking').onclick = () => {
    selectedOrderPackingId = undefined;
    renderOrderPacking();
};

$('orderPickingPdf').onclick = async () => {
    const order = currentPackingOrder();
    if (!order) return;
    const items = [...packingExpected(saleItems(order))].map(([id, qty]) => {
        const stock = db.stocks.find(item => item.id === id);
        return { name: stock?.name || '已删除物料', qty, photo: packingStockPhoto(stock) };
    });
    if (!items.length) return;
    const button = $('orderPickingPdf');
    button.disabled = true;
    try {
        const { downloadPickingPdf } = await import('./picking-pdf.js?v=1');
        await downloadPickingPdf(order.party || '销售订单', items);
        if (!order.orderPickingDownloaded) markOrderPickingDownloaded(order, true);
    } catch {
        alert('无法生成拣货单 PDF，请重试。');
    } finally {
        if (currentPackingOrder()) renderOrderPacking();
    }
};

for (const [buttonId, inputId] of [['orderPackingUpload', 'orderPackingFiles'], ['orderPackingCamera', 'orderPackingCapture']]) {
    const button = $(buttonId);
    const input = $(inputId);
    let target;
    button.onclick = () => {
        target = currentPackingOrder();
        if (target) input.click();
    };
    input.onchange = async () => {
        const files = [...input.files];
        input.value = '';
        const order = target;
        if (!order || !files.length || currentPackingOrder() !== order || busyPackingOrders.has(order.id)) return;
        const report = message => {
            if (selectedOrderPackingId === String(order.id)) $('orderPackingStatus').textContent = message;
        };
        const previousCount = inputId === 'orderPackingCapture' ? savedPackingPhotoCount({packingPhoto:order.orderPackingPhoto,packingPhotoCount:order.orderPackingPhotoCount}) : 0;
        if (previousCount + files.length > 3 || files.some(file => file.size > packingPhotoMaxBytes)) {
            report('最多 3 张照片，每张不超过 300 MB。');
            return;
        }
        busyPackingOrders.add(order.id);
        renderOrderPacking();
        report('正在处理并保存打包照片…');
        try {
            const { preparePackingPhotos } = await import('./packing-photo.js?v=1');
            const {photo, count} = await preparePackingPhotos({ files, previousCount, originalPhoto:order.orderPackingPhoto });
            const index = db.orders.indexOf(order);
            if (index < 0) throw Error('订单已更改，请重新打开打包清单。');
            db.orders[index] = {...order, orderPackingPhoto:photo, orderPackingPhotoCount:count};
            if (!persist()) {
                db.orders[index] = order;
                throw Error('照片保存失败，请重试。');
            }
            report('已打包 · ' + count + ' 张照片已保存到本机。');
        } catch (error) {
            report(error.message || '照片保存失败，请重试。');
        } finally {
            busyPackingOrders.delete(order.id);
            renderOrderPacking();
        }
    };
}
