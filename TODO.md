# subscript — SaaS Backlog

Son güncelleme: 9 Aralık 2026

## Yayın öncesi — Öncelik sırasıyla

- [ ] **Dağıtım ve HTTPS.** Compose dosyasından uygulamanın kullanmadığı PostgreSQL servisini ve açık 5432 portunu kaldır. SQLite ve admin panelinde düzenlenen `content/` dosyalarını yazılabilir kalıcı alanlara taşı. Docker build bağlamından `.env`, yerel veritabanı ve bağımlılık klasörlerini çıkar. Uygulamayı HTTPS reverse proxy arkasına al ve `APP_URL` değerini gerçek alan adına ayarla. Container yeniden oluşturulduktan sonra kullanıcı ilerlemesini ve admin klip değişikliklerini kontrol et.
- [ ] **Admin ve hesap güvenliği.** Prod ortamında varsayılan admin adresini kaldır, admin erişimini doğrulanmış e-posta ile sınırla ve tüm admin rotalarında aynı yetki kontrolünü kullan. Rate limit için istemci IP’sini yalnızca güvenilen proxy üzerinden kabul et. Gerçek SMTP ile kayıt doğrulama ve şifre sıfırlama akışlarını test et. Prod loglarına doğrulama ve sıfırlama bağlantıları düşmesin.
- [ ] **Kayıt doğrulama e-postası.** Kayıt olan kullanıcıya `noreply@subscript.com.tr` adresinden altı haneli kod gönderilir. Gerçek gelen kutusundan kod alınarak kayıt ekranında doğrulama akışı ayrıca kontrol edilecek.
  - Geçici ortamda gerçek SMTP ile kod doğrulama ve giriş sınandı. Canlıda doğrulanmamış giriş engeli kontrol edildi ve geçici hesap silindi.
- [x] **İlk sürümde ödeme kararı.** Ücretsiz yayın seçildi. Satın alma aksiyonları ve checkout API’si kapatıldı. İyzico canlı bağlantısı gelir modeli bölümünde takip ediliyor.
- [ ] **Yayındaki katalog ve kullanıcı bilgileri.** Açık katalogdaki film ve dizi kliplerinin kullanım izinlerini ve YouTube gömme durumunu doğrula. Durumu belirsiz klipleri yayından çıkar. Kayıt ekranında gizlilik ve kullanım koşulları bağlantılarını, hesap silme talebi için de bir iletişim kanalı yayınla.
  - Açık lisanslı adaylar: Elephants Dream (CC BY 2.5, https://orange.blender.org/press/) ve Tears of Steel (CC BY 3.0, https://mango.blender.org/about/). Kataloglamadan önce video kaynağını, altyazıları, uygun atıf ve oynatma koşullarını kontrol et.
- [ ] **Yedek ve yayın provası.** Uygulama verisini ve klip düzenlemelerini sunucu dışında yedekle, ayrı bir ortamda geri yükle. CI’da `npm test` çalıştır. HTTPS üzerinden `/healthz`, kayıt, doğrulama, giriş, şifre sıfırlama, klip oynatma, ilerleme kaydı ve admin erişimini doğrula. `/healthz` için erişilebilirlik uyarısı kur.
  - 10 Aralık 2026: Veritabanı ve klip kataloğunun bir kopyası `outputs/backups/` içine alındı, veritabanı bütünlüğü doğrulandı. Cloudflare bağlantı sorunu nedeniyle otomatik sunucu dışı yedekleme kullanıcı isteğiyle ertelendi. Tam geri yükleme provası bekliyor.

## Sonraki — Gelir modeli

- [ ] **PAY-01 · iyzico canlı bağlantısı:** Merchant hesabı, API key/secret, aylık-yıllık plan referansları ve imzalı abonelik webhook’u girilip etkinleştirilecek.
- [ ] **BIL-02 · Abonelik yönetimi:** Fatura, kart güncelleme, iptal, plan değiştirme ve ödeme başarısızlığı akışı.

## Sonraki — İçerik ve kişiselleştirme

- [ ] Giriş ekranındaki şifre gösterme göz simgesi için internetten uygun, animasyonlu bir SVG bul ve ekle.

- [ ] **CNT-02 · Kişisel öneriler:** Başarı oranı, kaydedilenler ve hedefe göre klip önerileri.
- [ ] **CNT-03 · İçerik işlem kuyruğu:** Yönetici için klip işleme durumu, hata görünürlüğü ve tekrar başlatma.

## Sonraki — SaaS operasyonları

- [ ] **OPS-01 · Yaşam döngüsü e-postaları:** Hoş geldin, aktivasyon, geri kazanım, deneme sonu ve ödeme başarısızlığı e-postaları.
- [ ] **OPS-02 · Analitik olayları:** Kayıt → ilk ders → ilk tamamlanan ders, D1/D7/D30 retention ve dönüşüm hunisi.
- [ ] **OPS-03 · Destek ve geri bildirim:** Uygulama içi hata/geri bildirim formu ve yönetici inceleme kuyruğu.
- [ ] **OPS-04 · Güvenlik ve uyumluluk:** Oturum/donanım yönetimi, veri dışa aktarma-silme, gizlilik ve kullanım koşulları.

## Tamamlandı

- [x] **BIL-01 · Ödeme sağlayıcısı:** iyzico Checkout Form, aylık/yıllık plan referansları, fatura profili altyapısı; Stripe uyumlu abonelik durumu ve webhook güvenliği.
- [x] **BIL-03 · Plan limitleri:** Free için günlük 2 farklı klip, 25 kayıt ve 20 tekrar öğesi; Pro için sınırsız erişim sunucu tarafında uygulanır.
- [x] **CNT-01 · Gelişmiş katalog:** Seviye, konu, aksan, süre ve zorluk filtreleri.
- [x] **RET-03 · Kaydedilenler:** Kelime, cümle ve klipleri kaydet; not, örnek cümle ve kelime tekrar durumunu göster.
- [x] **RET-02 · Aralıklı tekrar:** Yanlışlar tekrar kuyruğuna alınır; doğru tamamlandığında tekrar aralığı 1 → 3 → 7 → 14 gün ilerler.

- [x] Kimlik doğrulama, güvenli cookie oturumu, CSRF koruması ve giriş rate limiting.
- [x] Şifre sıfırlama ve şifre değişince eski oturumları geçersiz kılma.
- [x] CEFR seviyesi ile profil güncelleme.
- [x] Klip/parça ilerlemesini kaydetme ve temel istatistikler.
- [x] Ücretsiz plan için günlük klip kullanım limiti.
- [x] Dinamik sözlük ve önbellek doğrulaması.
- [x] Yetkisiz plan değişikliklerine karşı sunucu doğrulaması.
- [x] Admin paneli ve yetkili klip silme akışı.
- [x] Landing, uygulama, ayarlar ve admin için tutarlı açık/koyu tasarım sistemi.
- [x] Uygulama breadcrumb, loading, pagination, stepper ve toast altyapıları.
- [x] **ONB-01 · Hedef odaklı onboarding:** Seviye, öğrenme hedefi ve günlük süre seçimi; profil ekranında kişisel günlük plan kartı.
- [x] **ONB-02 · Bugünün planı:** Öğrenme ekranında devam edilen klip, tekrar kuyruğu veya seviye uygun yeni klip için tek aksiyon.
- [x] **RET-01 · Günlük hedef ve streak:** Günlük dakika hedefi, ilerleme çubuğu, seri ve kaçırılan gün sonrası yumuşak geri dönüş akışı.
