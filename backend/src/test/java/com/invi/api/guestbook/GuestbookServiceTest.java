package com.invi.api.guestbook;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.invi.api.account.AuthProvider;
import com.invi.api.account.Member;
import com.invi.api.common.ForbiddenException;
import com.invi.api.common.GuestWriteRateLimiter;
import com.invi.api.common.NotFoundException;
import com.invi.api.common.TooManyRequestsException;
import com.invi.api.common.TestEntityIds;
import com.invi.api.invitation.Invitation;
import com.invi.api.invitation.InvitationRepository;
import com.invi.api.invitation.InvitationStatus;
import java.time.LocalDate;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

@ExtendWith(MockitoExtension.class)
class GuestbookServiceTest {

    @Mock private GuestbookEntryRepository guestbookEntryRepository;
    @Mock private InvitationRepository invitationRepository;
    @Mock private GuestWriteRateLimiter rateLimiter;
    @Mock private com.invi.api.invitation.InvitationCollaboratorRepository collaboratorRepository;

    private GuestbookService guestbookService;

    @BeforeEach
    void setUp() {
        guestbookService = new GuestbookService(guestbookEntryRepository, invitationRepository, rateLimiter,
                new com.invi.api.invitation.InvitationAccess(invitationRepository, collaboratorRepository));
    }

    private static Member ownerWithId(UUID id) {
        Member owner = Member.builder().provider(AuthProvider.KAKAO).providerId("owner").email("o@b.com").name("O").build();
        TestEntityIds.setId(owner, id);
        return owner;
    }

    @Test
    void submit_savesEntry_whenInvitationExists() {
        UUID invitationId = UUID.randomUUID();
        Invitation invitation = published();
        when(invitationRepository.findById(invitationId)).thenReturn(Optional.of(invitation));
        when(guestbookEntryRepository.save(any(GuestbookEntry.class))).thenAnswer(inv -> inv.getArgument(0));

        GuestbookEntryDto result =
                guestbookService.submit(invitationId, new CreateGuestbookRequest("친구1", "축하해!"), "203.0.113.7");

        assertThat(result.author()).isEqualTo("친구1");
        assertThat(result.message()).isEqualTo("축하해!");
    }

    @Test
    void submit_throwsNotFound_whenInvitationMissing() {
        UUID invitationId = UUID.randomUUID();
        when(invitationRepository.findById(invitationId)).thenReturn(Optional.empty());

        assertThatThrownBy(
                        () -> guestbookService.submit(invitationId, new CreateGuestbookRequest("A", "B"), "203.0.113.7"))
                .isInstanceOf(NotFoundException.class);
    }

    @Test
    void delete_removesEntry_whenCallerIsOwner() {
        UUID ownerId = UUID.randomUUID();
        UUID invitationId = UUID.randomUUID();
        UUID entryId = UUID.randomUUID();
        Invitation invitation =
                Invitation.builder().slug("s").weddingDate(LocalDate.now()).member(ownerWithId(ownerId)).build();
        TestEntityIds.setId(invitation, invitationId);
        GuestbookEntry entry =
                GuestbookEntry.builder().invitation(invitation).author("A").message("B").build();
        when(invitationRepository.findById(invitationId)).thenReturn(Optional.of(invitation));
        when(guestbookEntryRepository.findById(entryId)).thenReturn(Optional.of(entry));

        guestbookService.delete(ownerId, invitationId, entryId);

        assertThat(entry.getDeletedAt()).isNotNull();
    }

    @Test
    void delete_throwsForbidden_whenCallerIsNotInvitationOwner() {
        UUID invitationId = UUID.randomUUID();
        UUID entryId = UUID.randomUUID();
        Invitation invitation =
                Invitation.builder()
                        .slug("s")
                        .weddingDate(LocalDate.now())
                        .member(ownerWithId(UUID.randomUUID()))
                        .build();
        when(invitationRepository.findById(invitationId)).thenReturn(Optional.of(invitation));

        assertThatThrownBy(() -> guestbookService.delete(UUID.randomUUID(), invitationId, entryId))
                .isInstanceOf(ForbiddenException.class);
    }

