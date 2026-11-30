package com.invi.api.invitation;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.invi.api.account.Member;
import com.invi.api.account.MemberRepository;
import com.invi.api.common.ConflictException;
import com.invi.api.common.NotFoundException;
import com.invi.api.common.StaleVersionException;
import com.invi.api.media.MediaLifecycle;
import com.invi.api.media.MediaReferences;
import com.invi.api.template.Template;
import com.invi.api.template.TemplateRepository;
import java.security.SecureRandom;
import java.time.LocalDate;
import java.util.Base64;
import java.util.HashSet;
import java.util.List;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@RequiredArgsConstructor
public class InvitationService {

    private static final SecureRandom RANDOM = new SecureRandom();

    private final InvitationRepository invitationRepository;
    private final MemberRepository memberRepository;
    private final TemplateRepository templateRepository;

    /** Jackson 2 — matches Hibernate's JSON column mapping. See JacksonConfig. */
    private final ObjectMapper entityJsonMapper;
    private final MediaLifecycle lifecycle;
    private final InvitationQuota quota;
    private final InvitationAccess access;

    @Transactional
    public InvitationDto create(UUID memberId, CreateInvitationRequest request) {
        // Under the shared lock, so two tabs creating at once cannot both slip past the count.
        lifecycle.lock();
        if (invitationRepository.countByMemberId(memberId) >= quota.maxPerMember()) {
            throw new ConflictException("청첩장은 계정당 " + quota.maxPerMember() + "개까지 만들 수 있어요. 쓰지 않는 청첩장 삭제는 개인정보처리방침의 문의처로 요청해 주세요.");
        }
        if (invitationRepository.existsBySlug(request.slug())) {
            throw new ConflictException("이미 사용 중인 슬러그입니다: " + request.slug());
        }

        Member member =
                memberRepository
                        .findById(memberId)
                        .orElseThrow(() -> new NotFoundException("사용자를 찾을 수 없습니다: " + memberId));
        Template template =
                templateRepository
                        .findById(request.templateId())
                        .orElseThrow(() -> new NotFoundException("템플릿을 찾을 수 없습니다: " + request.templateId()));

        Invitation invitation =
                Invitation.builder()
                        .member(member)
                        .template(template)
                        .slug(request.slug())
                        .weddingDate(request.weddingDate())
                        .pageData(template.getDefaultPageData() != null ? template.getDefaultPageData().deepCopy() : null)
                        .build();

        lifecycle.referencesChanged(Set.of(), MediaReferences.extract(invitation.getPageData()));
        return toDto(invitationRepository.save(invitation), InvitationRole.OWNER);
    }

    public InvitationDto findById(UUID memberId, UUID id) {
        return toDto(access.requireEditor(memberId, id), memberId);
    }

    /** Invitations the member owns or co-edits. */
    public List<InvitationDto> findAllEditableBy(UUID memberId) {
        return invitationRepository.findAllEditableBy(memberId).stream()
                .map(invitation -> toDto(invitation, memberId))
                .toList();
    }

    public GuestInvitationDto findPublishedBySlug(String slug) {
        Invitation invitation =
                invitationRepository
                        .findBySlug(slug)
                        .filter(i -> i.getStatus() == InvitationStatus.PUBLISHED)
                        .orElseThrow(() -> new NotFoundException("청첩장을 찾을 수 없습니다: " + slug));
        return toGuestDto(invitation);
    }

    private GuestInvitationDto toGuestDto(Invitation invitation) {
        // Hidden blocks are filtered here, not just by the renderer: the raw JSON is public.
        return new GuestInvitationDto(
                invitation.getId(),
                invitation.getSlug(),
                invitation.getWeddingDate(),
                toRawJson(GuestPageView.visibleOnly(invitation.getPageData())),
                toRawJson(GuestPageView.langVariantsFor(invitation.getLangVariants(), invitation.getPageData())));
    }

    /** Empty for drafts and unknown slugs, so a preview never reveals an unpublished page. */
    public Optional<LinkPreview> findPublishedPreview(String slug, String imageBaseUrl) {
        return invitationRepository
                .findBySlug(slug)
                .filter(i -> i.getStatus() == InvitationStatus.PUBLISHED)
                .map(i -> LinkPreview.of(i, imageBaseUrl));
    }

    public boolean isSlugAvailable(String slug) {
        return !invitationRepository.existsBySlug(slug);
    }

    @Transactional
    public InvitationDto updatePageData(
            UUID memberId, UUID id, tools.jackson.databind.JsonNode pageData, Long expectedVersion) {
        lifecycle.lock();
        Invitation invitation = access.requireEditor(memberId, id);
        // Every invitation write takes the lock above, so this check cannot race another save.
        if (!Objects.equals(invitation.getVersion(), expectedVersion)) {
            throw staleFor(invitation, memberId);
        }
        JsonNode nextPageData = toEntityJson(pageData);
        Set<String> languageKeys = MediaReferences.extract(invitation.getLangVariants());
        Set<String> before = MediaReferences.ofInvitation(invitation);
        Set<String> after = new HashSet<>(MediaReferences.extract(nextPageData));
        after.addAll(languageKeys);
        lifecycle.referencesChanged(before, after);
        if (!Objects.equals(invitation.getPageData(), nextPageData)) {
            invitation.markSavedBy(memberRepository.getReferenceById(memberId));
        }
        invitation.updatePageData(nextPageData);
        return flushedDto(invitation, memberId);
    }

