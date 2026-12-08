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
  - Add **Note Frames** (auto-saving rich text with size/bold/italic formatting) and **Task List Frames** (1–3 columns, custom border colors, drag & resize from any edge/corner, plus 1-click **Auto Arrange**).
- **Tasks, Subtasks & Completion Timestamps:**
  - Quick-add tasks right at the top of any list (supports multi-line / comma paste and inline `#tag` parsing); newly added tasks appear right at the top.
  - 1-level **Subtasks** (`↳` or `Tab` / `Shift+Tab`) with drag-and-drop reordering (`⋮⋮`) within lists and across list frames.
  - Ticking a task records its **exact completion date & time** (e.g. `✔ 8 Dec 2026, 08:30 (2m ago)`).
  - Confirmation popup before deleting pages, frames, tasks, or tags — plus Undo toasts.
- **Smart Multi-Tag System:**
  - Attach one or multiple tags to any task via `🏷️` or inline `#tag`.
  - Top **Tag Filter Bar** shows open (uncompleted) task counts per tag, supports **multi-select** with **AND (Intersection)** / **OR (Union)** logic, and a **`✓ Completed`** toggle (uncompleted tasks only by default).
  - **Drag & drop** tags in the bar to prioritize your most important tags; edit tag names/colors globally across all tasks.
  - **Split into New List (`✂️`):** Detach tag-filtered tasks from their current list(s) into a brand-new Task List frame in one click (with Undo).
- **Page-Wide & Per-Frame Search:**
  - Header search (`Ctrl+K`) searches notes, tasks, and tags across the active page; per-frame search (`🔍`) filters a single list or steps through matches inside a note frame.
- **Bilingual UI, Themes & Backup:**
  - Instant **EN / TR** language switch and **Dark / Light** theme toggle.
  - 1-click **JSON Backup Export (`⬇`) & Import (`⬆`)** with *Merge* and *Full Restore* modes.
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
cd /opt/selfnote && git pull && npm install --omit=dev && sudo systemctl restart selfnote
```

---

<a id="-türkçe"></a>
## 🇹🇷 Türkçe

**SelfNote**; **Node.js 22**, **Express**, **SQLite (`node:sqlite`)** ve modern **HTML5/CSS/JS** ile geliştirilmiş, kendi sunucunuzda barındırabileceğiniz hızlı ve güvenli kişisel not & görev yönetim çalışma alanıdır.

### 🌟 Öne Çıkan Özellikler

- **Serbest Tuval Sayfalar & Çerçeveler:**
  - Birden fazla **Sayfa** oluşturup açılır-kapanır sol menüden yönetin (*Her Zaman Açık*, *İstediğimde Aç*, *Kapalı Kalsın* radio modları).
  - Üst çubuktaki ikonlu **Not Ekle** ve **Liste Ekle** butonlarıyla otomatik kaydeden **Not Çerçeveleri** veya 1–3 kolonlu **Görev Listesi Çerçeveleri** ekleyin; istediğiniz yere sürükleyip boyutlandırın, renk ve yazı biçimi verin, **Otomatik Diz** ile toparlayın.
- **Görevler, Alt Görevler & Tamamlanma Saati:**
  - Listenin en üstündeki alandan hızlıca görev ekleyin (yeni görevler en üste gelir; çok satırlı yapıştırma ve `#etiket` yazımını destekler).
  - Tek seviye **Alt Görev** (`↳` veya `Tab` / `Shift+Tab`) ve sürükle-bırak (`⋮⋮`) ile liste içi / listeler arası görev sıralama.
  - Göreve tik attığınız an **tamamlanma tarih ve saati** kaydedilir ve rozet olarak görünür.
  - Sayfa, çerçeve, görev ve etiket silmeden önce **"Emin misiniz?" onay penceresi** ve ardından **Geri Al** bildirimi.
- **Akıllı Çoklu Etiket Sistemi:**
  - Her göreve `🏷️` ile veya `#etiket` yazarak birden fazla etiket atayın.
  - Üstteki **Etiket Filtre Barı** her etiket için yalnızca açık (tamamlanmayan) görev sayısını gösterir; **VE (Kesişim)** / **VEYA (Birleşim)** ve **`✓ Tamamlananlar`** seçeneği ile esnek filtreleme sunar.
  - Etiketleri sürükle-bırak ile önceliğinize göre sıralayın; adını veya rengini düzenlediğinizde tüm görevler anında güncellenir.
  - **Ayrı Görev Listesi Oluştur (`✂️`):** Etiketle filtrelenen görevleri tek tıkla mevcut listelerinden koparıp yeni bir görev listesi çerçevesine taşıyın (Geri Al destekli).
- **Genel Sayfa & Çerçeve İçi Arama:**
  - Üst çubuktan (`Ctrl+K`) aktif sayfadaki tüm not, görev ve etiketlerde; çerçeve içindeki `🔍` ile yalnızca o listede veya not içinde eşleşmeler arasında gezerek arayın.
- **EN/TR Dil, Tema & Yedekleme:**
  - Anlık **EN / TR** dil değişimi ve **Karanlık / Aydınlık** tema desteği.
  - Tek tıkla **JSON Yedek İndir (`⬇`)** ve önizlemeli **Yedek İçe Aktar (`⬆`)** (*Birleştir* veya *Tam Geri Yükle*).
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
│   │   └── tags.js            # Shared tag normalization & sync helpers
│   └── routes/
│       ├── authRoutes.js      # Register, login, profile, password endpoints
│       ├── taskRoutes.js      # Task CRUD, reorder, export & import backup
│       ├── tagRoutes.js       # Tag CRUD & drag-drop reordering
│       └── pageRoutes.js      # Pages, frames, split-tasks, undo restore
├── public/
│   ├── index.html             # Responsive HTML5 SPA + SEO/Schema.org metadata
│   ├── css/styles.css         # Dark/Light theme & free-canvas styles
│   ├── js/                    # i18n.js, api.js, ui.js, pages.js, app.js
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
- All personal data stays in `./data/selfnote.db` (excluded from Git via `.gitignore`).

**TR**
- Şifreler **bcrypt** ile şifrelenir (asla düz metin olarak saklanmaz).
- Oturumlar **JWT (JSON Web Token)** ile korunur.
- Tüm kişisel verileriniz `./data/selfnote.db` dosyasında tutulur (`.gitignore` ile Git'ten hariç tutulmuştur).
