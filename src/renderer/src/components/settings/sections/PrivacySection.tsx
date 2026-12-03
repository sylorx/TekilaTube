import { useState, type ReactNode } from 'react'
import { Globe, History, Link2Off, Lock, Network, Router, Search, Shield, Trash2 } from 'lucide-react'
import { useT } from '../../../i18n'
import { api, cleanIpcError } from '../../../lib/api'
import { useSettings } from '../../../store/settings'
import { useLibrary } from '../../../store/library'
import { confirmDialog, toast } from '../../../store/ui'
import Button from '../../ui/Button'
import Spinner from '../../ui/Spinner'
import Toggle from '../../ui/Toggle'
import SettingRow from '../SettingRow'
import SettingSection, { SectionShell } from '../SettingSection'
import { TextSetting, ToggleSetting } from '../controls'
import { patchLocal, setSetting } from '../live'
import { sectionKeys } from '../registry'
import styles from './sections.module.css'

const PROXY_RE = /^(socks5h?|socks4a?|https?):\/\/(?:[^\s:@/]+(?::[^\s@/]*)?@)?(\[[0-9a-f:.]+\]|[^\s:/[\]]+)(?::(\d{1,5}))?\/?$/i

const PROXY_PRESETS = [
  { id: 'tor', url: 'socks5://127.0.0.1:9050' },
  { id: 'torBrowser', url: 'socks5://127.0.0.1:9150' },
  { id: 'http', url: 'http://127.0.0.1:8080' }
]

function validateProxy(v: string): string | null {
  const m = PROXY_RE.exec(v)
  if (!m) return 'settings.proxy.invalid'
  if (m[3] && (Number(m[3]) < 1 || Number(m[3]) > 65535)) return 'settings.proxy.invalidPort'
  return null
}

