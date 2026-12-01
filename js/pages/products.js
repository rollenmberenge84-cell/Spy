/** Product catalogue, barcodes, departments and printable shelf labels (admin). */
const ProductsPage = {
  state: { page: 1, search: '', active: '', category_id: '' },
  suppliers: [],
  categories: [],

  // Everything on these shelves is sold either by the bottle or by the box.
  UNITS: ['bottle', 'box'],

  async render(el) {
    const [sups, cats] = await Promise.all([API.get('/suppliers'), API.get('/categories')]);
    this.suppliers = sups.data;
    this.categories = cats.data;
    el.innerHTML = `
      <div class="page-head">
        <div><div class="page-title">Products & Barcodes</div>
        <div class="page-sub">Everything on the shelves — departments, barcodes, pack sizes and prices</div></div>
        <div class="head-actions">
          <button class="btn btn-secondary" id="cat-btn">🗂 Departments</button>
          <button class="btn btn-primary" id="add-btn">＋ Add Product</button>
        </div>
      </div>
      <div class="card">
        <div class="filters">
          <div class="form-group" style="flex:1; min-width:200px;"><label class="form-label">Search</label>
            <input class="form-control" id="p-search" placeholder="Name, barcode, SKU or brand…" value="${Fmt.esc(this.state.search)}"></div>
          <div class="form-group"><label class="form-label">Department</label>
            <select class="form-control" id="p-cat">
              <option value="">All departments</option>
              ${this.categories.map(c => `<option value="${c.id}" ${String(this.state.category_id) === String(c.id) ? 'selected' : ''}>${Fmt.esc(c.name)}</option>`).join('')}
            </select></div>
          <div class="form-group"><label class="form-label">Status</label>
            <select class="form-control" id="p-active">
              <option value="">All</option><option value="1" ${this.state.active === '1' ? 'selected' : ''}>Active</option>
              <option value="0" ${this.state.active === '0' ? 'selected' : ''}>Inactive</option>
            </select></div>
        </div>
        <div id="p-table"><div class="spinner"></div></div>
        <div class="pager" id="p-pager"></div>
      </div>`;
    document.getElementById('add-btn').onclick = () => this.form();
    document.getElementById('cat-btn').onclick = () => this.categoryManager();
    document.getElementById('p-search').addEventListener('input', debounce(() => {
      this.state.search = document.getElementById('p-search').value.trim(); this.state.page = 1; this.load();
    }));
    document.getElementById('p-cat').onchange = e => { this.state.category_id = e.target.value; this.state.page = 1; this.load(); };
    document.getElementById('p-active').onchange = e => { this.state.active = e.target.value; this.state.page = 1; this.load(); };
    this.load();
  },

  async load() {
    const s = this.state;
    const res = await API.get(`/products?page=${s.page}&limit=15&search=${encodeURIComponent(s.search)}&active=${s.active}&category_id=${s.category_id}`);
    this.rows = res.data;
    document.getElementById('p-table').innerHTML = Tbl.render([
      { h: 'Product', v: r => `${Fmt.item(r)}<div class="small muted">${Fmt.esc(r.brand || '')}</div>` },
      { h: 'Department', v: r => r.category_name ? `<span class="badge badge-gray">${Fmt.esc(r.category_name)}</span>` : '<span class="muted small">—</span>' },
      { h: 'Barcode', v: r => r.barcode ? `<span class="mono">${Fmt.esc(r.barcode)}</span>` : `<span class="muted small">SKU ${Fmt.esc(r.sku)}</span>` },
      { h: 'Buy', cls: 'num', v: r => Fmt.currency(r.buying_price) },
      { h: 'Sell', cls: 'num', v: r => `<b style="color:var(--gold);">${Fmt.currency(r.selling_price)}</b>` },
      { h: 'Margin', cls: 'num', v: r => r.selling_price > 0
          ? `<span class="small">${Fmt.num((1 - r.buying_price / r.selling_price) * 100, 0)}%</span>` : '—' },
      { h: 'Stock', cls: 'num', v: r => r.total_qty <= r.reorder_level ? `<b class="neg">${Fmt.num(r.total_qty)}</b>` : Fmt.num(r.total_qty) },
      { h: 'Status', v: r => r.is_active ? '<span class="badge badge-green">Active</span>' : '<span class="badge badge-gray">Inactive</span>' },
      { h: '', cls: 'nowrap', v: (r, i) => `
        <button class="btn btn-ghost btn-sm" title="Shelf label" onclick="ProductsPage.label(${r.id})">🏷</button>
        <button class="btn btn-ghost btn-sm" title="Edit" onclick="ProductsPage.form(${i})">✏️</button>` },
    ], res.data, { empty: 'No products yet — add your first item' });
    Tbl.pager(document.getElementById('p-pager'), res, p => { this.state.page = p; this.load(); });
  },

  form(idx) {
    const p = idx != null ? this.rows[idx] : null;
    Modal.open(p ? `Edit — ${p.name} ${Fmt.pack(p)}` : 'Add Product', `
      <form id="prod-form">
        <div class="form-row">
          <div class="form-group"><label class="form-label">Product name <span class="req">*</span></label>
            <input class="form-control" name="name" value="${Fmt.esc(p?.name || '')}" placeholder="e.g. Fresh Milk" required></div>
          <div class="form-group"><label class="form-label">Brand</label>
            <input class="form-control" name="brand" value="${Fmt.esc(p?.brand || '')}"></div>
        </div>
        <div class="form-row">
          <div class="form-group"><label class="form-label">Department</label>
            <select class="form-control" name="category_id"><option value="">— None —</option>
              ${this.categories.map(c => `<option value="${c.id}" ${String(p?.category_id) === String(c.id) ? 'selected' : ''}>${Fmt.esc(c.name)}</option>`).join('')}
            </select></div>
          <div class="form-group"><label class="form-label">Barcode <span class="muted">(EAN / UPC)</span></label>
            <input class="form-control" name="barcode" value="${Fmt.esc(p?.barcode || '')}" placeholder="Scan it here to capture" autocomplete="off">
            <div class="form-hint">Leave blank for own-label goods — they scan by their SKU label instead</div></div>
        </div>
        <div class="form-row-3">
          <div class="form-group"><label class="form-label">Sold as</label>
            <select class="form-control" name="unit">
              ${this.UNITS.map(u => `<option value="${u}" ${(p?.unit || 'bottle') === u ? 'selected' : ''}>${u}</option>`).join('')}
            </select></div>
          <div class="form-group"><label class="form-label">Pack size</label>
            <input class="form-control" name="pack_size" value="${Fmt.esc(p?.pack_size || '')}" placeholder="500 g · 1 L · 6 × 330 ml"></div>
          <div class="form-group"><label class="form-label">Reorder level</label>
            <input class="form-control" name="reorder_level" type="number" min="0" value="${p?.reorder_level ?? 10}"></div>
        </div>
        <div class="form-row-3">
          <div class="form-group"><label class="form-label">Cost price <span class="req">*</span></label>
            <input class="form-control" name="buying_price" type="number" min="0" step="any" value="${p?.buying_price ?? ''}" required></div>
          <div class="form-group"><label class="form-label">Shelf price <span class="req">*</span></label>
            <input class="form-control" name="selling_price" type="number" min="0" step="any" value="${p?.selling_price ?? ''}" required></div>
          <div class="form-group"><label class="form-label">Supplier</label>
            <select class="form-control" name="supplier_id"><option value="">— None —</option>
              ${this.suppliers.map(s => `<option value="${s.id}" ${p?.supplier_id === s.id ? 'selected' : ''}>${Fmt.esc(s.name)}</option>`).join('')}
            </select></div>
        </div>
        ${p ? `<div class="form-group"><label class="checkbox-row"><input type="checkbox" name="is_active" ${p.is_active ? 'checked' : ''}> Active (available at the till)</label></div>
               <div class="form-hint">SKU <span class="mono">${p.sku}</span> is permanent — shelf labels already printed stay valid.</div>`
            : `<div class="form-group"><label class="form-label">SKU <span class="muted">(optional — auto-generated if blank)</span></label>
               <input class="form-control" name="sku" placeholder="e.g. SUP-MILK-1L"></div>`}
      </form>`, {
      footHTML: `<button class="btn btn-secondary" onclick="Modal.close()">Cancel</button>
                 <button class="btn btn-primary" id="prod-save">${p ? 'Save Changes' : 'Create Product'}</button>`
    });
    document.getElementById('prod-save').onclick = async () => {
      const f = document.getElementById('prod-form');
      if (!f.reportValidity()) return;
      const fd = Object.fromEntries(new FormData(f).entries());
      const body = {
        name: fd.name, brand: fd.brand || null,
        category_id: fd.category_id ? +fd.category_id : null,
        unit: fd.unit || 'pc', pack_size: fd.pack_size || null,
        barcode: fd.barcode.trim() || null,
        buying_price: +fd.buying_price, selling_price: +fd.selling_price,
        supplier_id: fd.supplier_id ? +fd.supplier_id : null, reorder_level: +fd.reorder_level || 0,
        ...(p ? { is_active: f.querySelector('[name=is_active]').checked ? 1 : 0 } : (fd.sku ? { sku: fd.sku } : {}))
      };
      try {
        if (p) await API.put(`/products/${p.id}`, body);
        else await API.post('/products', body);
        Toast.success(p ? 'Product updated' : 'Product created');
        Modal.close(); this.load();
      } catch (e) { Toast.error('Save failed', e.message); }
    };
  },

  /**
   * Shelf/own-label: a QR of the SKU that the till camera and the lookup
   * endpoint both understand, plus the printed price and barcode number.
   */
  label(id) {
    const p = this.rows.find(r => r.id === id);
    const gen = qrcode(0, 'M');
    gen.addData(p.sku);
    gen.make();
    const src = gen.createDataURL(6, 8);
    const label = `
      <div class="qr-label" style="text-align:center;">
        <img src="${src}" alt="Item code" style="width:200px; height:200px; background:#fff; padding:10px; border-radius:10px;">
        <div style="font-weight:800; font-size:1.05rem; margin-top:10px; color:inherit;">${Fmt.esc(p.name)}</div>
        <div style="font-size:.9rem;">${Fmt.esc(Fmt.pack(p))}${p.brand ? ' · ' + Fmt.esc(p.brand) : ''}</div>
        <div style="font-weight:800; font-size:1.3rem; margin:6px 0;">${Fmt.currency(p.selling_price)}</div>
        <div class="mono" style="font-size:.85rem;">${Fmt.esc(p.barcode || p.sku)}</div>
      </div>`;
    Modal.open(`Shelf Label — ${p.sku}`, label, {
      footHTML: `<button class="btn btn-secondary" onclick="Modal.close()">Close</button>
                 <button class="btn btn-primary" onclick='printHTML(${JSON.stringify(label)})'>🖨 Print Label</button>`
    });
  },

  // ---------- Departments ----------
  async categoryManager() {
    const res = await API.get('/categories');
    this.categories = res.data;
    Modal.open('Departments', `
      ${Tbl.render([
        { h: 'Department', v: c => `<b>${Fmt.esc(c.name)}</b><div class="small muted">${Fmt.esc(c.description || '')}</div>` },
        { h: 'Order', cls: 'num', v: c => c.sort_order },
        { h: 'Products', cls: 'num', v: c => `${Fmt.num(c.active_product_count)} active${c.product_count > c.active_product_count ? ` <span class="muted">/ ${c.product_count}</span>` : ''}` },
        { h: 'Status', v: c => c.is_active ? '<span class="badge badge-green">Active</span>' : '<span class="badge badge-gray">Hidden</span>' },
        { h: '', cls: 'nowrap', v: c => `
          <button class="btn btn-ghost btn-sm" title="${c.is_active ? 'Hide from the till' : 'Show at the till'}"
                  onclick="ProductsPage.toggleCategory(${c.id}, ${c.is_active ? 0 : 1})">${c.is_active ? '🙈' : '👁'}</button>
          <button class="btn btn-ghost btn-sm" title="Delete" onclick="ProductsPage.deleteCategory(${c.id})">🗑</button>` },
      ], res.data, { empty: 'No departments yet' })}
      <form id="cat-form" class="filters" style="margin-top:14px;">
        <div class="form-group" style="flex:1; min-width:160px;"><label class="form-label">New department</label>
          <input class="form-control" id="cat-name" placeholder="e.g. Frozen Foods" required></div>
        <div class="form-group" style="max-width:110px;"><label class="form-label">Order</label>
          <input class="form-control" id="cat-order" type="number" min="0" value="${res.data.length + 1}"></div>
        <button class="btn btn-primary" type="submit">Add</button>
      </form>`, { wide: true, footHTML: '<button class="btn btn-secondary" onclick="Modal.close()">Close</button>' });
    document.getElementById('cat-form').onsubmit = async e => {
      e.preventDefault();
      try {
        await API.post('/categories', {
          name: document.getElementById('cat-name').value.trim(),
          sort_order: +document.getElementById('cat-order').value || 0
        });
        Toast.success('Department added');
        this.categoryManager();
      } catch (err) { Toast.error('Add failed', err.message); }
    };
  },

  async toggleCategory(id, active) {
    try {
      await API.put(`/categories/${id}`, { is_active: active });
      this.categoryManager();
    } catch (e) { Toast.error('Update failed', e.message); }
  },

  deleteCategory(id) {
    Modal.confirm('Delete department', 'Delete this department? Only empty departments can be removed.', async () => {
      try {
        await API.del(`/categories/${id}`);
        Toast.success('Department deleted');
        this.categoryManager();
      } catch (e) { Toast.error('Delete failed', e.message); this.categoryManager(); }
    }, true);
  }
};
