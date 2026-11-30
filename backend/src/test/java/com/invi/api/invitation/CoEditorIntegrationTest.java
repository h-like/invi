package com.invi.api.invitation;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.invi.api.account.AuthProvider;
import com.invi.api.account.Member;
import com.invi.api.account.MemberRepository;
import com.invi.api.common.ConflictException;
import com.invi.api.common.ForbiddenException;
import com.invi.api.common.NotFoundException;
import com.invi.api.common.StaleVersionException;
import com.invi.api.guestbook.GuestbookService;
import com.invi.api.invitation.CoEditorDtos.CoEditorInvitePreviewDto;
import com.invi.api.invitation.CoEditorDtos.CoEditorStatusDto;
import com.invi.api.media.MediaService;
import com.invi.api.rsvp.RsvpService;
import com.invi.api.template.Template;
import com.invi.api.template.TemplateRepository;
import jakarta.persistence.EntityManager;
import java.time.LocalDate;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * The owner invites one co-editor by link; both accounts then edit the same invitation, with
 * the same version guard. Real PostgreSQL with the V5 table and the shared advisory lock, so a
 * full context like {@link InvitationVersionIntegrationTest}. Each test rolls back.
 */
@SpringBootTest(properties = "invi.invitation.expiry.enabled=false")
@Transactional
class CoEditorIntegrationTest {

    private static final JsonMapper JSON = JsonMapper.builder().build();

    @Autowired private CoEditorService coEditors;
    @Autowired private InvitationService invitationService;
    @Autowired private RsvpService rsvpService;
    @Autowired private GuestbookService guestbookService;
    @Autowired private MediaService mediaService;
    @Autowired private InvitationRepository invitations;
    @Autowired private MemberRepository members;
    @Autowired private TemplateRepository templates;
    @Autowired private EntityManager entityManager;

    private UUID ownerId;
    private UUID partnerId;
    private UUID strangerId;
    private UUID id;

    @BeforeEach
    void setUp() throws Exception {
        ownerId = member("신부").getId();
        partnerId = member("신랑").getId();
        strangerId = member("남").getId();
        Template template = templates.save(Template.builder().code("co-" + UUID.randomUUID()).name("t").category("t").build());
        id = invitations.saveAndFlush(Invitation.builder().member(members.getReferenceById(ownerId)).template(template)
                .slug("co-" + UUID.randomUUID()).weddingDate(LocalDate.of(2999, 1, 1))
                .pageData(new com.fasterxml.jackson.databind.ObjectMapper().readTree(
                        "{\"blocks\":[{\"id\":\"hero-1\",\"type\":\"hero\",\"content\":{\"groomName\":\"민준\",\"brideName\":\"서연\"}}]}"))
                .build()).getId();
    }

    private Member member(String name) {
        return members.save(Member.builder().provider(AuthProvider.KAKAO).providerId("co-" + UUID.randomUUID())
                .email("co@example.invalid").name(name).build());
    }

    private static JsonNode page(String heroName) {
        return JSON.readTree("{\"blocks\":[{\"id\":\"hero-1\",\"type\":\"hero\",\"content\":{\"groomName\":\"" + heroName + "\"}}]}");
    }

    private String invitePartner() {
        String token = coEditors.openInvite(ownerId, id).token();
        coEditors.accept(partnerId, token);
        invitations.flush();
        return token;
    }

