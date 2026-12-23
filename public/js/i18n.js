// Dil seçimi: varsayılan İngilizce
let LANG = localStorage.getItem('selfnote_lang') === 'tr' ? 'tr' : 'en';
const L = (tr, en) => (LANG === 'tr' ? tr : en);
const LOC = () => L('tr-TR', 'en-GB');
const P = (n, word) => `${n} ${word}${Number(n) === 1 ? '' : 's'}`;
document.documentElement.lang = LANG;

const I18N = (() => {
  const DICT = {
  "📑 Sayfa Menüsü": "📑 Page Menu",
  "Sayfalar": "Pages",
  "Aktif Sayfa": "Active Page",
  "Aktif sayfayı Excel raporu olarak indir (.xlsx)": "Download active page as Excel report (.xlsx)",
  "Excel Raporu İndir": "Download Excel Report",
  "Excel": "Excel",
  "📝 Görev Notları": "📝 Task Notes",
  "Yeni not / görüşme detayı yazın... (Enter: ekle, Shift+Enter: alt satır)": "Write a follow-up note... (Enter: add, Shift+Enter: new line)",
  "En son eklenen not en üstte görünür": "Newest notes appear at the top",
  "＋ Not Ekle": "＋ Add Note",
  "Tüm Çerçevelerin Biçimi": "Format All Frames",
  "Otomatik Diz": "Auto Arrange",
  "Sayfayı Sil": "Delete Page",
  "Menü Görünümü": "Menu Display",
  "Her Zaman Açık": "Always Open",
  "Solda sabit kalır": "Stays pinned on the left",
  "İstediğimde Aç": "Open When I Want",
  "Sol kenara gelince açılır": "Opens at the left edge",
  "Kapalı Kalsın": "Keep Closed",
  "Sadece ☰ butonuyla açılır": "Opens only with ☰",
  "Henüz sayfa bulunmuyor": "No pages yet",
  "Sol menüdeki \"＋ Yeni Sayfa\" butonuyla ilk sayfanızı oluşturun. Sayfa içine not ve görev listesi çerçeveleri ekleyebilirsiniz.": "Create your first page with \"＋ New Page\" in the left menu. Then add note and task list frames to it.",
  "🏷️ Etiketler:": "🏷️ Tags:",
  "VE (Kesişim)": "AND (all)",
  "VEYA (Birleşim)": "OR (any)",
  "✓ Tamamlananlar": "✓ Completed",
  "Seçiliyse tamamlanan görevler de görünür; seçili değilse gizlenir": "When selected, completed tasks are shown; otherwise hidden",
  "✂️ Ayrı Görev Listesi Oluştur": "✂️ Split into New List",
  "✕ Temizle": "✕ Clear",
  "📝 Not Çerçevesi Ekle": "📝 Add Note Frame",
  "☑️ Görev Listesi Çerçevesi Ekle": "☑️ Add Task List Frame",
  "Çerçeve Ekle": "Add Frame",
  "Not Çerçevesi Ekle": "Add Note Frame",
  "Görev Listesi Çerçevesi Ekle": "Add Task List Frame",
  "Not Ekle": "Add Note",
  "Liste Ekle": "Add List",
  "Kompakt": "Compact",
  "Normal": "Normal",
  "Görünüm yoğunluğu: Kompakt / Normal": "View density: Compact / Normal",
  "Görünüm Yoğunluğu": "View Density",
  "Çerçeveleri ekrana sığdır / Otomatik diz": "Fit frames to screen / Auto arrange",
  "Ekrana Sığdır": "Fit to Screen",
  "Detaylı Görev Ekle": "Add Detailed Task",
  "Başlık / Görev Adı": "Title / Task Name",
  "Not / Açıklama Detayları": "Notes / Description",
  "Etiketler": "Tags",
  "(Enter veya virgül ile birden fazla ekleyebilirsiniz)": "(add several with Enter or a comma)",
  "Kategori": "Category",
  "Genel": "General",
  "Öncelik Seviyesi": "Priority",
  "🌱 Düşük": "🌱 Low",
  "⚡ Orta": "⚡ Medium",
  "🔥 Yüksek": "🔥 High",
  "🚨 Acil": "🚨 Urgent",
  "Bitiş / Hatırlatıcı Tarihi": "Due / Reminder Date",
  "⭐ Önemli / Yıldızlı Görev": "⭐ Important / Starred",
  "Vazgeç": "Cancel",
  "Kaydet": "Save",
  "Yeni Kategori Oluştur": "New Category",
  "Kategori Adı": "Category Name",
  "Renk Seç": "Pick a Color",
  "İptal": "Cancel",
  "Kategori Ekle": "Add Category",
  "📤 Yedek İçe Aktar (JSON)": "📤 Import Backup (JSON)",
  "SelfNote Yedek Dosyası Seçin (.json)": "Choose a SelfNote backup file (.json)",
  "Dosya seçmek için tıklayın": "Click to choose a file",
  "veya": "or drag a",
  "yedek dosyasını buraya sürükleyin": "backup file here",
  "İçe Aktarma Yöntemi": "Import Method",
  "Mevcut Verilerin Üzerine Ekle (Birleştir)": "Add to Current Data (Merge)",
  "Mevcut sayfalarınız ve görevleriniz korunur, yedek yenileri olarak eklenir.": "Your pages and tasks are kept; the backup is added as new items.",
  "Mevcut Verileri Sil ve Yedekten Geri Yükle": "Delete Current Data and Restore",
  "⚠️ Tüm mevcut sayfa, çerçeve, görev ve etiketler silinip yedek birebir yüklenir.": "⚠️ All pages, frames, tasks and tags are deleted, then the backup is loaded.",
  "İçe Aktar": "Import",
  "Silme Onayı": "Confirm Delete",
  "Evet, Sil": "Yes, Delete",
  "🏷️ Etiketi Düzenle": "🏷️ Edit Tag",
  "Etiket Adı": "Tag Name",
  "Etiket Rengi": "Tag Color",
  "🗑 Etiketi Sil": "🗑 Delete Tag",
  "Sol menüyü aç / kapat": "Open / close left menu",
  "Menü": "Menu",
  "Sayfada ara (not, görev, etiket)... Ctrl+K": "Search page (notes, tasks, tags)... Ctrl+K",
  "Aramayı temizle (Esc)": "Clear search (Esc)",
  "Temayı Değiştir": "Change theme",
  "Tema": "Theme",
  "Yedek İndir (JSON)": "Download backup (JSON)",
  "Yedek İndir": "Download backup",
  "Yedek İçe Aktar (JSON Yükle)": "Import backup (load JSON)",
  "Yedek İçe Aktar": "Import backup",
  "Menüyü açmak için üzerine gelin veya tıklayın": "Hover or click to open the menu",
  "Sol menüyü aç": "Open left menu",
  "Sayfa Menüsü": "Page menu",
  "Menüyü Kapat": "Close menu",
  "Sayfa başlığı...": "Page title...",
  "Bu sayfadaki TÜM görevler ve not çerçeveleri için yazı biçimi (boyut / kalın / italik)": "Text format for ALL tasks and notes on this page (size / bold / italic)",
  "Çerçeveleri üst üste bindirmeden otomatik sırala": "Arrange frames without overlap",
  "Sol menü davranışı": "Left menu behavior",
  "Çoklu etiket filtresi ilişkisi": "How multiple tag filters combine",
  "Kesişim (AND): Seçili TÜM etiketlere sahip görevleri gösterir": "AND: shows tasks that have ALL selected tags",
  "Birleşim (OR): Seçili etiketlerden HERHANGİ BİRİNE sahip görevleri gösterir": "OR: shows tasks that have ANY selected tag",
  "Seçili etiketlere uyan görevleri mevcut listelerinden koparıp yeni bir Görev Listesi çerçevesi oluşturur": "Moves tasks matching the selected tags into a new task list",
  "Seçili etiketleri temizle": "Clear selected tags",
  "Kapat": "Close",
  "Örn: Raporu tamamla": "e.g. Finish the report",
  "Görev ile ilgili eklemek istediğiniz detaylar, linkler veya notlar...": "Details, links or notes for this task...",
  "Etiket yazın (örn: acil, iş)...": "Type a tag (e.g. urgent, work)...",
  "Yeni Kategori Ekle": "Add new category",
  "Örn: Finans, Sağlık...": "e.g. Finance, Home...",
  "Yeni etiket adı...": "New tag name...",
  "Etiketi tüm görevlerden kalıcı olarak sil": "Remove this tag from all tasks permanently",
  "Kişisel Görev & Not Defteriniz": "Your personal task and note book",
  "Giriş Yap": "Sign In",
  "Yeni Kayıt": "Register",
  "Kullanıcı Adı": "Username",
  "Şifre": "Password",
  "Adınız / Rumuz (İsteğe Bağlı)": "Name / Nickname (optional)",
  "Hesap Oluştur": "Create Account",
  "🔒 Bilgileriniz güvenle şifrelenir ve size özel saklanır.": "🔒 Your password is encrypted and your data is private to you.",
  "kullanici_adiniz": "your_username",
  "En az 3 karakter": "At least 3 characters",
  "En az 6 karakter": "At least 6 characters",
  "Örn: Eren": "e.g. Alex",
  "Yönetim Paneli": "Admin Panel",
  "Hesap menüsü": "Account menu",
  "Çıkış": "Sign out",
  "Çıkış Yap": "Sign out",
  "Kullanıcı": "User",
  "👥 Çerçeveyi Paylaş": "👥 Share Frame",
  "🛡️ Her kullanıcı için yetki düzeyi seçebilirsiniz. Çerçevenin kendisi hiçbir paylaşılan kullanıcı tarafından silinemez.": "🛡️ Choose a permission level per user. Shared users can never delete the frame itself.",
  "Yetki düzeyi": "Permission level",
  "🔒 Salt Okunur (Viewer)": "🔒 Read-only (Viewer)",
  "💬 Yorumcu (Sadece Not)": "💬 Commenter (Notes only)",
  "✏️ Düzenleyici (Ekle/Sil Yok)": "✏️ Editor (No add/delete)",
  "⚡ Tam Kontrol (Görev Ekle/Sil)": "⚡ Full Control (Tasks)",
  "Kullanıcı Seç": "Select Users",
  "Seçilenlerle Paylaş": "Share with Selected",
  "Listede ara...": "Filter users...",
  "Paylaşılan Kişiler": "Shared With",
  "🕒 Değişiklik Tarihçesi": "🕒 Change History",
  "Tarihçeyi yenile": "Refresh history",
  "Kullanıcıya göre filtrele": "Filter by user",
  "Şifre Değiştir": "Change Password",
  "🔑 Şifre Değiştir": "🔑 Change Password",
  "Mevcut Şifre": "Current Password",
  "Yeni Şifre": "New Password",
  "Yeni Şifre (Tekrar)": "Confirm New Password",
  "Yeni şifrenizi tekrar girin": "Re-enter your new password",
  "Şifreyi Güncelle": "Update Password"
};
  const slots = [];
  // Yalnızca sayfadaki sabit metinler kaydedilir (kullanıcı verisi henüz çizilmemişken)
  function collect() {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      if (node.parentElement.closest('script,style')) continue;
      const raw = node.nodeValue, key = raw.trim().replace(/\s+/g, ' ');
      if (DICT[key]) {
        const n = node, pre = raw.match(/^\s*/)[0], post = raw.match(/\s*$/)[0];
        slots.push(() => { n.nodeValue = pre + L(key, DICT[key]) + post; });
      }
    }
    document.querySelectorAll('[title],[placeholder],[aria-label]').forEach(el => {
      for (const attr of ['title', 'placeholder', 'aria-label']) {
        const key = (el.getAttribute(attr) || '').trim().replace(/\s+/g, ' ');
        if (DICT[key]) slots.push(() => el.setAttribute(attr, L(key, DICT[key])));
      }
    });
  }
  function apply() {
    document.documentElement.lang = LANG;
    document.title = L('SelfNote — Not ve Görev Panosu', 'SelfNote — Notes and Task Board');
    slots.forEach(fn => fn());
    document.querySelectorAll('.lang-btn').forEach(b => {
      b.classList.toggle('active', b.dataset.lang === LANG);
      b.setAttribute('aria-pressed', b.dataset.lang === LANG);
    });
  }
  function set(lang) { LANG = lang; localStorage.setItem('selfnote_lang', lang); apply(); }
  return { collect, apply, set };
})();
