import type { ComponentType } from 'react'
import type { SectionId } from '../registry'
import AdblockSection from './AdblockSection'
import AdvancedSection from './AdvancedSection'
import AppearanceSection from './AppearanceSection'
import CaptionsSection from './CaptionsSection'
import DataSectionShell from './DataSectionShell'
import DeArrowSection from './DeArrowSection'
import DistractionSection from './DistractionSection'
import DownloadsSection from './DownloadsSection'
import FeedSection from './FeedSection'
import GeneralSection from './GeneralSection'
import PlayerSection from './PlayerSection'
import PrivacySection from './PrivacySection'
import ShortcutsSection from './ShortcutsSection'
import SponsorBlockSection from './SponsorBlockSection'

export const SECTION_COMPONENTS: Record<SectionId, ComponentType> = {
  general: GeneralSection,
  appearance: AppearanceSection,
  player: PlayerSection,
  captions: CaptionsSection,
  sponsorblock: SponsorBlockSection,
  dearrow: DeArrowSection,
  adblock: AdblockSection,
  distraction: DistractionSection,
  privacy: PrivacySection,
  feed: FeedSection,
  shortcuts: ShortcutsSection,
  data: DataSectionShell,
  downloads: DownloadsSection,
  advanced: AdvancedSection
}
