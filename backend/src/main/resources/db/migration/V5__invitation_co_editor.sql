-- Co-editor: the owner can let one more account (usually the partner) edit the invitation.
-- One row per invitation (unique), so "one co-editor" is enforced by the database too.
-- ON DELETE CASCADE is a backstop: the expiry batch also deletes these rows explicitly.
CREATE TABLE invitation_collaborator (
    id uuid NOT NULL,
    created_at timestamp(6) with time zone NOT NULL,
    updated_at timestamp(6) with time zone NOT NULL,
    invitation_id uuid NOT NULL,
    member_id uuid NOT NULL,
    CONSTRAINT invitation_collaborator_pkey PRIMARY KEY (id),
    CONSTRAINT uk_invitation_collaborator_invitation UNIQUE (invitation_id),
    CONSTRAINT fk_invitation_collaborator_invitation FOREIGN KEY (invitation_id)
        REFERENCES invitation (id) ON DELETE CASCADE,
    CONSTRAINT fk_invitation_collaborator_member FOREIGN KEY (member_id) REFERENCES member (id)
);
CREATE INDEX idx_invitation_collaborator_member ON invitation_collaborator (member_id);

-- Single-use invite link key (/join/{token}); null when there is no open invite.
ALTER TABLE invitation ADD COLUMN co_editor_invite_token varchar(64);
ALTER TABLE invitation ADD CONSTRAINT uk_invitation_co_editor_invite_token UNIQUE (co_editor_invite_token);

-- Who made the last change, so a STALE_VERSION refusal can say who saved first.
ALTER TABLE invitation ADD COLUMN last_saved_by_id uuid;
ALTER TABLE invitation ADD CONSTRAINT fk_invitation_last_saved_by FOREIGN KEY (last_saved_by_id)
    REFERENCES member (id) ON DELETE SET NULL;
