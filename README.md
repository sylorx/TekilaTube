<div align="center">

<img src="resources/icon.png" width="96" alt="TekilaTube logo" />

# TekilaTube

**Reklamsız, izlenmeyen, tamamen özelleştirilebilir bir YouTube masaüstü istemcisi (Windows).**

Hesap gerekmez · Verileriniz bilgisayarınızda kalır · uBlock Origin filtreleri + SponsorBlock dahili

</div>

![Abonelikler](docs/screenshots/subscriptions.png)

---

## Neden TekilaTube?

TekilaTube, YouTube'u Google hesabı olmadan, reklam ve takip olmadan izlemenizi sağlar. Abonelikleriniz, geçmişiniz, oynatma listeleriniz ve istatistikleriniz yalnızca bu bilgisayarda saklanır. Arayüz; tema, renk, yazı tipi, yoğunluk ve düzen seçenekleriyle baştan sona kişiselleştirilebilir.

## Ekran görüntüleri

| | |
|---|---|
| ![İzleme sayfası](docs/screenshots/watch.png) | ![Canlı sohbet](docs/screenshots/live-chat.png) |
| İzleme sayfası, transkript ve sıradaki videolar | Canlı yayın ve canlı sohbet |
| ![Sana özel](docs/screenshots/for-you.png) | ![Kanal](docs/screenshots/channel.png) |
| Yerel "Sana özel" önerileri + mini oynatıcı | Kanal sayfası |
| ![Komut paleti](docs/screenshots/command-palette.png) | ![Kitaplık](docs/screenshots/library.png) |
| Ctrl+K komut paleti | Kitaplık ve takip edilen oynatma listeleri |
| ![Görünüm](docs/screenshots/appearance.png) | ![SponsorBlock](docs/screenshots/sponsorblock.png) |
| Görünüm ayarları ve canlı önizleme | SponsorBlock kategorileri |
| ![İstatistikler](docs/screenshots/stats.png) | |
| İzleme istatistikleri | |

## Özellikler

### Temel
- Google hesabı olmadan abonelikler, geçmiş, oynatma listeleri, Favoriler ve Daha Sonra İzle
- Birden fazla profil (her profilin kendi abonelikleri)
- Arama (filtreler, öneriler), trendler, popüler, kanal sayfaları, hashtag'ler, Shorts
- FreeTube, NewPipe, Google Takeout, OPML ve CSV içe/dışa aktarma
- Türkçe ve İngilizce arayüz

### Gizlilik ve engelleme
- **uBlock Origin filtre listeleriyle** dahili reklam/izleyici engelleyici (EasyList, EasyPrivacy vb., özel filtreler)
- **SponsorBlock**: kategori bazında otomatik/manuel atlama, renkler, kanal istisnaları, gizlilik hash'i
- DeArrow ve Return YouTube Dislike
- Proxy desteği, **tek tıkla Tor** (çıkış kontrolüyle)
- **Ebeveyn kilidi**: PIN, ayarları kilitleme, günlük süre sınırı
- Dikkat dağıtmayan mod: yorumları, önerileri, Shorts'u, canlı sohbeti vb. gizleme

### Oynatıcı
- DASH/HLS, kalite seçimi, hız, kanal başına hız hafızası
- **A-B tekrar**, bölüm döngüsü, 5 bantlı **ekolayzer** ve ses dengeleyici
- **Transkript paneli** (arama, takip), **çift altyazı**
- Sadece ses modu, uyku zamanlayıcı, sürükle-bırak sıra, "sıradaki olarak oynat"
- Mini oynatıcı, sinema modu, ambiyans ışığı
- **Klip dışa aktarma**: A-B aralığını MP4 ya da GIF olarak kaydetme (ffmpeg)

### Abonelikler ve keşif
- Abonelik grupları, kanal sessize alma ve zil, süre/izlenmemiş filtreleri
- "İzlemeye devam et" rafı
- Yeni video masaüstü bildirimleri
- **Sana özel**: izleme geçmişinizden yerel olarak üretilen öneriler (hiçbir veri gönderilmez)

### Kitaplık
- **Çevrimdışı oynatma**: indirilen videolar internet yokken de diskten oynar
- Seçilen kanalların yeni videolarını ve Daha Sonra İzle'yi **otomatik indirme**
- YouTube oynatma listelerini **takip etme** (yeni video rozetleri)
- **Otomatik günlük yedek** ve tek tıkla geri yükleme
- **İzleme istatistikleri**: günlük süre, saat dağılımı, en çok izlenen kanallar, SponsorBlock'un kazandırdığı süre

### Arayüz
- **Ctrl+K komut paleti**: sayfa, kanal, ayar, komut arama; YouTube bağlantısı yapıştırma
- Küçük resmi **basılı tutarak önizleme**
- **Sekmeler** (Ctrl+T / Ctrl+W / Ctrl+Tab, orta tıkla arka plan sekmesi)
- **TV modu** ve **oyun kolu** desteği (yön tuşlarıyla gezinme)
- Temalar (Koyu, Açık, OLED Siyah, Dracula, Nord, Solarized, Catppuccin, özel), **tema dosyası** içe/dışa aktarma
- Vurgu rengini **oynatılan videodan** alma
- Arayüz ölçeği, yazı tipi, köşe yuvarlaklığı, kart stili, özel CSS
- Tamamen özelleştirilebilir klavye kısayolları
- Sistem tepsisinde "şimdi oynatılıyor" kontrolleri

### Canlı yayınlar
- **Canlı sohbet** ve sohbet tekrarı (emojiler, Süper Chat, üyelikler, moderatör/yayıncı rozetleri)

## Kurulum

[Releases](../../releases) sayfasından indirin:

- `TekilaTube-Setup-1.0.0.exe`: kurulum programı
- `TekilaTube-1.0.0-portable.exe`: kurulum gerektirmeyen taşınabilir sürüm

> Dosyalar dijital olarak imzalı değildir; Windows SmartScreen uyarı gösterebilir. "Ek bilgi" → "Yine de çalıştır" ile açabilirsiniz.

## Kaynaktan derleme

Gereksinim: Node.js 20+

```powershell
npm install
npm run dev      # geliştirme modunda çalıştır
npm run build    # derle
npm run dist     # Windows kurulum + portable (release/ klasörüne)
```

## Teknoloji

Electron · electron-vite · React 19 · TypeScript · Zustand · youtubei.js · shaka-player · @ghostery/adblocker · ffmpeg-static

Mimari ayrıntılar için [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Lisans

MIT. TekilaTube, YouTube veya Google ile bağlantılı değildir.
