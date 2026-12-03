import type { CSSProperties, ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Ban, Brain, Eye, EyeOff, Hash, ImageIcon, LayoutList, MonitorPlay, Sparkles, Tag, UserX, Wand2 } from 'lucide-react'
import type { Settings, ThumbnailPreference } from '@shared/settings'
import { useT } from '../../../i18n'
import { useSettings } from '../../../store/settings'
import { useLibrary } from '../../../store/library'
import { confirmDialog, toast } from '../../../store/ui'
import Avatar from '../../Avatar'
import Button from '../../ui/Button'
import IconButton from '../../ui/IconButton'
import KeywordEditor from '../KeywordEditor'
import OptionTiles from '../OptionTiles'
import SettingRow from '../SettingRow'
import SettingSection, { SectionShell } from '../SettingSection'
import { ToggleSetting, type BooleanKey } from '../controls'
import { setSetting } from '../live'
import { sectionKeys } from '../registry'
import styles from './sections.module.css'

const FOCUS_PRESET: Partial<Settings> = {
  hideComments: true,
  hideRecommended: true,
  hideLiveChat: true,
  hideShorts: true,
  hideTrending: true,
  hidePopular: true,
  hideViewCounts: true,
  hideLikeCounts: true,
  hideSubscriberCounts: true,
  hideVideoTitlesClickbait: true
}

const HIDE_KEYS: BooleanKey[] = [
  'hideViewCounts',
  'hideLikeCounts',
  'hideSubscriberCounts',
  'hideComments',
  'hideRecommended',
  'hideLiveChat',
  'hideShorts',
  'hideLive',
  'hideUpcoming',
  'hideWatched',
  'hideTrending',
  'hidePopular',
  'hideDescription',
  'hideChapters',
  'hideChannelCommunity',
  'hideVideoTitlesClickbait'
]

const THUMB_PREFS: ThumbnailPreference[] = ['default', 'start', 'middle', 'end', 'blur', 'hidden']

function ThumbPreview({ pref }: { pref: ThumbnailPreference }): ReactNode {
  const marker: Record<string, number> = { start: 0.2, middle: 0.5, end: 0.8 }
  return (
    <span className={`${styles.thumbPrev} ${pref === 'blur' ? styles.thumbPrevBlur : ''}`} aria-hidden="true">
      {pref === 'hidden' ? (
        <EyeOff size={20} className={styles.thumbPrevHidden} />
      ) : (
        <>
          <span className={styles.thumbPrevArt} data-pref={pref} />
          {pref === 'default' && <span className={styles.thumbPrevTitle}>!!!</span>}
          {marker[pref] !== undefined && (
            <span className={styles.thumbPrevTrack}>
              <span className={styles.thumbPrevMarker} style={{ left: `${marker[pref] * 100}%` } as CSSProperties} />
            </span>
          )}
        </>
      )}
    </span>
  )
}

function BlockedChannels(): ReactNode {
  const t = useT()
  const blocked = useLibrary((st) => st.data.blockedChannels)
  const unblock = useLibrary((st) => st.unblockChannel)

  if (blocked.length === 0) {
    return (
      <div className={styles.emptyInline}>
        <UserX size={18} />
        <span>{t('settings.blocked.empty')}</span>
      </div>
    )
  }

  const unblockAll = async (): Promise<void> => {
    const ok = await confirmDialog({
      title: t('settings.blocked.unblockAllTitle'),
      message: t('settings.blocked.unblockAllMessage', { count: blocked.length }),
      confirmLabel: t('settings.blocked.unblockAll'),
      danger: true
    })
    if (!ok) return
    for (const b of [...blocked]) unblock(b.id)
    toast(t('settings.blocked.unblockedAll'), { type: 'success' })
  }

  return (
    <div className={styles.blockedWrap}>
      <ul className={styles.blockedList}>
        {blocked.map((b) => (
          <li key={b.id} className={styles.blockedItem}>
            <Avatar name={b.name || b.id} size={32} />
            <Link to={`/channel/${b.id}`} className={styles.blockedName}>
              <span className="truncate">{b.name || b.id}</span>
              <span className={styles.blockedId}>{b.id}</span>
            </Link>
            <IconButton
              size="sm"
              icon={<Ban size={15} />}
              label={t('menu.unblockChannel')}
              onClick={() => {
                unblock(b.id)
                toast(t('settings.blocked.unblocked', { name: b.name || b.id }), {
                  type: 'success',
                  action: { label: t('common.undo'), onClick: () => useLibrary.getState().blockChannel(b.id, b.name) }
                })
              }}
            />
          </li>
        ))}
      </ul>
      {blocked.length > 1 && (
        <div className={styles.inlineActions}>
          <Button size="sm" variant="ghost" onClick={() => void unblockAll()}>
            {t('settings.blocked.unblockAll')}
          </Button>
        </div>
      )}
    </div>
  )
}

