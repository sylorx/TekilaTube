import { useState, type ReactNode } from 'react'
import { Baby, Globe, History, KeyRound, Link2Off, Lock, Network, Router, VenetianMask, Search, Shield, Trash2 } from 'lucide-react'
import { askPin, hashPin, usedSecondsToday } from '../../../lib/parental'
import { promptDialog } from '../../../store/ui'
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
import { NumberSelectSetting, TextSetting, ToggleSetting } from '../controls'
import { patchLocal, setSetting } from '../live'
import { sectionKeys } from '../registry'
import styles from './sections.module.css'

const PROXY_RE = /^(socks5h?|socks4a?|https?):\/\/(?:[^\s:@/]+(?::[^\s@/]*)?@)?(\[[0-9a-f:.]+\]|[^\s:/[\]]+)(?::(\d{1,5}))?\/?$/i

const PROXY_PRESETS = [
  { id: 'tor', url: 'socks5://127.0.0.1:9050' },
  { id: 'torBrowser', url: 'socks5://127.0.0.1:9150' },
  { id: 'http', url: 'http://127.0.0.1:8080' }
]

const TOR_PREV_KEY = 'tubes.tor.prevProxy'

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

  // ---- one-click Tor ------------------------------------------------------------
  const [torBusy, setTorBusy] = useState(false)
  const [torInfo, setTorInfo] = useState<string | null>(null)
  const torOn = s.proxyEnabled && /^socks5h?:\/\/127\.0\.0\.1:(9050|9150)\/?$/.test(s.proxyUrl)
  const toggleTor = async (): Promise<void> => {
    setTorBusy(true)
    setTorInfo(null)
    try {
      if (torOn) {
        const prev = localStorage.getItem(TOR_PREV_KEY)
        const back = prev ? (JSON.parse(prev) as { enabled: boolean; url: string }) : { enabled: false, url: s.proxyUrl }
        await applyProxy(back.enabled && !/:(9050|9150)\/?$/.test(back.url) ? true : false, back.url)
        return
      }
      const ports = await api.app.torPorts()
      if (ports.length === 0) {
        toast(t('x.tor.notRunning'), { type: 'error', duration: 8000 })
        return
      }
      localStorage.setItem(TOR_PREV_KEY, JSON.stringify({ enabled: s.proxyEnabled, url: s.proxyUrl }))
      if (!(await applyProxy(true, `socks5://127.0.0.1:${ports[0]}`))) return
      const st = await api.app.torCheck()
      const msg = st.isTor ? t('x.tor.verified', { ip: st.ip ?? '?' }) : t('x.tor.notVerified', { error: st.error ?? st.ip ?? '' })
      setTorInfo(msg)
      toast(msg, { type: st.isTor ? 'success' : 'error' })
    } finally {
      setTorBusy(false)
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

      <ParentalSettings />

      <SettingSection title={t('settings.group.proxy')} icon={<Network size={16} />} description={t('settings.group.proxyDesc')}>
        <SettingRow
          label={t('x.tor.title')}
          description={torInfo ?? t('x.tor.desc')}
          keywords="tor onion anonim anonymous gizli socks"
          icon={<VenetianMask size={15} />}
        >
          <Button variant={torOn ? 'soft' : 'primary'} size="sm" loading={torBusy} disabled={applyingProxy} onClick={() => void toggleTor()}>
            {torOn ? t('x.tor.disconnect') : t('x.tor.connect')}
          </Button>
        </SettingRow>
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

// ---------------------------------------------------------------------------
// Parental controls
// ---------------------------------------------------------------------------

function ParentalSettings(): ReactNode {
  const t = useT()
  const s = useSettings()
  const hasPin = !!s.parentalPinHash
  const usedMin = Math.floor(usedSecondsToday() / 60)

  const choosePin = async (): Promise<boolean> => {
    const first = await promptDialog({
      title: t('x.parental.newPin'),
      message: t('x.parental.newPinDesc'),
      confirmLabel: t('common.next'),
      input: { placeholder: '••••', type: 'password' }
    })
    if (first === null) return false
    if (!/^\d{4,8}$/.test(first)) {
      toast(t('x.parental.pinFormat'), { type: 'error' })
      return false
    }
    const again = await promptDialog({ title: t('x.parental.repeatPin'), confirmLabel: t('common.save'), input: { placeholder: '••••', type: 'password' } })
    if (again === null) return false
    if (again !== first) {
      toast(t('x.parental.pinMismatch'), { type: 'error' })
      return false
    }
    await setSetting({ parentalPinHash: await hashPin(first), parentalEnabled: true })
    toast(t('x.parental.pinSaved'), { type: 'success' })
    return true
  }

  return (
    <SettingSection title={t('x.parental.title')} icon={<Baby size={16} />} description={t('x.parental.desc')}>
      {!hasPin ? (
        <SettingRow label={t('x.parental.setup')} description={t('x.parental.setupDesc')} keywords="parental ebeveyn çocuk child pin kilit lock süre limit" icon={<KeyRound size={15} />}>
          <Button variant="primary" size="sm" onClick={() => void choosePin()}>
            {t('x.parental.setPin')}
          </Button>
        </SettingRow>
      ) : (
        <>
          <SettingRow label={t('x.parental.enabled')} description={t('x.parental.enabledDesc')} keywords="parental ebeveyn çocuk child">
            <Toggle
              checked={s.parentalEnabled}
              onChange={async (v) => {
                if (!v && !(await askPin(t))) return
                await setSetting({ parentalEnabled: v })
              }}
              ariaLabel={t('x.parental.enabled')}
            />
          </SettingRow>
          <NumberSelectSetting
            k="parentalDailyMinutes"
            label={t('x.parental.daily')}
            description={t('x.parental.dailyDesc', { n: usedMin })}
            keywords="süre limit günlük daily time"
            options={[0, 30, 45, 60, 90, 120, 180, 240].map((m) => ({
              value: m,
              label: m === 0 ? t('x.parental.unlimited') : m >= 60 ? t('settings.unit.hours', { n: m / 60 }) : t('settings.unit.minutes', { n: m })
            }))}
          />
          <ToggleSetting k="parentalLockSettings" label={t('x.parental.lockSettings')} description={t('x.parental.lockSettingsDesc')} keywords="kilit lock ayarlar settings" />
          <SettingRow label={t('x.parental.changePin')} keywords="pin değiştir change remove kaldır" icon={<KeyRound size={15} />}>
            <div className={styles.presetChips}>
              <Button size="sm" variant="soft" onClick={async () => (await askPin(t)) && void choosePin()}>
                {t('x.parental.changePin')}
              </Button>
              <Button
                size="sm"
                variant="danger"
                onClick={async () => {
                  if (!(await askPin(t))) return
                  await setSetting({ parentalPinHash: '', parentalEnabled: false })
                  toast(t('x.parental.removed'))
                }}
              >
                {t('x.parental.removePin')}
              </Button>
            </div>
          </SettingRow>
        </>
      )}
    </SettingSection>
  )
}
