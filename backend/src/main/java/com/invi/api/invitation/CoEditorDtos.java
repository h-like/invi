package com.invi.api.invitation;

import java.time.LocalDate;
import java.util.UUID;

/** Request/response shapes of {@link CoEditorController}. */
public final class CoEditorDtos {

    private CoEditorDtos() {}

    /** Who can edit this invitation, as the editor's sharing panel shows it. */
    public record CoEditorStatusDto(
            InvitationRole role,
            String ownerName,
            /** Null while there is no co-editor. */
            String coEditorName,
            /** The open invite link key; null when none is open, and always null for the co-editor. */
            String inviteToken) {}

    public record CoEditorInviteDto(String token) {}

    public record CoEditorInvitePreviewDto(
            UUID invitationId,
            String ownerName,
            String groomName,
            String brideName,
            LocalDate weddingDate,
            /** The owner opened their own link: the page says so instead of offering to accept. */
            boolean ownInvitation) {}

    public record CoEditorAcceptedDto(UUID invitationId) {}
}