    @Test
    void thePartnerAcceptsTheLink_andThenEditsLikeTheOwner() {
        String token = coEditors.openInvite(ownerId, id).token();
        // Copying the link twice gives the same link.
        assertThat(coEditors.openInvite(ownerId, id).token()).isEqualTo(token);
        assertThatThrownBy(() -> invitationService.findById(partnerId, id)).isInstanceOf(ForbiddenException.class);

        CoEditorInvitePreviewDto preview = coEditors.preview(partnerId, token);
        assertThat(preview.ownerName()).isEqualTo("신부");
        assertThat(preview.groomName()).isEqualTo("민준");
        assertThat(preview.brideName()).isEqualTo("서연");
        assertThat(preview.ownInvitation()).isFalse();

        assertThat(coEditors.accept(partnerId, token).invitationId()).isEqualTo(id);
        invitations.flush();

        assertThat(invitationService.findById(partnerId, id).role()).isEqualTo(InvitationRole.EDITOR);
        assertThat(invitationService.findById(ownerId, id).role()).isEqualTo(InvitationRole.OWNER);
        assertThat(invitationService.findAllEditableBy(partnerId)).extracting(InvitationDto::id).containsExactly(id);

        InvitationDto saved = invitationService.updatePageData(partnerId, id, page("A"), 0L);
        assertThat(saved.version()).isEqualTo(1L);
        InvitationDto published = invitationService.publish(partnerId, id);
        assertThat(published.status()).isEqualTo(InvitationStatus.PUBLISHED);
        assertThat(invitationService.issueReviewLink(partnerId, id).token()).isNotBlank();

        // The couple's management screens open for both.
        assertThat(rsvpService.findByInvitation(partnerId, id)).isEmpty();
        assertThat(guestbookService.findForOwner(partnerId, id)).isEmpty();
        assertThat(mediaService.list(partnerId, id)).isEmpty();

        CoEditorStatusDto ownerView = coEditors.status(ownerId, id);
        assertThat(ownerView.coEditorName()).isEqualTo("신랑");
        assertThat(ownerView.inviteToken()).isNull();
        CoEditorStatusDto partnerView = coEditors.status(partnerId, id);
        assertThat(partnerView.role()).isEqualTo(InvitationRole.EDITOR);
        assertThat(partnerView.ownerName()).isEqualTo("신부");
    }

    @Test
    void strangersStayOut_ofEveryService() {
        invitePartner();

        assertThatThrownBy(() -> invitationService.findById(strangerId, id)).isInstanceOf(ForbiddenException.class);
        assertThatThrownBy(() -> invitationService.updatePageData(strangerId, id, page("X"), 0L))
                .isInstanceOf(ForbiddenException.class);
        assertThatThrownBy(() -> rsvpService.findByInvitation(strangerId, id)).isInstanceOf(ForbiddenException.class);
        assertThatThrownBy(() -> guestbookService.findForOwner(strangerId, id)).isInstanceOf(ForbiddenException.class);
        assertThatThrownBy(() -> mediaService.list(strangerId, id)).isInstanceOf(ForbiddenException.class);
        assertThatThrownBy(() -> coEditors.status(strangerId, id)).isInstanceOf(ForbiddenException.class);
        assertThat(invitationService.findAllEditableBy(strangerId)).isEmpty();
    }

    @Test
    void theLinkIsSingleUse_andOnlyOneCoEditorAtATime() {
        String token = invitePartner();

        assertThatThrownBy(() -> coEditors.accept(strangerId, token)).isInstanceOf(NotFoundException.class);
        assertThatThrownBy(() -> coEditors.preview(strangerId, token)).isInstanceOf(NotFoundException.class);
        assertThatThrownBy(() -> coEditors.openInvite(ownerId, id))
                .isInstanceOf(ConflictException.class)
                .hasMessage(CoEditorService.ALREADY_HAS_CO_EDITOR);
    }

    @Test
    void managingTheCoEditorIsOwnerOnly() {
        invitePartner();

        assertThatThrownBy(() -> coEditors.openInvite(partnerId, id))
                .isInstanceOf(ForbiddenException.class).hasMessage(InvitationAccess.OWNER_ONLY);
        assertThatThrownBy(() -> coEditors.revokeInvite(partnerId, id))
                .isInstanceOf(ForbiddenException.class).hasMessage(InvitationAccess.OWNER_ONLY);
    }

    @Test
    void theOwnerCannotAcceptTheirOwnLink() {
        String token = coEditors.openInvite(ownerId, id).token();

        assertThat(coEditors.preview(ownerId, token).ownInvitation()).isTrue();
        assertThatThrownBy(() -> coEditors.accept(ownerId, token))
                .isInstanceOf(ConflictException.class).hasMessage(CoEditorService.OWN_INVITE);
    }

