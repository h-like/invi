package com.invi.api.account;

import java.time.Duration;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.DefaultValue;

/**
 * Limits for email login failures and email signups. The client address can be spoofed behind some
 * proxies (docs/GUEST_RATE_LIMIT.md), so each side also has a ceiling that does not depend on it:
 * failures per account, and signups in total.
 */
@ConfigurationProperties("invi.rate-limit.auth")
public record AuthRateLimitProperties(
        @DefaultValue("true") boolean enabled,
        @DefaultValue("10") int loginPerAccountAndClient,
        @DefaultValue("30") int loginPerAccount,
        @DefaultValue("50") int loginPerClient,
        @DefaultValue("PT10M") Duration loginWindow,
        @DefaultValue("10") int signupPerClient,
        @DefaultValue("100") int signupTotal,
        @DefaultValue("PT1H") Duration signupWindow,
        @DefaultValue("10000") int maxTracked) {
    public AuthRateLimitProperties {
        if (loginPerAccountAndClient < 1 || loginPerAccount < loginPerAccountAndClient
                || loginPerClient < loginPerAccountAndClient || signupPerClient < 1
                || signupTotal < signupPerClient || maxTracked < 1) {
            throw new IllegalArgumentException("Invalid auth rate limits.");
        }
        if (loginWindow == null || loginWindow.isNegative() || loginWindow.isZero()
                || signupWindow == null || signupWindow.isNegative() || signupWindow.isZero()) {
            throw new IllegalArgumentException("Auth rate-limit windows must be positive.");
        }
    }
}
