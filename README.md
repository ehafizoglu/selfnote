# SelfNote 📝✨

Modern, güvenli, her cihazdan erişilebilir ve tamamlanma saati takipli kişisel not ve görev yönetim web uygulaması.

---

## 🌟 Öne Çıkan Özellikler

1. **İnternet ve Mobil Uyumlu (Responsive & PWA)**:
   - Masaüstü, tablet ve cep telefonlarından kusursuz görünüm.
   - PWA (Progressive Web App) desteği ile telefonunuza uygulama gibi ("Ana Ekrana Ekle") kurulabilir.
2. **Kullanıcı Adı ve Şifre ile Güvenli Giriş**:
   - bcrypt ile 10 katmanlı şifreleme ve JWT tabanlı oturum mimarisi.
   - Her kullanıcının notları ve görevleri sadece kendine özeldir ve izoledir.
3. **Görev & Not Yönetimi (Task List)**:
   - Görev başlığı, detaylı notlar, kategoriler (İş, Kişisel, Çalışma vb.) ve öncelik seviyeleri (Acil, Yüksek, Orta, Düşük).
   - Hatırlatıcı / Bitiş tarihi desteği ve gecikmiş görev uyarıları.
4. **Sayfalar & Çerçeveler (Notion + masaüstü tarzı!)**:
   - Birden fazla **Sayfa** oluşturun; her sayfa bağımsız kullanılabilir.
   - Sayfa içine **Çerçeve (blok)** ekleyin: `📝 Not Çerçevesi` (otomatik kaydeden serbest metin) veya `☑️ Görev Listesi Çerçevesi` (sıralı mini görev listesi).
   - Çerçeveleri **başlıklarından tutup Windows masaüstü ikonları gibi sayfada istediğiniz yere sürükleyin** (konumunuz kaydedilir, sayfa yenilendiğinde aynen kalır).
   - "⤢ Otomatik Diz" butonu çerçeveleri grid düzenine toplar.
   - Görev listesi çerçevelerindeki görevler de tık atıldığında **tamamlanma saatini** kaydeder.
4. **Tik Atma & Tamamlanma Saati Takibi (Önemli İstek!)**:
   - Görev tamamlandığında daireye tıklayarak tik atılır.
   - Tik atıldığı an **tam tarih ve saat** (örn: `Bitiş: 15 Eki 2026, 16:45 (2 dk önce)`) kaydedilir ve görev kartında yeşil rozetle görüntülenir.
   - İstenildiğinde tik kaldırılarak görev tekrar aktif yapılabilir.
5. **Gelişmiş Filtreleme ve Arama**:
   - Tümü, Aktif Yapılacaklar, Tamamlananlar ve ⭐ Yıldızlı görev sekmeleri.
   - Anlık canlı arama ve akıllı sıralama (En yeni, En eski, Bitiş zamanına göre, Önceliğe göre).
6. **İstatistikler ve İlerleme**:
   - Toplam, bekleyen ve tamamlanan görev sayaçları ile canlı tamamlama oranı (% progress bar).
7. **Karanlık / Aydınlık Tema**:
   - Göz yormayan modern karanlık tema veya aydınlık mod arasında tek tıkla geçiş.
8. **Tek Tıkla Veri Yedekleme**:
   - Tüm notlarınızı ve kategorilerinizi JSON formatında bilgisayarınıza yedekleyebilirsiniz.

---

## 🚀 Hızlı Başlangıç

### Yöntem 1: Çift Tıklayarak Başlatma (Windows)
Klasör içindeki **`start.bat`** dosyasına çift tıklayın:
- Gerekli paketleri kontrol eder.
- Sunucuyu başlatır ve tarayıcınızı otomatik açar (`http://localhost:3000`).

---

### Yöntem 2: Komut Satırından Başlatma
```bash
npm install
npm start
```
Tarayıcınızda açın: **`http://localhost:3000`**

---

## 🌐 İnternet Üzerinden "Her Daim" Nasıl Erişilir?

Uygulamanıza dışarıdan (iş yerinden, sokaktan, mobil veri ile telefonunuzdan) erişmek için 3 pratik seçenek mevcuttur:

### Seçenek A: Tek Tıkla Canlı İnternet Linki (start-tunnel.bat)
Bilgisayarınız açıkken dışarıdan hemen erişmek için:
1. Klasördeki **`start-tunnel.bat`** dosyasına çift tıklayın.
2. Ekranda size özel güvenli bir HTTPS internet linki oluşturulacaktır (Örn: `https://xxxx.loca.lt`).
3. Bu linki telefonunuzun tarayıcısına yazarak dilediğiniz yerden notlarınıza ulaşabilirsiniz!

### Seçenek B: Ev / Ofis Wi-Fi Ağı Üzerinden Telefonda Açma
Bilgisayarınız ve telefonunuz aynı Wi-Fi ağına bağlıyken:
- Sunucu açıldığında konsolda yazan yerel IP adresini (Örn: `http://192.168.1.50:3000`) telefonunuzun tarayıcısına yazarak doğrudan bağlanabilirsiniz.

### Seçenek C: 7/24 Ücretsiz Bulutta Barındırma (Render / Railway / Fly.io)
Bilgisayarınızı açık tutmak istemiyorsanız projeyi ücretsiz olarak buluta yükleyebilirsiniz:
1. Projeyi bir GitHub reponuza yükleyin.
2. [Render.com](https://render.com) veya [Railway.app](https://railway.app) üzerinde ücretsiz hesap açın.
3. "New Web Service" seçip reponuzu bağlayın.
4. Start Command olarak `npm start` belirtin. Size ömür boyu aktif `https://projeniz.onrender.com` şeklinde ücretsiz bir web sitesi adresi verilecektir!

---

## 📁 Proje Dizin Yapısı

```
SelfNote/
├── src/
│   ├── server.js          # Express sunucusu & rota yapılandırması
│   ├── db.js              # SQLite veritabanı & tablolar
│   ├── middleware/
│   │   └── auth.js        # JWT kimlik doğrulama katmanı
│   └── routes/
│       ├── authRoutes.js  # Giriş, kayıt ve profil API'leri
│       ├── taskRoutes.js  # Görev CRUD, tik atma ve tamamlama saati API'leri
│       └── pageRoutes.js  # Sayfa & çerçeve API'leri (not / görev listesi blokları, serbest konum)
├── public/
│   ├── index.html         # Modern HTML5 tek sayfa arayüz
│   ├── css/
│   │   └── styles.css     # Responsive modern CSS ve karanlık/aydınlık tema
│   ├── js/
│   │   ├── api.js         # API istemcisi ve token yönetimi
│   │   ├── ui.js          # Görev kartları, saat biçimlendirme ve bildirimler
│   │   ├── pages.js       # Sayfalar & çerçeveler (not / görev listesi blokları)
│   │   └── app.js         # Uygulama kontrolleri ve olay dinleyicileri
│   └── manifest.json      # Telefonlara uygulama olarak kurulabilirlik (PWA)
├── start.bat              # Windows yerel başlatıcı
├── start-tunnel.bat       # Dış internet tüneli başlatıcı
├── Dockerfile             # Bulut ve konteyner dağıtım yapılandırması
└── package.json           # Bağımlılıklar ve npm scriptleri
```

---

## 🔒 Güvenlik Notları
- Şifreler düz metin olarak asla tutulmaz; **bcrypt** algoritmasıyla hash'lenir.
- Oturumlar **JWT (JSON Web Token)** ile güven altına alınmıştır.
- Veritabanı dosyanız `./data/selfnote.db` altında güvenle saklanır.
