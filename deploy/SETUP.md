# SelfNote — Linux VPS Kurulum Kılavuzu

Bu kılavuz; Ubuntu 22.04/24.04 veya Debian 12 tabanlı bir VPS'e SelfNote'u yüklemeyi açıklar.

## Klasörde ne var?

```
selfnote-deploy-<TARIH>.zip   Yüklenecek paket (node_modules ve .env olmadan)
deploy/install.sh             Sunucuda tek komutla kuran betik
```

## Aşama 1 — Sunucuya GitHub'dan indirme (ÖNERİLEN)

Sunucuda SSH ile bağlanıp reponuzu doğrudan klonlayın:

```bash
sudo apt update -y
sudo apt install -y git ca-certificates curl
sudo mkdir -p /opt/selfnote
sudo chown "$USER:$USER" /opt/selfnote
git clone https://github.com/ehafizoglu/selfnote.git /opt/selfnote
cd /opt/selfnote
sudo bash deploy/install.sh
```

> Mevcut bilgisayarınızdaki notları taşımak için uygulamadan **Yedek İndir (`⬇`)** ile `.json` yedeği alıp yeni sitede **Yedek İçe Aktar (`⬆`)** ile tek tıkla yükleyebilirsiniz (ya da `data/selfnote.db` dosyasını `scp` ile kopyalayabilirsiniz).

Güncelleme yapmak için sunucuda sadece:

```bash
cd /opt/selfnote && git pull && npm ci --omit=dev && sudo systemctl restart selfnote
```

> `npm ci --omit=dev` kullanmak sunucudaki `package-lock.json` dosyasını kirletmez. Servis yeniden başladığında tüm SQLite şema geçişleri (`block_shares` 4 seviyeli yetkiler, `block_history`, `task_notes`, `blocks.is_completed` vb.) **otomatik çalışır**; elle SQL çalıştırmanıza gerek yoktur.

---

## Alternatif Aşama 1 — Paketi bilgisayardan zip ile gönderme

Bu klasörde PowerShell açıp:

```powershell
scp selfnote-deploy-*.zip kullanici@VPS_IP_ADRESINIZ:~/
```

Mevcut veritabanınızı da taşımak isterseniz (TAVSİYE EDİLİR):

```powershell
scp D:\Ozel\Projeler\SelfNote\data\selfnote.db kullanici@VPS_IP_ADRESINIZ:~/
```

## Aşama 2 — Sunucuda kurulum

SSH ile VPS'e bağlanın, ardından:

```bash
sudo apt update -y
sudo apt install -y unzip ca-certificates

# Paketi aç
sudo mkdir -p /opt/selfnote
unzip -o ~/selfnote-deploy-*.zip -d /opt/selfnote
cd /opt/selfnote

# Mevcut veritabanınızı geri koyun (Aşama 1'de scp yaptıysanız)
mkdir -p data
cp ~/selfnote.db data/selfnote.db   # ya da: cp ~/selfnote.db data/

# Sihirli tek komut (Node 22 + .env + bağımlılıklar + systemd servisi)
sudo bash deploy/install.sh
```

Betik bitince:

- Sunucu otomatik başlar, makine yeniden açıldığında da kendiliğinden ayağa kalkar.
- Güvenli JWT anahtarı otomatik üretilir.

Kontrol:

```bash
curl http://localhost:3000/api/health
sudo systemctl status selfnote
```

Tarayıcıdan: `http://VPS_IP_ADRESINIZ:3000`

## Aşama 3 — Güvenlik & kalıcı erişim (TAVSİYE EDİLİR)

Port 3000'i doğrudan internete açmak yerine nginx + ücretsiz SSL kullanın
(domain'iniz VPS'e bakıyorsa):

```bash
sudo apt install -y nginx certbot python3-certbot-nginx
sudo ufw allow OpenSSH
sudo ufw allow 'Nginx Full'

sudo nano /etc/nginx/sites-available/selfnote
```

İçerik:

```nginx
server {
    listen 80;
    server_name alanadiniz.com;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

```bash
sudo ln -s /etc/nginx/sites-available/selfnote /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
sudo certbot --nginx -d alanadiniz.com
```

Artık `https://alanadiniz.com` adresinden erişilir. Bölge duvarında 3000'i kapatın:

```bash
sudo ufw deny 3000/tcp
sudo ufw enable
```