    @Test
    void delete_throwsNotFound_whenEntryBelongsToDifferentInvitation() {
        UUID ownerId = UUID.randomUUID();
        UUID actualInvitationId = UUID.randomUUID();
        UUID otherInvitationId = UUID.randomUUID();
        UUID entryId = UUID.randomUUID();

        Invitation actualInvitation =
                Invitation.builder().slug("s").weddingDate(LocalDate.now()).member(ownerWithId(ownerId)).build();
        TestEntityIds.setId(actualInvitation, actualInvitationId);
        Invitation otherInvitation =
                Invitation.builder().slug("t").weddingDate(LocalDate.now()).member(ownerWithId(ownerId)).build();
        TestEntityIds.setId(otherInvitation, otherInvitationId);
        GuestbookEntry entry =
                GuestbookEntry.builder().invitation(actualInvitation).author("A").message("B").build();

        when(invitationRepository.findById(otherInvitationId)).thenReturn(Optional.of(otherInvitation));
        when(guestbookEntryRepository.findById(entryId)).thenReturn(Optional.of(entry));

        assertThatThrownBy(() -> guestbookService.delete(ownerId, otherInvitationId, entryId))
                .isInstanceOf(NotFoundException.class);
    }

    @Test
    void submit_countsAgainstTheRateLimitOnlyForAnExistingInvitation() {
        UUID invitationId = UUID.randomUUID();
        when(invitationRepository.findById(invitationId)).thenReturn(Optional.empty());

        assertThatThrownBy(() -> guestbookService.submit(invitationId, new CreateGuestbookRequest("A", "B"), "203.0.113.7"))
                .isInstanceOf(NotFoundException.class);
        verifyNoInteractions(rateLimiter);
    }

    @Test
    void submit_savesNothing_whenRateLimited() {
        UUID invitationId = UUID.randomUUID();
        Invitation invitation = published();
        when(invitationRepository.findById(invitationId)).thenReturn(Optional.of(invitation));
        doThrow(new TooManyRequestsException(60)).when(rateLimiter)
                .acquire(GuestWriteRateLimiter.Kind.GUESTBOOK, invitationId, "203.0.113.7");

        assertThatThrownBy(() -> guestbookService.submit(invitationId, new CreateGuestbookRequest("A", "B"), "203.0.113.7"))
                .isInstanceOf(TooManyRequestsException.class);
        verify(guestbookEntryRepository, never()).save(any());
    }

    @Test
    void submit_treatsUnpublishedInvitationAsMissing_withoutCounting() {
        UUID invitationId = UUID.randomUUID();
        Invitation draft = Invitation.builder().slug("s").weddingDate(LocalDate.now()).build();
        when(invitationRepository.findById(invitationId)).thenReturn(Optional.of(draft));

        assertThatThrownBy(() -> guestbookService.submit(invitationId, new CreateGuestbookRequest("A", "B"), "203.0.113.7"))
                .isInstanceOf(NotFoundException.class);
        verifyNoInteractions(rateLimiter);
        verify(guestbookEntryRepository, never()).save(any());
    }

    @Test
    void submit_releasesThePermit_whenSavingFails() {
        UUID invitationId = UUID.randomUUID();
        when(invitationRepository.findById(invitationId)).thenReturn(Optional.of(published()));
        when(guestbookEntryRepository.save(any())).thenThrow(new IllegalStateException("db down"));

        assertThatThrownBy(() -> guestbookService.submit(invitationId, new CreateGuestbookRequest("A", "B"), "203.0.113.7"))
                .isInstanceOf(IllegalStateException.class);
        verify(rateLimiter).release(GuestWriteRateLimiter.Kind.GUESTBOOK, invitationId, "203.0.113.7");
    }

