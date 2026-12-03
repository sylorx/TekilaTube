// Strings for the second feature wave (updates, audio mode, queue, notifications, groups,
// player tools, privacy, offline library, command palette, live chat…).
const tr: Record<string, string> = {
  // ---- updates
  'x.update.available': 'TekilaTube {version} yayımlandı',
  'x.update.download': 'İndir',
  'x.update.repo': 'Güncelleme deposu',
  'x.update.repoDesc': 'Sürümlerin yayımlandığı GitHub deposu (sahip/depo). Boş bırakılırsa denetim yapılmaz.',
  'x.update.checkNow': 'Şimdi denetle',
  'x.update.upToDate': 'TekilaTube güncel ({version})',
  'x.update.failed': 'Güncelleme denetlenemedi: {error}',
  // ---- queue / audio / sleep
  'x.queue.playNext': 'Sıradaki olarak oynat',
  'x.queue.playNextAdded': 'Sıradaki: {title}',
  'x.queue.save': 'Oynatma listesi olarak kaydet',
  'x.queue.saved': '"{title}" listesi oluşturuldu ({n} video)',
  'x.audioOnly': 'Sadece ses',
  'x.sleep.title': 'Uyku zamanlayıcısı',
  'x.sleep.off': 'Kapalı',
  'x.sleep.minutes': '{n} dakika',
  'x.sleep.endOfVideo': 'Bu video bitince',
  'x.sleep.endOfVideoShort': 'Video sonu',
  'x.sleep.firedTime': 'Uyku zamanlayıcısı: oynatma durduruldu',
  'x.sleep.firedVideo': 'Video bitti, uyku zamanlayıcısı oynatmayı durdurdu',
  'x.tray.nothing': 'Şu anda oynatılan yok',
  'x.tray.controls': 'Sistem tepsisinde oynatma kontrolleri',
  'x.tray.controlsDesc': 'Tepsi simgesinden şu an çalanı görün; oynat/duraklat, sonraki ve önceki videoya geçin.'
}

const en: Record<string, string> = {
  'x.update.available': 'TekilaTube {version} is out',
  'x.update.download': 'Download',
  'x.update.repo': 'Update repository',
  'x.update.repoDesc': 'GitHub repository (owner/repo) where releases are published. Leave empty to disable checks.',
  'x.update.checkNow': 'Check now',
  'x.update.upToDate': 'TekilaTube is up to date ({version})',
  'x.update.failed': 'Could not check for updates: {error}',
  'x.queue.playNext': 'Play next',
  'x.queue.playNextAdded': 'Up next: {title}',
  'x.queue.save': 'Save as playlist',
  'x.queue.saved': 'Created playlist "{title}" ({n} videos)',
  'x.audioOnly': 'Audio only',
  'x.sleep.title': 'Sleep timer',
  'x.sleep.off': 'Off',
  'x.sleep.minutes': '{n} minutes',
  'x.sleep.endOfVideo': 'End of this video',
  'x.sleep.endOfVideoShort': 'End of video',
  'x.sleep.firedTime': 'Sleep timer: playback paused',
  'x.sleep.firedVideo': 'Video finished — sleep timer paused playback',
  'x.tray.nothing': 'Nothing playing',
  'x.tray.controls': 'Playback controls in the system tray',
  'x.tray.controlsDesc': 'See what’s playing from the tray icon; play/pause and skip to the next or previous video.'
}

export default { tr, en }
