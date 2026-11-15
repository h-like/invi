package com.invi.api.invitation;

import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface InvitationCollaboratorRepository extends JpaRepository<InvitationCollaborator, UUID> {

    Optional<InvitationCollaborator> findByInvitationId(UUID invitationId);

    boolean existsByInvitationIdAndMemberId(UUID invitationId, UUID memberId);

    /** No context clear: the expiry batch still deletes the managed invitation right after. */
    @Modifying(flushAutomatically = true)
    @Query("delete from InvitationCollaborator c where c.invitation.id = :invitationId")
    int deleteAllByInvitationId(@Param("invitationId") UUID invitationId);
}
