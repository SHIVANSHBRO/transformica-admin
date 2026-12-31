import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../supabase';
import { Supplement } from '../types';
import { Upload } from '../components/Upload';
import { useDirectory } from '../lib/directory';
import { dayTime, inr, whatsapp } from '../lib/format';
import { useQueue } from '../lib/queue';
import { href } from '../lib/router';
import { Empty, Loading, Modal, PageHead, Tabs, useConfirm, useToast } from '../ui/kit';

type Order = { id: string; user_id: string; items: { name?: string; qty?: number; price_inr?: number }[] | null; total_inr: number; status: string; created_at: string };
const STATUS = [['placed', 'New', 'warn'], ['confirmed', 'Confirmed', 'blue'], ['shipped', 'Sent', 'blue'], ['delivered', 'Delivered', 'ok'], ['cancelled', 'Cancelled', 'dim']] as const;
const CATEGORIES = ['Protein', 'Performance', 'Wellness', 'Recovery'];

export function Store() {
  const dir = useDirectory();
  const queue = useQueue();
  const toast = useToast();
  const [tab, setTab] = useState<'orders' | 'products'>('orders');
  const [orders, setOrders] = useState<Order[] | null>(null);
  const [items, setItems] = useState<Supplement[] | null>(null);
  const [on, setOn] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<Supplement | 'new' | null>(null);

  const load = useCallback(async () => {
    const [o, i, s] = await Promise.all([
      supabase.from('supplement_orders').select('*').order('created_at', { ascending: false }).limit(500),
      supabase.from('supplements').select('*').order('category').order('name'),
      supabase.from('app_settings').select('value').eq('key', 'feature_supplements').maybeSingle(),
    ]);
    setError((o.error ?? i.error)?.message ?? null);
    setOrders((o.data as Order[]) ?? []);
    setItems((i.data as Supplement[]) ?? []);
    setOn(s.data?.value === true);
  }, []);
  useEffect(() => void load(), [load]);

  async function setStatus(o: Order, status: string) {
    const { error: e } = await supabase.from('supplement_orders').update({ status }).eq('id', o.id);
    if (e) return toast(e.message, 'error');
    setOrders((all) => all?.map((x) => (x.id === o.id ? { ...x, status } : x)) ?? null);
    toast('Order updated');
    void queue.reload();
  }
  async function stock(s: Supplement) {
    const { error: e } = await supabase.from('supplements').update({ in_stock: !s.in_stock }).eq('id', s.id);
    if (e) return toast(e.message, 'error');
    void load();
  }

  return (
    <>
      <PageHead title="Store" sub="Supplements members can order"><button className="btn" onClick={() => setOpen('new')}>Add product</button></PageHead>
      {on === false && <div className="note-box">The store is switched off, so members don't see it. <a href={href('settings')}>Switch it on in Settings</a></div>}
      {error && <div className="error-box" style={{ marginBottom: 16 }}>The store didn't load: {error}</div>}
      <Tabs value={tab} onChange={setTab} items={[{ key: 'orders', label: 'Orders', count: orders?.length }, { key: 'products', label: 'Products', count: items?.length }]} />
      <section className="card">
        {tab === 'orders' ? (
          !orders ? <Loading /> : orders.length === 0 ? <Empty icon="box" title="No orders yet" /> : (
            <div className="table-scroll"><table>
              <thead><tr><th>Member</th><th>Order</th><th className="r">Total</th><th>When</th><th>State</th><th /></tr></thead>
              <tbody>{orders.map((o) => {
                const wa = whatsapp(dir.byId.get(o.user_id)?.phone);
                return (
                  <tr key={o.id}>
                    <td><a className="linklike" style={{ textDecoration: 'none' }} href={href('members', o.user_id)}>{dir.nameOf(o.user_id)}</a><div className="muted">{dir.byId.get(o.user_id)?.phone}</div></td>
                    <td>{(o.items ?? []).map((i, k) => <div key={k}>{i.qty && i.qty > 1 ? `${i.qty} × ` : ''}{i.name ?? 'Product'}</div>)}</td>
                    <td className="r num">{inr(o.total_inr)}</td><td className="muted">{dayTime(o.created_at)}</td>
                    <td><select className="inline" aria-label="Order state" value={o.status} onChange={(e) => setStatus(o, e.target.value)}>{STATUS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}{!STATUS.some(([k]) => k === o.status) && <option value={o.status}>{o.status}</option>}</select></td>
                    <td className="r">{wa && <a className="btn ghost small" href={wa} target="_blank" rel="noreferrer">WhatsApp</a>}</td>
                  </tr>
                );
              })}</tbody>
            </table></div>
          )
        ) : !items ? <Loading /> : items.length === 0 ? <Empty icon="store" title="No products yet" /> : (
          <div className="table-scroll"><table>
            <thead><tr><th>Product</th><th>Category</th><th className="r">Price</th><th>Stock</th><th /></tr></thead>
            <tbody>{items.map((s) => (
              <tr key={s.id}>
                <td><div className="person">{s.image_url ? <img src={s.image_url} alt="" style={{ width: 40, height: 40, objectFit: 'cover', borderRadius: 8 }} /> : <span style={{ width: 40, height: 40, borderRadius: 8, background: 'var(--track)' }} />}<div><strong>{s.name}</strong><div className="muted">{[s.brand, s.origin, s.rating != null ? `${s.rating} out of 5` : null].filter(Boolean).join(', ')}</div></div></div></td>
                <td className="muted">{s.category}</td><td className="r num">{inr(s.price_inr)}</td><td><span className={`badge ${s.in_stock ? 'ok' : 'warn'}`}>{s.in_stock ? 'In stock' : 'Out of stock'}</span></td>
                <td><div className="row-actions"><button className="btn ghost small" onClick={() => stock(s)}>{s.in_stock ? 'Mark out of stock' : 'Mark in stock'}</button><button className="btn ghost small" onClick={() => setOpen(s)}>Edit</button></div></td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </section>
      {open && <ProductEditor item={open === 'new' ? null : open} onClose={() => setOpen(null)} onSaved={() => (setOpen(null), void load())} />}
    </>
  );
}

function ProductEditor({ item, onClose, onSaved }: { item: Supplement | null; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const confirm = useConfirm();
  const [f, setF] = useState({ name: item?.name ?? '', brand: item?.brand ?? '', origin: item?.origin ?? '', category: item?.category ?? '', price: item ? String(item.price_inr) : '', rating: item?.rating != null ? String(item.rating) : '', description: item?.description ?? '', image: item?.image_url ?? '' });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => (setF({ ...f, [k]: e.target.value }), setError(null));

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const price = Number(f.price);
    const rating = f.rating.trim() === '' ? null : Number(f.rating);
    if (!f.name.trim() || !f.brand.trim() || !f.category.trim()) return setError('Fill in the name, the brand and the category');
    if (!Number.isFinite(price) || price <= 0) return setError('Enter the price in rupees');
    if (rating != null && !(rating >= 0 && rating <= 5)) return setError('A rating is from 0 to 5');
    setBusy(true);
    const row = { name: f.name.trim(), brand: f.brand.trim(), origin: f.origin.trim() || null, category: f.category.trim(), price_inr: Math.round(price), rating, description: f.description.trim() || null, image_url: f.image || null };
    const { error: e2 } = item ? await supabase.from('supplements').update(row).eq('id', item.id) : await supabase.from('supplements').insert(row);
    setBusy(false);
    if (e2) return setError(e2.message);
    toast(item ? 'Product saved' : 'Product added');
    onSaved();
  }
  async function remove() {
    if (!item || !(await confirm({ title: `Delete "${item.name}"?`, body: 'Orders already placed stay.', action: 'Delete product', danger: true }))) return;
    const { error: e } = await supabase.from('supplements').delete().eq('id', item.id);
    if (e) return setError(e.message);
    toast('Product deleted');
    onSaved();
  }

  return (
    <Modal title={item ? 'Edit product' : 'Add a product'} onClose={onClose}>
      <form onSubmit={save} className="stack" style={{ gap: 13 }}>
        <div className="row">
          {f.image && <img src={f.image} alt="" style={{ height: 72, borderRadius: 9, border: '1px solid var(--hairline)' }} />}
          <Upload folder="supplements" accept="image/*" label={f.image ? 'Change picture' : 'Upload picture'} onUploaded={(image) => setF((x) => ({ ...x, image }))} />
          {f.image && <button type="button" className="btn ghost small" onClick={() => setF({ ...f, image: '' })}>Remove</button>}
        </div>
        <label className="field">Name<input value={f.name} onChange={set('name')} /></label>
        <div className="row"><label className="field grow">Brand<input value={f.brand} onChange={set('brand')} /></label><label className="field grow">Made in (optional)<input value={f.origin} onChange={set('origin')} /></label></div>
        <div className="row">
          <label className="field grow">Category<input list="supp-categories" value={f.category} onChange={set('category')} /><datalist id="supp-categories">{CATEGORIES.map((c) => <option key={c} value={c} />)}</datalist></label>
          <label className="field grow">Price (₹)<input inputMode="numeric" value={f.price} onChange={set('price')} /></label>
          <label className="field grow">Rating (optional)<input inputMode="decimal" value={f.rating} onChange={set('rating')} placeholder="4.5" /></label>
        </div>
        <label className="field">Description (optional)<textarea rows={3} value={f.description} onChange={set('description')} /></label>
        {error && <div className="error-box" role="alert">{error}</div>}
        <div className="row">
          {item && <button type="button" className="btn danger" onClick={remove}>Delete</button>}
          <div className="spacer" /><button type="button" className="btn ghost" onClick={onClose}>Cancel</button><button className="btn" disabled={busy}>{busy ? 'Saving' : item ? 'Save product' : 'Add product'}</button>
        </div>
      </form>
    </Modal>
  );
}