export default function PrivacySection(): ReactNode {
  const t = useT()
  const s = useSettings()
  const historyCount = useLibrary((st) => st.data.history.length)
  const searchCount = useLibrary((st) => st.data.searchHistory.length)
  const [applyingProxy, setApplyingProxy] = useState(false)

  const applyProxy = async (enabled: boolean, url: string): Promise<boolean> => {
    setApplyingProxy(true)
    const prev = { proxyEnabled: s.proxyEnabled, proxyUrl: s.proxyUrl }
    patchLocal({ proxyEnabled: enabled, proxyUrl: url })
    try {
      await api.app.setProxy(enabled, url)
      await api.yt.resetSession().catch(() => undefined)
      toast(enabled ? t('settings.proxy.applied', { url }) : t('settings.proxy.disabled'), { type: 'success' })
      return true
    } catch (err) {
      patchLocal(prev)
      toast(`${t('settings.proxy.failed')}: ${cleanIpcError(err)}`, { type: 'error' })
      return false
    } finally {
      setApplyingProxy(false)
    }
  }

  const clearHistory = async (): Promise<void> => {
    const ok = await confirmDialog({
      title: t('settings.privacy.clearHistoryTitle'),
      message: t('settings.privacy.clearHistoryMessage', { count: historyCount }),
      confirmLabel: t('settings.privacy.clearHistory'),
      danger: true
    })
    if (!ok) return
    useLibrary.getState().clearHistory()
    toast(t('settings.privacy.historyCleared'), { type: 'success' })
  }

  const clearSearches = async (): Promise<void> => {
    const ok = await confirmDialog({
      title: t('settings.privacy.clearSearchTitle'),
      message: t('settings.privacy.clearSearchMessage', { count: searchCount }),
      confirmLabel: t('settings.privacy.clearSearch'),
      danger: true
    })
    if (!ok) return
    useLibrary.getState().clearSearchHistory()
    toast(t('settings.privacy.searchCleared'), { type: 'success' })
  }

  const offerClear = (kind: 'watch' | 'search', enabled: boolean): void => {
    if (enabled) return
    const count = kind === 'watch' ? historyCount : searchCount
    if (count === 0) return
    toast(kind === 'watch' ? t('settings.privacy.watchPaused') : t('settings.privacy.searchPaused'), {
      action: { label: t('settings.privacy.clearExisting'), onClick: () => void (kind === 'watch' ? clearHistory() : clearSearches()) }
    })
  }

  return (
    <SectionShell
      id="privacy"
      title={t('settings.section.privacy')}
      description={t('settings.section.privacyDesc')}
      icon={<Lock size={20} />}
      keys={sectionKeys('privacy')}
      keywords="privacy gizlilik"
    >
      <SettingSection title={t('settings.group.history')} icon={<History size={16} />}>
        <ToggleSetting
          k="saveWatchHistory"
          label={t('settings.saveWatchHistory')}
          description={t('settings.saveWatchHistoryDesc')}
          keywords="watch history izleme geçmişi kaydet"
          onChanged={(v) => offerClear('watch', v)}
        />
        <SettingRow
          label={t('settings.privacy.clearHistory')}
          description={t('settings.privacy.historyCount', { count: historyCount })}
          keywords="clear sil temizle izleme geçmişi history"
        >
          <Button size="sm" variant="danger" icon={<Trash2 size={14} />} disabled={historyCount === 0} onClick={() => void clearHistory()}>
            {t('settings.privacy.clearHistory')}
          </Button>
        </SettingRow>
        <ToggleSetting
          k="saveSearchHistory"
          label={t('settings.saveSearchHistory')}
          description={t('settings.saveSearchHistoryDesc')}
          keywords="search history arama geçmişi kaydet"
          icon={<Search size={14} />}
          onChanged={(v) => offerClear('search', v)}
        />
        <SettingRow
          label={t('settings.privacy.clearSearch')}
          description={t('settings.privacy.searchCount', { count: searchCount })}
          keywords="clear sil temizle arama geçmişi search"
        >
          <Button size="sm" variant="danger" icon={<Trash2 size={14} />} disabled={searchCount === 0} onClick={() => void clearSearches()}>
            {t('settings.privacy.clearSearch')}
          </Button>
        </SettingRow>
      </SettingSection>

      <SettingSection title={t('settings.group.tracking')} icon={<Shield size={16} />}>
        <ToggleSetting
          k="removeTrackingParams"
          label={t('settings.removeTrackingParams')}
          description={t('settings.removeTrackingParamsDesc')}
          keywords="tracking izleme parametre utm si feature"
          icon={<Link2Off size={14} />}
        />
      </SettingSection>

      <SettingSection title={t('settings.group.proxy')} icon={<Network size={16} />} description={t('settings.group.proxyDesc')}>
        <SettingRow
          label={t('settings.proxyEnabled')}
          description={t('settings.proxyEnabledDesc')}
          keywords="proxy vekil sunucu tor socks"
          keys={['proxyEnabled']}
          onRowClick={applyingProxy ? undefined : () => void applyProxy(!s.proxyEnabled, s.proxyUrl)}
        >
          {applyingProxy && <Spinner size={16} />}
          <Toggle
            checked={s.proxyEnabled}
            disabled={applyingProxy}
            onChange={(v) => void applyProxy(v, s.proxyUrl)}
            ariaLabel={t('settings.proxyEnabled')}
          />
        </SettingRow>
        <TextSetting
          k="proxyUrl"
          label={t('settings.proxyUrl')}
          description={t('settings.proxyUrlDesc')}
          keywords="proxy url adres socks5 http"
          icon={<Router size={15} />}
          placeholder="socks5://127.0.0.1:9050"
          mono
          validate={validateProxy}
          disabled={applyingProxy}
          onCommit={async (v) => {
            if (s.proxyEnabled) await applyProxy(true, v)
            else await setSetting({ proxyUrl: v })
          }}
          footer={
            <div className={styles.presetChips}>
              <span className={styles.bulkLabel}>{t('settings.proxy.presets')}</span>
              {PROXY_PRESETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className={`${styles.snippet} ${s.proxyUrl === p.url ? styles.snippetOn : ''}`}
                  disabled={applyingProxy}
                  onClick={() => {
                    if (s.proxyEnabled) void applyProxy(true, p.url)
                    else void setSetting({ proxyUrl: p.url })
                  }}
                >
                  {t(`settings.proxy.preset.${p.id}`)}
                  <code>{p.url.replace(/^\w+:\/\//, '')}</code>
                </button>
              ))}
            </div>
          }
        />
      </SettingSection>

      <SettingSection title={t('settings.group.streams')} icon={<Globe size={16} />}>
        <ToggleSetting
          k="streamHostFallback"
          label={t('settings.streamHostFallback')}
          description={t('settings.streamHostFallbackDesc')}
          keywords="stream host fallback sunucu yedek googlevideo isp önbellek cache"
        />
        <ToggleSetting
          k="proxyVideosThroughInvidious"
          label={t('settings.proxyVideosThroughInvidious')}
          description={t('settings.proxyVideosThroughInvidiousDesc')}
          keywords="invidious proxy video vekil"
        />
      </SettingSection>
    </SectionShell>
  )
}
