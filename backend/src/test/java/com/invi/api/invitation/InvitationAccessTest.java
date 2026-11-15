package com.invi.api.invitation;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.when;

import com.invi.api.account.AuthProvider;
import com.invi.api.account.Member;
import com.invi.api.common.ForbiddenException;
import com.invi.api.common.NotFoundException;
import com.invi.api.common.TestEntityIds;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

@ExtendWith(MockitoExtension.class)
class InvitationAccessTest {

    @Mock private InvitationRepository invitations;
    @Mock private InvitationCollaboratorRepository collaborators;

    private InvitationAccess access;
    private final UUID ownerId = UUID.randomUUID();
    private final UUID id = UUID.randomUUID();
    private Invitation invitation;

    @BeforeEach
    void setUp() {
        access = new InvitationAccess(invitations, collaborators);
        Member owner = Member.builder().provider(AuthProvider.KAKAO).providerId("p").email("e").name("n").build();
        TestEntityIds.setId(owner, ownerId);
        invitation = Invitation.builder().member(owner).build();
    }

    @Test
    void theOwnerMayEditAndManage() {
        when(invitations.findById(id)).thenReturn(Optional.of(invitation));

        assertThat(access.requireEditor(ownerId, id)).isSameAs(invitation);
        assertThat(access.requireOwner(ownerId, id)).isSameAs(invitation);
    }

    @Test
    void theCoEditorMayEdit_butNotManage() {
        UUID partnerId = UUID.randomUUID();
        when(invitations.findById(id)).thenReturn(Optional.of(invitation));
        when(collaborators.existsByInvitationIdAndMemberId(id, partnerId)).thenReturn(true);

        assertThat(access.requireEditor(partnerId, id)).isSameAs(invitation);
        assertThatThrownBy(() -> access.requireOwner(partnerId, id))
                .isInstanceOf(ForbiddenException.class).hasMessage(InvitationAccess.OWNER_ONLY);
    }

    @Test
    void anyoneElseIsRefused() {
        UUID strangerId = UUID.randomUUID();
        when(invitations.findById(id)).thenReturn(Optional.of(invitation));

        assertThatThrownBy(() -> access.requireEditor(strangerId, id))
                .isInstanceOf(ForbiddenException.class).hasMessage(InvitationAccess.NOT_ALLOWED);
        assertThatThrownBy(() -> access.requireOwner(strangerId, id))
                .isInstanceOf(ForbiddenException.class).hasMessage(InvitationAccess.NOT_ALLOWED);
    }

    @Test
    void anUnknownInvitationIsNotFound() {
        when(invitations.findById(id)).thenReturn(Optional.empty());

        assertThatThrownBy(() -> access.requireEditor(ownerId, id)).isInstanceOf(NotFoundException.class);
    }
}
