package com.invi.api.place;

/**
 * The search request itself is unusable (query too short or long, unknown scope): answered as 400
 * with this message. Kept apart from IllegalArgumentException so an internal failure is not
 * reported to the couple as their own mistake.
 */
class InvalidPlaceSearchException extends RuntimeException {

    InvalidPlaceSearchException(String message) {
        super(message);
    }
}
