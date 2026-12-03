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
  'x.update.failed': 'Güncelleme denetlenemedi: {error}'
}

const en: Record<string, string> = {
  'x.update.available': 'TekilaTube {version} is out',
  'x.update.download': 'Download',
  'x.update.repo': 'Update repository',
  'x.update.repoDesc': 'GitHub repository (owner/repo) where releases are published. Leave empty to disable checks.',
  'x.update.checkNow': 'Check now',
  'x.update.upToDate': 'TekilaTube is up to date ({version})',
  'x.update.failed': 'Could not check for updates: {error}'
}

export default { tr, en }
