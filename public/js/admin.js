(() => {
  'use strict';
  const TOKEN_KEY = 'selfnote_token';
  document.documentElement.setAttribute('data-theme', localStorage.getItem('selfnote_theme') || 'dark');

  const $ = (id) => document.getElementById(id);
  const gate = $('adm-gate'), content = $('adm-content');
  let users = [];
  let overview = null;
  let target = null;

  const nf = new Intl.NumberFormat('tr-TR');
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // SQLite "YYYY-MM-DD HH:MM:SS" (UTC) -> Date
  const toDate = (s) => (s ? new Date(String(s).replace(' ', 'T') + 'Z') : null);
  const fmtDate = (s) => { const d = toDate(s); return d ? d.toLocaleDateString('tr-TR', { day: '2-digit', month: 'short', year: 'numeric' }) : '—'; };
  const fmtDateTime = (s) => { const d = toDate(s); return d ? d.toLocaleString('tr-TR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—'; };
  function ago(s) {
    const d = toDate(s); if (!d) return 'hiç';
    const sec = Math.max(0, Math.round((Date.now() - d.getTime()) / 1000));
    if (sec < 60) return 'az önce';
    if (sec < 3600) return Math.floor(sec / 60) + ' dk önce';
    if (sec < 86400) return Math.floor(sec / 3600) + ' sa önce';
    if (sec < 86400 * 30) return Math.floor(sec / 86400) + ' gün önce';
    return fmtDate(s);
  }

  async function api(path, opts = {}) {
    const res = await fetch(path, {
      ...opts,
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + localStorage.getItem(TOKEN_KEY), ...(opts.headers || {}) }
    });
    let data = {};
    try { data = await res.json(); } catch (e) { /* boş yanıt */ }
    if (!res.ok) { const err = new Error(data.error || 'İstek başarısız'); err.status = res.status; throw err; }
    return data;
  }

  function showGate(title, text, linkHref, linkText) {
    content.classList.add('hidden');
    gate.classList.remove('hidden');
    gate.innerHTML = `<h2>${esc(title)}</h2><p>${esc(text)}</p>` + (linkHref ? `<p><a href="${linkHref}">${esc(linkText)}</a></p>` : '');
  }

  /* ---------- KPI ---------- */
  function renderKpis(t) {
    const items = [
      ['Çevrimiçi şimdi', t.online_now, `son ${overview.online_window_minutes} dk içinde görülen`, 'live'],
      ['Toplam kullanıcı', t.users, ''],
      ['Son 24 saatte aktif', t.active_24h, ''],
      ['Son 7 günde aktif', t.active_7d, ''],
      ['Bugünkü kayıt', t.new_today, ''],
      ['Son 7 gün kayıt', t.new_7d, ''],
      ['Son 30 gün kayıt', t.new_30d, ''],
      ['Açılan sayfa', t.pages, ''],
      ['Çerçeve', t.note_frames + t.list_frames, `${nf.format(t.note_frames)} not · ${nf.format(t.list_frames)} liste`],
      ['Görev', t.tasks, `${nf.format(t.tasks_completed)} tamamlandı`]
    ];
    $('adm-kpis').innerHTML = items.map(([l, v, sub, cls]) =>
      `<div class="adm-kpi ${cls || ''}"><div class="adm-kpi-label">${esc(l)}</div><div class="adm-kpi-value">${nf.format(v)}</div>${sub ? `<div class="adm-kpi-sub">${esc(sub)}</div>` : ''}</div>`
    ).join('');
  }

  /* ---------- Grafik: günlük kayıt (tek seri, tek renk) ---------- */
  function niceMax(m) { if (m <= 4) return 4; if (m <= 5) return 5; if (m <= 10) return 10; const p = Math.pow(10, Math.floor(Math.log10(m))); return Math.ceil(m / p) * p; }
  const dayLabel = (iso) => iso.slice(8, 10) + '.' + iso.slice(5, 7);
  const dayLong = (iso) => new Date(iso + 'T00:00:00').toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', weekday: 'long' });

  function renderChart(reg) {
    const W = Math.max(300, Math.round($('adm-chart').clientWidth || 760)), H = W < 500 ? 190 : 210, L = 30, R = 6, T = 10, B = 26;
    const pw = W - L - R, ph = H - T - B;
    const max = niceMax(Math.max(...reg.map((r) => r.count), 1));
    const step = pw / reg.length, bw = Math.max(4, Math.min(14, step * 0.55));
    const y = (v) => T + ph - (v / max) * ph;
    let g = '';
    for (let i = 0; i <= 4; i++) {
      const v = (max / 4) * i, yy = y(v);
      g += `<line class="grid" x1="${L}" x2="${W - R}" y1="${yy}" y2="${yy}"/><text class="tick" x="${L - 6}" y="${yy + 4}" text-anchor="end">${Number.isInteger(v) ? v : v.toFixed(1)}</text>`;
    }
    let bars = '';
    reg.forEach((r, i) => {
      const cx = L + step * i + step / 2, h = (r.count / max) * ph, x = cx - bw / 2, top = T + ph - h, rr = Math.min(4, bw / 2, h);
      const path = r.count > 0
        ? `<path class="bar" d="M${x},${T + ph} V${top + rr} Q${x},${top} ${x + rr},${top} H${x + bw - rr} Q${x + bw},${top} ${x + bw},${top + rr} V${T + ph} Z"/>`
        : '';
      const label = (i % 5 === 0 || i === reg.length - 1) ? `<text class="tick" x="${cx}" y="${H - 8}" text-anchor="middle">${dayLabel(r.date)}</text>` : '';
      bars += `<g class="col" tabindex="0" data-i="${i}"><rect class="hit" x="${cx - step / 2}" y="${T}" width="${step}" height="${ph}"/>${path}${label}</g>`;
    });
    $('adm-chart').innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Son 30 günlük günlük kayıt sayısı">${g}${bars}</svg>`;

    const tip = $('adm-tip');
    const show = (el, ev) => {
      const r = reg[Number(el.dataset.i)];
      tip.textContent = `${dayLong(r.date)}: ${r.count} kayıt`;
      tip.classList.remove('hidden');
      const b = el.getBoundingClientRect();
      const x = ev && ev.clientX ? ev.clientX : b.left + b.width / 2;
      tip.style.left = Math.min(window.innerWidth - tip.offsetWidth - 8, Math.max(8, x - tip.offsetWidth / 2)) + 'px';
      tip.style.top = Math.max(8, b.top - tip.offsetHeight - 6) + 'px';
    };
    document.querySelectorAll('#adm-chart .col').forEach((el) => {
      el.addEventListener('mousemove', (e) => show(el, e));
      el.addEventListener('focus', () => show(el));
      el.addEventListener('mouseleave', () => tip.classList.add('hidden'));
      el.addEventListener('blur', () => tip.classList.add('hidden'));
    });

    $('adm-chart-table').innerHTML = '<table class="adm-table"><thead><tr><th>Gün</th><th class="num">Kayıt</th></tr></thead><tbody>' +
      reg.slice().reverse().map((r) => `<tr><td>${esc(dayLong(r.date))}</td><td class="num">${r.count}</td></tr>`).join('') + '</tbody></table>';
  }

  let rzTimer = null;
  window.addEventListener('resize', () => {
    clearTimeout(rzTimer);
    rzTimer = setTimeout(() => { if (overview && !$('adm-chart').classList.contains('hidden')) renderChart(overview.registrations); }, 150);
  });

  /* ---------- Kullanıcı tablosu ---------- */
  function renderUsers() {
    const q = $('adm-search').value.trim().toLowerCase();
    const sort = $('adm-sort').value;
    let list = users.filter((u) => !q || u.username.toLowerCase().includes(q) || String(u.display_name || '').toLowerCase().includes(q));
    const ts = (s) => (toDate(s) ? toDate(s).getTime() : 0);
    const cmp = {
      seen: (a, b) => ts(b.last_seen_at) - ts(a.last_seen_at),
      created: (a, b) => ts(b.created_at) - ts(a.created_at),
      pages: (a, b) => b.pages - a.pages,
      tasks: (a, b) => b.tasks - a.tasks,
      logins: (a, b) => b.login_count - a.login_count,
      name: (a, b) => a.username.localeCompare(b.username, 'tr')
    }[sort];
    list = list.slice().sort(cmp);
    $('adm-count').textContent = `${list.length} / ${users.length}`;
    const tb = document.querySelector('#adm-users tbody');
    if (!list.length) { tb.innerHTML = '<tr><td colspan="9" class="adm-empty">Kullanıcı bulunamadı.</td></tr>'; return; }
    tb.innerHTML = list.map((u) => {
      const disp = u.display_name && u.display_name.toLowerCase() !== u.username.toLowerCase() ? `<span class="adm-disp">${esc(u.display_name)}</span>` : '';
      return `<tr>
        <td><div class="adm-user"><span class="adm-dot ${u.online ? 'on' : ''}" title="${u.online ? 'Çevrimiçi' : 'Çevrimdışı'}"></span><span class="adm-uname">${esc(u.username)}</span>${u.is_admin ? '<span class="adm-badge">YÖNETİCİ</span>' : ''}${disp}</div></td>
        <td><span class="adm-seen ${u.online ? 'on' : ''}" title="${esc(fmtDateTime(u.last_seen_at))}">${u.online ? 'Çevrimiçi' : esc(ago(u.last_seen_at))}</span></td>
        <td>${esc(fmtDate(u.created_at))}</td>
        <td class="num">${nf.format(u.login_count)}</td>
        <td class="num">${nf.format(u.pages)}</td>
        <td class="num" title="${u.note_frames} not · ${u.list_frames} liste">${nf.format(u.note_frames + u.list_frames)}</td>
        <td class="num" title="${u.tasks_completed} tamamlandı">${nf.format(u.tasks_completed)} / ${nf.format(u.tasks)}</td>
        <td class="num">${nf.format(u.tags)}</td>
        <td><div class="adm-actions"><button class="adm-btn small" data-pw="${u.id}" type="button"><span class="long">Şifre belirle</span><span class="short">Şifre</span></button>${u.is_admin ? '' : `<button class="adm-btn small danger-outline" data-del="${u.id}" type="button">Sil</button>`}</div></td>
      </tr>`;
    }).join('');
  }

  /* ---------- Yükleme ---------- */
  async function load() {
    $('adm-refresh').disabled = true;
    try {
      const [o, u] = await Promise.all([api('/api/admin/overview'), api('/api/admin/users')]);
      overview = o; users = u.users;
      gate.classList.add('hidden'); content.classList.remove('hidden');
      renderKpis(o.totals); renderChart(o.registrations); renderUsers();
      $('adm-updated').textContent = 'Güncellendi: ' + new Date().toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    } catch (err) {
      if (err.status === 403) showGate('Yetkiniz yok', 'Bu hesap yönetici olarak tanımlı değil. Sunucudaki .env dosyasında ADMIN_USERNAMES değerini kontrol edin.', '/', 'Uygulamaya dön');
      else if (err.status === 401) showGate('Oturum gerekli', 'Önce uygulamada yönetici hesabınızla giriş yapın, sonra bu sayfaya dönün.', '/', 'Giriş yap');
      else showGate('Veriler alınamadı', err.message, '', '');
    } finally { $('adm-refresh').disabled = false; }
  }

  /* ---------- Şifre belirleme ---------- */
  function genPassword() {
    const chars = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const a = new Uint32Array(12); crypto.getRandomValues(a);
    return Array.from(a, (n) => chars[n % chars.length]).join('');
  }
  function openModal(u) {
    target = u;
    $('adm-modal-user').textContent = `Kullanıcı: ${u.username}`;
    $('adm-newpass').value = '';
    const m = $('adm-modal-msg'); m.className = 'adm-msg hidden'; m.textContent = '';
    $('adm-save').disabled = false;
    $('adm-modal').classList.remove('hidden');
    $('adm-newpass').focus();
  }
  const closeModal = () => { $('adm-modal').classList.add('hidden'); target = null; };

  async function savePassword() {
    const pw = $('adm-newpass').value;
    const m = $('adm-modal-msg');
    if (pw.length < 6) { m.className = 'adm-msg err'; m.textContent = 'Şifre en az 6 karakter olmalı.'; return; }
    $('adm-save').disabled = true;
    try {
      const r = await api(`/api/admin/users/${target.id}/password`, { method: 'PUT', body: JSON.stringify({ newPassword: pw }) });
      m.className = 'adm-msg ok'; m.textContent = r.message + ' Şifreyi kullanıcıya iletmeyi unutmayın.';
    } catch (err) {
      m.className = 'adm-msg err'; m.textContent = err.message; $('adm-save').disabled = false;
    }
  }

  /* ---------- Kullanıcı silme ---------- */
  let delTarget = null;
  function openDelete(u) {
    delTarget = u;
    $('adm-del-user').textContent = `Kullanıcı: ${u.username}` + (u.display_name && u.display_name.toLowerCase() !== u.username.toLowerCase() ? ` (${u.display_name})` : '');
    $('adm-del-name').textContent = u.username;
    $('adm-del-list').textContent = `Hesapla birlikte ${nf.format(u.pages)} sayfa, ${nf.format(u.note_frames + u.list_frames)} çerçeve, ${nf.format(u.tasks)} görev (ve notları) ve ${nf.format(u.tags)} etiket kalıcı olarak silinir. Kullanıcının oturumu da hemen kapanır.`;
    $('adm-del-confirm').value = '';
    $('adm-del-go').disabled = true;
    const m = $('adm-del-msg'); m.className = 'adm-msg hidden'; m.textContent = '';
    $('adm-del-modal').classList.remove('hidden');
    $('adm-del-confirm').focus();
  }
  const closeDelete = () => { $('adm-del-modal').classList.add('hidden'); delTarget = null; };
  async function doDelete() {
    if (!delTarget) return;
    const m = $('adm-del-msg');
    $('adm-del-go').disabled = true;
    try {
      const r = await api(`/api/admin/users/${delTarget.id}`, { method: 'DELETE', body: JSON.stringify({ confirmUsername: $('adm-del-confirm').value }) });
      m.className = 'adm-msg ok'; m.textContent = r.message;
      $('adm-del-cancel').textContent = 'Kapat';
      delTarget = null;
      load();
    } catch (err) {
      m.className = 'adm-msg err'; m.textContent = err.message; $('adm-del-go').disabled = false;
    }
  }

  /* ---------- Olaylar ---------- */
  $('adm-refresh').addEventListener('click', load);
  $('adm-search').addEventListener('input', renderUsers);
  $('adm-sort').addEventListener('change', renderUsers);
  $('adm-table-toggle').addEventListener('click', () => {
    const t = $('adm-chart-table'), showT = t.classList.toggle('hidden') === false;
    $('adm-chart').classList.toggle('hidden', showT);
    $('adm-table-toggle').textContent = showT ? 'Grafik olarak göster' : 'Tablo olarak göster';
  });
  document.querySelector('#adm-users tbody').addEventListener('click', (e) => {
    const b = e.target.closest('[data-pw]'); if (!b) return;
    const u = users.find((x) => x.id === Number(b.dataset.pw)); if (u) openModal(u);
  });
  document.querySelector('#adm-users tbody').addEventListener('click', (e) => {
    const b = e.target.closest('[data-del]'); if (!b) return;
    const u = users.find((x) => x.id === Number(b.dataset.del)); if (u) openDelete(u);
  });
  $('adm-del-confirm').addEventListener('input', () => {
    $('adm-del-go').disabled = !delTarget || $('adm-del-confirm').value.trim().toLowerCase() !== delTarget.username.toLowerCase();
  });
  $('adm-del-confirm').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !$('adm-del-go').disabled) doDelete(); });
  $('adm-del-go').addEventListener('click', doDelete);
  $('adm-del-cancel').addEventListener('click', () => { $('adm-del-cancel').textContent = 'Vazgeç'; closeDelete(); });
  $('adm-del-modal').addEventListener('click', (e) => { if (e.target === $('adm-del-modal')) closeDelete(); });
  $('adm-gen').addEventListener('click', () => { $('adm-newpass').value = genPassword(); });
  $('adm-copy').addEventListener('click', async () => {
    const v = $('adm-newpass').value; if (!v) return;
    try { await navigator.clipboard.writeText(v); $('adm-copy').textContent = 'Kopyalandı'; }
    catch (e) { $('adm-newpass').select(); document.execCommand && document.execCommand('copy'); $('adm-copy').textContent = 'Kopyalandı'; }
    setTimeout(() => { $('adm-copy').textContent = 'Kopyala'; }, 1500);
  });
  $('adm-cancel').addEventListener('click', closeModal);
  $('adm-save').addEventListener('click', savePassword);
  $('adm-newpass').addEventListener('keydown', (e) => { if (e.key === 'Enter') savePassword(); });
  $('adm-modal').addEventListener('click', (e) => { if (e.target === $('adm-modal')) closeModal(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { closeModal(); closeDelete(); } });

  if (!localStorage.getItem(TOKEN_KEY)) showGate('Oturum gerekli', 'Önce uygulamada yönetici hesabınızla giriş yapın, sonra bu sayfaya dönün.', '/', 'Giriş yap');
  else { load(); setInterval(() => { if (!document.hidden && target === null && delTarget === null) load(); }, 30000); }
})();
