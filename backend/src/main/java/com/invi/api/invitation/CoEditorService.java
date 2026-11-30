package com.invi.api.invitation;

import com.invi.api.invitation.CoEditorDtos.CoEditorAcceptedDto;
import com.invi.api.invitation.CoEditorDtos.CoEditorInviteDto;
import com.invi.api.invitation.CoEditorDtos.CoEditorInvitePreviewDto;
import com.invi.api.invitation.CoEditorDtos.CoEditorStatusDto;
import com.fasterxml.jackson.databind.JsonNode;
import com.invi.api.account.MemberRepository;
import com.invi.api.common.ConflictException;
import com.invi.api.common.NotFoundException;
import com.invi.api.media.MediaLifecycle;
import java.util.UUID;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * One co-editor per invitation, invited by a single-use link the partner opens while logged in.
 * Nothing here touches the invitation entity (the token is a bulk update, the relation its own
 * table), so inviting, accepting and removing never make an open editor's next save stale.
 * Writes take the shared invitation lock so two accepts of one link cannot both succeed.
 */
@Service
@RequiredArgsConstructor
public class CoEditorService {

    static final String INVITE_GONE = "초대 링크가 없거나 이미 사용되었어요. 보낸 분께 새 링크를 받아 주세요.";
    static final String ALREADY_HAS_CO_EDITOR = "이미 공동 편집자가 있어요. 먼저 내보낸 뒤 새로 초대해 주세요.";
    static final String OWN_INVITE = "직접 만든 청첩장이에요. 초대 링크는 함께 편집할 분께 보내 주세요.";

    private final InvitationRepository invitations;
    private final InvitationCollaboratorRepository collaborators;
    private final MemberRepository members;
    private final InvitationAccess access;
    private final MediaLifecycle lifecycle;

    public CoEditorStatusDto status(UUID memberId, UUID invitationId) {
        Invitation invitation = access.requireEditor(memberId, invitationId);
        boolean owner = InvitationAccess.isOwner(invitation, memberId);
        String coEditorName = collaborators.findByInvitationId(invitationId)
                .map(c -> c.getMember().getName())
                .orElse(null);
        return new CoEditorStatusDto(
                owner ? InvitationRole.OWNER : InvitationRole.EDITOR,
                invitation.getMember().getName(),
                coEditorName,
                // The open invite is a key to edit rights: only the owner gets to see or share it.
                owner ? invitation.getCoEditorInviteToken() : null);
    }

    /** Returns the open invite if there is one, so copying the link twice never breaks the first copy. */
    @Transactional
    public CoEditorInviteDto openInvite(UUID memberId, UUID invitationId) {
        lifecycle.lock();
        Invitation invitation = access.requireOwner(memberId, invitationId);
        if (collaborators.findByInvitationId(invitationId).isPresent()) {
            throw new ConflictException(ALREADY_HAS_CO_EDITOR);
        }
        if (invitation.getCoEditorInviteToken() != null) {
            return new CoEditorInviteDto(invitation.getCoEditorInviteToken());
        }
        String token;
        do {
            token = InvitationService.newReviewToken();
        } while (invitations.existsByCoEditorInviteToken(token));
        invitations.updateCoEditorInviteToken(invitationId, token);
        return new CoEditorInviteDto(token);
    }

    @Transactional
    public void revokeInvite(UUID memberId, UUID invitationId) {
        lifecycle.lock();
        access.requireOwner(memberId, invitationId);
        invitations.updateCoEditorInviteToken(invitationId, null);
    }

    /** What the invited person sees before accepting: whose invitation, for which couple. */
    public CoEditorInvitePreviewDto preview(UUID memberId, String token) {
        Invitation invitation = invitations.findByCoEditorInviteToken(token)
                .orElseThrow(() -> new NotFoundException(INVITE_GONE));
        return new CoEditorInvitePreviewDto(
                invitation.getId(),
                invitation.getMember().getName(),
                heroName(invitation.getPageData(), "groomName"),
                heroName(invitation.getPageData(), "brideName"),
                invitation.getWeddingDate(),
                InvitationAccess.isOwner(invitation, memberId));
    }

    /** Single use: accepting closes the link, so a forwarded copy cannot add anyone else. */
    @Transactional
    public CoEditorAcceptedDto accept(UUID memberId, String token) {
        lifecycle.lock();
        Invitation invitation = invitations.findByCoEditorInviteToken(token)
                .orElseThrow(() -> new NotFoundException(INVITE_GONE));
        if (InvitationAccess.isOwner(invitation, memberId)) {
            throw new ConflictException(OWN_INVITE);
        }
        if (collaborators.findByInvitationId(invitation.getId()).isPresent()) {
            throw new ConflictException(ALREADY_HAS_CO_EDITOR);
        }
        collaborators.save(InvitationCollaborator.of(invitation, members.getReferenceById(memberId)));
        invitations.updateCoEditorInviteToken(invitation.getId(), null);
        return new CoEditorAcceptedDto(invitation.getId());
    }

    /**
     * The owner removes the co-editor, or the co-editor leaves. Either way the co-editor loses
     * access at once; everything they edited stays (it is part of the invitation).
     */
    @Transactional
    public void remove(UUID memberId, UUID invitationId) {
        lifecycle.lock();
        access.requireEditor(memberId, invitationId);
        collaborators.deleteAllByInvitationId(invitationId);
    }

    private static String heroName(JsonNode pageData, String field) {
        if (pageData == null || !pageData.path("blocks").isArray()) {
            return null;
        }
        for (JsonNode block : pageData.path("blocks")) {
            if ("hero".equals(block.path("type").asText())) {
                JsonNode value = block.path("content").path(field);
                return value.isTextual() && !value.asText().isBlank() ? value.asText().strip() : null;
            }
        }
        return null;
    }
}
