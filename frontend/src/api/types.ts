import type { RsvpMeal, RsvpSide } from '../blocks/rsvpOptions'

export type BlockType =
  | 'hero'
  | 'gallery'
  | 'rsvp'
  | 'map'
  | 'account'
  | 'guestbook'
  | 'countdown'

export interface Block {
  id: string
  type: BlockType
  order: number
  visible: boolean
  content: Record<string, unknown>
  style: Record<string, unknown>
}

// Theme codes come from src/editor/themes.json, shared with the backend TemplateSeeder.
export type DesignTheme = string
export type InvitationFont = 'serif' | 'sans'
export type InvitationFontSize = 'normal' | 'large' | 'larger'
export type HeroLayout = 'frame' | 'photo-full' | 'typographic'

export interface PageDesign {
  theme: DesignTheme
  backgroundColor: string
  accentColor: string
  fontFamily: InvitationFont
  fontSize: InvitationFontSize
  heroLayout: HeroLayout
  /** Id of one of the theme's moods (themes.json); absent for its first one. */
  mood?: string
  /** The couple's changes on top of the theme's look; editor/model.ts validates them. */
  look?: LookOverrides
}

export interface LookOverrides {
  parts?: Record<string, string>
  tokens?: Record<string, string>
}

export interface PageData {
  blocks: Block[]
  design?: PageDesign
  [key: string]: unknown
}

export type Plan = 'FREE' | 'PAID'
export type InvitationStatus = 'DRAFT' | 'PUBLISHED' | 'ARCHIVED'

export interface Template {
  id: string
  name: string
  category: string
  thumbnailUrl: string | null
}

export interface TemplateDetail extends Template {
  defaultPageData: PageData | null
}

export interface Invitation {
  id: string
  slug: string
  templateId: string
  weddingDate: string
  plan: Plan
  status: InvitationStatus
  pageData: PageData | null
  langVariants: unknown
  /** Stored revision; page saves send it back so an older copy cannot overwrite a newer one. */
  version: number
  /** Key to the private review page /r/{token}; null until the owner or co-editor makes a link. */
  reviewToken?: string | null
  /** The caller's role: the account that made it, or its invited co-editor. */
  role?: InvitationRole
}

export type InvitationRole = 'OWNER' | 'EDITOR'

/** Who can edit an invitation (editor sharing panel). */
export interface CoEditorStatus {
  role: InvitationRole
  ownerName: string
  /** Null while there is no co-editor. */
  coEditorName: string | null
  /** Open invite key for /join/{token}; null when none is open, always null for the co-editor. */
  inviteToken: string | null
}

export interface CoEditorInvitePreview {
  invitationId: string
  ownerName: string
  groomName: string | null
  brideName: string | null
  weddingDate: string
  /** The owner opened their own link. */
  ownInvitation: boolean
}

export interface GuestInvitation {
  id: string
  slug: string
  weddingDate: string
  pageData: PageData | null
  langVariants: unknown
}

export interface RsvpEntry {
  id: string
  guestName: string
  attending: boolean
  guestCount: number
  message: string | null
  side: RsvpSide | null
  meal: RsvpMeal | null
  createdAt: string
}

export interface GuestbookEntryItem {
  id: string
  author: string
  message: string
  createdAt: string
}

export type MediaType = 'GALLERY' | 'OG' | 'COVER'

export interface MediaAsset {
  id: string
  url: string
  type: MediaType
  sortOrder: number
}

export interface Member {
  id: string
  email: string
  name: string
}

export interface AccountEntry {
  holder: string
  bank: string
  accountNumber: string
  message: string
}

export const ACCOUNT_ROLES = [
  'groom',
  'groomFather',
  'groomMother',
  'bride',
  'brideFather',
  'brideMother',
] as const

export type AccountRole = (typeof ACCOUNT_ROLES)[number]

export const ACCOUNT_ROLE_LABELS: Record<AccountRole, string> = {
  groom: '신랑',
  groomFather: '신랑측 아버님',
  groomMother: '신랑측 어머님',
  bride: '신부',
  brideFather: '신부측 아버님',
  brideMother: '신부측 어머님',
}

export type AccountContent = Record<AccountRole, AccountEntry>

export function emptyAccountEntry(): AccountEntry {
  return { holder: '', bank: '', accountNumber: '', message: '' }
}

export function emptyAccountContent(): AccountContent {
  return {
    groom: emptyAccountEntry(),
    groomFather: emptyAccountEntry(),
    groomMother: emptyAccountEntry(),
    bride: emptyAccountEntry(),
    brideFather: emptyAccountEntry(),
    brideMother: emptyAccountEntry(),
  }
}
