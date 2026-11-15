package com.invi.api.invitation;

import com.fasterxml.jackson.annotation.JsonRawValue;
import java.time.LocalDate;
import java.util.UUID;

public record InvitationDto(
        UUID id,
        String slug,
        UUID templateId,
        LocalDate weddingDate,
        Plan plan,
        InvitationStatus status,
        @JsonRawValue String pageData,
        @JsonRawValue String langVariants,
        Long version,
        /** Private review link key; null until the owner or co-editor makes one. Editors-only DTO. */
        String reviewToken,
        /** The caller's role, so the editor can show owner-only controls (co-editor management). */
        InvitationRole role) {
}
