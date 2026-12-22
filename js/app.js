// Navigation, rendering, and stock/trade forms.



function statusPillClass(status) { return status === '已完成' ? 'status-complete' : status === '已取消' ? 'status-cancelled' : '' }
function statusFieldClass(status) { return status === '已完成' ? 'field-complete' : status === '已取消' ? 'field-cancelled' : '' }

function go(id) { document.querySelectorAll('.tab[data-tab]').forEach(button => { const active = button.dataset.tab === id; $(button.dataset.tab).classList.toggle('hidden', !active); button.classList.toggle('active', active) }); window.scrollTo(0, 0); render() }

function render() { renderFolderSelect(); let total = 0, done = 0, pending = 0; folderStocks().forEach(s => { const a = sums(s.id); total += stockTotal(s.id); done += a.done; pending += a.pending }); $('sTotal').textContent = total; $('sDone').textContent = done; $('sPending').textContent = pending; $('sAvailable').textContent = total - done - pending; renderStockList(); renderTradeList(); if ($('packing') && !$('packing').classList.contains('hidden')) renderPickingPage(); $('reportList').innerHTML = folderStocks().map(s => { const a = sums(s.id); return `<div class="panel"><strong>${esc(s.name)}</strong><div class="summary" style="margin-top:9px">库存总数：${stockTotal(s.id)}　｜　已交换：${a.done}<br>待完成：${a.pending}　｜　实际剩余：${stockTotal(s.id) - a.done}<br><b>可交换：${stockTotal(s.id) - a.done - a.pending}</b></div></div>` }).join('') || '<div class="empty">添加物料后自动生成库存报表</div>'; let received = new Map(); folderTrades().forEach(t => receiveItems(t).forEach(x => { if (x.name) received.set(x.name, (received.get(x.name) || 0) + num(x.qty)) })); const receivedSorted = [...received.entries()].sort((a,b) => b[1]-a[1] || a[0].localeCompare(b[0], 'zh-Hans')); const receivedSummary = $('receivedSummary'); if (receivedSummary) receivedSummary.textContent = '收到的物料 · '+receivedSorted.length+' 种 / '+receivedSorted.reduce((sum, entry) => sum+entry[1],0)+' 份'; $('receivedList').innerHTML = receivedSorted.map(([name, q]) => `<div class="item"><div class="main"><strong>${esc(name)}</strong></div><span class="pill" style="font-weight:700">${q} 份</span></div>`).join('') || '<p>尚无收到物料记录</p>'; renderOrders(); renderQuery(); renderMailingTrades(); renderPackingOrders() }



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
        pendingPackingPhotos = null;
        showPackingPhotoPreview();
    }
}

function openTrade(id = '', showPacking = false) { if (!folderStocks().length) return alert('请先在当前文件夹新增至少一种物料'); go('trades'); const t = db.trades.find(t => t.id === id); $('tradeForm').classList.remove('hidden'); $('tradeForm').dataset.packingMode = showPacking ? 'true' : 'false'; delete $('tradeForm').dataset.followUpOf; for (const field of ['tradePerson', 'tradeAccount', 'tradeIgLink', 'tradePhone', 'tradeWechat']) $(field).readOnly = false; $('tradeFormTitle').textContent = t ? '编辑交换' : '新增交换'; $('tradeId').value = id; resetTradeQuickFill(Boolean(t)); $('tradePerson').value = t?.person || ''; $('tradeAccount').value = t?.account || ''; $('tradeIgLink').value = t?.igLink || ''; $('tradePhone').value = t?.phone || ''; $('tradeWechat').value = t?.wechat || ''; $('tradeMethod').value = t ? (t.method || '邮寄') : '场地互换'; $('tradeStatus').value = t?.status || '已约定'; $('tradeChecked').checked = (t?.status === '已完成'); $('tradeDate').value = t?.date || new Date().toLocaleDateString('en-CA'); $('tradeNote').value = t?.note || ''; renderTradeRows('give', t ? giveItems(t) : [{ stockId: folderStocks()[0].id, qty: 1 }]); renderTradeRows('get', t ? receiveItems(t) : []); $('deleteTrade').classList.toggle('hidden', !t); renderPackingOrders(); if (showPacking || $('packingSop')) { openPackingSop(t); $('packingSop').classList.toggle('hidden', !showPacking) } const target = showPacking ? $('packingSop') : $('tradeForm'); if (showPacking) target.open = true; target.scrollIntoView({ behavior: 'smooth', block: 'start' }); if (showPacking) target.querySelector('summary').focus({ preventScroll: true }) }

