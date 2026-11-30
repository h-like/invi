package com.invi.api.invitation;

import com.invi.api.invitation.CoEditorDtos.CoEditorAcceptedDto;
import com.invi.api.invitation.CoEditorDtos.CoEditorInviteDto;
import com.invi.api.invitation.CoEditorDtos.CoEditorInvitePreviewDto;
import com.invi.api.invitation.CoEditorDtos.CoEditorStatusDto;
import com.invi.api.account.CurrentMember;
import java.util.UUID;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** All endpoints need a login: accepting an invite binds it to the account that opens it. */
@RestController
@RequiredArgsConstructor
public class CoEditorController {

    private final CoEditorService coEditorService;
    private final CurrentMember currentMember;

    @GetMapping("/api/invitations/{id}/co-editor")
    public CoEditorStatusDto status(Authentication authentication, @PathVariable UUID id) {
        return coEditorService.status(currentMember.requireId(authentication), id);
    }

    /** Owner removes the co-editor, or the co-editor leaves. */
    @DeleteMapping("/api/invitations/{id}/co-editor")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void remove(Authentication authentication, @PathVariable UUID id) {
        coEditorService.remove(currentMember.requireId(authentication), id);
    }

    @PostMapping("/api/invitations/{id}/co-editor/invite")
    public CoEditorInviteDto openInvite(Authentication authentication, @PathVariable UUID id) {
        return coEditorService.openInvite(currentMember.requireId(authentication), id);
    }

    @DeleteMapping("/api/invitations/{id}/co-editor/invite")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void revokeInvite(Authentication authentication, @PathVariable UUID id) {
        coEditorService.revokeInvite(currentMember.requireId(authentication), id);
    }

    @GetMapping("/api/co-editor-invites/{token}")
    public CoEditorInvitePreviewDto preview(Authentication authentication, @PathVariable String token) {
        return coEditorService.preview(currentMember.requireId(authentication), token);
    }

    @PostMapping("/api/co-editor-invites/{token}/accept")
    public CoEditorAcceptedDto accept(Authentication authentication, @PathVariable String token) {
        return coEditorService.accept(currentMember.requireId(authentication), token);
    }
}
