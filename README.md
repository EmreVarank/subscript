# subscript

Film ve dizi sahneleriyle İngilizce dinleme pratiği sunan, Node.js tabanlı bir web uygulaması.

## Özellikler

- Landing sayfası ve kullanıcı kayıt/giriş akışı
- CEFR seviyelerine göre klip kataloğu
- YouTube tabanlı dinleme ve cümle tamamlama alıştırmaları
- Harf kutucuklarıyla cevaplama ve üç aşamalı ipucu sistemi
- İlerleme, doğruluk, seri ve profil istatistikleri
- Ayarlar, profil ve avatar özelleştirme ekranları
- Yönetici paneli üzerinden klip yönetimi
- Yerel admin ortamında Whisper ile transkripsiyon ve klip üretimi
- Açık/koyu tema ve tutarlı Sofia Sans tabanlı arayüz

## Teknoloji

- Node.js 22.5+
- Node.js `node:sqlite` ile yerel veri saklama
- Vanilla HTML, CSS ve JavaScript
- Python, `faster-whisper`, `yt-dlp` ve FFmpeg (yalnızca transkripsiyon araçları için)

## Hızlı başlangıç

### Gereksinimler

- Node.js 22.5 veya üzeri
- Transkripsiyon araçlarını kullanacaksan Python ve FFmpeg

FFmpeg Windows'ta şu komutla kurulabilir:

```powershell
winget install ffmpeg
```

### Uygulamayı çalıştırma

```powershell
npm start
```

Uygulama varsayılan olarak `http://localhost:8080` adresinde açılır.

Geliştirme sırasında aynı sunucuyu doğrudan şu komutla da çalıştırabilirsin:

```powershell
npm run dev
```

### Agentation ile arayüz geri bildirimi

Agentation sadece geliştirme amaçlıdır ve masaüstü tarayıcıda çalışır. `npm start`
veya `npm run dev` komutu araç çubuğunu otomatik olarak derler. Ardından yerel
uygulamayı aç (`http://localhost:8080`); sağ alttaki Agentation düğmesinden aracı
etkinleştir, incelemek istediğin öğeye tıkla, notunu yaz ve **Copy** ile oluşan
metni kod ajanına gönder.

Araç çubuğunu geçici olarak kapatmak için URL'ye `?agentation=0` ekle. Localhost
dışında araç çubuğu kapalıdır; geçici olarak açmak için `?agentation=1` eklenebilir.
Bu yöntem geri bildirimi sadece tarayıcıda tutar; varsayılan olarak herhangi bir
servise göndermez.

### Testleri çalıştırma

```powershell
npm test
```

## Route'lar

| Route | Açıklama |
|---|---|
| `/` | Tanıtım ve landing sayfası |
| `/ogren` | Korumalı öğrenme uygulaması |
| `/settings/account` | Hesap ayarları |
| `/settings/profile` | Profil ayarları |
| `/settings/courses` | Öğrenme alanları |
| `/admin` | Yönetici paneli |
| `/analysis` | Proje analiz ekranı |

Korumalı route'lar geçerli oturum yoksa landing sayfasına yönlendirilir.

## Admin yapılandırması

Sunucuyu başlatmadan önce admin hesabının e-posta adresini tanımlayabilirsin:

```powershell
$env:ADMIN_EMAIL = "admin@example.com"
npm start
```

Admin klip endpoint'leri:

```text
POST   /api/admin/clips
PUT    /api/admin/clips/:id
DELETE /api/admin/clips/:id
GET    /api/admin/overview
POST   /api/admin/transcribe
GET    /api/admin/jobs/:jobId
```

Transkripsiyon ve YouTube işleme normal kullanıcı akışının parçası değildir; yerel admin ortamında çalıştırılmalıdır.

## Ödeme sağlayıcısı yapılandırması

Türkiye için varsayılan sağlayıcı iyzico'dur. `.env.example` içindeki
`IYZICO_API_KEY`, `IYZICO_SECRET_KEY` ve aylık/yıllık plan referanslarını gir;
iyzico panelinde Abonelik eklentisini ve webhook bildirimini etkinleştir. Checkout
Form, kullanıcının ayarlardaki fatura profili tamamlandıktan sonra açılır. Stripe
değişkenleri yalnızca `PAYMENT_PROVIDER=stripe` seçildiğinde gereklidir.

## Veri ve içerik

- Kullanıcı ve oturum verileri: `data/subscript.sqlite`
- Klip kataloğu: `clips.json`
- Klip transkriptleri: `clips/`
- Eski kullanıcı geçiş kaynağı: `data/users.json`
- Toplu transkripsiyon girdileri: `urls.txt`

Yerel veritabanı, kullanıcı verileri ve model çıktıları Git'e dahil edilmemelidir.

## Transkripsiyon araçları

Bağımlılıkları kur:

```powershell
pip install -r requirements.txt
```

Toplu işleme:

```powershell
python scripts/batch_transcribe.py
```

Tek video işleme:

```powershell
python scripts/transcribe.py --url "https://www.youtube.com/watch?v=VIDEO_ID" --title "Film Adı"
```

## Proje yapısı

```text
subscript/
├── public/            # HTML, CSS ve tarayıcı JavaScript'i
├── src/server.js      # HTTP sunucusu, route'lar ve API
├── content/           # Klip kataloğu ve transkript veri dosyaları
├── data/              # Yerel veriler ve SQLite veritabanı
├── scripts/           # Transkripsiyon ve içerik üretim araçları
├── requirements.txt   # Python bağımlılıkları
└── test/              # Node.js testleri
```

## Klavye kısayolları

| Kısayol | İşlev |
|---|---|
| `Space` | Oynat / duraklat |
| `R` | Mevcut parçayı başa sar |
| `Tab` | İpucu al |
| `Enter` | Cevabı kontrol et veya sonraki parçaya geç |
| `← / →` | Harf kutucukları arasında gezin |
| `Backspace` | Harfi sil ve önceki kutuya dön |

## Üretim notu

Bu proje yerel tek sunuculu MVP olarak yapılandırılmıştır. Üretime geçmeden önce PostgreSQL, gizli ortam değişkenleri, rate limiting, e-posta doğrulama ve şifre sıfırlama akışları eklenmelidir.

## Yapılacaklar

- [ ] Üretime çıkış öncesi SQLite'tan PostgreSQL'e geçiş: migration dosyaları, mevcut verinin aktarımı, `pg` connection pool ve PostgreSQL üzerinde testler.
- [ ] Canlı ortamda yönetilen PostgreSQL, yedekleme ve izleme yapılandırması.
