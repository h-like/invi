package com.invi.api.invitation;

import com.invi.api.common.ForbiddenException;
import com.invi.api.common.NotFoundException;
import java.util.UUID;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

/**
 * The one place that decides who may touch an invitation's private data. Every service that
 * reads or writes data belonging to an invitation goes through here instead of comparing
 * {@code invitation.getMember()} itself.
 *
 * <ul>
 *   <li>{@link #requireEditor}: the owner or the co-editor. Editing, publishing, unpublishing,
 *       review links, photos, RSVP/guestbook management: the couple are equal hosts.
 *   <li>{@link #requireOwner}: the owner only. Inviting or removing the co-editor.
 * </ul>
 */
@Component
@RequiredArgsConstructor
public class InvitationAccess {

    public static final String NOT_ALLOWED = "본인 또는 공동 편집자로 초대된 청첩장만 접근할 수 있습니다.";
    public static final String OWNER_ONLY = "청첩장을 만든 분만 할 수 있습니다.";

    private final InvitationRepository invitations;
    private final InvitationCollaboratorRepository collaborators;

    public Invitation requireEditor(UUID memberId, UUID invitationId) {
        Invitation invitation = getOrThrow(invitationId);
        if (!isOwner(invitation, memberId) && !collaborators.existsByInvitationIdAndMemberId(invitationId, memberId)) {
            throw new ForbiddenException(NOT_ALLOWED);
        }
        return invitation;
    }

    public Invitation requireOwner(UUID memberId, UUID invitationId) {
        Invitation invitation = requireEditor(memberId, invitationId);
        if (!isOwner(invitation, memberId)) {
            throw new ForbiddenException(OWNER_ONLY);
        }
        return invitation;
    }

    public static boolean isOwner(Invitation invitation, UUID memberId) {
        return invitation.getMember().getId().equals(memberId);
    }

    private Invitation getOrThrow(UUID id) {
        return invitations.findById(id).orElseThrow(() -> new NotFoundException("청첩장을 찾을 수 없습니다: " + id));
    }
}
