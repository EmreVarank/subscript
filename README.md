<p align="center">
  <img src="public/subscript-logo.png" alt="Subscript logosu" width="120" />
</p>

<h1 align="center">subscript.</h1>

<p align="center"><strong>Dili gerçekten duy.</strong></p>

<p align="center"><a href="https://subscript.com.tr">subscript.com.tr</a></p>

## Neden Subscript?

Yabancı dil öğrenirken kelimeleri ve dil bilgisi kurallarını bilmek, doğal konuşmayı anlamak için her zaman yeterli olmuyor. Farklı aksanlar, hızlı konuşma ve kelimelerin cümle içinde birbirine bağlanması, dinleme pratiğini zorlaştırabiliyor.

Subscript, bu boşluğu düzenli ve aktif dinleme pratiğiyle daraltmak amacıyla ortaya çıktı. Kullanıcı bir video sahnesini dinler, duyduğu eksik kelimeleri tamamlar ve gerektiğinde ipuçlarından yararlanır. Kısa alıştırmalar ve ilerleme takibi, pratiğe kendi hızında devam etmesini kolaylaştırır.

Hedefimiz, farklı yabancı dillerdeki günlük konuşmaları daha anlaşılır hâle getirmek ve dil öğrenimini daha doğal bir deneyime dönüştürmek.

## Özellikler

- Video klipleriyle dinleme ve cümle tamamlama alıştırmaları
- Üç aşamalı ipucu sistemi, kelime tekrarı ve ilerleme takibi
- E-posta doğrulamalı kayıt, Google ile giriş ve şifre sıfırlama
- Profil, öğrenme hedefleri, avatar ve tema ayarları
- Yönetici panelinden klip ve içerik yönetimi
- Tüm kliplere ücretsiz erişim

## Video nasıl alıştırmaya dönüşüyor?

```mermaid
flowchart TD
    A["Yönetici YouTube bağlantısı, başlık ve seviye girer"] --> B["Sunucu bağlantıyı doğrular ve arka plan işlemini başlatır"]
    B --> C["yt-dlp ses akışını geçici olarak indirir"]
    C --> D["faster-whisper konuşmayı kelime zamanlarıyla metne dönüştürür"]
    D --> E["Cümleler ve alıştırma grupları oluşturulur"]
    E --> F["Boş bırakılacak kelimeler seçilir"]
    F --> G["Transkript ve alıştırma verileri kaydedilir; katalog güncellenir"]
    G --> H["Kullanıcı klibi dinler ve boşlukları doldurur"]
    H --> I["Yanıtlar kontrol edilir, ilerleme kaydedilir"]
```

1. **Bağlantı:** Yönetici paneli geçerli bir YouTube bağlantısı, başlık ve seviye alır. Sunucu işlemi arka planda başlatır ve durumunu takip eder.
2. **Ses ve metin:** `yt-dlp` ses akışını geçici bir klasöre indirir. `faster-whisper`, konuşmayı kelime düzeyinde zaman damgalarıyla metne çevirir.
3. **Alıştırma:** Kelimeler duraklamalara ve noktalama işaretlerine göre cümlelere, cümleler de parçalara ayrılır. Sistem bazı kelimeleri boşluk olarak seçer; metin ve zaman bilgilerini dosyalara kaydeder.
4. **Pratik:** Kullanıcı videoyu dinler, boşlukları doldurur ve gerektiğinde ipucu alır. Uygulama yanıtları kontrol eder ve hesap için ilerlemeyi saklar.

> Mevcut otomatik transkripsiyon ve boşluk seçimi İngilizceye göre yapılandırılmıştır. Farklı diller hedefimizdir; her dil için otomatik desteğin ayrıca geliştirilmesi gerekir.

## Teknoloji

| Katman | Teknoloji |
| --- | --- |
| Arayüz | HTML, CSS ve JavaScript |
| Sunucu | Node.js 22 ve yerleşik HTTP modülü |
| Veritabanı | SQLite (`node:sqlite`) |
| E-posta | SMTP |
| Dağıtım | Docker Compose |
| İçerik araçları | Python, faster-whisper, yt-dlp ve FFmpeg |

## Nasıl kullanılır?

1. [subscript.com.tr](https://subscript.com.tr) adresine git ve ücretsiz hesabını oluştur.
2. Seviyene uygun bir klip seç ve sahneyi dinle.
3. Duyduğun kelimeleri boşluklara yaz; gerektiğinde ipuçlarından yararlan.
4. Pratik yaptıkça ilerlemeni ve serini takip et.

## Daha fazla bilgi

- [Gizlilik politikası](https://subscript.com.tr/privacy)
- [Hizmet şartları](https://subscript.com.tr/terms)

## İletişim

[subscriptdestek@gmail.com](mailto:subscriptdestek@gmail.com)
