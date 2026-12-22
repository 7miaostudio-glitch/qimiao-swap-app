// Public projection: deliberately excludes photos, notes, people, orders and contact details.
export const EVENT = 'bigbang-kl';
export function publicCatalogue(data) {
 const folder = data.folders.find(f=>f.id==='big-bang') || data.folders.find(f=>f.name.trim().toLowerCase()==='big bang');
 if (!folder) throw new Error('Big Bang folder not found');
 const n=x=>Math.max(0,Math.floor(Number(x)||0));
 const give=t=>Array.isArray(t.giveItems)?t.giveItems:t.stockId?[{stockId:t.stockId,qty:t.qty}]:[];
 const sale=o=>Array.isArray(o.items)?o.items:o.stockId?[{stockId:o.stockId,qty:o.qty}]:[];
 return data.stocks.filter(s=>s.folderId===folder.id).map(s=>{
  const total=n(s.qty)+(data.orders||[]).reduce((a,o)=>a+(o.type==='sale'?(o.status==='已取消'?0:-sale(o).filter(i=>i.stockId===s.id).reduce((b,i)=>b+n(i.qty),0)):(o.stockId===s.id?n(o.qty):0)),0);
  const reserved=data.trades.filter(t=>['已完成','已约定','已确认','已打包','已邮寄'].includes(t.status)).reduce((a,t)=>a+give(t).filter(i=>i.stockId===s.id).reduce((b,i)=>b+n(i.qty),0),0);
  return {id:String(s.id),name:String(s.name),available:Math.max(0,total-reserved)};
 });
}
