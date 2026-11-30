import { getToken } from '../auth/token'
import { API_BASE } from './baseUrl'
import { putPhoto } from '../editor/putPhoto'
import type { PhotoUploadOptions } from '../editor/coverUpload'
import type { RsvpMeal, RsvpSide } from '../blocks/rsvpOptions'
import type { PlaceSearchResult } from '../blocks/mapPlace'
import type {
  CoEditorInvitePreview,
  CoEditorStatus,
  GuestInvitation,
  GuestbookEntryItem,
  Invitation,
  MediaAsset,
  MediaType,
  Member,
  PageData,
  RsvpEntry,
  Template,
  TemplateDetail,
} from './types'

/** status and the server's optional error code let callers branch, e.g. on STALE_VERSION. */
class ApiError extends Error {
  readonly status: number
  readonly code?: string
  constructor(message: string, status: number, code?: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const token = getToken()
  const res = await fetch(`${API_BASE}${path}`, {
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...options,
  })
  if (!res.ok) {
    const body = await res.json().catch(() => null)
    throw new ApiError(body?.message ?? `요청에 실패했습니다 (${res.status})`, res.status, typeof body?.code === 'string' ? body.code : undefined)
  }
  if (res.status === 204) {
    return undefined as T
  }
  return (await res.json()) as T
}

export const api = {
  register: (body: { email: string; password: string; name: string; agreedToPolicies: boolean }) =>
    request<{ token: string }>('/api/auth/register', { method: 'POST', body: JSON.stringify(body) }),

  login: (body: { email: string; password: string }) =>
    request<{ token: string }>('/api/auth/login', { method: 'POST', body: JSON.stringify(body) }),

  getMe: () => request<Member>('/api/auth/me'),

  listTemplates: () => request<Template[]>('/api/templates'),

  getTemplate: (id: string) => request<TemplateDetail>(`/api/templates/${encodeURIComponent(id)}`),

  /** 'venue' keeps wedding venues only (halls, hotels, convention halls); 'all' is the fallback for anywhere else. */
  searchPlaces: (query: string, scope: 'venue' | 'all' = 'venue') =>
    request<PlaceSearchResult[]>(`/api/places/search?query=${encodeURIComponent(query)}&scope=${scope}`),

  createInvitation: (body: { templateId: string; slug: string; weddingDate: string }) =>
    request<Invitation>('/api/invitations', { method: 'POST', body: JSON.stringify(body) }),

  listMyInvitations: () => request<Invitation[]>('/api/invitations'),

  getInvitation: (id: string) => request<Invitation>(`/api/invitations/${id}`),

  updatePageData: (id: string, pageData: PageData, version: number) => {
    const body = JSON.stringify({ pageData, version })
    return request<Invitation>(`/api/invitations/${id}/page-data`, {
      method: 'PUT',
      body,
      // An autosave sent as the tab hides may outlive the page. Browsers refuse keepalive bodies
      // over 64KiB, so larger pages go out as a normal request.
      keepalive: new TextEncoder().encode(body).length < 60_000,
    })
  },

  updateWeddingDate: (id: string, weddingDate: string) =>
    request<Invitation>(`/api/invitations/${id}/wedding-date`, {
      method: 'PUT',
      body: JSON.stringify({ weddingDate }),
    }),

  publishInvitation: (id: string) => request<Invitation>(`/api/invitations/${id}/publish`, { method: 'POST' }),

  unpublishInvitation: (id: string) => request<Invitation>(`/api/invitations/${id}/unpublish`, { method: 'POST' }),

  issueReviewLink: (id: string) => request<{ token: string }>(`/api/invitations/${id}/review-link`, { method: 'POST' }),

  revokeReviewLink: (id: string) => request<void>(`/api/invitations/${id}/review-link`, { method: 'DELETE' }),

  getCoEditor: (id: string) => request<CoEditorStatus>(`/api/invitations/${id}/co-editor`),

  // Owner removes the co-editor, or the co-editor leaves.
  removeCoEditor: (id: string) => request<void>(`/api/invitations/${id}/co-editor`, { method: 'DELETE' }),

  openCoEditorInvite: (id: string) => request<{ token: string }>(`/api/invitations/${id}/co-editor/invite`, { method: 'POST' }),

  revokeCoEditorInvite: (id: string) => request<void>(`/api/invitations/${id}/co-editor/invite`, { method: 'DELETE' }),

  previewCoEditorInvite: (token: string) => request<CoEditorInvitePreview>(`/api/co-editor-invites/${encodeURIComponent(token)}`),

  acceptCoEditorInvite: (token: string) =>
    request<{ invitationId: string }>(`/api/co-editor-invites/${encodeURIComponent(token)}/accept`, { method: 'POST' }),

  getByReviewToken: (token: string) => request<GuestInvitation>(`/api/invitations/review/${encodeURIComponent(token)}`),

  getBySlug: (slug: string) => request<GuestInvitation>(`/api/invitations/slug/${slug}`),

  checkSlugAvailable: (slug: string) =>
    request<{ available: boolean }>(`/api/invitations/slug-available?slug=${encodeURIComponent(slug)}`),

  listRsvps: (invitationId: string) => request<RsvpEntry[]>(`/api/invitations/${invitationId}/rsvps`),

  submitRsvp: (
    invitationId: string,
    body: { guestName: string; attending: boolean; guestCount: number; message?: string; side?: RsvpSide; meal?: RsvpMeal },
  ) =>
    request<RsvpEntry>(`/api/invitations/${invitationId}/rsvps`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  listGuestbook: (invitationId: string) =>
    request<GuestbookEntryItem[]>(`/api/invitations/${invitationId}/guestbook`),

  // The couple's view: includes entries while the guestbook is hidden from guests.
  listGuestbookForOwner: (invitationId: string) =>
    request<GuestbookEntryItem[]>(`/api/invitations/${invitationId}/guestbook/manage`),

  submitGuestbook: (invitationId: string, body: { author: string; message: string }) =>
    request<GuestbookEntryItem>(`/api/invitations/${invitationId}/guestbook`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  deleteGuestbookEntry: (invitationId: string, entryId: string) =>
    request<void>(`/api/invitations/${invitationId}/guestbook/${entryId}`, { method: 'DELETE' }),

  presignMediaUpload: (invitationId: string, fileName: string, contentType: string, type: MediaType, contentLength: number, signal?: AbortSignal) =>
    request<{ uploadUrl: string; r2Key: string; publicUrl: string }>(
      `/api/invitations/${invitationId}/media/presign`,
      { method: 'POST', body: JSON.stringify({ fileName, contentType, type, contentLength }), signal },
    ),

  attachMedia: (invitationId: string, r2Key: string, type: MediaType, sortOrder: number, signal?: AbortSignal) =>
    request<MediaAsset>(`/api/invitations/${invitationId}/media`, {
      method: 'POST',
      body: JSON.stringify({ r2Key, type, sortOrder }),
      signal,
    }),

  // Uploads go straight from the browser to R2 via the presigned URL — never through our API.
  uploadImage: async (invitationId: string, file: File, type: MediaType, sortOrder: number, options: PhotoUploadOptions = {}): Promise<MediaAsset> => {
    options.signal?.throwIfAborted()
    const { uploadUrl, r2Key } = await api.presignMediaUpload(invitationId, file.name, file.type, type, file.size, options.signal)
    await putPhoto(uploadUrl, file, options)
    options.signal?.throwIfAborted()
    return api.attachMedia(invitationId, r2Key, type, sortOrder, options.signal)
  },
}
