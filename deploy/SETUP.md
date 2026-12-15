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
git clone https://github.com/KULLANICI_ADINIZ/SelfNote.git /opt/selfnote
cd /opt/selfnote
sudo bash deploy/install.sh
```

> Mevcut bilgisayarınızdaki notları taşımak için uygulamadan **Yedek İndir (`⬇`)** ile `.json` yedeği alıp yeni sitede **Yedek İçe Aktar (`⬆`)** ile tek tıkla yükleyebilirsiniz (ya da `data/selfnote.db` dosyasını `scp` ile kopyalayabilirsiniz).

Güncelleme yapmak için sunucuda sadece:

```bash
cd /opt/selfnote
git pull
npm install --omit=dev
sudo systemctl restart selfnote
```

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

Öneri: günlük cron:

```cron
# crontab -e
0 3 * * * cp /opt/selfnote/data/selfnote.db /opt/selfnote/backups/$(date +\%F).db
```

(Database yazılırken tutarlılık için `sqlite3 .backup` komutu en güvenlisidir.)

## Sorun giderme

| Belirti | Çözüm |
|---|---|
| `Endpoint bulunamadı` / alanlar yok sayılıyor | `sudo journalctl -u selfnote -e` — betik sürümü; `git pull`/zip güncelleyip yeniden başlatın |
| `'--experimental-sqlite'` yok | Node 22.12+ kurulu mu? `node -v` |
| 502 Bad Gateway | Servis çalışmıyor: `sudo systemctl restart selfnote` |
| Port çakışması `EADDRINUSE` | `PORT` değerini `.env`'den değiştirin, `sudo systemctl restart selfnote` |

---

## Yönetim Paneli (/admin)

Kullanıcı bazlı rapor ve şifre belirleme sayfasıdır: `https://alanadiniz.com/admin`

Yönetici olacak hesabın kullanıcı adını sunucudaki `.env` dosyasına yazın (virgülle birden fazla olabilir):

```
ADMIN_USERNAMES=kullaniciadiniz
# İsteğe bağlı: günlük kayıt grafiği saat dilimi farkı (Türkiye için 3, varsayılan 3)
ADMIN_TZ_OFFSET=3
```

Ardından servisi yeniden başlatın: `sudo systemctl restart selfnote`

`ADMIN_USERNAMES` boşsa kimse yönetici olamaz. Yönetici bir kullanıcının şifresini belirlediğinde
o kullanıcının açık oturumları kapanır ve yeni şifreyle tekrar giriş yapması gerekir.