> Domain yoksa, port 3000'i açıp basit erişim de mümkündür:
> `sudo ufw allow 3000/tcp` — ama şifreleri HTTPS'siz göndermek risklidir,
> en kısa sürede SSL'e geçin.

## Günlük kullanım

| İşlem | Komut |
|---|---|
| Durum | `sudo systemctl status selfnote` |
| Başlat | `sudo systemctl start selfnote` |
| Durdur | `sudo systemctl stop selfnote` |
| Yeniden başlat | `sudo systemctl restart selfnote` |
| Canlı loglar | `sudo journalctl -u selfnote -f` |
| Hata logları | `sudo journalctl -u selfnote -e` |

## Yeni sürüm yüklemek için

1. Windows tarafında yeni `selfnote-deploy-*.zip` oluşturulur (aynı yöntem).
2. `scp` ile gönderin, sonra sunucuda:

```bash
cd /opt/selfnote
unzip -o ~/selfnote-deploy-*.zip -d /opt/selfnote
sudo systemctl restart selfnote
curl http://localhost:3000/api/health   # version alanı yeni işareti gösterecek
```

## Yedekleme

SQLite tek dosyadır — yedeği dosyayı kopyalamaktır:

```bash
sqlite3 data/selfnote.db ".backup 'backup-$(date +%F).db'"
# veya basitçe:
cp data/selfnote.db backup-$(date +%F).db
```

Öneri: günlük cron (`backups/` klasörünü önceden oluşturun):

```bash
mkdir -p /opt/selfnote/backups
```

```cron
# crontab -e
0 3 * * * sqlite3 /opt/selfnote/data/selfnote.db ".backup '/opt/selfnote/backups/selfnote-$(date +\%F).db'"
```

(SQLite WAL modunda veritabanı yazılırken tutarlılık için düz `cp` yerine `sqlite3 .backup` komutu en güvenlisidir.)

## Sorun giderme

| Belirti | Çözüm |
|---|---|
| `Endpoint bulunamadı` / alanlar yok sayılıyor | `sudo journalctl -u selfnote -e` — betik sürümü; `git pull`/zip güncelleyip yeniden başlatın |
| `'--experimental-sqlite'` yok | Node 22.12+ kurulu mu? `node -v` |
| 502 Bad Gateway | Servis çalışmıyor: `sudo systemctl restart selfnote` |
| `package-lock.json` merge çakışması | `cd /opt/selfnote && git checkout -- package-lock.json && git pull && npm ci --omit=dev && sudo systemctl restart selfnote` |
| Port çakışması `EADDRINUSE` | `PORT` değerini `.env`'den değiştirin, `sudo systemctl restart selfnote` |

---

## Yönetim Paneli & Şifre Değiştirme / Admin Panel (`/admin`)

**TR**
- Kullanıcı aktivite raporu ve şifre yönetimi paneli: `https://alanadiniz.com/admin`
- `/admin` erişimi için sunucudaki `/opt/selfnote/.env` dosyasına yönetici kullanıcı adlarını ekleyin (birden fazla için virgülle ayırın):

```env
ADMIN_USERNAMES=kullanici_adiniz
# İsteğe bağlı: günlük kayıt grafiği için UTC saat farkı (varsayılan: 3)
ADMIN_TZ_OFFSET=3
```

- Ardından servisi yeniden başlatın: `sudo systemctl restart selfnote`
- `ADMIN_USERNAMES` boş bırakılırsa hiçbir kullanıcı yönetim paneline erişemez.
- Normal kullanıcılar da sağ üstteki profil menüsünden **Şifre Değiştir** ile kendi şifrelerini değiştirebilir; şifre değiştiğinde o kullanıcının eski oturumları (`pwd_changed_at`) otomatik sonlandırılır (aktif tarayıcı yeni token ile oturuma devam eder).

**EN**
- User activity report and password management dashboard: `https://yourdomain.com/admin`
- Add admin username(s) to `/opt/selfnote/.env` on the server (comma-separated for multiple admins):

```env
ADMIN_USERNAMES=your_username
# Optional: UTC offset in hours for the daily registration chart (default: 3)
ADMIN_TZ_OFFSET=3
```

- Then restart the service: `sudo systemctl restart selfnote`
- If `ADMIN_USERNAMES` is empty, no user has admin access.
- Regular users can also update their own passwords from the profile menu (**Change Password**); all older sessions for that user are revoked (`pwd_changed_at`) while the active browser seamlessly receives a fresh token. When an admin resets a user's password, all active sessions for that user are terminated and they must sign in again.
