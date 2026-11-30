package com.invi.api.common;

/** 429 with a Retry-After hint; the message is shown to the user as-is. */
public class TooManyRequestsException extends RuntimeException {
    private final long retryAfterSeconds;

    public TooManyRequestsException(long retryAfterSeconds) {
        this(retryAfterSeconds, "요청이 많아 잠시 막혔어요. 잠시 후 다시 시도해 주세요.");
    }

    public TooManyRequestsException(long retryAfterSeconds, String message) {
        super(message);
        this.retryAfterSeconds = retryAfterSeconds;
    }

    public long getRetryAfterSeconds() { return retryAfterSeconds; }
}
