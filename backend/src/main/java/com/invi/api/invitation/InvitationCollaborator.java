package com.invi.api.invitation;

import com.invi.api.account.Member;
import com.invi.api.common.BaseEntity;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.Table;
import lombok.AccessLevel;
import lombok.Getter;
import lombok.NoArgsConstructor;

/**
 * A second account allowed to edit an invitation (usually the partner). At most one per
 * invitation (unique constraint). Kept outside {@link Invitation} on purpose: adding or removing
 * a co-editor never touches the invitation row, so it never bumps its {@code @Version}.
 */
@Getter
@Entity
@Table(name = "invitation_collaborator")
@NoArgsConstructor(access = AccessLevel.PROTECTED)
public class InvitationCollaborator extends BaseEntity {

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "invitation_id", nullable = false, unique = true)
    private Invitation invitation;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "member_id", nullable = false)
    private Member member;

    public static InvitationCollaborator of(Invitation invitation, Member member) {
        InvitationCollaborator collaborator = new InvitationCollaborator();
        collaborator.invitation = invitation;
        collaborator.member = member;
        return collaborator;
    }
}
