import type { ReactNode } from 'react'
import { ArrowDownUp, Bell, History, Rss, Users, Zap } from 'lucide-react'
import { useT } from '../../../i18n'
import { useSettings } from '../../../store/settings'
import SettingSection, { SectionShell } from '../SettingSection'
import { NumberSelectSetting, SelectSetting, SliderSetting, ToggleSetting } from '../controls'
import { sectionKeys } from '../registry'

export default function FeedSection(): ReactNode {
  const t = useT()
  const s = useSettings()

  return (
    <SectionShell
      id="feed"
      title={t('settings.section.feed')}
      description={t('settings.section.feedDesc')}
      icon={<Rss size={20} />}
      keys={sectionKeys('feed')}
      keywords="feed akış abonelik"
    >
      <SettingSection title={t('settings.group.subscriptionFeed')} icon={<Users size={16} />}>
        <ToggleSetting
          k="subscriptionsUseRss"
          label={t('settings.subscriptionsUseRss')}
          description={t('settings.subscriptionsUseRssDesc')}
          keywords="rss hızlı fast feed"
          icon={<Zap size={14} />}
        />
        <ToggleSetting
          k="subscriptionsShowShorts"
          label={t('settings.subscriptionsShowShorts')}
          description={t('settings.subscriptionsShowShortsDesc')}
          keywords="shorts kısa"
        />
        <ToggleSetting
          k="subscriptionsShowLive"
          label={t('settings.subscriptionsShowLive')}
          description={t('settings.subscriptionsShowLiveDesc')}
          keywords="live canlı yayın"
        />
        <ToggleSetting
          k="subscriptionsGroupByDay"
          label={t('settings.subscriptionsGroupByDay')}
          description={t('settings.subscriptionsGroupByDayDesc')}
          keywords="group gruplandır gün day tarih date"
        />
        <SliderSetting
          k="subscriptionsFetchConcurrency"
          label={t('settings.subscriptionsFetchConcurrency')}
          description={t('settings.subscriptionsFetchConcurrencyDesc')}
          keywords="concurrency eşzamanlı paralel parallel istek request"
          min={1}
          max={16}
          step={1}
          format={(v) => String(v)}
        />
        <SliderSetting
          k="subscriptionsCacheMinutes"
          label={t('settings.subscriptionsCacheMinutes')}
          description={t('settings.subscriptionsCacheMinutesDesc')}
          keywords="cache önbellek dakika minutes yenile refresh"
          min={0}
          max={180}
          step={5}
          format={(v) => (v === 0 ? t('common.off') : t('settings.unit.minutes', { n: v }))}
        />
        <ToggleSetting
          k="showContinueWatching"
          label={t('x.continue.setting')}
          description={t('x.continue.settingDesc')}
          keywords="continue devam izlemeye resume kaldığın shelf raf"
          icon={<History size={14} />}
        />
      </SettingSection>

      <SettingSection title={t('x.notify.group')} icon={<Bell size={16} />}>
        <ToggleSetting
          k="notifyNewVideos"
          label={t('x.notify.enable')}
          description={t('x.notify.enableDesc')}
          keywords="notification bildirim yeni new upload yükleme"
        />
        <ToggleSetting
          k="notifyOnlyBell"
          label={t('x.notify.onlyBell')}
          description={t('x.notify.onlyBellDesc')}
          keywords="bell zil kanal channel"
          disabled={!s.notifyNewVideos}
        />
        <NumberSelectSetting
          k="notifyCheckMinutes"
          label={t('x.notify.interval')}
          description={t('x.notify.intervalDesc')}
          keywords="interval aralık dakika minutes kontrol check"
          options={[10, 15, 30, 60, 120, 360].map((m) => ({
            value: m,
            label: m >= 60 ? t('settings.unit.hours', { n: m / 60 }) : t('settings.unit.minutes', { n: m })
          }))}
        />
      </SettingSection>

      <SettingSection title={t('settings.group.defaultSorts')} icon={<ArrowDownUp size={16} />}>
        <SelectSetting
          k="defaultTrendingTab"
          label={t('settings.defaultTrendingTab')}
          description={s.hideTrending ? t('settings.defaultTrendingTabHidden') : t('settings.defaultTrendingTabDesc')}
          keywords="trending trend sekme tab müzik oyun film"
          options={[
            { value: 'now', label: t('settings.trending.now') },
            { value: 'music', label: t('settings.trending.music') },
            { value: 'gaming', label: t('settings.trending.gaming') },
            { value: 'movies', label: t('settings.trending.movies') }
          ]}
        />
        <SelectSetting
          k="defaultSearchSort"
          label={t('settings.defaultSearchSort')}
          description={t('settings.defaultSearchSortDesc')}
          keywords="search arama sıralama sort"
          options={[
            { value: 'relevance', label: t('settings.searchSort.relevance') },
            { value: 'upload_date', label: t('settings.searchSort.upload_date') },
            { value: 'view_count', label: t('settings.searchSort.view_count') },
            { value: 'rating', label: t('settings.searchSort.rating') }
          ]}
        />
        <SelectSetting
          k="defaultChannelSort"
          label={t('settings.defaultChannelSort')}
          description={t('settings.defaultChannelSortDesc')}
          keywords="channel kanal sıralama sort videolar"
          options={[
            { value: 'latest', label: t('settings.channelSort.latest') },
            { value: 'popular', label: t('settings.channelSort.popular') },
            { value: 'oldest', label: t('settings.channelSort.oldest') }
          ]}
        />
        <SelectSetting
          k="defaultCommentSort"
          label={t('settings.defaultCommentSort')}
          description={t('settings.defaultCommentSortDesc')}
          keywords="comment yorum sıralama sort"
          options={[
            { value: 'top', label: t('settings.commentSort.top') },
            { value: 'newest', label: t('settings.commentSort.newest') }
          ]}
        />
      </SettingSection>
    </SectionShell>
  )
}
