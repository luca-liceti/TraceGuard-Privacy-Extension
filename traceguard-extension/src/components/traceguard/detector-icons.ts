import {
  BadgeCheck,
  Cookie,
  FileText,
  Fingerprint,
  Radar,
  TextCursorInput,
  type LucideIcon,
} from "lucide-react"
import type { RankingDetectorKey } from "@/lib/rankings"

/** One icon per detector, shared by Rankings, site details, and the side panel. */
export const DETECTOR_ICONS = {
  tracking: Radar,
  cookies: Cookie,
  inputs: TextCursorInput,
  fingerprinting: Fingerprint,
  reputation: BadgeCheck,
  policy: FileText,
} satisfies Record<RankingDetectorKey, LucideIcon>