export default function DistractionSection(): ReactNode {
  const t = useT()
  const s = useSettings()
  const activeCount = HIDE_KEYS.filter((k) => s[k]).length
  const focusOn = Object.entries(FOCUS_PRESET).every(([k, v]) => s[k as keyof Settings] === v)

  const showAll = (): void => {
    const patch: Record<string, boolean> = {}
    for (const k of HIDE_KEYS) patch[k] = false
    void setSetting(patch as Partial<Settings>)
  }

  return (
    <SectionShell
      id="distraction"
      title={t('settings.section.distraction')}
      description={t('settings.section.distractionDesc')}
      icon={<EyeOff size={20} />}
      keys={sectionKeys('distraction')}
      keywords="distraction dikkat dağıtmayan odak focus"
    >
      <SettingSection title={t('settings.group.presets')} icon={<Wand2 size={16} />}>
        <SettingRow
          label={t('settings.distraction.presets')}
          description={t('settings.distraction.presetsDesc', { count: activeCount })}
          keywords="preset hazır odak focus mode modu hepsini göster show all"
          layout="stacked"
        >
          <Button
            size="sm"
            variant={focusOn ? 'primary' : 'soft'}
            icon={<Brain size={14} />}
            onClick={() => void setSetting(FOCUS_PRESET)}
            disabled={focusOn}
          >
            {focusOn ? t('settings.distraction.focusActive') : t('settings.distraction.focus')}
          </Button>
          <Button size="sm" variant="ghost" icon={<Eye size={14} />} onClick={showAll} disabled={activeCount === 0}>
            {t('settings.distraction.showAll')}
          </Button>
        </SettingRow>
      </SettingSection>

      <SettingSection title={t('settings.group.feeds')} icon={<LayoutList size={16} />}>
        <ToggleSetting k="hideShorts" label={t('settings.hideShorts')} description={t('settings.hideShortsDesc')} keywords="shorts kısa video" />
        <ToggleSetting k="hideLive" label={t('settings.hideLive')} description={t('settings.hideLiveDesc')} keywords="live canlı yayın stream" />
        <ToggleSetting k="hideUpcoming" label={t('settings.hideUpcoming')} description={t('settings.hideUpcomingDesc')} keywords="upcoming yakında premiere gala" />
        <ToggleSetting k="hideWatched" label={t('settings.hideWatched')} description={t('settings.hideWatchedDesc')} keywords="watched izlenen izlenmiş" />
        <ToggleSetting k="hideTrending" label={t('settings.hideTrending')} description={t('settings.hideTrendingDesc')} keywords="trending trendler sidebar" />
        <ToggleSetting k="hidePopular" label={t('settings.hidePopular')} description={t('settings.hidePopularDesc')} keywords="popular popüler sidebar" />
      </SettingSection>

      <SettingSection title={t('settings.group.watchPage')} icon={<MonitorPlay size={16} />}>
        <ToggleSetting k="hideComments" label={t('settings.hideComments')} description={t('settings.hideCommentsDesc')} keywords="comments yorumlar" />
        <ToggleSetting
          k="hideRecommended"
          label={t('settings.hideRecommended')}
          description={t('settings.hideRecommendedDesc')}
          keywords="recommended önerilen related ilgili"
        />
        <ToggleSetting k="hideLiveChat" label={t('settings.hideLiveChat')} description={t('settings.hideLiveChatDesc')} keywords="live chat canlı sohbet" />
        <ToggleSetting k="hideDescription" label={t('settings.hideDescription')} description={t('settings.hideDescriptionDesc')} keywords="description açıklama" />
        <ToggleSetting k="hideChapters" label={t('settings.hideChapters')} description={t('settings.hideChaptersDesc')} keywords="chapters bölümler" />
        <ToggleSetting
          k="hideChannelCommunity"
          label={t('settings.hideChannelCommunity')}
          description={t('settings.hideChannelCommunityDesc')}
          keywords="community topluluk gönderi post"
        />
      </SettingSection>

      <SettingSection title={t('settings.group.counts')} icon={<Hash size={16} />}>
        <ToggleSetting k="hideViewCounts" label={t('settings.hideViewCounts')} description={t('settings.hideViewCountsDesc')} keywords="views görüntüleme sayısı" />
        <ToggleSetting k="hideLikeCounts" label={t('settings.hideLikeCounts')} description={t('settings.hideLikeCountsDesc')} keywords="likes beğeni sayısı" />
        <ToggleSetting
          k="hideSubscriberCounts"
          label={t('settings.hideSubscriberCounts')}
          description={t('settings.hideSubscriberCountsDesc')}
          keywords="subscribers abone sayısı"
        />
      </SettingSection>

      <SettingSection title={t('settings.group.titlesThumbs')} icon={<ImageIcon size={16} />}>
        <ToggleSetting
          k="hideVideoTitlesClickbait"
          label={t('settings.hideVideoTitlesClickbait')}
          description={t('settings.hideVideoTitlesClickbaitDesc')}
          keywords="clickbait tık tuzağı büyük harf uppercase başlık title"
          icon={<Sparkles size={14} />}
        />
        <SettingRow
          label={t('settings.thumbnailPreference')}
          description={t('settings.thumbnailPreferenceDesc')}
          keywords="thumbnail küçük resim kapak blur bulanık gizle hidden başlangıç orta son"
          keys={['thumbnailPreference']}
          layout="block"
        >
          <OptionTiles<ThumbnailPreference>
            value={s.thumbnailPreference}
            onChange={(v) => void setSetting({ thumbnailPreference: v })}
            ariaLabel={t('settings.thumbnailPreference')}
            minWidth={130}
            options={THUMB_PREFS.map((p) => ({
              value: p,
              label: t(`settings.thumb.${p}`),
              description: t(`settings.thumb.${p}Desc`),
              preview: <ThumbPreview pref={p} />
            }))}
          />
        </SettingRow>
      </SettingSection>

      <SettingSection title={t('settings.group.blocking')} icon={<Ban size={16} />}>
        <SettingRow
          label={t('settings.blockedKeywords')}
          description={t('settings.blockedKeywordsDesc')}
          keywords="blocked keywords engellenen kelimeler anahtar sözcük filtre"
          keys={['blockedKeywords']}
          icon={<Tag size={14} />}
          layout="block"
        >
          <KeywordEditor
            value={s.blockedKeywords}
            onChange={(next) => void setSetting({ blockedKeywords: next })}
            placeholder={t('settings.blockedKeywordsPlaceholder')}
            ariaLabel={t('settings.blockedKeywords')}
          />
        </SettingRow>
        <SettingRow
          label={t('settings.blockedChannels')}
          description={t('settings.blockedChannelsDesc')}
          keywords="blocked channels engellenen kanallar unblock engeli kaldır"
          icon={<UserX size={14} />}
          layout="block"
        >
          <BlockedChannels />
        </SettingRow>
      </SettingSection>
    </SectionShell>
  )
}