    @Test
    void submit_rejectsNewEntries_whileTheGuestbookIsHidden_withoutCounting() {
        UUID invitationId = UUID.randomUUID();
        when(invitationRepository.findById(invitationId)).thenReturn(Optional.of(publishedWith(false)));

        assertThatThrownBy(() -> guestbookService.submit(invitationId, new CreateGuestbookRequest("A", "B"), "203.0.113.7"))
                .isInstanceOf(ForbiddenException.class);
        verifyNoInteractions(rateLimiter);
        verify(guestbookEntryRepository, never()).save(any());
    }

    @Test
    void findForGuests_listsEntries_onlyWhileTheGuestbookIsShown() {
        UUID shownId = UUID.randomUUID();
        UUID hiddenId = UUID.randomUUID();
        Invitation shown = publishedWith(true);
        GuestbookEntry entry = GuestbookEntry.builder().invitation(shown).author("친구").message("축하해").build();
        when(invitationRepository.findById(shownId)).thenReturn(Optional.of(shown));
        when(invitationRepository.findById(hiddenId)).thenReturn(Optional.of(publishedWith(false)));
        when(guestbookEntryRepository.findByInvitationIdAndDeletedAtIsNullOrderByCreatedAtDescIdDesc(shownId)).thenReturn(List.of(entry));

        assertThat(guestbookService.findForGuests(shownId)).extracting(GuestbookEntryDto::author).containsExactly("친구");
        assertThat(guestbookService.findForGuests(hiddenId)).isEmpty();
        verify(guestbookEntryRepository, never()).findByInvitationIdAndDeletedAtIsNullOrderByCreatedAtDescIdDesc(hiddenId);
    }

    @Test
    void findForGuests_treatsADraftAsMissing() {
        UUID invitationId = UUID.randomUUID();
        Invitation draft = Invitation.builder().slug("s").weddingDate(LocalDate.now()).build();
        when(invitationRepository.findById(invitationId)).thenReturn(Optional.of(draft));

        assertThatThrownBy(() -> guestbookService.findForGuests(invitationId)).isInstanceOf(NotFoundException.class);
    }

    @Test
    void findForOwner_keepsEarlierEntries_whileTheGuestbookIsHidden() {
        UUID invitationId = UUID.randomUUID();
        UUID ownerId = UUID.randomUUID();
        Invitation hidden = publishedWith(ownerWithId(ownerId), false);
        GuestbookEntry entry = GuestbookEntry.builder().invitation(hidden).author("친구").message("축하해").build();
        when(invitationRepository.findById(invitationId)).thenReturn(Optional.of(hidden));
        when(guestbookEntryRepository.findByInvitationIdAndDeletedAtIsNullOrderByCreatedAtDescIdDesc(invitationId)).thenReturn(List.of(entry));

        assertThat(guestbookService.findForOwner(ownerId, invitationId)).hasSize(1);
        assertThatThrownBy(() -> guestbookService.findForOwner(UUID.randomUUID(), invitationId))
                .isInstanceOf(ForbiddenException.class);
    }

    private static Invitation published() {
        return publishedWith(true);
    }

    /** A published page whose guestbook section is shown ({@code true}) or hidden by the couple. */
    private static Invitation publishedWith(boolean guestbookVisible) {
        return publishedWith(null, guestbookVisible);
    }

    private static Invitation publishedWith(Member owner, boolean guestbookVisible) {
        try {
            return Invitation.builder()
                    .member(owner)
                    .slug("s")
                    .weddingDate(LocalDate.now())
                    .status(InvitationStatus.PUBLISHED)
                    .pageData(new ObjectMapper().readTree(
                            "{\"blocks\":[{\"id\":\"guestbook-1\",\"type\":\"guestbook\",\"visible\":" + guestbookVisible + "}]}"))
                    .build();
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }
}
