package com.invi.api.account;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.invi.api.common.TooManyRequestsException;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import org.junit.jupiter.api.Test;

class AuthRateLimiterTest {

    private static final class MovableClock extends Clock {
        private Instant now = Instant.parse("2027-06-12T03:00:00Z");
        @Override public ZoneOffset getZone() { return ZoneOffset.UTC; }
        @Override public Clock withZone(java.time.ZoneId zone) { return this; }
        @Override public Instant instant() { return now; }
        void advance(Duration duration) { now = now.plus(duration); }
    }

    private final MovableClock clock = new MovableClock();

    private AuthRateLimiter limiter(int maxTracked) {
        return limiter(true, maxTracked);
    }

    private AuthRateLimiter limiter(boolean enabled, int maxTracked) {
        return new AuthRateLimiter(new AuthRateLimitProperties(enabled, 10, 30, 50, Duration.ofMinutes(10),
                10, 100, Duration.ofHours(1), maxTracked), clock);
    }

    private static void assertBlocked(Runnable attempt) {
        assertThatThrownBy(attempt::run).isInstanceOf(TooManyRequestsException.class);
    }

    @Test
    void retryAfterRoundsUpSoWaitingThatLongIsEnough() {
        AuthRateLimiter limiter = limiter(1000);
        for (int i = 0; i < 10; i++) limiter.acquireLogin("a@x.test", "1.1.1.1");
        clock.advance(Duration.ofMinutes(10).minusMillis(9_400));

        assertThatThrownBy(() -> limiter.acquireLogin("a@x.test", "1.1.1.1"))
                .isInstanceOfSatisfying(TooManyRequestsException.class,
                        ex -> assertThat(ex.getRetryAfterSeconds()).isEqualTo(10));
        clock.advance(Duration.ofSeconds(10));
        assertThatCode(() -> limiter.acquireLogin("a@x.test", "1.1.1.1")).doesNotThrowAnyException();
    }

    @Test
    void blockedLoginOpensAgainExactlyWhenTheOldestFailureLeavesTheWindow() {
        AuthRateLimiter limiter = limiter(1000);
        for (int i = 0; i < 10; i++) limiter.acquireLogin("a@x.test", "1.1.1.1");
        clock.advance(Duration.ofMinutes(4));

        assertThatThrownBy(() -> limiter.acquireLogin("a@x.test", "1.1.1.1"))
                .isInstanceOfSatisfying(TooManyRequestsException.class,
                        ex -> assertThat(ex.getRetryAfterSeconds()).isEqualTo(360));

        clock.advance(Duration.ofMinutes(6).minusSeconds(1));
        assertBlocked(() -> limiter.acquireLogin("a@x.test", "1.1.1.1"));
        // Refused attempts did not extend the block.
        clock.advance(Duration.ofSeconds(1));
        assertThatCode(() -> limiter.acquireLogin("a@x.test", "1.1.1.1")).doesNotThrowAnyException();
    }

    @Test
    void someoneElsesTenFailuresDoNotBlockTheOwnerOnAnotherAddress() {
        AuthRateLimiter limiter = limiter(1000);
        for (int i = 0; i < 10; i++) limiter.acquireLogin("a@x.test", "6.6.6.6");
        assertBlocked(() -> limiter.acquireLogin("a@x.test", "6.6.6.6"));
        assertThatCode(() -> limiter.acquireLogin("a@x.test", "1.1.1.1")).doesNotThrowAnyException();
    }

    @Test
    void changingTheAddressEveryTimeStillStopsAtThirtyFailuresPerAccount() {
        AuthRateLimiter limiter = limiter(1000);
        for (int i = 0; i < 30; i++) limiter.acquireLogin("a@x.test", "spoofed-" + i);
        assertBlocked(() -> limiter.acquireLogin("a@x.test", "spoofed-next"));
        assertThatCode(() -> limiter.acquireLogin("b@x.test", "spoofed-next")).doesNotThrowAnyException();
    }

    @Test
    void tryingManyAccountsFromOneAddressStopsAtFifty() {
        AuthRateLimiter limiter = limiter(1000);
        for (int i = 0; i < 50; i++) limiter.acquireLogin("user" + i + "@x.test", "6.6.6.6");
        assertBlocked(() -> limiter.acquireLogin("next@x.test", "6.6.6.6"));
        assertThatCode(() -> limiter.acquireLogin("next@x.test", "1.1.1.1")).doesNotThrowAnyException();
    }

    @Test
    void releasedAttemptsCountAgainstNothing() {
        AuthRateLimiter limiter = limiter(1000);
        for (int i = 0; i < 200; i++) {
            limiter.acquireLogin("a@x.test", "1.1.1.1");
            limiter.releaseLogin("a@x.test", "1.1.1.1");
            limiter.acquireSignup("1.1.1.1");
            limiter.releaseSignup("1.1.1.1");
        }
        assertThatCode(() -> limiter.acquireLogin("a@x.test", "1.1.1.1")).doesNotThrowAnyException();
        assertThatCode(() -> limiter.acquireSignup("1.1.1.1")).doesNotThrowAnyException();
    }

    @Test
    void fillingTheTableWithMadeUpKeysDoesNotFreeAnAccountStillUnderAttack() {
        AuthRateLimiter limiter = limiter(100);
        for (int i = 0; i < 30; i++) {
            limiter.acquireLogin("target@x.test", "spoofed-" + i);
            limiter.acquireLogin("noise" + i + "@x.test", "noise-" + i);
        }
        for (int i = 0; i < 90; i++) limiter.acquireLogin("filler" + i + "@x.test", "filler-" + i);
        assertBlocked(() -> limiter.acquireLogin("target@x.test", "another"));

        // A new account is still counted although the table is full.
        for (int i = 0; i < 30; i++) limiter.acquireLogin("late@x.test", "late-" + i);
        assertBlocked(() -> limiter.acquireLogin("late@x.test", "late-next"));
    }

    @Test
    void signupsAreLimitedPerAddressAndInTotalAndReopenAfterAnHour() {
        AuthRateLimiter limiter = limiter(1000);
        for (int i = 0; i < 10; i++) limiter.acquireSignup("6.6.6.6");
        assertBlocked(() -> limiter.acquireSignup("6.6.6.6"));
        for (int i = 0; i < 90; i++) limiter.acquireSignup("spoofed-" + i);
        assertBlocked(() -> limiter.acquireSignup("1.1.1.1"));

        clock.advance(Duration.ofHours(1));
        assertThatCode(() -> limiter.acquireSignup("6.6.6.6")).doesNotThrowAnyException();
    }

    @Test
    void theSwitchTurnsEveryLimitOff() {
        AuthRateLimiter limiter = limiter(false, 1000);
        for (int i = 0; i < 200; i++) {
            limiter.acquireLogin("a@x.test", "1.1.1.1");
            limiter.acquireSignup("1.1.1.1");
        }
    }

    @Test
    void limitsThatContradictEachOtherAreRefused() {
        assertThatThrownBy(() -> new AuthRateLimitProperties(true, 10, 9, 50, Duration.ofMinutes(10),
                10, 100, Duration.ofHours(1), 1000)).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> new AuthRateLimitProperties(true, 10, 30, 50, Duration.ZERO,
                10, 100, Duration.ofHours(1), 1000)).isInstanceOf(IllegalArgumentException.class);
    }
}
