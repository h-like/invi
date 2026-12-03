package com.invi.api.account;

import com.invi.api.common.TooManyRequestsException;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayDeque;
import java.util.Deque;
import java.util.LinkedHashMap;
import java.util.Map;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.stereotype.Component;

/**
 * In-memory sliding-log limiter for email login and signup, assuming one app instance like
 * {@code GuestWriteRateLimiter}. A permit is taken before the password is checked, so a burst of
 * parallel guesses cannot slip past the limit, and given back when the attempt should not count.
 * Unknown emails count exactly like real ones, so a 429 does not reveal which accounts exist.
 */
@Component
@EnableConfigurationProperties(AuthRateLimitProperties.class)
class AuthRateLimiter {

    static final String LOGIN_MESSAGE = "로그인 시도가 많아 잠시 막혔어요. 잠시 후 다시 시도해 주세요.";

    static final String SIGNUP_MESSAGE = "가입 요청이 많아 잠시 막혔어요. 잠시 후 다시 시도해 주세요.";

    private record AccountAndClient(String email, String client) {}

    private final AuthRateLimitProperties properties;
    private final Clock clock;
    private final Map<Object, Deque<Instant>> loginPairs;
    private final Map<Object, Deque<Instant>> loginAccounts;
    private final Map<Object, Deque<Instant>> loginClients;
    private final Map<Object, Deque<Instant>> signupClients;
    private final Deque<Instant> signups = new ArrayDeque<>();

    AuthRateLimiter(AuthRateLimitProperties properties, Clock clock) {
        this.properties = properties;
        this.clock = clock;
        loginPairs = bounded(properties.maxTracked());
        loginAccounts = bounded(properties.maxTracked());
        loginClients = bounded(properties.maxTracked());
        signupClients = bounded(properties.maxTracked());
    }

    /** Counts one login attempt or throws 429. A refused attempt is not counted. */
    synchronized void acquireLogin(String email, String clientAddress) {
        if (!properties.enabled()) return;
        Instant now = clock.instant();
        Duration window = properties.loginWindow();
        AccountAndClient pair = new AccountAndClient(email, client(clientAddress));
        check(loginPairs.get(pair), properties.loginPerAccountAndClient(), now, window, LOGIN_MESSAGE);
        check(loginAccounts.get(email), properties.loginPerAccount(), now, window, LOGIN_MESSAGE);
        check(loginClients.get(pair.client()), properties.loginPerClient(), now, window, LOGIN_MESSAGE);
        add(loginPairs, pair, now);
        add(loginAccounts, email, now);
        add(loginClients, pair.client(), now);
    }

    /** Gives back the permit of an attempt that was not a wrong password (success, server error). */
    synchronized void releaseLogin(String email, String clientAddress) {
        if (!properties.enabled()) return;
        AccountAndClient pair = new AccountAndClient(email, client(clientAddress));
        removeNewest(loginPairs, pair);
        removeNewest(loginAccounts, email);
        removeNewest(loginClients, pair.client());
    }

    /** Counts one signup attempt or throws 429. A refused attempt is not counted. */
    synchronized void acquireSignup(String clientAddress) {
        if (!properties.enabled()) return;
        Instant now = clock.instant();
        Duration window = properties.signupWindow();
        String client = client(clientAddress);
        check(signupClients.get(client), properties.signupPerClient(), now, window, SIGNUP_MESSAGE);
        check(signups, properties.signupTotal(), now, window, SIGNUP_MESSAGE);
        add(signupClients, client, now);
        signups.addLast(now);
    }

    /** Gives back the permit of a signup that failed on our side. */
    synchronized void releaseSignup(String clientAddress) {
        if (!properties.enabled()) return;
        removeNewest(signupClients, client(clientAddress));
        signups.pollLast();
    }

    private static String client(String clientAddress) {
        return clientAddress == null ? "" : clientAddress;
    }

    private static void check(Deque<Instant> log, int limit, Instant now, Duration window, String message) {
        if (log == null) return;
        Instant oldestAllowed = now.minus(window);
        while (!log.isEmpty() && !log.peekFirst().isAfter(oldestAllowed)) log.pollFirst();
        if (log.size() < limit) return;
        // Rounded up: a client that waits exactly this long must find the slot free.
        long millis = Duration.between(now, log.peekFirst().plus(window)).toMillis();
        throw new TooManyRequestsException(Math.max(1, (millis + 999) / 1000), message);
    }

    private static void add(Map<Object, Deque<Instant>> logs, Object key, Instant now) {
        logs.computeIfAbsent(key, k -> new ArrayDeque<>()).addLast(now);
    }

    private static void removeNewest(Map<Object, Deque<Instant>> logs, Object key) {
        Deque<Instant> log = logs.get(key);
        if (log == null) return;
        log.pollLast();
        if (log.isEmpty()) logs.remove(key);
    }

    /**
     * Forgets the least recently used key when full. Made-up emails or addresses therefore cannot
     * stop a new key from being counted, and an account under attack stays tracked.
     */
    private static Map<Object, Deque<Instant>> bounded(int max) {
        return new LinkedHashMap<>(16, 0.75f, true) {
            @Override
            protected boolean removeEldestEntry(Map.Entry<Object, Deque<Instant>> eldest) {
                return size() > max;
            }
        };
    }
}