    /** Jackson 3 (HTTP request) -> Jackson 2 (entity/Hibernate) via the JSON text they both agree on. */
    private JsonNode toEntityJson(tools.jackson.databind.JsonNode pageData) {
        try {
            return entityJsonMapper.readTree(pageData.toString());
        } catch (JsonProcessingException e) {
            throw new IllegalStateException("A JsonNode's own toString() should always be valid JSON", e);
        }
    }

    /** Takes the media lock so a postponed date is never lost to a concurrent expiry deletion. */
    @Transactional
    public InvitationDto updateWeddingDate(UUID memberId, UUID id, LocalDate weddingDate) {
        lifecycle.lock();
        Invitation invitation = access.requireEditor(memberId, id);
        if (!Objects.equals(invitation.getWeddingDate(), weddingDate)) {
            invitation.markSavedBy(memberRepository.getReferenceById(memberId));
        }
        invitation.updateWeddingDate(weddingDate);
        return flushedDto(invitation, memberId);
    }

    @Transactional
    public InvitationDto publish(UUID memberId, UUID id) {
        lifecycle.lock();
        Invitation invitation = access.requireEditor(memberId, id);
        lifecycle.assertUsable(MediaReferences.ofInvitation(invitation));
        if (invitation.getStatus() != InvitationStatus.PUBLISHED) {
            invitation.markSavedBy(memberRepository.getReferenceById(memberId));
        }
        invitation.publish();
        return flushedDto(invitation, memberId);
    }

    /** Idempotent: unpublishing anything but a published invitation changes nothing, version included. */
    @Transactional
    public InvitationDto unpublish(UUID memberId, UUID id) {
        lifecycle.lock();
        Invitation invitation = access.requireEditor(memberId, id);
        if (invitation.getStatus() == InvitationStatus.PUBLISHED) {
            invitation.markSavedBy(memberRepository.getReferenceById(memberId));
        }
        invitation.unpublish();
        return flushedDto(invitation, memberId);
    }

    /**
     * The saved page as guests would see it (hidden blocks removed), whatever its status, for
     * whoever holds the owner's review link. Guest writes stay closed: they require PUBLISHED.
     */
    public GuestInvitationDto findByReviewToken(String token) {
        Invitation invitation =
                invitationRepository
                        .findByReviewToken(token)
                        .orElseThrow(() -> new NotFoundException("확인 링크가 없거나 꺼져 있습니다."));
        return toGuestDto(invitation);
    }

    /** Returns the existing link if there is one, so copying it twice never breaks the first copy. */
    @Transactional
    public ReviewLinkDto issueReviewLink(UUID memberId, UUID id) {
        lifecycle.lock();
        Invitation invitation = access.requireEditor(memberId, id);
        if (invitation.getReviewToken() != null) {
            return new ReviewLinkDto(invitation.getReviewToken());
        }
        String token;
        do {
            token = newReviewToken();
        } while (invitationRepository.existsByReviewToken(token));
        invitationRepository.updateReviewToken(id, token);
        return new ReviewLinkDto(token);
    }

    /** The old link stops working at once; a link made later gets a different address. */
    @Transactional
    public void revokeReviewLink(UUID memberId, UUID id) {
        lifecycle.lock();
        access.requireEditor(memberId, id);
        invitationRepository.updateReviewToken(id, null);
    }

    static String newReviewToken() {
        byte[] bytes = new byte[32];
        RANDOM.nextBytes(bytes);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    }

    /** Names the other person when they saved the newer copy; another tab of the caller stays generic. */
    private static StaleVersionException staleFor(Invitation invitation, UUID memberId) {
        Member savedBy = invitation.getLastSavedBy();
        if (savedBy == null || savedBy.getId().equals(memberId)) {
            return new StaleVersionException();
        }
        return StaleVersionException.savedBy(savedBy.getName());
    }

    /**
     * Hibernate bumps the version at flush, normally after this method returns. Flush first so
     * the response carries the new version; otherwise the editor's next save would look stale.
     */
    private InvitationDto flushedDto(Invitation invitation, UUID memberId) {
        invitationRepository.flush();
        return toDto(invitation, memberId);
    }

    private InvitationDto toDto(Invitation invitation, UUID memberId) {
        return toDto(invitation, InvitationAccess.isOwner(invitation, memberId) ? InvitationRole.OWNER : InvitationRole.EDITOR);
    }

    private InvitationDto toDto(Invitation invitation, InvitationRole role) {
        return new InvitationDto(
                invitation.getId(),
                invitation.getSlug(),
                invitation.getTemplate().getId(),
                invitation.getWeddingDate(),
                invitation.getPlan(),
                invitation.getStatus(),
                toRawJson(invitation.getPageData()),
                toRawJson(invitation.getLangVariants()),
                invitation.getVersion(),
                invitation.getReviewToken(),
                role);
    }

    private static String toRawJson(JsonNode node) {
        return node != null ? node.toString() : null;
    }
}
