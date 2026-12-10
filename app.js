/* ============================================================
   GasGo — booking, tracking & supplier dashboard logic
   Zero dependencies. Data persists in localStorage.
   ============================================================ */
(() => {
  'use strict';

  const STORAGE_KEY = 'gasgo_db_v1';
  const YEAR = new Date().getFullYear();

  const PRODUCTS = [
    { key: 'lpg5', name: 'LPG 5 kg', desc: 'Compact domestic cylinder', price: 650, icon: '🛢️', tags: ['Home', 'Compact', 'Certified'], capacity: 40 },
    { key: 'lpg14', name: 'LPG 14.2 kg', desc: 'Standard domestic cylinder', price: 1150, icon: '🔥', tags: ['Most popular', 'Family size', 'Certified'], capacity: 60 },
    { key: 'lpg19', name: 'LPG 19 kg', desc: 'Commercial / large family', price: 1480, icon: '🏨', tags: ['Commercial', 'High capacity'], capacity: 35 },
    { key: 'oxygen', name: 'Oxygen cylinder', desc: 'Medical & industrial use', price: 850, icon: '💨', tags: ['Medical', 'Industrial'], capacity: 25 },
    { key: 'nitrogen', name: 'Nitrogen cylinder', desc: 'Industrial applications', price: 950, icon: '⚙️', tags: ['Industrial', 'Refill'], capacity: 20 },
    { key: 'co2', name: 'CO₂ cylinder', desc: 'Beverage & industrial use', price: 780, icon: '🥤', tags: ['Beverage', 'Industrial'], capacity: 20 }
  ];

  const FLOW_STATUSES = ['Pending', 'Confirmed', 'Packed', 'Out for delivery', 'Delivered'];
  const CANCELLABLE = ['Pending', 'Confirmed', 'Packed'];
  const PRIORITY_FEE = 49;

  let db;
  let supplierFilter = 'All';
  let trackedId = null;
  let toastTimer = null;
  let modalState = {};

  /* -------------------- utilities -------------------- */
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  function esc(value) {
    return String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  function money(n) { return '₹' + Number(n || 0).toLocaleString('en-IN'); }
  function pad(n) { return String(n).padStart(2, '0'); }
  function localIso(date) { return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`; }
  function addDays(n) { const d = new Date(); d.setDate(d.getDate() + n); return localIso(d); }
  function minsAgo(n) { return new Date(Date.now() - n * 60000).toISOString(); }
  function formatDate(str) {
    if (!str) return '—';
    const d = new Date(str + 'T00:00:00');
    return Number.isNaN(d.getTime()) ? '—' : new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short' }).format(d);
  }
  function formatSlot(value) {
    const map = { '08:00 – 11:00': '8:00 – 11:00 AM', '12:00 – 15:00': '12:00 – 3:00 PM', '16:00 – 19:00': '4:00 – 7:00 PM' };
    return map[value] || value;
  }
  function timeAgo(isoStr) {
    const diff = Math.max(0, Date.now() - new Date(isoStr).getTime());
    const m = Math.floor(diff / 60000);
    if (m < 1) return 'just now';
    if (m < 60) return `${m} min ago`;
    const h = Math.floor(m / 60);
    if (h < 24) return `${h} hr ago`;
    return `${Math.floor(h / 24)} d ago`;
  }
  function productOf(orderOrKey) {
    const key = typeof orderOrKey === 'string' ? orderOrKey : orderOrKey.productKey;
    return PRODUCTS.find(p => p.key === key) || PRODUCTS[0];
  }
  function initials(name) {
    return String(name || '?').trim().split(/\s+/).slice(0, 2).map(w => w[0].toUpperCase()).join('');
  }
  function badge(status) { return `<span class="badge ${status.toLowerCase().replace(/\s+/g, '-')}">${esc(status)}</span>`; }

  /* -------------------- seed data -------------------- */
  function seedDb() {
    const ids = {
      p1: `GG-${YEAR}-1001`, p2: `GG-${YEAR}-1002`, p3: `GG-${YEAR}-1003`,
      p4: `GG-${YEAR}-1004`, p5: `GG-${YEAR}-1005`, p6: `GG-${YEAR}-1006`
    };
    const mk = (o) => Object.assign({
      id: '', name: '', phone: '', email: '', address: '', city: '', pin: '', landmark: '', notes: '',
      productKey: 'lpg14', qty: 1, date: addDays(0), slot: '16:00 – 19:00', priority: false,
      payment: 'Cash on delivery', status: 'Pending', driverId: null, createdAt: minsAgo(60), total: 0
    }, o);

    const orders = [
      mk({ id: ids.p1, name: 'Riya Mehta', phone: '9876543210', email: 'riya@example.com', address: '42, Palm Grove Apartments', city: 'Bengaluru', pin: '560001', landmark: 'Near metro gate', notes: 'Leave at the door', productKey: 'lpg5', qty: 1, date: addDays(0), slot: '08:00 – 11:00', payment: 'UPI', status: 'Pending', createdAt: minsAgo(18), total: 650 }),
      mk({ id: ids.p2, name: 'Vikram Rao', phone: '9812345670', address: '18, Lake View Road', city: 'Bengaluru', pin: '560002', productKey: 'lpg14', qty: 2, date: addDays(0), slot: '12:00 – 15:00', status: 'Confirmed', createdAt: minsAgo(52), total: 2300 }),
      mk({ id: ids.p3, name: 'Ananya Sharma', phone: '9900112233', email: 'ananya@example.com', address: '7B, Sunrise Residency', city: 'Bengaluru', pin: '560003', landmark: 'Opposite park', productKey: 'oxygen', qty: 1, date: addDays(0), slot: '16:00 – 19:00', priority: true, payment: 'Card', status: 'Packed', createdAt: minsAgo(96), total: 899 }),
      mk({ id: ids.p4, name: 'Karan Malhotra', phone: '9765432109', address: 'Site 12, Industrial Estate', city: 'Bengaluru', pin: '560004', productKey: 'lpg19', qty: 3, date: addDays(0), slot: '08:00 – 11:00', payment: 'UPI', status: 'Out for delivery', driverId: 'd2', createdAt: minsAgo(140), total: 4440 }),
      mk({ id: ids.p5, name: 'Priya Nair', phone: '9345678912', address: '31, Green Valley Layout', city: 'Bengaluru', pin: '560005', productKey: 'co2', qty: 2, date: addDays(-1), slot: '16:00 – 19:00', status: 'Delivered', driverId: 'd1', createdAt: minsAgo(1580), total: 1560 }),
      mk({ id: ids.p6, name: 'Sahil Khan', phone: '9123456789', address: '5, Market Street', city: 'Bengaluru', pin: '560006', productKey: 'nitrogen', qty: 1, date: addDays(-1), slot: '12:00 – 15:00', status: 'Cancelled', createdAt: minsAgo(2100), total: 950 })
    ];

    return {
      orders,
      stock: { lpg5: 42, lpg14: 58, lpg19: 31, oxygen: 22, nitrogen: 18, co2: 16 },
      drivers: [
        { id: 'd1', name: 'Arjun Kumar', phone: '98450 11223', vehicle: 'Tata Ace · KA01 AB1234', area: 'Central', available: true, currentOrder: null, orderCount: 12 },
        { id: 'd2', name: 'Suresh Singh', phone: '98451 66778', vehicle: 'Pickup · KA01 CD5678', area: 'North', available: false, currentOrder: ids.p4, orderCount: 9 },
        { id: 'd3', name: 'Meera Nair', phone: '98452 33445', vehicle: 'Tata Ace · KA01 EF9012', area: 'South', available: true, currentOrder: null, orderCount: 15 },
        { id: 'd4', name: 'Imran Qureshi', phone: '98453 99001', vehicle: 'Mini truck · KA01 GH3456', area: 'East', available: true, currentOrder: null, orderCount: 7 }
      ],
      activity: [
        { text: `Order ${ids.p4} dispatched with Suresh Singh`, time: minsAgo(22) },
        { text: `Order ${ids.p3} packed and ready at the hub`, time: minsAgo(44) },
        { text: `Order ${ids.p2} confirmed · stock reserved`, time: minsAgo(51) },
        { text: `New booking ${ids.p1} received from Riya Mehta`, time: minsAgo(18) },
        { text: `Order ${ids.p5} delivered successfully`, time: minsAgo(160) },
        { text: `Stock replenished · LPG 5 kg +20 units`, time: minsAgo(320) }
      ]
    };
  }

  function loadDb() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.orders) && parsed.stock && Array.isArray(parsed.drivers)) {
          db = parsed;
          return;
        }
      }
    } catch (e) { /* storage unavailable — use in-memory data */ }
    db = seedDb();
    persist();
  }
  function persist() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(db)); } catch (e) { /* in-memory only */ }
  }
  function logActivity(text) {
    db.activity.unshift({ text, time: new Date().toISOString() });
    db.activity = db.activity.slice(0, 30);
  }
  function nextOrderId() {
    let max = 1000;
    db.orders.forEach(o => {
      const m = String(o.id).match(/-(\d+)$/);
      if (m) max = Math.max(max, Number(m[1]));
    });
    return `GG-${YEAR}-${max + 1}`;
  }

  /* -------------------- toast & modal -------------------- */
  function toast(message, type = '') {
    const el = $('#toast');
    el.textContent = message;
    el.className = 'toast show' + (type ? ' ' + type : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.className = 'toast', 3200);
  }
  function openModal(config) {
    modalState = config;
    $('#modalBody').innerHTML = `
      ${config.icon ? `<div class="modal-icon">${config.icon}</div>` : ''}
      <h2 id="modalTitle">${esc(config.title)}</h2>
      ${config.html || ''}
    `;
    const primary = $('#modalPrimary');
    const secondary = $('#modalSecondary');
    primary.classList.toggle('hidden', !config.onPrimary);
    if (config.primaryText) primary.textContent = config.primaryText;
    if (config.secondaryText) secondary.textContent = config.secondaryText;
    $('#modal').classList.remove('hidden');
    (config.onPrimary ? primary : secondary).focus();
  }
  function closeModal() { $('#modal').classList.add('hidden'); modalState = {}; }

  /* -------------------- routing -------------------- */
  const ROUTES = ['home', 'book', 'track', 'orders', 'supplier'];
  function navigate(route) { location.hash = ROUTES.includes(route) ? route : 'home'; }
  function renderRoute() {
    let route = (location.hash || '#home').slice(1).split('?')[0];
    if (!ROUTES.includes(route)) route = 'home';
    $$('.page').forEach(p => p.classList.toggle('active', p.id === route));
    $$('.nav-link').forEach(a => a.classList.toggle('active', a.dataset.route === route));
    $('#mainNav').classList.remove('open');
    $('#menuToggle').setAttribute('aria-expanded', 'false');
    window.scrollTo({ top: 0, behavior: 'instant' in document.documentElement.style ? 'instant' : 'auto' });
    if (route === 'book') updateSummary();
    if (route === 'orders') renderOrders();
    if (route === 'supplier') renderSupplier();
  }

  /* -------------------- home catalogue -------------------- */
  function renderProducts() {
    $('#productGrid').innerHTML = PRODUCTS.map(p => `
      <article class="product-card ${p.key === 'lpg14' ? 'popular' : ''}">
        ${p.key === 'lpg14' ? '<span class="popular-tag">MOST BOOKED</span>' : ''}
        <div class="prod-ico">${p.icon}</div>
        <h3>${esc(p.name)}</h3>
        <p>${esc(p.desc)}</p>
        <div class="prod-meta">${p.tags.map(t => `<span>${esc(t)}</span>`).join('')}</div>
        <div class="prod-foot">
          <div class="prod-price">${money(p.price)} <small>/ cylinder</small></div>
          <button class="btn btn-primary btn-sm" data-book-product="${p.key}">Book</button>
        </div>
      </article>
    `).join('');
  }

  /* -------------------- booking -------------------- */
  function populateProducts() {
    $('#gasType').innerHTML = PRODUCTS.map(p => `<option value="${p.key}">${esc(p.name)} — ${money(p.price)}</option>`).join('');
    $('#gasType').value = 'lpg14';
  }
  function updateSummary() {
    const p = productOf($('#gasType').value);
    const qty = Math.min(20, Math.max(1, Number($('#gasQty').value) || 1));
    const subtotal = p.price * qty;
    const priority = $('#priority').checked ? PRIORITY_FEE : 0;
    const address = [$('#custAddress').value.trim(), $('#custCity').value.trim(), $('#custPin').value.trim()].filter(Boolean).join(', ');

    $('#sumThumb').textContent = p.icon;
    $('#sumProduct').textContent = p.name;
    $('#sumDesc').textContent = p.desc;
    $('#sumQty').textContent = `${qty} × ${money(p.price)}`;
    $('#sumDate').textContent = formatDate($('#deliveryDate').value);
    $('#sumSlot').textContent = formatSlot($('#deliverySlot').value);
    $('#sumAddress').textContent = address || 'Add your address';
    $('#sumSubtotal').textContent = money(subtotal);
    $('#sumTotal').textContent = money(subtotal + priority);
    $('#priorityRow').classList.toggle('hidden', !priority);

    const available = db.stock[p.key] ?? 0;
    const hint = $('#stockHint');
    hint.textContent = available < qty
      ? `Only ${available} units in stock — please reduce the quantity or choose another cylinder.`
      : `${available} units in stock · ready for same-day dispatch.`;
    hint.classList.toggle('low', available < qty || available < 10);
  }

  function fieldError(input, message) {
    const field = input.closest('.field');
    field.classList.toggle('invalid', !!message);
    $('.err', field).textContent = message || '';
    return !message;
  }
  function validateInput(input) {
    const v = input.value.trim();
    let error = '';
    if (input.hasAttribute('required') && !v) error = 'This field is required.';
    else if (input.id === 'custPhone' && v && !/^\d{10}$/.test(v)) error = 'Enter a valid 10-digit mobile number.';
    else if (input.id === 'custEmail' && v && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) error = 'Enter a valid email address.';
    else if (input.id === 'custPin' && v && !/^\d{6}$/.test(v)) error = 'Enter a valid 6-digit PIN code.';
    else if (input.id === 'gasQty' && (!/^\d+$/.test(v) || Number(v) < 1 || Number(v) > 20)) error = 'Quantity must be between 1 and 20.';
    else if (input.id === 'deliveryDate' && v && v < localIso(new Date())) error = 'Choose today or a future date.';
    return fieldError(input, error);
  }

  function submitBooking(event) {
    event.preventDefault();
    const form = $('#bookingForm');
    const required = $$('input[required], select[required], textarea[required]', form);
    let ok = true;
    let firstBad = null;
    required.forEach(input => { if (!validateInput(input)) { ok = false; firstBad = firstBad || input; } });
    if (!ok) { firstBad.focus(); toast('Please fix the highlighted fields.', 'error'); return; }

    const key = $('#gasType').value;
    const qty = Number($('#gasQty').value);
    if ((db.stock[key] ?? 0) < qty) {
      toast(`Only ${db.stock[key] ?? 0} units available. Please adjust your order.`, 'error');
      updateSummary();
      return;
    }

    const payment = ($('input[name="payment"]:checked') || {}).value || 'Cash on delivery';
    const order = {
      id: nextOrderId(),
      name: $('#custName').value.trim(),
      phone: $('#custPhone').value.trim(),
      email: $('#custEmail').value.trim(),
      address: $('#custAddress').value.trim(),
      city: $('#custCity').value.trim(),
      pin: $('#custPin').value.trim(),
      landmark: $('#custLandmark').value.trim(),
      notes: $('#notes').value.trim(),
      productKey: key,
      qty,
      date: $('#deliveryDate').value,
      slot: $('#deliverySlot').value,
      priority: $('#priority').checked,
      payment,
      status: 'Pending',
      driverId: null,
      createdAt: new Date().toISOString(),
      total: productOf(key).price * qty + ($('#priority').checked ? PRIORITY_FEE : 0)
    };
    db.orders.unshift(order);
    logActivity(`New booking ${order.id} received from ${order.name}`);
    persist();
    renderOrders();
    renderSupplier();
    refreshDemoLinks();

    openModal({
      icon: '✅',
      title: 'Booking confirmed!',
      html: `<p>Thanks, ${esc(order.name.split(' ')[0])}. Your ${esc(productOf(key).name)} cylinder is booked for <strong>${formatDate(order.date)}</strong>, ${formatSlot(order.slot)}.</p>
             <div class="order-ref">${esc(order.id)}</div>
             <p>Keep this ID handy to track your delivery in real time. We'll confirm your order shortly.</p>`,
      primaryText: 'Track this order',
      secondaryText: 'Book another',
      onPrimary: () => { $('#trackInput').value = order.id; navigate('track'); setTimeout(runTrack, 60); },
      onSecondary: () => { form.reset(); populateProducts(); $('#deliveryDate').value = localIso(new Date()); updateSummary(); navigate('book'); }
    });

    form.reset();
    populateProducts();
    $('#deliveryDate').value = localIso(new Date());
    updateSummary();
  }

  function refreshDemoLinks() {
    $$('[data-demo-order]').forEach(btn => {
      const num = btn.dataset.demoOrder.match(/-(\d+)$/);
      if (!num) return;
      const id = `GG-${YEAR}-${num[1]}`;
      btn.dataset.demoOrder = id;
      btn.textContent = id;
    });
  }

  /* -------------------- tracking -------------------- */
  function findOrder(query) {
    const q = query.trim().toLowerCase();
    if (!q) return null;
    const byId = db.orders.find(o => o.id.toLowerCase() === q);
    if (byId) return byId;
    const digits = q.replace(/\D/g, '');
    if (digits.length >= 10) return db.orders.find(o => o.phone.replace(/\D/g, '') === digits) || null;
    return null;
  }
  function etaFor(order) {
    switch (order.status) {
      case 'Pending': return { title: `Awaiting confirmation · ${formatSlot(order.slot)}`, sub: `Scheduled for ${formatDate(order.date)}` };
      case 'Confirmed': return { title: 'Stock reserved, queued for packing', sub: `Scheduled for ${formatDate(order.date)}` };
      case 'Packed': return { title: 'Packed and ready at the hub', sub: `Scheduled for ${formatDate(order.date)}` };
      case 'Out for delivery': return { title: 'Arriving in ~24 minutes', sub: 'Your delivery partner is on the way' };
      case 'Delivered': return { title: 'Delivered successfully', sub: 'Thank you for choosing GasGo' };
      case 'Cancelled': return { title: 'This booking was cancelled', sub: 'Place a new booking if you still need gas' };
      default: return { title: 'Status updating', sub: 'Please check again shortly' };
    }
  }
  function driverFor(order) { return db.drivers.find(d => d.id === order.driverId) || null; }
  function cancellable(order) { return CANCELLABLE.includes(order.status); }

  function runTrack() {
    const query = $('#trackInput').value;
    const error = $('#trackError');
    const result = $('#trackResult');
    if (!query.trim()) {
      error.textContent = 'Please enter an order ID or mobile number.';
      error.classList.remove('hidden'); result.innerHTML = ''; return;
    }
    const order = findOrder(query);
    if (!order) {
      error.textContent = 'No order found. Check the ID or mobile number and try again.';
      error.classList.remove('hidden'); result.innerHTML = ''; trackedId = null; return;
    }
    error.classList.add('hidden');
    trackedId = order.id;
    renderTrack(order);
  }
  function renderTrack(order) {
    const p = productOf(order);
    const eta = etaFor(order);
    const isCancelled = order.status === 'Cancelled';
    const statusIndex = FLOW_STATUSES.indexOf(order.status);
    const currentIndex = isCancelled ? 0 : Math.max(0, statusIndex);
    const fillPercent = (currentIndex / (FLOW_STATUSES.length - 1)) * 84;
    const driver = driverFor(order);

    $('#trackResult').innerHTML = `
      <div class="card track-card">
        <div class="track-top">
          <div><h2>${esc(p.name)} × ${order.qty}</h2><span class="order-id">Order ${esc(order.id)} · booked ${formatDate(order.createdAt.slice(0, 10))}</span></div>
          ${badge(order.status)}
        </div>
        ${isCancelled ? '<div class="track-error">This order was cancelled. No delivery is scheduled.</div>' : ''}
        <div class="eta-box">
          <span class="eta-ico">${isCancelled ? '🚫' : order.status === 'Delivered' ? '✅' : '🛵'}</span>
          <div><strong>${esc(eta.title)}</strong><span>${esc(eta.sub)}</span></div>
        </div>
        <div class="track-grid">
          <div class="track-info"><span>Delivery date</span><strong>${formatDate(order.date)}</strong></div>
          <div class="track-info"><span>Time slot</span><strong>${formatSlot(order.slot)}</strong></div>
          <div class="track-info"><span>Payment</span><strong>${esc(order.payment)}</strong></div>
          <div class="track-info"><span>Total</span><strong>${money(order.total)}</strong></div>
          <div class="track-info"><span>Delivering to</span><strong>${esc(order.address)}, ${esc(order.city)}</strong></div>
          <div class="track-info"><span>Customer</span><strong>${esc(order.name)}</strong></div>
        </div>
        <div class="timeline">
          <div class="timeline-fill" style="width:${fillPercent}%"></div>
          ${FLOW_STATUSES.map((s, i) => `<div class="tl-step ${i < currentIndex || (isCancelled && i === 0) ? 'done' : ''} ${!isCancelled && i === currentIndex ? 'current' : ''}"><div class="tl-dot">${i < currentIndex || (isCancelled && i === 0) ? '✓' : i + 1}</div><span>${esc(s)}</span></div>`).join('')}
        </div>
        ${driver ? `<div class="driver-box"><div class="driver-avatar">${esc(initials(driver.name))}</div><div><strong>${esc(driver.name)}</strong><small>${esc(driver.vehicle)} · ${esc(driver.phone)}</small></div><span class="avail-pill ${driver.available ? 'free' : 'busy'}" style="margin-left:auto">${driver.available ? 'Available' : 'On delivery'}</span></div>` : ''}
        ${order.notes ? `<div class="driver-box"><div class="driver-avatar">📝</div><div><strong>Delivery instructions</strong><small>${esc(order.notes)}</small></div></div>` : ''}
        <div class="track-actions">
          <button class="btn btn-outline btn-sm" data-track-action="copy">Copy order ID</button>
          ${cancellable(order) ? `<button class="btn btn-ghost btn-sm" data-track-action="cancel">Cancel order</button>` : ''}
          <a href="#orders" class="btn btn-ghost btn-sm">View all orders</a>
        </div>
      </div>`;
  }
  function refreshTrackIfVisible() {
    if (!trackedId) return;
    const order = db.orders.find(o => o.id === trackedId);
    if (order && $('#trackResult').innerHTML.trim()) renderTrack(order);
  }

  /* -------------------- customer orders -------------------- */
  function renderOrders() {
    const list = $('#ordersList');
    const orders = [...db.orders].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    $('#orderCount').textContent = `${orders.length} order${orders.length === 1 ? '' : 's'}`;
    if (!orders.length) {
      list.innerHTML = `<div class="empty-state"><div class="empty-ico">🛢️</div><h3>No orders yet</h3><p>Your bookings will appear here. Let's get your first cylinder on the way.</p><a href="#book" class="btn btn-primary">Book a cylinder</a></div>`;
      return;
    }
    list.innerHTML = orders.map(order => {
      const p = productOf(order);
      const actions = [
        `<button class="icon-btn" data-order-action="track" data-id="${esc(order.id)}">Track</button>`,
        cancellable(order) ? `<button class="icon-btn danger" data-order-action="cancel" data-id="${esc(order.id)}">Cancel</button>` : '',
        ['Delivered', 'Cancelled'].includes(order.status) ? `<button class="icon-btn" data-order-action="reorder" data-id="${esc(order.id)}">Reorder</button>` : ''
      ].filter(Boolean).join('');
      return `
        <article class="card order-card">
          <div class="order-main">
            <h3>${esc(p.name)} × ${order.qty} ${badge(order.status)}</h3>
            <div class="order-meta">
              <span>🆔 <b>${esc(order.id)}</b></span>
              <span>📅 ${formatDate(order.date)} · ${formatSlot(order.slot)}</span>
              <span>📍 ${esc(order.address)}, ${esc(order.city)}</span>
              <span>💳 ${esc(order.payment)}</span>
            </div>
          </div>
          <div class="order-side"><div class="order-amount">${money(order.total)}</div><div class="order-actions">${actions}</div></div>
        </article>`;
    }).join('');
  }

  /* -------------------- supplier dashboard -------------------- */
  function renderSupplier() {
    const orders = db.orders;
    const kpis = [
      { label: 'Total orders', value: orders.length, icon: '📦', cls: '' },
      { label: 'Awaiting action', value: orders.filter(o => o.status === 'Pending').length, icon: '⏳', cls: 'blue' },
      { label: 'In transit', value: orders.filter(o => o.status === 'Out for delivery').length, icon: '🛵', cls: 'purple' },
      { label: 'Delivered', value: orders.filter(o => o.status === 'Delivered').length, icon: '✅', cls: 'green' }
    ];
    $('#kpiRow').innerHTML = kpis.map(k => `<div class="card kpi-card"><div class="kpi-ico ${k.cls}">${k.icon}</div><div><span>${k.label}</span><strong>${k.value}</strong></div></div>`).join('');

    const filters = ['All', ...FLOW_STATUSES, 'Cancelled'];
    $('#orderFilters').innerHTML = filters.map(f => `<button class="filter-btn ${supplierFilter === f ? 'active' : ''}" data-filter="${esc(f)}">${esc(f)}</button>`).join('');

    const visible = supplierFilter === 'All' ? orders : orders.filter(o => o.status === supplierFilter);
    const nextLabel = { Pending: 'Confirm', Confirmed: 'Pack', Packed: 'Dispatch', 'Out for delivery': 'Deliver' };
    const rows = [...visible].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    $('#ordersTableBody').innerHTML = rows.length ? rows.map(o => {
      const p = productOf(o);
      const driver = driverFor(o);
      const advance = nextLabel[o.status]
        ? `<button class="mini-action" data-order-step="${esc(o.id)}">${nextLabel[o.status]}</button>` : '<span class="muted">—</span>';
      const cancel = cancellable(o) ? `<button class="mini-action alt" data-order-cancel="${esc(o.id)}">Cancel</button>` : '';
      return `<tr>
        <td class="order-id-cell">${esc(o.id)}<small>${formatDate(o.createdAt.slice(0, 10))} · ${money(o.total)}</small></td>
        <td class="cust-cell"><strong>${esc(o.name)}</strong><small>${esc(o.phone)}</small></td>
        <td>${esc(p.name)} × ${o.qty}${o.priority ? '<br><small class="muted">Priority</small>' : ''}</td>
        <td>${formatDate(o.date)}<br><small class="muted">${formatSlot(o.slot)}</small></td>
        <td>${badge(o.status)}${driver ? `<br><small class="muted">${esc(driver.name)}</small>` : ''}</td>
        <td><div class="action-cell">${advance}${cancel}</div></td>
      </tr>`;
    }).join('') : `<tr><td colspan="6" style="text-align:center;padding:32px;color:var(--muted)">No orders in this view.</td></tr>`;

    $('#stockBody').innerHTML = PRODUCTS.map(p => {
      const qty = db.stock[p.key] ?? 0;
      const low = qty < 10;
      const pct = Math.min(100, Math.round(qty / p.capacity * 100));
      return `<div class="stock-row">
        <div class="stock-top"><strong>${p.icon} ${esc(p.name)}</strong><span class="stock-qty ${low ? 'low' : ''}">${qty}</span></div>
        <div class="stock-mid"><div class="stock-bar"><i class="${low ? 'low' : ''}" style="width:${pct}%"></i></div><div class="stock-controls"><button data-stock-key="${p.key}" data-delta="-1" aria-label="Decrease stock">−</button><button data-stock-key="${p.key}" data-delta="1" aria-label="Increase stock">+</button></div></div>
        ${low ? '<small style="color:var(--amber);font-weight:700">Low stock — reorder soon</small>' : ''}
      </div>`;
    }).join('');

    const free = db.drivers.filter(d => d.available).length;
    $('#driverCount').textContent = `${free} of ${db.drivers.length} free`;
    $('#driverList').innerHTML = db.drivers.map(d => `<div class="driver-row"><div class="driver-avatar">${esc(initials(d.name))}</div><div><strong>${esc(d.name)}</strong><small>${esc(d.area)} · ${esc(d.vehicle.split('·')[0].trim())}</small></div><span class="avail-pill ${d.available ? 'free' : 'busy'}">${d.available ? 'Free' : 'On trip'}</span></div>`).join('');

    $('#activityList').innerHTML = db.activity.slice(0, 6).map(a => `<div class="activity-item"><span class="act-dot"></span><span>${esc(a.text)}</span><time>${timeAgo(a.time)}</time></div>`).join('');
  }

  function advanceOrder(id) {
    const order = db.orders.find(o => o.id === id);
    if (!order) return;
    switch (order.status) {
      case 'Pending': {
        if ((db.stock[order.productKey] ?? 0) < order.qty) {
          toast('Cannot confirm — not enough stock. Replenish inventory first.', 'error'); return;
        }
        db.stock[order.productKey] -= order.qty;
        order.status = 'Confirmed';
        logActivity(`Order ${order.id} confirmed · stock reserved`);
        toast(`${order.id} confirmed. Stock reserved.`, 'success');
        break;
      }
      case 'Confirmed':
        order.status = 'Packed';
        logActivity(`Order ${order.id} packed and ready at the hub`);
        toast(`${order.id} marked as packed.`, 'success');
        break;
      case 'Packed': {
        const driver = db.drivers.find(d => d.available);
        if (!driver) { toast('No delivery partner is currently available.', 'error'); return; }
        driver.available = false;
        driver.currentOrder = order.id;
        order.driverId = driver.id;
        order.status = 'Out for delivery';
        logActivity(`Order ${order.id} dispatched with ${driver.name}`);
        toast(`${order.id} dispatched with ${driver.name}.`, 'success');
        break;
      }
      case 'Out for delivery': {
        order.status = 'Delivered';
        const driver = driverFor(order);
        if (driver) { driver.available = true; driver.currentOrder = null; driver.orderCount += 1; }
        logActivity(`Order ${order.id} delivered successfully`);
        toast(`${order.id} delivered. Driver is available again.`, 'success');
        break;
      }
      default: return;
    }
    persist();
    renderSupplier(); renderOrders(); refreshTrackIfVisible();
  }

  function cancelOrder(id, source = 'supplier') {
    const order = db.orders.find(o => o.id === id);
    if (!order || !cancellable(order)) return;
    openModal({
      icon: '⚠️',
      title: 'Cancel this order?',
      html: `<p>Order <strong>${esc(order.id)}</strong> will be cancelled. ${['Confirmed', 'Packed'].includes(order.status) ? 'Reserved stock will be restored.' : ''} This cannot be undone.</p>`,
      primaryText: 'Yes, cancel order',
      secondaryText: 'Keep order',
      onPrimary: () => {
        if (['Confirmed', 'Packed'].includes(order.status)) db.stock[order.productKey] = (db.stock[order.productKey] ?? 0) + order.qty;
        order.status = 'Cancelled';
        logActivity(`Order ${order.id} cancelled (${source})`);
        persist();
        renderSupplier(); renderOrders(); refreshTrackIfVisible();
        toast(`${order.id} cancelled.`, 'success');
      }
    });
  }

  /* -------------------- events -------------------- */
  function bindEvents() {
    $('#menuToggle').addEventListener('click', () => {
      const open = $('#mainNav').classList.toggle('open');
      $('#menuToggle').setAttribute('aria-expanded', String(open));
    });
    $$('.nav-link').forEach(a => a.addEventListener('click', () => {
      $('#mainNav').classList.remove('open');
      $('#menuToggle').setAttribute('aria-expanded', 'false');
    }));
    window.addEventListener('hashchange', renderRoute);

    $('#productGrid').addEventListener('click', e => {
      const btn = e.target.closest('[data-book-product]');
      if (!btn) return;
      $('#gasType').value = btn.dataset.bookProduct;
      updateSummary();
      navigate('book');
      toast('Cylinder selected — confirm the details below.');
    });

    const form = $('#bookingForm');
    $$('input[required], select[required], textarea[required]', form).forEach(input => {
      input.addEventListener('input', () => { if (input.closest('.field').classList.contains('invalid')) validateInput(input); updateSummary(); });
      input.addEventListener('change', () => { validateInput(input); updateSummary(); });
      input.addEventListener('blur', () => { if (input.value.trim()) validateInput(input); });
    });
    $('#priority').addEventListener('change', updateSummary);
    form.addEventListener('submit', submitBooking);

    $('#trackBtn').addEventListener('click', runTrack);
    $('#trackInput').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); runTrack(); } });
    $$('[data-demo-order]').forEach(btn => btn.addEventListener('click', () => {
      $('#trackInput').value = btn.dataset.demoOrder;
      runTrack();
    }));
    $('#trackResult').addEventListener('click', e => {
      const action = e.target.closest('[data-track-action]');
      if (!action) return;
      const order = db.orders.find(o => o.id === trackedId);
      if (!order) return;
      if (action.dataset.trackAction === 'copy') {
        const text = order.id;
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(() => toast('Order ID copied.', 'success')).catch(() => toast(`Order ID: ${text}`));
        else toast(`Order ID: ${text}`);
      }
      if (action.dataset.trackAction === 'cancel') cancelOrder(order.id, 'customer');
    });

    $('#ordersList').addEventListener('click', e => {
      const btn = e.target.closest('[data-order-action]');
      if (!btn) return;
      const order = db.orders.find(o => o.id === btn.dataset.id);
      if (!order) return;
      if (btn.dataset.orderAction === 'track') {
        trackedId = order.id;
        $('#trackInput').value = order.id;
        navigate('track');
        setTimeout(runTrack, 60);
      }
      if (btn.dataset.orderAction === 'cancel') cancelOrder(order.id, 'customer');
      if (btn.dataset.orderAction === 'reorder') {
        const set = (id, val) => { const el = $(id); if (el) el.value = val; };
        set('#custName', order.name); set('#custPhone', order.phone); set('#custEmail', order.email);
        set('#custAddress', order.address); set('#custCity', order.city); set('#custPin', order.pin);
        set('#custLandmark', order.landmark); set('#gasType', order.productKey); set('#gasQty', order.qty);
        set('#deliveryDate', localIso(new Date())); set('#deliverySlot', order.slot); set('#notes', order.notes);
        $('#priority').checked = !!order.priority;
        const radio = $(`input[name="payment"][value="${order.payment}"]`);
        if (radio) radio.checked = true;
        updateSummary();
        navigate('book');
        toast('Details copied — review and confirm your new booking.');
      }
    });

    $('#orderFilters').addEventListener('click', e => {
      const btn = e.target.closest('[data-filter]');
      if (!btn) return;
      supplierFilter = btn.dataset.filter;
      renderSupplier();
    });
    $('#ordersTableBody').addEventListener('click', e => {
      const advance = e.target.closest('[data-order-step]');
      const cancel = e.target.closest('[data-order-cancel]');
      if (advance) advanceOrder(advance.dataset.orderStep);
      if (cancel) cancelOrder(cancel.dataset.orderCancel);
    });
    $('#stockBody').addEventListener('click', e => {
      const btn = e.target.closest('[data-stock-key]');
      if (!btn) return;
      const key = btn.dataset.stockKey;
      const delta = Number(btn.dataset.delta);
      const next = Math.max(0, (db.stock[key] ?? 0) + delta);
      db.stock[key] = next;
      logActivity(`Stock updated · ${productOf(key).name} ${delta > 0 ? '+' : '−'}${Math.abs(delta)} (${next} left)`);
      persist(); renderSupplier(); updateSummary();
    });

    $('#modalPrimary').addEventListener('click', () => { const fn = modalState.onPrimary; closeModal(); if (fn) fn(); });
    $('#modalSecondary').addEventListener('click', () => { const fn = modalState.onSecondary; closeModal(); if (fn) fn(); });
    $$('[data-close-modal]').forEach(el => el.addEventListener('click', closeModal));
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#modal').classList.contains('hidden')) closeModal(); });
  }

  /* -------------------- init -------------------- */
  function init() {
    loadDb();
    populateProducts();
    renderProducts();
    refreshDemoLinks();

    const today = localIso(new Date());
    $('#deliveryDate').min = today;
    $('#deliveryDate').value = today;
    $('#year').textContent = YEAR;
    updateSummary();
    renderOrders();
    renderSupplier();
    bindEvents();
    renderRoute();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