function openTradeFollowUp(sourceId) {
    const source = folderTrades().find(trade => trade.id === sourceId && trade.status === '已完成');
    if (!source || !folderStocks().length) return;
    openTrade();
    const form = $('tradeForm');
    if (form.classList.contains('hidden') || $('tradeId').value) return;
    form.dataset.followUpOf = source.id;
    $('tradeFormTitle').textContent = '追加互换 · ' + source.person;
    resetTradeQuickFill(true);
    for (const [field, key] of Object.entries({
        tradePerson: 'person', tradeAccount: 'account', tradeIgLink: 'igLink', tradePhone: 'phone', tradeWechat: 'wechat'
    })) {
        $(field).value = source[key] || '';
        $(field).readOnly = true;
    }
    $('tradeDate').value = '';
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
    const followUp = (a.followUpOf === b.id && b.status === '已完成') || (b.followUpOf === a.id && a.status === '已完成');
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

function saveTrade() { if ([...$('giveRows').querySelectorAll('.rowMaterial')].some(select => !select.value)) return alert('请先为每一项送出物料选择库存，或移除该行。'); const id = $('tradeId').value, person = $('tradePerson').value.trim(), give = readTradeRows('give'), receive = readTradeRows('get'); if (!person || !give.length) return alert('请填写交换对象，并至少添加一项送出物料'); const obj = { id: id || uid(), folderId: db.trades.find(t => t.id === id)?.folderId || activeFolderId, person, account: $('tradeAccount').value.trim(), igLink: $('tradeIgLink').value.trim(), phone: $('tradePhone').value.trim(), wechat: $('tradeWechat').value.trim(), method: $('tradeMethod').value, giveItems: give, receiveItems: receive, status: $('tradeStatus').value, date: $('tradeDate').value, note: $('tradeNote').value }; const original = db.trades.find(t => t.id === id), idx = db.trades.findIndex(t => t.id === id); const sourceId = $('tradeForm').dataset.followUpOf; if (!original && sourceId) { const source = folderTrades().find(t => t.id === sourceId && t.status === '已完成'); if (!source || JSON.stringify(exchangeIdentity(source)) !== JSON.stringify(exchangeIdentity(obj))) return alert('原互换已变更，请重新打开「追加互换」。'); obj.followUpOf = source.id; } else if (original?.followUpOf) { obj.followUpOf = original.followUpOf; } if (!checkExchangeSave(obj,original,db.trades)) return; if (original?.receivedWebsiteSubmissionId) { obj.receivedWebsiteSubmissionId = original.receivedWebsiteSubmissionId; obj.receivedWebsiteAt = original.receivedWebsiteAt; if (original.receivedWebsiteSignature) obj.receivedWebsiteSignature = original.receivedWebsiteSignature; } if (idx < 0) db.trades.push(obj); else db.trades[idx] = {...original,...obj}; const over = give.some(x => { const stock = db.stocks.find(s => s.id === x.stockId), a = sums(x.stockId); return stock && a.done + a.pending > stockTotal(stock.id) }); if (over && !confirm('这会让「可交换数量」变成负数，仍然保存吗？')) { if (idx < 0) db.trades.pop(); else db.trades[idx] = original; return } if (persist()) { closeTrade(); if (original) returnEditedTrade(db.trades[idx]); if (!original) window.dispatchEvent(new CustomEvent('qimiao:trade-created', { detail: { id: obj.id, folderId: obj.folderId, person: obj.person, followUpOf: obj.followUpOf } })) } else { if (idx < 0) db.trades.pop(); else db.trades[idx] = original; } }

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
    renderStockTradeLookup();
    const sq = $('stockSearch').value.trim().toLowerCase(); $('stockList').innerHTML = folderStocks().filter(s => s.name.toLowerCase().includes(sq)).map(s => { const a = sums(s.id); return `<div class="item" data-stock-row="${esc(s.id)}"><div>${s.photo ? `<img class="thumb" src="${s.photo}" alt="">` : '<div class="thumb">🎁</div>'}</div><div class="main"><strong>${esc(s.name)}</strong><div class="muted">库存 ${stockTotal(s.id)} · 已交换 ${a.done} · 待完成 ${a.pending}</div><div class="chip">可交换 ${stockTotal(s.id) - a.done - a.pending}</div></div><button class="icon" onclick="openStock('${s.id}')" aria-label="编辑">✎</button><button class="icon" type="button" data-stock-handle aria-label="调整 ${esc(s.name)} 的顺序" title="拖动排序，或用上下方向键" style="touch-action:none;cursor:grab;min-width:44px;min-height:44px">☰</button></div>` }).join('') || '<div class="empty">还没有物料，点击「新增」开始 🌸</div>';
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
                <div class="muted">${esc(trade.date ? formatDate(trade.date) : '未填写日期')} · ${esc(trade.method || '未填写方式')} · ${esc(trade.status || '未填写状态')}</div>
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
    const visible = Boolean(trade) && $('tradeForm').dataset.packingMode === 'true';
    fieldset.classList.toggle('hidden', !visible);
    if (!visible) return;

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
    const tq = $('tradeSearch').value.trim().toLowerCase(); $('tradeList').innerHTML = orderedTrades().sort((a,b)=>Number(!!flags.get(b)?.pinned)-Number(!!flags.get(a)?.pinned)).filter(t => !methodFilter || (t.method || '邮寄') === methodFilter).filter(t => (t.person + ' ' + t.account + ' ' + (t.igLink || '') + ' ' + (t.phone || '') + ' ' + (t.method || '') + ' ' + (db.stocks.find(s => s.id === t.stockId)?.name || '')).toLowerCase().includes(tq)).map(t => `<div class="item ${statusFieldClass(t.status)}" ${flags.has(t)?'style="border:2px solid #dc243d;border-left-width:6px;padding:10px;border-radius:12px"':''}><div class="main">${exchangeWarning(flags.get(t))}<strong>${esc(t.person)} <span class="pill ${statusPillClass(t.status)}">${esc(t.status)}</span></strong>${t.pickingListDownloaded ? '<span class="chip">✓ 拣货单已下载</span>' : ''}<div class="muted">${esc(t.account || '未填写 IG')} · ${t.igLink && safeWebHref(t.igLink) ? `<a href="${esc(safeWebHref(t.igLink))}" target="_blank" rel="noopener noreferrer">IG 链接</a> · ` : ''}${t.phone ? `电话 <a href="${waHref(t.phone)}" target="_blank" rel="noopener">${esc(t.phone)}</a>` : '电话 未填写'} · 微信 ${esc(t.wechat || '未填写')} · ${esc(t.method || '邮寄')} · ${esc(formatDate(t.date))}</div><div class="qty">送出：${giveItems(t).map(x => `${esc(db.stocks.find(s => s.id === x.stockId)?.name || '已删除物料')} × ${num(x.qty)}`).join('、')}</div><div class="muted">收到：${receiveItems(t).map(x => `${esc(x.name)} × ${num(x.qty)}`).join('、') || '未填写'}</div></div>${t.status === '已完成' ? `<button class="btn alt" type="button" style="flex:none;white-space:nowrap" data-source-id="${esc(t.id)}" onclick="openTradeFollowUp(this.dataset.sourceId)">＋ 追加互换</button>` : ''}<button class="icon" onclick="openTrade('${t.id}')" aria-label="编辑">✎</button></div>`).join('') || `<div class="empty">${methodFilter || tq ? '没有符合筛选条件的交换记录' : '还没有交换记录 💌'}</div>`;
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

function showPackingPhotoPreview(file) {
    const preview = $('packingPhotoPreview');
    if (preview.src.startsWith('blob:')) URL.revokeObjectURL(preview.src);
    if (file) preview.src = URL.createObjectURL(file);
    else preview.removeAttribute('src');
    preview.hidden = !file;
}

const packingPhotoMaxBytes = 300_000_000;
const packingPhotoMaxDataLength = 32000;

async function compressPackingPhoto(file, url) {
    let bitmap;
    if (file.size > 20_000_000 && typeof createImageBitmap === 'function') {
        try {
            bitmap = await createImageBitmap(file, { resizeWidth: 960, resizeQuality: 'high' });
        } catch {
            // Use the browser's image decoder if resized bitmap decoding is unavailable.
        }
    }
    try {
        let image = bitmap;
        if (!image) {
            image = new Image();
            image.src = url;
            try {
                await image.decode();
            } catch {
                throw Error('这台设备无法读取该照片。请换用 JPG、PNG，或用相机重新拍摄。');
            }
        }
        const width = bitmap ? bitmap.width : image.naturalWidth;
        const height = bitmap ? bitmap.height : image.naturalHeight;
        if (!width || !height) throw Error('这张照片没有可读取的尺寸。');

        const canvas = document.createElement('canvas');
        const context = canvas.getContext('2d');
        if (!context) throw Error('设备暂时无法处理照片，请刷新后重试。');
        const maxJpegBytes = Math.floor((packingPhotoMaxDataLength - 'data:image/jpeg;base64,'.length) / 4) * 3;
        for (const size of [960, 720, 540, 400, 300, 220, 160, 112, 80]) {
            const scale = Math.min(1, size / Math.max(width, height));
            canvas.width = Math.max(1, Math.round(width * scale));
            canvas.height = Math.max(1, Math.round(height * scale));
            context.fillStyle = '#fff';
            context.fillRect(0, 0, canvas.width, canvas.height);
            context.drawImage(image, 0, 0, canvas.width, canvas.height);
            for (const quality of [0.82, 0.64, 0.48, 0.32]) {
                const jpeg = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', quality));
                if (!jpeg || jpeg.type !== 'image/jpeg' || jpeg.size > maxJpegBytes) continue;
                const photo = await new Promise((resolve, reject) => {
                    const reader = new FileReader();
                    reader.onload = () => resolve(reader.result);
                    reader.onerror = () => reject(Error('处理照片时读取失败，请重试。'));
                    reader.readAsDataURL(jpeg);
                });
                if (photo.length <= packingPhotoMaxDataLength) return photo;
            }
        }
        throw Error('设备未能生成可同步的照片，请重试，或换一张照片。');
    } finally {
        bitmap?.close();
    }
}

let pendingPackingPhotos = null;

function savedPackingPhotoCount(trade) {
    return trade?.packingPhoto ? ([2, 3].includes(trade.packingPhotoCount) ? trade.packingPhotoCount : 1) : 0;
}

async function preparePackingPhotos(batch) {
    const fresh = [];
    for (const file of batch.files) {
        const url = URL.createObjectURL(file);
        try { fresh.push(await compressPackingPhoto(file, url)); }
        finally { URL.revokeObjectURL(url); }
    }
    const count = batch.previousCount + fresh.length;
    if (count === 1) return { photo: fresh[0], count };

    const canvas = document.createElement('canvas');
    const cell = 420;
    canvas.width = cell * 2;
    canvas.height = count === 2 ? cell : cell * 2;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    const decode = async src => {
        const image = new Image();
        image.src = src;
        await image.decode();
        return image;
    };
    if (batch.previousCount) {
        const previous = await decode(batch.originalPhoto);
        if (batch.previousCount === 2) {
            ctx.drawImage(previous, 0, 0, cell * 2, cell);
        } else {
            drawTile(previous, 0);
        }
    }
    for (let i = 0; i < fresh.length; i++) {
        drawTile(await decode(fresh[i]), batch.previousCount + i);
    }
    function drawTile(image, index) {
        const ratio = (cell - 12) / Math.max(image.naturalWidth, image.naturalHeight);
        const w = image.naturalWidth * ratio;
        const h = image.naturalHeight * ratio;
        const x = index % 2 * cell + (cell - w) / 2;
        const y = Math.floor(index / 2) * cell + (cell - h) / 2;
        ctx.drawImage(image, x, y, w, h);
    }
    const photo = await compressPackingPhoto({ size: 0 }, canvas.toDataURL('image/jpeg', 0.92));
    return { photo, count };
}

async function uploadPackingPhoto() {
    const batch = pendingPackingPhotos;
    const tradeId = $('tradeId').value;
    const status = $('packingPhotoSelection');
    const button = $('packingPhotoSend');
    const verify = window.verifyPackingPhotoSync;
    if (button.disabled || !batch) return;
    if (!tradeId) { status.textContent = '请先保存交换记录，再选择打包照片。'; return; }
    if (!verify) { button.hidden = false; status.textContent = '请连接 STUDIO 的 Firebase 同步后重试。'; return; }
    const pickers = [$('packingPhotoUpload'), $('packingPhotoSnap'), $('packingPhotoReplace')];
    const current = () => $('tradeId').value === tradeId && pendingPackingPhotos === batch;
    button.hidden = button.disabled = true;
    for (const picker of pickers) picker.disabled = true;
    status.textContent = '正在确认这笔交换的登录资料…';
    try {
        await verify(tradeId);
        if (!current()) return;
        status.textContent = '正在压缩照片…';
        batch.prepared ??= await preparePackingPhotos(batch);
        if (!current()) return;
        const { photo, count } = batch.prepared;
        const trade = db.trades.find(record => record.id === tradeId);
        if (!trade || trade.status === '已取消' || (trade.packingPhoto !== batch.originalPhoto && trade.packingPhoto !== photo)) {
            throw Error('这笔交换或照片已变更，请重新打开。');
        }
        const previous = trade.packingPhoto;
        const previousCount = trade.packingPhotoCount;
        trade.packingPhoto = photo;
        trade.packingPhotoCount = count;
        if (!persist()) {
            if (previous === undefined) delete trade.packingPhoto;
            else trade.packingPhoto = previous;
            if (previousCount === undefined) delete trade.packingPhotoCount;
            else trade.packingPhotoCount = previousCount;
            throw Error('照片未保存，请检查本机储存空间。');
        }
        if (current()) {
            showPackingPhotoPreview();
            const preview = $('packingPhotoPreview');
            preview.src = photo;
            preview.hidden = false;
            $('packingPhotoReplace').hidden = false;
            status.textContent = '正在同步照片到 QIMIAO BIGBANG…';
        }
        await verify(tradeId, photo);
        const saved = db.trades.find(record => record.id === tradeId);
        if (!saved || saved.packingPhoto !== photo || saved.status === '已取消') throw Error('交换记录已变更，请重新打开。');
        if (!['已打包', '已邮寄', '已完成'].includes(saved.status)) {
            const previousStatus = saved.status;
            saved.status = '已打包';
            if (!persist()) {
                saved.status = previousStatus;
                throw Error('照片已同步，但状态未保存，请重试。');
            }
            if (current()) {
                $('tradeStatus').value = saved.status;
                syncTradeChecked();
            }
        }
        await verify(tradeId, photo, saved.status);
        if (current()) {
            status.textContent = count + ' 张照片已同步到 QIMIAO BIGBANG · ' + saved.status + '。';
            pendingPackingPhotos = null;
        }
    } catch (error) {
        if (current()) {
            button.hidden = false;
            status.textContent = error.message || '照片同步失败，请重试。';
        }
    } finally {
        button.disabled = false;
        for (const picker of pickers) picker.disabled = false;
    }
}

function openPackingSop(trade) {
    if (!$('packingSop')) {
        $('tradePackingOrders').insertAdjacentHTML('beforebegin', `<details class="fieldGroup" id="packingSop">
                    <summary>打包 SOP</summary>
                    <ol>
                        <li>确认互换对象，按送出清单摆齐物料。</li>
                        <li>打包好后拍照或选图，避免拍到地址和联系方式。</li>
                        <li>照片会自动同步到该用户的 QIMIAO BIGBANG 记录。</li>
                    </ol>
                    <h3>拣货清单 · Picking List</h3>
                    <p id="packingPickTotal"></p>
                    <ul id="packingPickList"></ul>
                    <h3>打包照片</h3>
                    <p class="note">每笔可放 1–3 张，每张最多 300 MB。多张照片会拼成一张同步。</p>
                    <div class="row" style="flex-wrap:wrap">
                        <button class="btn alt" type="button" id="packingPhotoUpload">上传照片</button>
                        <button class="btn alt" type="button" id="packingPhotoSnap">拍照</button>
                        <button class="btn alt" type="button" id="packingPhotoReplace" hidden>替换照片</button>
                    </div>
                    <input id="packingPhoto" type="file" accept="image/*" multiple hidden>
                    <input id="packingCameraPhoto" type="file" accept="image/*" capture="environment" hidden>
                    <p id="packingPhotoSelection" role="status"></p>
                    <button class="btn alt" type="button" id="packingPhotoSend" hidden>重试同步</button>
                    <img id="packingPhotoPreview" alt="当前交换记录的打包照片" style="max-width:100%;max-height:360px;margin:12px 0;object-fit:contain" hidden>
                </details>`);
    }
    const upload = $('packingPhoto');
    const camera = $('packingCameraPhoto');
    const selection = $('packingPhotoSelection');
    upload.value = camera.value = '';
    pendingPackingPhotos = null;
    showPackingPhotoPreview();
    const count = savedPackingPhotoCount(trade);
    selection.textContent = count ? '已保存 ' + count + ' / 3 张打包照片。' : '尚未选择照片。';
    if (count) {
        const preview = $('packingPhotoPreview');
        preview.src = trade.packingPhoto;
        preview.hidden = false;
    }
    const retry = $('packingPhotoSend');
    const replace = $('packingPhotoReplace');
    retry.hidden = true;
    retry.onclick = uploadPackingPhoto;
    replace.hidden = !count;
    let replacing = false;
    $('packingPhotoUpload').onclick = () => { replacing = false; upload.click(); };
    $('packingPhotoSnap').onclick = () => camera.click();
    replace.onclick = () => { replacing = true; upload.click(); };
    const handleSelection = (input, replaceExisting) => {
        const files = [...input.files];
        input.value = '';
        if (!files.length) return;
        pendingPackingPhotos = null;
        retry.hidden = true;
        const saved = db.trades.find(record => record.id === $('tradeId').value);
        if (!saved) { selection.textContent = '请先保存交换记录，再选择打包照片。'; return; }
        const previousCount = replaceExisting ? 0 : savedPackingPhotoCount(saved);
        if (previousCount + files.length > 3) {
            selection.textContent = '每笔最多 3 张照片。请选择较少照片，或点「替换照片」。';
            return;
        }
        if (files.some(file => file.size > packingPhotoMaxBytes)) {
            selection.textContent = '单张照片最多 300 MB，请选择较小的照片。';
            return;
        }
        pendingPackingPhotos = { files, previousCount, originalPhoto: saved.packingPhoto };
        if (files.length === 1 && files[0].size <= 20_000_000 && !previousCount) showPackingPhotoPreview(files[0]);
        void uploadPackingPhoto();
    };
    upload.onchange = () => handleSelection(upload, replacing);
    camera.onchange = () => handleSelection(camera, false);
    $('packingSop').open = false;
    renderPackingSopItems();
}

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

function renderPackingSopItems() {
    if (!$('packingPickList')) return;
    const expectedItems = packingExpected(readTradeRows('give'));
    const list = [...expectedItems].map(([stockId, qty]) => {
        const row = document.createElement('li');
        const stock = db.stocks.find(item => item.id === stockId);
        const photo = packingStockPhoto(stock);
        if (photo) {
            const thumbnail = packingThumbnail(photo);
            thumbnail.style.verticalAlign = 'middle';
            thumbnail.style.marginInlineEnd = '8px';
            row.append(thumbnail);
        }
        row.append((stock?.name || '已删除物料') + ' × ' + qty);
        return row;
    });
    $('packingPickList').replaceChildren(...list);
    const total = [...expectedItems.values()].reduce((sum, qty) => sum + qty, 0);
    $('packingPickTotal').textContent = total ? list.length + ' 款 · 共 ' + total + ' 件' : '添加送出物料后自动生成。';
}

$('giveRows').addEventListener('input', () => renderPackingSopItems());
$('giveRows').addEventListener('change', () => renderPackingSopItems());
new MutationObserver(() => renderPackingSopItems()).observe($('giveRows'), {
    childList: true
});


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
    });
    select.replaceChildren(new Option(trades.length ? '请选择交换记录' : '没有符合的交换记录', ''), ...trades.map(trade =>
        new Option([trade.person, formatDate(trade.date), trade.status, trade.pickingListDownloaded && '✓ 拣货单已下载'].filter(Boolean).join(' · '), trade.id)
    ));
    select.value = trades.some(trade => trade.id === current) ? current : trades[0]?.id || '';
    select.onchange = showPickingTrade;
    if (search) search.oninput = renderPickingPage;
    for (const filter of [date, method, status]) {
        if (filter) filter.onchange = renderPickingPage;
    }
    if (result) result.textContent = '符合条件：' + trades.length + ' 笔';
    if (clear) clear.onclick = () => {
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
        const stock = db.stocks.find(item => item.id === id);
        const photo = packingStockPhoto(stock);
        if (photo) {
            name.style.cssText = 'display:flex;align-items:center;gap:8px;padding-block:4px';
            name.append(packingThumbnail(photo));
        }
        const nameText = document.createElement('span');
        nameText.textContent = stock?.name || '已删除物料';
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
    const download = $('pickingPagePdf');
    if (download) {
        download.disabled = !items.length;
        const exportPdf = async () => {
            download.disabled = true;
            try {
                await downloadPickingPdf(trade.person, items.map(([id, qty]) => {
                    const stock = db.stocks.find(item => item.id === id);
                    return { name: stock?.name || '已删除物料', qty, photo: packingStockPhoto(stock) };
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
    const check = $('pickingPageCheck');
    check.disabled = !items.length;
    check.onclick = () => { if (items.length) openTrade(trade.id, true); };
}


async function downloadPickingPdf(name, items) {
    const pictures = await Promise.all(items.map(async item => {
        if (!item.photo) return null;
        const picture = new Image();
        picture.src = item.photo;
        try {
            await picture.decode();
            return picture;
        } catch {
            return null;
        }
    }));
    const width = 105 * 72 / 25.4;
    const height = 148 * 72 / 25.4;
    const canvas = document.createElement('canvas');
    const scale = 3;
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    const ctx = canvas.getContext('2d');
    ctx.scale(scale, scale);
    ctx.textBaseline = 'top';
    const font = 'system-ui, "PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif';
    const margin = 19;
    const right = width - margin;
    const pages = [];
    let y;

    const line = (at, shade = '#c5c5c5') => {
        ctx.strokeStyle = shade;
        ctx.lineWidth = 0.65;
        ctx.beginPath();
        ctx.moveTo(margin, at);
        ctx.lineTo(right, at);
        ctx.stroke();
    };
    const wrap = (value, maxWidth) => {
        const lines = [''];
        for (const char of String(value ?? '').replace(/\s+/g, ' ')) {
            const last = lines.length - 1;
            if (lines[last] && ctx.measureText(lines[last] + char).width > maxWidth) lines.push(char.trimStart());
            else lines[last] += char;
        }
        return lines;
    };
    const page = () => {
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, canvas.width / scale, canvas.height / scale);
        ctx.fillStyle = '#111';
        ctx.font = 'bold 10px ' + font;
        ctx.fillText('QIMIAO STUDIO', margin, 20);
        ctx.font = 'bold 16px ' + font;
        ctx.fillText('拣货单  /  Pick List', margin, 37);
        ctx.font = '12px ' + font;
        const nameLines = wrap('互换名字：' + (name || '未填写'), right - margin);
        if (nameLines.length > 3) nameLines.splice(2, nameLines.length - 2, nameLines[2] + '…');
        nameLines.forEach((entry, i) => ctx.fillText(entry, margin, 63 + i * 15, right - margin));
        y = 67 + nameLines.length * 15;
        line(y, '#222');
        y += 8;
        ctx.font = 'bold 10px ' + font;
        ctx.fillText('物料 / Item', margin + 23, y);
        ctx.textAlign = 'right';
        ctx.fillText('数量 / Qty', right, y);
        ctx.textAlign = 'left';
        y += 17;
    };
    const finish = () => {
        ctx.font = '9px ' + font;
        ctx.textAlign = 'right';
        ctx.fillText(String(pages.length + 1), right, height - 24);
        ctx.textAlign = 'left';
        const jpeg = atob(canvas.toDataURL('image/jpeg', 0.95).split(',')[1]);
        pages.push(Uint8Array.from(jpeg, char => char.charCodeAt(0)));
    };

    page();
    for (const [index, item] of items.entries()) {
        const picture = pictures[index];
        const textX = margin + (picture ? 61 : 23);
        const rowMinimum = picture ? 42 : 28;
        ctx.font = '12px ' + font;
        const lines = wrap(item.name, right - textX - 45);
        for (let offset = 0; offset < lines.length;) {
            if (y + rowMinimum > height - 40) {
                finish();
                page();
                ctx.font = '12px ' + font;
            }
            const length = Math.min(lines.length - offset, Math.floor((height - 44 - y) / 15));
            if (!offset) {
                ctx.strokeStyle = '#222';
                ctx.lineWidth = 0.85;
                ctx.strokeRect(margin + 2, y + 2, 11, 11);
                if (picture) {
                    const ratio = 32 / Math.max(picture.naturalWidth, picture.naturalHeight);
                    const drawWidth = picture.naturalWidth * ratio;
                    const drawHeight = picture.naturalHeight * ratio;
                    ctx.drawImage(picture, margin + 23 + (32 - drawWidth) / 2, y + (32 - drawHeight) / 2, drawWidth, drawHeight);
                }
                ctx.textAlign = 'right';
                ctx.fillText(String(item.qty), right, y + 1, 37);
                ctx.textAlign = 'left';
            }
            for (let i = 0; i < length; i++) {
                ctx.fillText(lines[offset + i], textX, y + 1 + i * 15);
            }
            offset += length;
            y += Math.max(rowMinimum, length * 15 + 9);
            line(y - 5);
        }
    }
    finish();

    const pdf = makePickingPdf(pages, width, height, canvas.width, canvas.height);
    const href = URL.createObjectURL(pdf);
    const link = document.createElement('a');
    const safeName = String(name || 'exchange').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').slice(0, 80);
    link.href = href;
    link.download = 'Pick List A6 - ' + safeName + '.pdf';
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(href), 30000);
}

// Each rendered page is embedded as a JPEG so printed Chinese labels use the device's fonts.
function makePickingPdf(images, width, height, pixelWidth, pixelHeight) {
    const encoder = new TextEncoder();
    const parts = [];
    const offsets = [0];
    let position = 0;
    const append = (value) => {
        const bytes = typeof value === 'string' ? encoder.encode(value) : value;
        parts.push(bytes);
        position += bytes.length;
    };
    const object = (id, ...values) => {
        offsets[id] = position;
        append(id + ' 0 obj\n');
        values.forEach(append);
        append('\nendobj\n');
    };
    const w = width.toFixed(4);
    const h = height.toFixed(4);
    append('%PDF-1.4\n');
    object(1, '<< /Type /Catalog /Pages 2 0 R >>');
    object(2, '<< /Type /Pages /Count ' + images.length + ' /Kids [' +
        images.map((_, i) => (3 + i * 3) + ' 0 R').join(' ') + '] >>');
    for (const [i, jpeg] of images.entries()) {
        const id = 3 + i * 3;
        const draw = 'q ' + w + ' 0 0 ' + h + ' 0 0 cm /Photo Do Q\n';
        object(id, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + w + ' ' + h +
            '] /Resources << /XObject << /Photo ' + (id + 1) + ' 0 R >> >> /Contents ' + (id + 2) + ' 0 R >>');
        object(id + 1, '<< /Type /XObject /Subtype /Image /Width ' + pixelWidth +
            ' /Height ' + pixelHeight + ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' +
            jpeg.length + ' >>\nstream\n', jpeg, '\nendstream');
        object(id + 2, '<< /Length ' + draw.length + ' >>\nstream\n', draw, 'endstream');
    }
    const xref = position;
    append('xref\n0 ' + offsets.length + '\n0000000000 65535 f \n');
    for (const offset of offsets.slice(1)) append(String(offset).padStart(10, '0') + ' 00000 n \n');
    append('trailer\n<< /Size ' + offsets.length + ' /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF\n');
    return new Blob(parts, { type: 'application/pdf' });
}