    @Test
    void aRevokedLinkStopsWorking() {
        String token = coEditors.openInvite(ownerId, id).token();
        coEditors.revokeInvite(ownerId, id);

        assertThatThrownBy(() -> coEditors.accept(partnerId, token)).isInstanceOf(NotFoundException.class);
        assertThat(coEditors.status(ownerId, id).inviteToken()).isNull();
    }

    /** An entity read before the revoke must not write the old token back when it is saved. */
    @Test
    void aFlushOfAnOlderCopyCannotBringARevokedLinkBack() {
        String token = coEditors.openInvite(ownerId, id).token();
        Invitation older = invitations.findById(id).orElseThrow();
        assertThat(older.getCoEditorInviteToken()).isEqualTo(token);
        entityManager.detach(older);
        coEditors.revokeInvite(ownerId, id);

        older.updateWeddingDate(LocalDate.of(2999, 2, 2));
        invitations.saveAndFlush(older);
        entityManager.clear();

        assertThat(invitations.findById(id).orElseThrow().getWeddingDate()).isEqualTo(LocalDate.of(2999, 2, 2));
        assertThat(invitations.findByCoEditorInviteToken(token)).isEmpty();
    }

    /** Unpublishing a page that is not published changes nothing, so it names nobody and keeps the version. */
    @Test
    void unpublishingAnArchivedInvitationRecordsNoSaver() {
        invitePartner();
        entityManager.createQuery("update Invitation i set i.status = :s where i.id = :id")
                .setParameter("s", InvitationStatus.ARCHIVED).setParameter("id", id).executeUpdate();
        entityManager.clear();

        InvitationDto dto = invitationService.unpublish(partnerId, id);

        assertThat(dto.status()).isEqualTo(InvitationStatus.ARCHIVED);
        assertThat(dto.version()).isZero();
        assertThat(invitations.findById(id).orElseThrow().getLastSavedBy()).isNull();
    }

    @Test
    void theOwnerRemovesThePartner_orThePartnerLeaves_andAccessEndsAtOnce() {
        invitePartner();
        coEditors.remove(ownerId, id);
        assertThatThrownBy(() -> invitationService.findById(partnerId, id)).isInstanceOf(ForbiddenException.class);

        invitePartner();
        coEditors.remove(partnerId, id);
        assertThatThrownBy(() -> invitationService.findById(partnerId, id)).isInstanceOf(ForbiddenException.class);
        assertThat(invitationService.findById(ownerId, id).role()).isEqualTo(InvitationRole.OWNER);
    }

    /** Inviting must not make an editor that is already open look stale on its next save. */
    @Test
    void invitingAndAcceptingLeaveTheVersionAlone() {
        invitePartner();
        coEditors.remove(ownerId, id);
        invitations.flush();

        assertThat(invitationService.findById(ownerId, id).version()).isZero();
        assertThat(invitationService.updatePageData(ownerId, id, page("A"), 0L).version()).isEqualTo(1L);
    }

    @Test
    void aStaleSaveSaysWhoSavedFirst_butNotWhenItWasTheCallersOtherTab() {
        invitePartner();
        invitationService.updatePageData(partnerId, id, page("partner"), 0L);

        assertThatThrownBy(() -> invitationService.updatePageData(ownerId, id, page("owner"), 0L))
                .isInstanceOf(StaleVersionException.class)
                .hasMessageStartingWith("신랑님이 먼저 저장한");
        // The partner's own second tab gets the plain message: no one else saved.
        assertThatThrownBy(() -> invitationService.updatePageData(partnerId, id, page("tab2"), 0L))
                .isInstanceOf(StaleVersionException.class)
                .hasMessage(StaleVersionException.MESSAGE);
    }

    /** A no-op save by the other person must not bump the version just to record who saved. */
    @Test
    void anUnchangedSaveByTheOtherPersonKeepsTheVersion() {
        invitePartner();
        InvitationDto first = invitationService.updatePageData(ownerId, id, page("A"), 0L);

        assertThat(invitationService.updatePageData(partnerId, id, page("A"), first.version()).version())
                .isEqualTo(first.version());
    }
}
