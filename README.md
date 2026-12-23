# SelfNote 📝✨

**Self-hosted, free-canvas personal workspace for notes, task lists, smart multi-tag filtering, and completion-time tracking.**

🌐 **Language / Dil:** [🇬🇧 English](#-english) · [🇹🇷 Türkçe](#-türkçe)

---

<a id="-english"></a>
## 🇬🇧 English

**SelfNote** is a fast, lightweight, self-hosted web application built with **Node.js 22**, **Express**, **SQLite (`node:sqlite`)**, and modern **HTML5/CSS/JS**. Organize your work across free-canvas pages, draggable & resizable note/task frames, smart tag filters, and completion timestamps — accessible anywhere on desktop and mobile (PWA-ready).

### 🌟 Key Features

- **Free-Canvas Pages & Frames:**
  - Create multiple **Pages** managed from a collapsible left sidebar with 3 display modes (*Always Open*, *Open on Hover*, *Keep Closed*).
  - Add **Note Frames** (auto-saving text with size/bold/italic formatting and a **`✓` Complete Note** toggle to hide finished notes by default) and **Task List Frames** (1–3 columns, custom border colors, drag & resize from any edge/corner, plus 1-click **Auto Arrange**).
- **Tasks, Subtasks & Follow-up Notes:**
  - Quick-add tasks right at the top of any list (supports multi-line / comma paste and inline `#tag` parsing); newly added tasks appear right at the top and **automatically inherit active filter tags**.
  - 1-level **Subtasks** (`↳` or `Tab` / `Shift+Tab`) with drag-and-drop reordering (`⋮⋮`) within lists and across list frames.
  - **Follow-up Notes (`💬`):** Attach a newest-first chronological log of updates/meeting notes to any task, with a **hover preview** showing the latest note. Enforces strict **author-only ownership** — nobody can edit or delete another user's note.
  - Ticking a task records its **exact completion date & time** (e.g. `✔ 8 Dec 2026, 08:30 (2m ago)`); completed tasks stay hidden unless **`✓ Completed`** is toggled on.
  - Confirmation popup before deleting pages, frames, tasks, notes, or tags — plus Undo toasts.
- **Role-Based Frame Sharing & Collaboration (`👥`):**
  - Share any individual **Note** or **Task List** frame with one or multiple registered users from a searchable picker, and update roles or revoke access live.
  - **4 permission levels:**
    - **`Read-only (Viewer)`:** View frame, tasks, tags, follow-up notes, search & filter (non-editable static view — clicking never opens an input).
    - **`Commenter`:** Read + add follow-up notes and edit/delete only their own notes.
    - **`Editor`:** Edit existing tasks (title, toggle, star, tags, formatting, in-frame reorder), add/manage their own follow-up notes, or edit note content & formatting — **cannot** add or delete tasks.
    - **`Full Control`:** Editor + add/delete tasks & subtasks (new tasks belong to the frame owner).
  - **Owner-only safeguards:** Frame deletion, share management, frame title/color/columns/position/size, and note completion stay strictly owner-only — even `Full Control` recipients cannot delete the frame.
  - **Per-screen local resizing:** Recipients can resize shared frames on their own screen (`localStorage`) without affecting the owner's saved layout or dimensions.
  - **Shared Frame Change History (`🕒`):** Available exclusively on shared frames (zero overhead on private frames). Popup displays who made each change, when, and red/green (`−` / `+`) before/after diffs (line-level diffs for notes), with rapid-edit coalescing and a user filter.
- **Smart Multi-Tag System:**
  - Attach one or multiple tags to any task via `🏷️` or inline `#tag`.
  - Top **Tag Filter Bar** shows open (uncompleted) task counts per tag, automatically hides tags with no open tasks unless **`✓ Completed`** is active, and supports **multi-select** with **AND (Intersection)** / **OR (Union)** logic.
  - On shared frames, **Quick add** suggests the tags already used in that shared frame (the owner's frame tags) instead of unrelated personal tags.
  - **Drag & drop** tags in the bar to prioritize your most important tags; edit tag names/colors globally across all tasks.
  - **Split into New List (`✂️`):** Detach tag-filtered tasks from their current list(s) into a brand-new Task List frame in one click (with Undo).
- **Excel Report & Performance Analytics:**
  - 1-click **`.xlsx` Excel Export** generating one sheet per frame (with creation/completion timestamps, tags, and follow-up notes) plus a **Performance** sheet featuring native Excel charts.
- **Page-Wide & Per-Frame Search:**
  - Header search (`Ctrl+K`) searches notes, tasks, and tags across the active page; per-frame search (`🔍`) filters a single list or steps through highlighted matches inside a note frame (including read-only shared notes).
- **Bilingual UI, Themes, Backup & Admin Panel:**
  - Instant **EN / TR** language switch and **Dark / Light** theme toggle.
  - 1-click **JSON Backup Export (`⬇`) & Import (`⬆`)** with *Merge* and *Full Restore* modes.
  - Built-in **Admin Panel** (`/admin.html`) for user activity overview and account management, plus self-service **Change Password** in the profile menu (revokes older sessions).
- **Zero External Database Required:**
  - Uses Node.js 22's built-in **SQLite** in WAL mode (`./data/selfnote.db`), with **bcrypt** password hashing and **JWT** authentication.

### 🚀 Quick Start

#### Requirements
- **Node.js 22.12+**

#### Run Locally
```bash
git clone https://github.com/ehafizoglu/selfnote.git
cd selfnote
npm install
npm start
```
Open **`http://localhost:3000`** in your browser. *(On Windows, you can also double-click `start.bat`.)*

#### Deploy on a Linux VPS (Ubuntu / Debian)
```bash
git clone https://github.com/ehafizoglu/selfnote.git /opt/selfnote
cd /opt/selfnote
sudo bash deploy/install.sh
```
The installer sets up Node.js 22, generates a secure `.env`, installs production dependencies, and enables a `systemd` service (`selfnote`). See [`deploy/SETUP.md`](deploy/SETUP.md) for Nginx + HTTPS (Let's Encrypt) and Docker instructions.

#### Update a Running VPS
```bash
cd /opt/selfnote && git pull && npm ci --omit=dev && sudo systemctl restart selfnote
```

---

<a id="-türkçe"></a>
## 🇹🇷 Türkçe

**SelfNote**; **Node.js 22**, **Express**, **SQLite (`node:sqlite`)** ve modern **HTML5/CSS/JS** ile geliştirilmiş, kendi sunucunuzda barındırabileceğiniz hızlı ve güvenli kişisel not & görev yönetim çalışma alanıdır.

### 🌟 Öne Çıkan Özellikler

- **Serbest Tuval Sayfalar & Çerçeveler:**
  - Birden fazla **Sayfa** oluşturup açılır-kapanır sol menüden yönetin (*Her Zaman Açık*, *İstediğimde Aç*, *Kapalı Kalsın* radio modları).
  - Üst çubuktaki ikonlu **Not Ekle** ve **Liste Ekle** butonlarıyla otomatik kaydeden **Not Çerçeveleri** (bittiğinde gizlemek için **`✓` Tamamlandı** seçeneğiyle) veya 1–3 kolonlu **Görev Listesi Çerçeveleri** ekleyin; istediğiniz yere sürükleyip boyutlandırın, renk ve yazı biçimi verin, **Otomatik Diz** ile toparlayın.
- **Görevler, Alt Görevler & Takip Notları:**
  - Listenin en üstündeki alandan hızlıca görev ekleyin (yeni görevler en üste gelir; çok satırlı yapıştırma, `#etiket` yazımı ve **aktif filtre etiketlerini otomatik atama** desteklenir).
  - Tek seviye **Alt Görev** (`↳` veya `Tab` / `Shift+Tab`) ve sürükle-bırak (`⋮⋮`) ile liste içi / listeler arası görev sıralama.
  - **Takip Notları (`💬`):** Her görev için en son girilen en üstte görünecek şekilde görüşme/gelişme notları tutun; ikon üzerine gelindiğinde **son not önizlemesi** açılır. **Katı yazar sahipliği** uygulanır: kimse başkasının yazdığı notu düzenleyemez veya silemez.
  - Göreve tik attığınız an **tamamlanma tarih ve saati** kaydedilir; **`✓ Tamamlananlar`** seçili değilse tamamlanan görevler gizli tutulur.
  - Sayfa, çerçeve, görev, not ve etiket silmeden önce **"Emin misiniz?" onay penceresi** ve ardından **Geri Al** bildirimi.
- **Rol Tabanlı Çerçeve Paylaşımı & İş Birliği (`👥`):**
  - İstediğiniz **Not** veya **Görev Listesi** çerçevesini aranabilir kullanıcı listesinden bir veya birden fazla kişiyle paylaşın, yetkilerini anlık güncelleyin veya paylaşımı kaldırın.
  - **4 yetki düzeyi:**
    - **`Salt Okunur (Viewer)`:** Çerçeveyi, görevleri, etiketleri ve takip notlarını görür; arama ve filtreleme yapar (salt okunur görünümde tıklanınca düzenleme kutusu/imleç açılmaz).
    - **`Yorumcu (Commenter)`:** Okuma + takip notu ekleyip yalnızca kendi yazdığı notları düzenleyip silebilir.
    - **`Düzenleyici (Editor)`:** Mevcut görevleri düzenler (başlık, tik, yıldız, etiket, biçim, çerçeve içi sıralama), kendi takip notlarını yönetir ve not çerçevesi içeriğini düzenler; **görev ekleyip silemez**.
    - **`Tam Kontrol (Full Control)`:** Düzenleyici + görev/alt görev ekleyip silebilir (eklenen görevler çerçeve sahibine ait kaydedilir).
  - **Sahip-özel korumalar:** Çerçeve silme, paylaşım yönetimi, başlık/renk/kolon/konum/boyut ve not tamamlama yalnızca çerçeve sahibine açıktır; `Tam Kontrol` dahil hiçbir paylaşılan kullanıcı çerçeveyi silemez.
  - **Ekran bazlı yerel boyutlandırma:** Paylaşılan kişiler çerçeveyi kendi ekranında boyutlandırabilir (`localStorage`); çerçeve sahibinin kendi ekranındaki boyutlar değişmez.
  - **Değişiklik Tarihçesi (`🕒`):** Yalnızca paylaşılan çerçevelerde görünür (kişisel çerçevelerde kayıt tutulmaz). Kim, ne zaman, neyi değiştirdi bilgisini kırmızı/yeşil (`−` / `+`) diff önizlemesiyle (notlarda satır bazlı diff), kullanıcı filtresiyle ve ardışık düzenlemeleri birleştirerek gösterir.
- **Akıllı Çoklu Etiket Sistemi:**
  - Her göreve `🏷️` ile veya `#etiket` yazarak birden fazla etiket atayın.
  - Üstteki **Etiket Filtre Barı** her etiket için yalnızca açık (tamamlanmayan) görev sayısını gösterir; açık görevi kalmayan etiketleri **`✓ Tamamlananlar`** seçili değilse otomatik gizler ve **VE (Kesişim)** / **VEYA (Birleşim)** filtresi sunar.
  - Paylaşılan çerçevelerde **Hızlı ekle (Quick add)** önerileri alıcının kendi etiketleri yerine **o çerçevede daha önce kullanılan etiketleri** getirir.
  - Etiketleri sürükle-bırak ile önceliğinize göre sıralayın; adını veya rengini düzenlediğinizde tüm görevler anında güncellenir.
  - **Ayrı Görev Listesi Oluştur (`✂️`):** Etiketle filtrelenen görevleri tek tıkla mevcut listelerinden koparıp yeni bir görev listesi çerçevesine taşıyın (Geri Al destekli).
- **Excel Raporu & Performans Analizi:**
  - Tek tıkla **`.xlsx` Excel Raporu**: her çerçeve ayrı bir sekmede (oluşturulma/tamamlanma tarihleri, etiketler ve takip notlarıyla) ve grafikli **Performans** sekmesiyle indirilir.
- **Genel Sayfa & Çerçeve İçi Arama:**
  - Üst çubuktan (`Ctrl+K`) aktif sayfadaki tüm not, görev ve etiketlerde; çerçeve içindeki `🔍` ile yalnızca o listede veya not içinde vurgulu eşleşmeler arasında gezerek arayın (salt okunur paylaşılan notlar dahil).
- **EN/TR Dil, Tema, Yedekleme & Yönetim Paneli:**
  - Anlık **EN / TR** dil değişimi ve **Karanlık / Aydınlık** tema desteği.
  - Tek tıkla **JSON Yedek İndir (`⬇`)** ve önizlemeli **Yedek İçe Aktar (`⬆`)** (*Birleştir* veya *Tam Geri Yükle*).
  - Kullanıcı aktivite özeti ve hesap yönetimi için yerleşik **Yönetim Paneli** (`/admin.html`) ve profil menüsünde eski oturumları iptal eden **Şifre Değiştir** özelliği.
- **Harici Veritabanı Gerektirmez:**
  - Node.js 22 dahili **SQLite** (WAL modu, `./data/selfnote.db`), **bcrypt** şifreleme ve **JWT** oturum güvenliği.

### 🚀 Hızlı Başlangıç

#### Yerel Çalıştırma (Node.js 22.12+)
```bash
git clone https://github.com/ehafizoglu/selfnote.git
cd selfnote
npm install
npm start
```
Tarayıcıda **`http://localhost:3000`** adresini açın *(Windows'ta `start.bat` dosyasına çift tıklayabilirsiniz)*.

#### Linux VPS Kurulumu (Ubuntu / Debian)
```bash
git clone https://github.com/ehafizoglu/selfnote.git /opt/selfnote
cd /opt/selfnote
sudo bash deploy/install.sh
```
Nginx + SSL (Let's Encrypt) ve detaylı kurulum adımları için [`deploy/SETUP.md`](deploy/SETUP.md) dosyasına bakın.

---

## 📁 Project Structure / Proje Yapısı

```text
SelfNote/
├── src/
│   ├── server.js              # Express server, security headers, dynamic sitemap
│   ├── db.js                  # SQLite (node:sqlite) schema & auto-migrations
│   ├── middleware/
│   │   ├── auth.js            # JWT authentication middleware
│   │   └── lang.js            # EN/TR API message localization
│   ├── utils/
│   │   ├── blockHistory.js    # Shared frame change history logging & queries
│   │   ├── performance.js     # Task completion metrics & analytics
│   │   ├── shareAuth.js       # Role-based access control (read/comment/edit/full)
│   │   ├── tags.js            # Shared tag normalization & sync helpers
│   │   ├── taskNotes.js       # Task follow-up note helpers with author metadata
│   │   └── xlsxBuilder.js     # Zero-dependency .xlsx workbook & chart generator
│   └── routes/
│       ├── adminRoutes.js     # Admin panel user & activity endpoints
│       ├── authRoutes.js      # Register, login, profile, password endpoints
│       ├── taskRoutes.js      # Task CRUD, reorder, notes, export & import backup
│       ├── tagRoutes.js       # Tag CRUD & drag-drop reordering
│       └── pageRoutes.js      # Pages, frames, sharing, history, Excel export, split-tasks
├── public/
│   ├── index.html             # Responsive HTML5 SPA + SEO/Schema.org metadata
│   ├── admin.html             # Admin dashboard page
│   ├── css/styles.css         # Dark/Light theme & free-canvas styles
│   ├── js/                    # i18n.js, api.js, ui.js, pages.js, app.js, admin.js
│   ├── manifest.json          # PWA manifest
│   └── robots.txt             # Search engine & crawler rules
├── deploy/
│   ├── install.sh             # One-shot Ubuntu/Debian systemd installer
│   └── SETUP.md               # VPS, Nginx & SSL deployment guide
├── Dockerfile                 # Container deployment
└── package.json
```

## 🔒 Security / Güvenlik

**EN**
- Passwords are hashed with **bcrypt** (never stored in plain text).
- Sessions are secured with **JWT (JSON Web Tokens)**.
- Shared frame permissions (`read`, `comment`, `edit`, `full`) are strictly enforced server-side; frame deletion, sharing, and layout stay owner-only, and follow-up notes enforce strict **author-only edit/delete** ownership.
- All personal data stays in `./data/selfnote.db` (excluded from Git via `.gitignore`).

**TR**
- Şifreler **bcrypt** ile şifrelenir (asla düz metin olarak saklanmaz).
- Oturumlar **JWT (JSON Web Token)** ile korunur.
- Paylaşılan çerçeve yetkileri (`read`, `comment`, `edit`, `full`) sunucu tarafında sıkı biçimde doğrulanır; çerçeve silme, paylaşım ve düzen ayarları sadece sahibine açıktır ve takip notlarında yalnızca **notun yazarı** düzenleme/silme yapabilir.
- Tüm kişisel verileriniz `./data/selfnote.db` dosyasında tutulur (`.gitignore` ile Git'ten hariç tutulmuştur).
